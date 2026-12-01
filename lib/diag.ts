type Link = {
  name: string;
  code?: unknown;
  message: string;
  stack?: string;
  attempts?: unknown;
};

export function runtimeInfo() {
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    nodeEnv: process.env.NODE_ENV,
    nextRuntime: process.env.NEXT_RUNTIME,
    vercel: process.env.VERCEL === "1",
    vercelEnv: process.env.VERCEL_ENV,
    region: process.env.VERCEL_REGION,
    lambdaRuntime: process.env.AWS_EXECUTION_ENV,
  };
}

function plain(error: unknown, depth = 0): unknown {
  if (!(error instanceof Error)) return error;
  const e = error as Error & { code?: unknown };
  return {
    name: e.name,
    code: e.code,
    message: e.message,
    stack: e.stack?.split("\n").slice(0, 6).join("\n"),
    cause: depth < 4 ? plain(e.cause, depth + 1) : undefined,
  };
}

/** Flattens an error and its `cause` chain into plain, serialisable records. */
export function errorChain(error: unknown): Link[] {
  const chain: Link[] = [];
  let cur: unknown = error;
  for (let i = 0; i < 6 && cur != null; i++) {
    if (cur instanceof Error) {
      const e = cur as Error & { code?: unknown; attempts?: unknown };
      const attempts = Array.isArray(e.attempts)
        ? e.attempts.map((a) => ({ ...a, cause: plain((a as { cause?: unknown }).cause) }))
        : e.attempts;
      chain.push({ name: e.name, code: e.code, message: e.message, stack: e.stack, attempts });
      cur = e.cause;
    } else {
      chain.push({ name: typeof cur, message: String(cur) });
      break;
    }
  }
  return chain;
}

export function playerIdFrom(chain: Link[]) {
  for (const l of chain) {
    const m = /player ([\da-f]{8})/i.exec(l.message);
    if (m) return m[1];
  }
  return undefined;
}

/** One JSON line per event so Vercel's log search can filter on `tag`. */
export function logEvent(tag: string, data: Record<string, unknown>, level: "info" | "error" = "info") {
  const line = JSON.stringify({ tag, ...data });
  if (level === "error") console.error(line);
  else console.log(line);
}
