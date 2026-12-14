import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  auditRateLimitDenied,
  consumeRateLimit,
  createClientFingerprint,
  createIpHash,
  getAuditRequestContext,
  rateLimitResponse,
  type RateLimitDecision,
} from "../_shared/rate-limit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const complaintCategories = new Set(["Website", "Antrean", "Lainnya"]);

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rateLimitedResponse(retryAfterSeconds: number): Response {
  const retryAfter = Math.max(1, Math.ceil(retryAfterSeconds));
  const retryAfterMinutes = Math.max(1, Math.ceil(retryAfter / 60));
  return rateLimitResponse(
    corsHeaders,
    retryAfter,
    `Terlalu banyak laporan. Coba lagi dalam ${retryAfterMinutes} menit.`,
  );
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
    return jsonResponse({ error: "Konfigurasi pengiriman laporan belum lengkap." }, 500);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let fingerprint: string;
  let ipHash: string;
  try {
    [fingerprint, ipHash] = await Promise.all([
      createClientFingerprint(request, serviceRoleKey),
      createIpHash(request, serviceRoleKey),
    ]);
  } catch (error) {
    console.error("Fingerprint laporan Guest gagal dibuat:", error);
    return jsonResponse({ error: "Rate limit laporan tidak dapat diperiksa." }, 500);
  }

  let fingerprintLimit: RateLimitDecision;
  let ipLimit: RateLimitDecision;
  try {
    [fingerprintLimit, ipLimit] = await Promise.all([
      consumeRateLimit(
        serviceClient,
        `create-guest-complaint:fp:${fingerprint}`,
        3,
        600,
      ),
      consumeRateLimit(
        serviceClient,
        `create-guest-complaint:ip:${ipHash}`,
        10,
        3600,
      ),
    ]);
  } catch (error) {
    console.error("Rate limit laporan Guest gagal diperiksa:", error);
    return jsonResponse({ error: "Rate limit laporan tidak dapat diperiksa." }, 500);
  }

  const deniedLimits = [
    {
      decision: fingerprintLimit,
      bucketKey: `create-guest-complaint:fp:${fingerprint}`,
      limit: 3,
      windowSeconds: 600,
    },
    {
      decision: ipLimit,
      bucketKey: `create-guest-complaint:ip:${ipHash}`,
      limit: 10,
      windowSeconds: 3600,
    },
  ].filter(({ decision }) => !decision.allowed);
  if (deniedLimits.length) {
    const retryAfterSeconds = Math.max(
      ...deniedLimits.map(({ decision }) => decision.retry_after_seconds),
    );
    await Promise.all(deniedLimits.map(({ decision, bucketKey, limit, windowSeconds }) =>
      auditRateLimitDenied(
        serviceClient,
        "RATE_LIMIT_DENIED_GUEST_COMPLAINT",
        bucketKey,
        limit,
        windowSeconds,
        decision.retry_after_seconds,
        getAuditRequestContext(request),
      )
    ));
    return rateLimitedResponse(retryAfterSeconds);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Body harus berupa JSON yang valid." }, 400);
  }
  if (!isRecord(payload)) {
    return jsonResponse({ error: "Body laporan tidak valid." }, 400);
  }

  const nama = typeof payload.nama === "string" ? payload.nama.trim() : "";
  const kategori = typeof payload.kategori === "string" ? payload.kategori : "";
  const subjek = typeof payload.subjek === "string" ? payload.subjek.trim() : "";
  const pesan = typeof payload.pesan === "string" ? payload.pesan.trim() : "";

  if (!nama || nama.length > 120) {
    return jsonResponse({ error: "Nama wajib diisi dan maksimal 120 karakter." }, 400);
  }
  if (!complaintCategories.has(kategori)) {
    return jsonResponse({ error: "Kategori laporan tidak valid." }, 400);
  }
  if (!subjek || subjek.length > 200) {
    return jsonResponse({ error: "Subjek wajib diisi dan maksimal 200 karakter." }, 400);
  }
  if (!pesan || pesan.length > 5000) {
    return jsonResponse({ error: "Pesan wajib diisi dan maksimal 5000 karakter." }, 400);
  }

  const { data: complaint, error } = await serviceClient
    .from("complaints")
    .insert({
      nama_guest: nama,
      kategori,
      subjek,
      pesan,
      status: "Baru",
      user_id: null,
    })
    .select("id")
    .single();
  if (error || !complaint) {
    console.error("Laporan Guest gagal disimpan:", error);
    return jsonResponse({ error: "Laporan gagal disimpan. Coba lagi nanti." }, 500);
  }

  return jsonResponse({ ok: true, complaint_id: complaint.id }, 201);
});
