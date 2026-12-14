import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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
  if (typeof password !== "string" || password.length < 1 || password.length > 256) {
    return jsonResponse({ valid: false, error: "Password tidak valid." }, 400);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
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
