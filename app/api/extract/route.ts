import { Ytdl, chooseFormat, parseVideoId } from "@distube/ytdl-core";
import { Readable } from "node:stream";
import { isIP } from "node:net";
import { errorChain, logEvent, playerIdFrom, runtimeInfo } from "@/lib/diag";

const yt = new Ytdl();

const EXTRACTOR_URL = process.env.EXTRACTOR_URL?.replace(/\/+$/, "");
const EXTRACTOR_TOKEN = process.env.EXTRACTOR_TOKEN;

// Forwards the link to the self-hosted extractor and streams its audio straight back.
async function viaExtractor(link: string, ref: string, startedAt: number) {
  // The deadline only covers getting response headers. The Pi downloads the whole file before it
  // responds, so long videos need most of the budget; the body then streams without a deadline.
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), 280_000);
  let upstream: Response;
  try {
    upstream = await fetch(`${EXTRACTOR_URL}/extract?url=${encodeURIComponent(link)}`, {
      headers: { Authorization: `Bearer ${EXTRACTOR_TOKEN}` },
      signal: deadline.signal,
      cache: "no-store",
    });
  } catch (e) {
    logEvent("extractor_unreachable", { ref, ms: Date.now() - startedAt, chain: errorChain(e).map(({ name, message }) => ({ name, message })) }, "error");
    return Response.json({ error: "The link importer is unavailable right now. Drop the audio file here instead.", ref }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }

  if (!upstream.ok || !upstream.body) {
    const detail = (await upstream.json().catch(() => null)) as { error?: string; code?: string; ref?: string } | null;
    logEvent("extractor_error", { ref, status: upstream.status, code: detail?.code, extractorRef: detail?.ref, ms: Date.now() - startedAt }, "error");
    const message =
      upstream.status === 401
        ? "The link importer is misconfigured."
        : detail?.error ?? "Couldn't extract audio from that link.";
    return Response.json({ error: message, ref }, { status: upstream.status === 429 ? 429 : 502 });
  }

  logEvent("extractor_ok", { ref, ms: Date.now() - startedAt });
  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const h of ["Content-Type", "X-Title", "X-Ext", "X-Size"]) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(upstream.body, { headers });
}

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

function isPrivateHost(host: string) {
  const h = host.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (isIP(h) || h.startsWith("[")) {
    return /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[?::1|\[?f[cd]|\[?fe80)/i.test(h);
  }
  return false;
}

export async function GET(req: Request) {
  const raw = new URL(req.url).searchParams.get("url")?.trim();
  if (!raw) return bad("Paste a link first.");

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return bad("That doesn't look like a valid link.");
  }
  if (!/^https?:$/.test(target.protocol) || isPrivateHost(target.hostname)) {
    return bad("Only public http(s) links are supported.");
  }

  const ref = Math.random().toString(36).slice(2, 10);
  const startedAt = Date.now();
  let videoId: string | undefined;
  try {
    videoId = parseVideoId(raw) ?? undefined;
    if (videoId && EXTRACTOR_URL && EXTRACTOR_TOKEN) {
      return await viaExtractor(raw, ref, startedAt);
    }
    if (videoId) {
      logEvent("ytdl_start", { ref, videoId, runtime: runtimeInfo() });
      const info = await yt.getInfo(videoId);
      logEvent("ytdl_info_ok", { ref, videoId, formats: info.formats.length, ms: Date.now() - startedAt });
      const options = { quality: "highestaudio", filter: { hasVideo: false, hasAudio: true } } as const;
      const format = chooseFormat(info.formats, options);
      const stream = yt.download(info, { ...options, format });
      logEvent("ytdl_download_started", { ref, videoId, mime: format.mimeType, ms: Date.now() - startedAt });
      const ext = format.container === "webm" ? "webm" : "m4a";
      return new Response(Readable.toWeb(stream) as ReadableStream, {
        headers: {
          "Content-Type": format.mimeType.split(";")[0],
          "X-Title": encodeURIComponent(info.videoDetails.title),
          "X-Ext": ext,
          "X-Size": format.contentLength?.toString() ?? "",
          "Cache-Control": "no-store",
        },
      });
    }

    const upstream = await fetch(target, { redirect: "error" });
    const type = upstream.headers.get("content-type") ?? "";
    if (!upstream.ok || !upstream.body) return bad("Couldn't fetch that link.", 502);
    if (!/^(audio|video)\//.test(type)) {
      return bad("That link isn't a direct audio/video file or a supported video page.", 415);
    }
    const name = decodeURIComponent(target.pathname.split("/").pop() || "audio");
    return new Response(upstream.body, {
      headers: {
        "Content-Type": type,
        "X-Title": encodeURIComponent(name.replace(/\.[^.]+$/, "")),
        "X-Ext": type.split("/")[1]?.split(";")[0] ?? "bin",
        "X-Size": upstream.headers.get("content-length") ?? "",
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    const chain = errorChain(e);
    logEvent(
      "extract_failure",
      {
        ref,
        videoId,
        host: target.hostname,
        ms: Date.now() - startedAt,
        code: chain[0]?.code,
        message: chain[0]?.message,
        playerId: playerIdFrom(chain),
        attempts: chain[0]?.attempts,
        chain,
        runtime: runtimeInfo(),
      },
      "error",
    );
    const msg = chain.map((l) => l.message).join(" ");
    const body = {
      error: /sign in|bot|429|403/i.test(msg)
        ? "YouTube blocks downloads from cloud servers. Save the audio to your device and drop the file here instead."
        : "Couldn't extract audio from that link. Try a direct audio link, or drop the file here instead.",
      ref,
    };
    return Response.json(body, { status: 502 });
  }
}
