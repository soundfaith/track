const EXTRACTOR_URL = process.env.EXTRACTOR_URL?.replace(/\/+$/, "");
const EXTRACTOR_TOKEN = process.env.EXTRACTOR_TOKEN;

export function extractorReady() {
  return !!(EXTRACTOR_URL && EXTRACTOR_TOKEN);
}

// Calls the Raspberry Pi extractor. The token never reaches the browser.
export function fetchExtractor(path: string, params: Record<string, string>, timeoutMs: number) {
  return fetch(`${EXTRACTOR_URL}${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${EXTRACTOR_TOKEN}` },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
}

// Normalises any YouTube link to the canonical watch URL so the Pi can cache by video.
export function canonicalYoutube(videoId: string) {
  return `https://www.youtube.com/watch?v=${videoId}`;
}
