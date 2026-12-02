import { parseVideoId } from "@distube/ytdl-core";
import { canonicalYoutube, extractorReady, fetchExtractor } from "@/lib/youtube-extractor";

export const runtime = "nodejs";
// Video files are much larger than audio, so the Pi needs time to download and the stream needs room.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

const HEIGHTS = [360, 720, 1080];

// Streams a downloaded video file from the Pi. The file is never edited or stored here.
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const videoId = parseVideoId(params.get("url")?.trim() ?? "");
  const height = Number(params.get("height"));
  if (!videoId) return Response.json({ error: "Paste a YouTube link." }, { status: 400 });
  if (!HEIGHTS.includes(height)) return Response.json({ error: "Pick a video quality first." }, { status: 400 });
  if (!extractorReady()) return Response.json({ error: "The YouTube importer isn't set up yet." }, { status: 503 });

  let upstream: Response;
  try {
    upstream = await fetchExtractor("/video", { url: canonicalYoutube(videoId), height: String(height) }, 280_000);
  } catch {
    return Response.json({ error: "The YouTube importer is unavailable right now." }, { status: 502 });
  }

  if (!upstream.ok || !upstream.body) {
    const detail = (await upstream.json().catch(() => null)) as { error?: string } | null;
    const message = upstream.status === 401 ? "The YouTube importer is misconfigured." : detail?.error ?? "Couldn't download that video.";
    return Response.json({ error: message }, { status: upstream.status === 429 ? 429 : 502 });
  }

  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const h of ["Content-Type", "X-Title", "X-Ext", "X-Size"]) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(upstream.body, { headers });
}
