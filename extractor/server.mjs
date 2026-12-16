import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { join } from "node:path";

const env = (k, d) => process.env[k] ?? d;
const num = (k, d) => Number(env(k, d));

const cfg = {
  host: env("HOST", "127.0.0.1"),
  port: num("PORT", 8787),
  token: env("EXTRACTOR_TOKEN", ""),
  ytdlp: env("YTDLP_BIN", "/usr/local/bin/yt-dlp"),
  tmpDir: env("TMP_DIR", "/var/tmp/track-extractor"),
  maxConcurrent: num("MAX_CONCURRENT", 2),
  timeoutMs: num("YTDLP_TIMEOUT_MS", 45_000),
  // Downloads of long videos can take minutes; metadata lookups stay on the short timeout.
  downloadTimeoutMs: num("YTDLP_DOWNLOAD_TIMEOUT_MS", 270_000),
  maxBytes: env("MAX_FILESIZE", "200M"),
  maxVideoBytes: env("MAX_VIDEO_FILESIZE", "500M"),
  maxVideoHeight: num("MAX_VIDEO_HEIGHT", 1080),
  jobTtlMs: num("JOB_TTL_MS", 15 * 60_000),
  hosts: env("ALLOWED_HOSTS", "youtube.com,youtu.be,youtube-nocookie.com")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
  extraArgs: env("YTDLP_EXTRA_ARGS", "").split(" ").filter(Boolean),
};

if (cfg.token.length < 24) {
  console.error("EXTRACTOR_TOKEN must be set to at least 24 characters.");
  process.exit(1);
}

const log = (tag, data = {}) => console.log(JSON.stringify({ t: new Date().toISOString(), tag, ...data }));
const digest = (s) => createHash("sha256").update(s).digest();
const tokenDigest = digest(cfg.token);

const MIME = { m4a: "audio/mp4", mp4: "audio/mp4", webm: "audio/webm", opus: "audio/ogg", ogg: "audio/ogg", mp3: "audio/mpeg" };
const VIDEO_MIME = { mp4: "video/mp4", webm: "video/webm", mkv: "video/x-matroska" };
const VIDEO_HEIGHTS = [360, 720, 1080];
const AUDIO_FORMAT = "bestaudio[ext=m4a]/bestaudio";

// Merging separate video and audio streams needs ffmpeg. Without it, only pre-merged formats are used.
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;
const videoFormat = (h) =>
  hasFfmpeg
    ? `bv*[height<=${h}][ext=mp4]+ba[ext=m4a]/bv*[height<=${h}]+ba/b[height<=${h}]`
    : `b[height<=${h}][ext=mp4]/b[height<=${h}]`;

let active = 0;

function json(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

function authorized(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? "");
  return !!m && timingSafeEqual(digest(m[1]), tokenDigest);
}

function allowedUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  return cfg.hosts.some((h) => host === h || host.endsWith(`.${h}`)) ? u : null;
}

// Runs yt-dlp. In `info` mode it only prints metadata; otherwise it downloads into `dir`.
function runYtdlp(url, { dir, signal, info = false, format, prefix, maxBytes, merge = false } = {}) {
  const timeoutMs = info ? cfg.timeoutMs : cfg.downloadTimeoutMs;
  const args = [
    "--no-playlist",
    "--no-warnings",
    "--no-progress",
    "--socket-timeout", "15",
    // Only newer yt-dlp builds accept this flag, so it is opt-in.
    ...(process.env.YTDLP_JS_RUNTIME ? ["--js-runtimes", process.env.YTDLP_JS_RUNTIME] : []),
    ...(info
      ? ["--skip-download", "--dump-single-json"]
      : [
          "--no-part",
          "--max-filesize", maxBytes,
          "-f", format,
          ...(merge ? ["--merge-output-format", "mp4"] : []),
          "-o", join(dir, `${prefix}.%(ext)s`),
          // Prints the metadata JSON and still downloads the file.
          "--dump-json",
          "--no-simulate",
        ]),
    ...cfg.extraArgs,
    "--",
    url,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(cfg.ytdlp, args, { stdio: ["ignore", "pipe", "pipe"], signal });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d) => (out = (out + d).slice(-8_000_000)));
    child.stderr.on("data", (d) => (err = (err + d).slice(-8_000)));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(Object.assign(e, { stderr: err }));
    });
    child.on("close", (code, sig) => {
      clearTimeout(timer);
      if (code === 0) resolve({ out, err });
      else reject(Object.assign(new Error(`yt-dlp exited ${code ?? sig}`), { stderr: err, code }));
    });
  });
}

