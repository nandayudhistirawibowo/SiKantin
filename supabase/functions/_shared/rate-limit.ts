import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retry_after_seconds: number;
}

export interface SecurityAuditEvent {
  action: string;
  table_name: string;
  severity: "info" | "warn" | "high" | "critical";
  user_id?: string;
  actor_role?: string;
  user_agent?: string;
  ip?: string;
  metadata?: Record<string, unknown>;
}

export interface RateLimitAuditContext {
  user_id?: string;
  actor_role?: string;
  user_agent?: string;
  ip?: string;
  metadata?: Record<string, unknown>;
}

export function getAuditRequestContext(
  request: Request,
  actorRole = "anon",
): RateLimitAuditContext {
  return {
    actor_role: actorRole,
    ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
    user_agent: request.headers.get("user-agent") || undefined,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validIpAddress(value: string): boolean {
  if (value.includes(":")) {
    if (!/^[0-9a-fA-F:.]+$/.test(value)) return false;
    try {
      return new URL(`http://[${value}]/`).hostname.startsWith("[");
    } catch {
      return false;
    }
  }

  const octets = value.split(".");
  return octets.length === 4 && octets.every((octet) => {
    if (!/^\d{1,3}$/.test(octet)) return false;
    const number = Number(octet);
    return number >= 0 && number <= 255;
  });
}

function safeAuditBucketKey(bucketKey: string): string {
  const notifyPrefix = "notify-buyer-cancelled:";
  if (bucketKey.startsWith(notifyPrefix)) {
    return `${notifyPrefix}${bucketKey.slice(notifyPrefix.length, notifyPrefix.length + 12)}`;
  }

  const nimPrefix = "validate-nim-password:nim:";
  if (bucketKey.startsWith(nimPrefix) && /^\d{6,20}$/.test(bucketKey.slice(nimPrefix.length))) {
    return `${nimPrefix}[redacted]`;
  }

  return bucketKey;
}

export async function writeSecurityAuditEvent(
  supabaseAdmin: SupabaseClient,
  event: SecurityAuditEvent,
): Promise<void> {
  try {
    const candidateIp = event.ip?.trim();
    const { error } = await supabaseAdmin.from("security_audit_logs").insert({
      user_id: event.user_id || null,
      action: event.action,
      table_name: event.table_name,
      ip_address: candidateIp && validIpAddress(candidateIp) ? candidateIp : null,
      severity: event.severity,
      metadata: event.metadata || {},
      actor_role: event.actor_role || null,
      user_agent: event.user_agent?.slice(0, 512) || null,
    });
    if (error) throw new Error(error.message);
  } catch (error) {
    console.error("Security audit event could not be written:", event.action, error);
  }
}

export async function auditRateLimitDenied(
  serviceClient: SupabaseClient,
  action: string,
  bucketKey: string,
  limit: number,
  windowSeconds: number,
  retryAfterSeconds: number,
  context: RateLimitAuditContext = {},
): Promise<void> {
  await writeSecurityAuditEvent(serviceClient, {
    action,
    table_name: "rate_limit_buckets",
    severity: "warn",
    user_id: context.user_id,
    actor_role: context.actor_role,
    user_agent: context.user_agent,
    ip: context.ip,
    metadata: {
      ...context.metadata,
      bucket_key: safeAuditBucketKey(bucketKey),
      limit,
      window_seconds: windowSeconds,
      retry_after_seconds: retryAfterSeconds,
    },
  });
}

export async function hashAuditValue(value: string, secret: string): Promise<string> {
  return createHmacHash(value, secret);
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
