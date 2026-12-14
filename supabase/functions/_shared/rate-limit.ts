import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retry_after_seconds: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getClientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip")?.trim()
    || request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
}

async function createHmacHash(value: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(value),
  );

  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function createClientFingerprint(request: Request, secret: string): Promise<string> {
  const userAgent = (request.headers.get("user-agent") || "unknown").slice(0, 512);
  return createHmacHash(`${getClientIp(request)}\n${userAgent}`, secret);
}

export async function createIpHash(request: Request, secret: string): Promise<string> {
  return createHmacHash(getClientIp(request), secret);
}

export async function consumeRateLimit(
  supabaseAdmin: SupabaseClient,
  bucketKey: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitDecision> {
  const { data, error } = await supabaseAdmin.rpc("consume_rate_limit", {
    p_bucket_key: bucketKey,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error) throw new Error(error.message);

  if (
    !isRecord(data)
    || typeof data.allowed !== "boolean"
    || typeof data.remaining !== "number"
    || !Number.isSafeInteger(data.remaining)
    || data.remaining < 0
    || typeof data.retry_after_seconds !== "number"
    || !Number.isSafeInteger(data.retry_after_seconds)
    || data.retry_after_seconds < 0
  ) {
    throw new Error("Respons RPC consume_rate_limit tidak valid.");
  }

  return {
    allowed: data.allowed,
    remaining: data.remaining,
    retry_after_seconds: data.retry_after_seconds,
  };
}

export function rateLimitResponse(
  corsHeaders: Record<string, string>,
  retryAfterSeconds: number,
  errorMessage?: string,
): Response {
  const retryAfter = Math.max(1, Math.ceil(retryAfterSeconds));
  return new Response(
    JSON.stringify({
      error: errorMessage || `Terlalu banyak permintaan. Coba lagi dalam ${retryAfter} detik.`,
    }),
    {
      status: 429,
      headers: {
        ...corsHeaders,
        "Cache-Control": "no-store",
        "Content-Type": "application/json",
        "Retry-After": String(retryAfter),
      },
    },
  );
}
