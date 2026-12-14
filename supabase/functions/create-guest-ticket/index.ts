import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const TICKET_LIFETIME_MS = 5 * 60 * 60 * 1000;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Cache-Control": "no-store", "Content-Type": "application/json" },
  });
}

function getClientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip")?.trim()
    || request.headers.get("x-real-ip")?.trim()
    || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || "unknown";
}

async function createFingerprint(request: Request, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const userAgent = (request.headers.get("user-agent") || "unknown").slice(0, 512);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${getClientIp(request)}\n${userAgent}`),
  );
  return [...new Uint8Array(signature)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method tidak diizinkan." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Konfigurasi pembuatan tiket belum lengkap." }, 500);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Body harus berupa JSON yang valid." }, 400);
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return jsonResponse({ error: "Body permintaan tidak valid." }, 400);
  }

  const { nama: rawName, phone: rawPhone } = payload as Record<string, unknown>;
  const nama = typeof rawName === "string" ? rawName.trim() : "";
  const phone = typeof rawPhone === "string" ? rawPhone.trim() : "";
  if (!nama || nama.length > 120 || !/^628\d{8,13}$/.test(phone)) {
    return jsonResponse({ error: "Periksa nama dan format nomor HP/WhatsApp Anda." }, 400);
  }

  let fingerprint: string;
  try {
    fingerprint = await createFingerprint(request, serviceRoleKey);
  } catch {
    return jsonResponse({ error: "Fingerprint perangkat gagal dibuat." }, 500);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: cooldown, error: cooldownError } = await serviceClient.rpc(
    "claim_guest_ticket_cooldown",
    { p_fingerprint: fingerprint },
  );
  if (cooldownError) {
    return jsonResponse({ error: "Cooldown pembuatan tiket gagal diperiksa." }, 500);
  }
  if (cooldown?.allowed !== true) {
    const retryAfterSeconds = Number(cooldown?.retry_after_seconds);
    if (!Number.isSafeInteger(retryAfterSeconds) || retryAfterSeconds < 1) {
      return jsonResponse({ error: "Cooldown pembuatan tiket tidak valid." }, 500);
    }
    const retryMinutes = Math.ceil(retryAfterSeconds / 60);
    return jsonResponse({
      error: `Tunggu ${retryMinutes} menit sebelum membuat tiket baru.`,
      retry_after_seconds: retryAfterSeconds,
    }, 429);
  }

  const createdAt = Date.now();
  return jsonResponse({
    success: true,
    ticket_id: `tamu-${crypto.randomUUID()}`,
    nama,
    phone,
    created_at: createdAt,
    expires_at: createdAt + TICKET_LIFETIME_MS,
  });
});
