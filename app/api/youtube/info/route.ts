import { parseVideoId } from "@distube/ytdl-core";
import { canonicalYoutube, extractorReady, fetchExtractor } from "@/lib/youtube-extractor";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

// Returns title, duration, thumbnail and available video qualities. Downloads nothing.
export async function GET(req: Request) {
  const videoId = parseVideoId(new URL(req.url).searchParams.get("url")?.trim() ?? "");
  if (!videoId) return Response.json({ error: "Paste a YouTube link." }, { status: 400 });
  if (!extractorReady()) return Response.json({ error: "The YouTube importer isn't set up yet." }, { status: 503 });

  try {
    const upstream = await fetchExtractor("/info", { url: canonicalYoutube(videoId) }, 55_000);
    if (upstream.status === 401) return Response.json({ error: "The YouTube importer is misconfigured." }, { status: 502 });
    return new Response(await upstream.text(), {
      status: upstream.status,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "The YouTube importer is unavailable right now." }, { status: 502 });
  }
}
