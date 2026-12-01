import { Ytdl, chooseFormat, parseVideoId } from "@distube/ytdl-core";
import { Readable } from "node:stream";
import { isIP } from "node:net";

const yt = new Ytdl();

export const runtime = "nodejs";
export const maxDuration = 60;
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

  try {
    const videoId = parseVideoId(raw);
    if (videoId) {
      const info = await yt.getInfo(videoId);
      const options = { quality: "highestaudio", filter: { hasVideo: false, hasAudio: true } } as const;
      const format = chooseFormat(info.formats, options);
      const stream = yt.download(info, { ...options, format });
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
    console.error("[extract]", e);
    const msg = e instanceof Error ? e.message : "";
    return bad(
      /sign in|bot|429|403/i.test(msg)
        ? "YouTube blocked this request from the server. Try again, or try another link."
        : "Couldn't extract audio from that link.",
      502,
    );
  }
}
