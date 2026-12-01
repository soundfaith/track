import { createHash } from "node:crypto";
import https from "node:https";
import { Ytdl } from "@distube/ytdl-core";
import { errorChain, logEvent, runtimeInfo } from "@/lib/diag";

// TEMPORARY diagnostics: compares what Vercel receives from YouTube against local. Remove after investigation.
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function getText(url: string): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    https
      .get(url, { maxHeaderSize: 256 * 1024, headers: { "accept-encoding": "identity" } }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      })
      .on("error", reject);
  });
}

async function playerFacts(id: string) {
  const res = await getText(`https://www.youtube.com/s/player/${id}/player_ias.vflset/en_US/base.js`);
  const text = res.text;
  return {
    id,
    status: res.status,
    length: text.length,
    sha256: createHash("sha256").update(text).digest("hex").slice(0, 16),
    addOnDisposeCallback: text.split("addOnDisposeCallback").length - 1,
    head: text.slice(0, 60),
  };
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const video = params.get("v") ?? "HisAayo4Dio";
  const out: Record<string, unknown> = { runtime: runtimeInfo() };

  let discovered: string | undefined;
  try {
    const iframe = (await getText("https://www.youtube.com/iframe_api")).text;
    discovered = /player\\?\/([\da-f]{8})\\?\//u.exec(iframe)?.[1];
  } catch (e) {
    out.discoveryError = errorChain(e).map(({ name, code, message }) => ({ name, code, message }));
  }
  out.discovered = discovered;

  const ids = [...new Set([discovered, params.get("p") ?? "b485e332"].filter(Boolean) as string[])];
  try {
    out.players = await Promise.all(ids.map(playerFacts));
  } catch (e) {
    out.playersError = errorChain(e).map(({ name, code, message }) => ({ name, code, message }));
  }

  out.attempts = [];
  for (const id of [undefined, ...ids]) {
    const t = Date.now();
    try {
      const info = await new Ytdl(id ? { playerId: id } : {}).getInfo(video);
      (out.attempts as unknown[]).push({ forced: id ?? "auto", ok: true, formats: info.formats.length, ms: Date.now() - t });
    } catch (e) {
      const chain = errorChain(e);
      logEvent("debug_attempt_failure", { forced: id ?? "auto", chain }, "error");
      (out.attempts as unknown[]).push({
        forced: id ?? "auto",
        ok: false,
        ms: Date.now() - t,
        chain: chain.map(({ name, code, message }) => ({ name, code, message })),
      });
    }
  }

  logEvent("debug_summary", out);
  return Response.json(out);
}