// Serves both audio (`kind` "audio") and video (`kind` "video") downloads.
async function handleDownload(req, res, url, kind) {
  const ref = randomBytes(4).toString("hex");
  const target = allowedUrl(url.searchParams.get("url") ?? "");
  if (!target) return json(res, 400, { error: "That link isn't supported.", code: "unsupported", ref });
  const height = Number(url.searchParams.get("height"));
  if (kind === "video" && (!VIDEO_HEIGHTS.includes(height) || height > cfg.maxVideoHeight)) {
    return json(res, 400, { error: "That video quality isn't available.", code: "bad_height", ref });
  }

  if (active >= cfg.maxConcurrent) {
    return json(res, 429, { error: "The extractor is busy. Try again in a moment.", code: "busy", ref }, { "Retry-After": "10" });
  }

  active++;
  const started = Date.now();
  const ac = new AbortController();
  res.on("close", () => !res.writableEnded && ac.abort());
  let released = false;
  const release = () => {
    if (!released) {
      released = true;
      active--;
    }
  };

  let dir;
  try {
    await mkdir(cfg.tmpDir, { recursive: true, mode: 0o700 });
    dir = await mkdtemp(join(cfg.tmpDir, "job-"));
    log("extract_start", { ref, host: target.hostname });
    const spec =
      kind === "video"
        ? { prefix: "video", format: videoFormat(height), maxBytes: cfg.maxVideoBytes, merge: hasFfmpeg }
        : { prefix: "audio", format: AUDIO_FORMAT, maxBytes: cfg.maxBytes };
    const { out } = await runYtdlp(target.href, { dir, signal: ac.signal, ...spec });
    const meta = JSON.parse(out.trim().split("\n").pop());
    const files = (await readdir(dir)).filter((f) => f.startsWith(`${kind}.`));
    if (!files.length) throw new Error("yt-dlp produced no file");
    const file = join(dir, files[0]);
    const ext = files[0].split(".").pop();
    const { size } = await stat(file);

    res.writeHead(200, {
      "Content-Type": (kind === "video" ? VIDEO_MIME : MIME)[ext] ?? "application/octet-stream",
      "Content-Length": size,
      "X-Title": encodeURIComponent(String(meta.title ?? "audio")),
      "X-Ext": ext,
      "X-Size": String(size),
      "X-Duration": String(meta.duration ?? ""),
      "Cache-Control": "no-store",
    });
    const stream = createReadStream(file);
    stream.pipe(res);
    res.on("close", () => {
      stream.destroy();
      rm(dir, { recursive: true, force: true }).catch(() => {});
      release();
    });
    log("extract_ok", { ref, ext, size, ms: Date.now() - started });
  } catch (e) {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
    release();
    if (ac.signal.aborted) return;
    const stderr = String(e.stderr ?? "");
    const blocked = /sign in|not a bot|429|403/i.test(stderr);
    const tooBig = /larger than max-filesize|File is larger/i.test(stderr);
    log("extract_fail", { ref, ms: Date.now() - started, message: e.message, stderr: stderr.slice(-1500) });
    if (res.headersSent) return res.destroy();
    json(res, tooBig ? 413 : 502, {
      error: blocked
        ? "YouTube blocked this request. Try again later."
        : tooBig
          ? "That file is too large."
          : kind === "video"
            ? "Couldn't download that video."
            : "Couldn't extract audio from that link.",
      code: blocked ? "blocked" : tooBig ? "too_large" : "failed",
      ref,
    });
  }
}

const INFO_TTL_MS = 10 * 60_000;
const infoCache = new Map();

