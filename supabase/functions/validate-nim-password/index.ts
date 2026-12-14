import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  auditRateLimitDenied,
  consumeRateLimit,
  createClientFingerprint,
  getAuditRequestContext,
  hashAuditValue,
  rateLimitResponse,
  type RateLimitDecision,
  writeSecurityAuditEvent,
} from "../_shared/rate-limit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Cache-Control": "no-store", "Content-Type": "application/json" },
  });
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ valid: false, error: "Method tidak diizinkan." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ valid: false, error: "Konfigurasi verifikasi belum lengkap." }, 500);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let fingerprint: string;
  try {
    fingerprint = await createClientFingerprint(request, serviceRoleKey);
  } catch (error) {
    console.error("Fingerprint verifikasi password gagal dibuat:", error);
    return jsonResponse({ valid: false, error: "Rate limit verifikasi tidak dapat diperiksa." }, 500);
  }

  let rateLimit: RateLimitDecision;
  try {
    rateLimit = await consumeRateLimit(
      serviceClient,
      `validate-nim-password:fp:${fingerprint}`,
      10,
      60,
    );
  } catch (error) {
    console.error("Rate limit fingerprint verifikasi gagal diperiksa:", error);
    return jsonResponse({ valid: false, error: "Rate limit verifikasi tidak dapat diperiksa." }, 500);
  }
  if (!rateLimit.allowed) {
    await auditRateLimitDenied(
      serviceClient,
      "RATE_LIMIT_DENIED_VALIDATE_NIM_PASSWORD",
      `validate-nim-password:fp:${fingerprint}`,
      10,
      60,
      rateLimit.retry_after_seconds,
      getAuditRequestContext(request),
    );
    return rateLimitResponse(corsHeaders, rateLimit.retry_after_seconds);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ valid: false, error: "Body harus berupa JSON yang valid." }, 400);
  }
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return jsonResponse({ valid: false, error: "Body permintaan tidak valid." }, 400);
  }

  const { nim: rawNim, password } = payload as Record<string, unknown>;
  const nim = typeof rawNim === "string" ? rawNim.trim() : "";
  if (!/^\d{6,20}$/.test(nim)) {
    return jsonResponse({ valid: false, error: "Format NIM tidak valid." }, 400);
  }

  try {
    rateLimit = await consumeRateLimit(
      serviceClient,
      `validate-nim-password:nim:${nim}`,
      5,
      60,
    );
  } catch (error) {
    console.error("Rate limit NIM verifikasi gagal diperiksa:", error);
    return jsonResponse({ valid: false, error: "Rate limit verifikasi tidak dapat diperiksa." }, 500);
  }
  if (!rateLimit.allowed) {
    const nimHash = await hashAuditValue(nim, serviceRoleKey);
    await auditRateLimitDenied(
      serviceClient,
      "RATE_LIMIT_DENIED_VALIDATE_NIM_PASSWORD",
      `validate-nim-password:nim:${nimHash}`,
      5,
      60,
      rateLimit.retry_after_seconds,
      getAuditRequestContext(request),
    );
    return rateLimitResponse(corsHeaders, rateLimit.retry_after_seconds);
  }

  if (typeof password !== "string" || password.length < 1 || password.length > 256) {
    return jsonResponse({ valid: false, error: "Password tidak valid." }, 400);
  }

  const { data: profile, error: profileError } = await serviceClient
    .from("profiles")
    .select("id, nim, nama, no_telepon, peran")
    .eq("nim", nim)
    .eq("peran", "mahasiswa")
    .maybeSingle();

  if (profileError) {
    return jsonResponse({ valid: false, error: "Profil mahasiswa gagal diverifikasi." }, 500);
  }
  if (!profile || profile.nim !== nim || profile.peran !== "mahasiswa") {
    return jsonResponse({ valid: false, error: "NIM tidak terdaftar sebagai mahasiswa." });
  }

  const expectedEmail = `${nim}@uym.ac.id`;
  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: authData, error: authError } = await authClient.auth.signInWithPassword({
    email: expectedEmail,
    password,
  });

  if (authError || !authData.user) {
    if (authError?.status === 429) {
      return jsonResponse({ valid: false, error: "Terlalu banyak percobaan. Coba lagi beberapa saat." }, 429);
    }
    await writeSecurityAuditEvent(serviceClient, {
      action: "NIM_PASSWORD_FAILED",
      table_name: "profiles",
      severity: "warn",
      user_id: profile.id,
      ...getAuditRequestContext(request),
      metadata: { nim_hash: await hashAuditValue(nim, serviceRoleKey) },
    });
    return jsonResponse({ valid: false, error: "Password akun mahasiswa tidak valid." });
  }

  if (
    authData.user.id !== profile.id
    || authData.user.email?.toLowerCase() !== expectedEmail.toLowerCase()
  ) {
    return jsonResponse({ valid: false, error: "Akun Auth tidak sesuai dengan profil mahasiswa." });
  }

  const nama = typeof profile.nama === "string" ? profile.nama.trim() : "";
  const noTelepon = typeof profile.no_telepon === "string"
    ? profile.no_telepon.replace(/[\s()+-]/g, "")
    : "";
  if (!nama || nama.length > 120 || !/^628\d{8,13}$/.test(noTelepon)) {
    return jsonResponse({
      valid: false,
      error: "Profil belum memiliki nama dan nomor HP valid. Perbarui data melalui dashboard mahasiswa.",
    });
  }

  return jsonResponse({ valid: true, nama, no_telepon: noTelepon });
});
