import type { CodesenseRequest, GatewayError } from "./types.ts";
import { decryptKey } from "./crypto.ts";

export class CodesenseApiError extends Error {
  readonly code: GatewayError["error"];
  readonly retryAfter?: number;

  constructor(err: GatewayError) {
    super(err.message);
    this.name = "CodesenseApiError";
    this.code = err.error;
    this.retryAfter = err.retryAfter;
  }
}

export function isGatewayError(value: unknown): value is GatewayError {
  if (!value || typeof value !== "object") return false;
  const rec = value as Record<string, unknown>;
  return typeof rec.error === "string" && typeof rec.message === "string";
}

/** Retrieve the active user key from localStorage/crypto for request headers. */
export async function getClientKeyHeaders(storedCipherOrPlain?: string): Promise<Record<string, string>> {
  if (typeof window === "undefined") return {};
  let keyToUse = storedCipherOrPlain;
  if (keyToUse === undefined) {
    try {
      const persisted = localStorage.getItem("codesense-v1");
      if (persisted) {
        const parsed = JSON.parse(persisted) as { state?: { settings?: { apiKey?: string } } };
        keyToUse = parsed?.state?.settings?.apiKey;
      }
    } catch {
      // ignore storage access errors
    }
  }
  if (!keyToUse || !keyToUse.trim()) return {};
  const trimmed = keyToUse.trim();
  // Attempt decrypt first (if stored encrypted) or use plaintext if already plain
  const decrypted = (await decryptKey(trimmed).catch(() => null)) || trimmed;
  if (!decrypted) return {};
  return {
    "X-Codesense-Key": decrypted,
    "x-api-key": decrypted,
  };
}

export async function streamCodesense(
  body: CodesenseRequest,
  signal: AbortSignal,
  onDelta: (delta: string) => void,
  key?: string,
  target?: string,
): Promise<{ remaining: number | null }> {
  signal.throwIfAborted();
  const keyHeaders = await getClientKeyHeaders(key);

  signal.throwIfAborted();
  const res = await fetch("/api/codesense", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...keyHeaders,
      ...(target ? { "X-CodeSense-Target": target } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });

  const remainingHeader = res.headers.get("x-ratelimit-remaining");
  const remaining = remainingHeader ? Number(remainingHeader) : null;

  if (!res.ok) {
    let parsed: unknown = null;
    try {
      parsed = await res.json();
    } catch {
      parsed = null;
    }
    if (res.status === 429) {
      const seconds = Number(res.headers.get("Retry-After"));
      throw new CodesenseApiError({
        error: "RATE_LIMITED", message: "Too many requests.",
        retryAfter: (isGatewayError(parsed) && parsed.retryAfter) || seconds * 1000 || undefined,
      });
    }
    if (isGatewayError(parsed)) throw new CodesenseApiError(parsed);
    throw new CodesenseApiError({
      error: "PROVIDER_ERROR",
      message: `Gateway error ${res.status}: ${res.statusText || "Request failed"}`,
    });
  }

  if (!res.body) {
    throw new CodesenseApiError({
      error: "PROVIDER_ERROR",
      message: "Empty response stream",
    });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() ?? "";
    for (const part of parts) {
      const line = part
        .split("\n")
        .map((entry) => entry.trim())
        .find((entry) => entry.startsWith("data:"));
      if (!line) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return { remaining };
      let json: unknown;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (isGatewayError(json)) throw new CodesenseApiError(json);
      if (
        json &&
        typeof json === "object" &&
        "delta" in json &&
        typeof (json as { delta: unknown }).delta === "string"
      ) {
        onDelta((json as { delta: string }).delta);
      }
    }
  }

  throw new Error("Response interrupted. Retry to start a fresh response.");
}

export async function fetchAiHealth(apiKeyCipherOrPlain?: string): Promise<{
  available: boolean;
  model: string;
  provider?: string;
}> {
  try {
    const keyHeaders = await getClientKeyHeaders(apiKeyCipherOrPlain);
    const res = await fetch("/api/codesense", {
      headers: keyHeaders,
    });
    if (!res.ok) return { available: false, model: "Unavailable", provider: "unknown" };
    const body = (await res.json()) as { available?: boolean; model?: string; provider?: string };
    return {
      available: body.available ?? true,
      model: body.model ?? "Demo",
      provider: body.provider ?? "demo",
    };
  } catch {
    return { available: false, model: "Unavailable", provider: "unknown" };
  }
}