// Lists the video heights worth offering. A height is kept only if a real format exists near it.
function videoOptions(formats) {
  const video = formats.filter((f) => f.vcodec && f.vcodec !== "none" && f.height);
  const hasAudio = (f) => f.acodec && f.acodec !== "none";
  return VIDEO_HEIGHTS.filter((h) => h <= cfg.maxVideoHeight)
    .filter((h) => video.some((f) => f.height <= h && f.height >= h * 0.95 && (hasFfmpeg || hasAudio(f))))
    .map((h) => ({ height: h, label: `${h}p` }));
}

// Normalises yt-dlp chapters. A chapter without an end runs until the next one starts (or the video ends).
function chaptersFrom(raw, duration) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((c, i) => {
      const start = Number(c?.start_time);
      const next = Number(raw[i + 1]?.start_time);
      const end = Number.isFinite(Number(c?.end_time)) ? Number(c.end_time) : Number.isFinite(next) ? next : duration;
      return { title: String(c?.title ?? "").trim() || `Chapter ${i + 1}`, start, end };
    })
    .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.start >= 0 && c.end > c.start);
}

async function handleInfo(res, url) {
  const ref = randomBytes(4).toString("hex");
  const target = allowedUrl(url.searchParams.get("url") ?? "");
  if (!target) return json(res, 400, { error: "That link isn't supported.", code: "unsupported", ref });

  const cached = infoCache.get(target.href);
  if (cached && Date.now() - cached.at < INFO_TTL_MS) return json(res, 200, cached.body);

  if (active >= cfg.maxConcurrent) {
    return json(res, 429, { error: "The extractor is busy. Try again in a moment.", code: "busy", ref }, { "Retry-After": "10" });
  }

  active++;
  const started = Date.now();
  try {
    const { out } = await runYtdlp(target.href, { info: true });
    const meta = JSON.parse(out.trim());
    const body = {
      title: String(meta.title ?? "video"),
      duration: meta.duration ?? null,
      thumbnail: meta.thumbnail ?? null,
      video: videoOptions(meta.formats ?? []),
      chapters: chaptersFrom(meta.chapters, meta.duration),
    };
    if (infoCache.size >= 200) infoCache.delete(infoCache.keys().next().value);
    infoCache.set(target.href, { at: Date.now(), body });
    log("info_ok", { ref, ms: Date.now() - started, heights: body.video.map((v) => v.height) });
    return json(res, 200, body);
  } catch (e) {
    const stderr = String(e.stderr ?? "");
    const blocked = /sign in|not a bot|429|403/i.test(stderr);
    log("info_fail", { ref, ms: Date.now() - started, message: e.message, stderr: stderr.slice(-1500) });
    return json(res, 502, {
      error: blocked ? "YouTube blocked this request. Try again later." : "Couldn't read that link.",
      code: blocked ? "blocked" : "failed",
      ref,
    });
  } finally {
    active--;
  }
}

async function sweep(all = false) {
  try {
    for (const name of await readdir(cfg.tmpDir)) {
      if (!name.startsWith("job-")) continue;
      const p = join(cfg.tmpDir, name);
      const age = Date.now() - (await stat(p)).mtimeMs;
      if (all || age > cfg.jobTtlMs) await rm(p, { recursive: true, force: true });
    }
  } catch {}
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (req.method === "GET" && url.pathname === "/health") return json(res, 200, { ok: true, active });
  if (!authorized(req)) return json(res, 401, { error: "Unauthorized" });
  if (req.method === "GET" && ["/extract", "/video", "/info"].includes(url.pathname)) {
    const run =
      url.pathname === "/info"
        ? handleInfo(res, url)
        : handleDownload(req, res, url, url.pathname === "/video" ? "video" : "audio");
    return run.catch((e) => {
      log("unhandled", { message: String(e) });
      if (!res.headersSent) json(res, 500, { error: "Internal error", code: "internal" });
    });
  }
  json(res, 404, { error: "Not found" });
});

server.requestTimeout = 120_000;
server.headersTimeout = 10_000;

await sweep(true);
setInterval(sweep, 5 * 60_000).unref();

server.listen(cfg.port, cfg.host, () => log("listening", { host: cfg.host, port: cfg.port, node: process.version }));

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    log("shutdown", { sig });
    server.close(() => sweep(true).finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
