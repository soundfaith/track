import http from "node:http";
import { spawn } from "node:child_process";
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
  maxBytes: env("MAX_FILESIZE", "200M"),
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

function runYtdlp(url, dir, signal) {
  const args = [
    "--no-playlist",
    "--no-warnings",
    "--no-progress",
    "--no-part",
    "--socket-timeout", "15",
    "--max-filesize", cfg.maxBytes,
    // Only newer yt-dlp builds accept this flag, so it is opt-in.
    ...(process.env.YTDLP_JS_RUNTIME ? ["--js-runtimes", process.env.YTDLP_JS_RUNTIME] : []),
    "-f", "bestaudio[ext=m4a]/bestaudio",
    "-o", join(dir, "audio.%(ext)s"),
    // Prints the metadata JSON and still downloads the file.
    "--dump-json",
    "--no-simulate",
    ...cfg.extraArgs,
    "--",
    url,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(cfg.ytdlp, args, { stdio: ["ignore", "pipe", "pipe"], signal });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), cfg.timeoutMs);
    child.stdout.on("data", (d) => (out = (out + d).slice(-2_000_000)));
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

async function handleExtract(req, res, url) {
  const ref = randomBytes(4).toString("hex");
  const target = allowedUrl(url.searchParams.get("url") ?? "");
  if (!target) return json(res, 400, { error: "That link isn't supported.", code: "unsupported", ref });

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
    const { out } = await runYtdlp(target.href, dir, ac.signal);
    const meta = JSON.parse(out.trim().split("\n").pop());
    const files = (await readdir(dir)).filter((f) => f.startsWith("audio."));
    if (!files.length) throw new Error("yt-dlp produced no file");
    const file = join(dir, files[0]);
    const ext = files[0].split(".").pop();
    const { size } = await stat(file);

    res.writeHead(200, {
      "Content-Type": MIME[ext] ?? "application/octet-stream",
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
          : "Couldn't extract audio from that link.",
      code: blocked ? "blocked" : tooBig ? "too_large" : "failed",
      ref,
    });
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
  if (req.method === "GET" && url.pathname === "/extract") {
    return handleExtract(req, res, url).catch((e) => {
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
