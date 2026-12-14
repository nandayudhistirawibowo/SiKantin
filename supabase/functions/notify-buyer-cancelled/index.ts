import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { notifyByWhatsApp } from "../_shared/notify-whatsapp.ts";
import {
  auditRateLimitDenied,
  consumeRateLimit,
  getAuditRequestContext,
  rateLimitResponse,
  type RateLimitDecision,
} from "../_shared/rate-limit.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanMessageText(value: string, maxLength: number): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method tidak diizinkan." }, 405);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Body harus berupa JSON yang valid." }, 400);
  }
  if (
    !isRecord(payload)
    || typeof payload.token_pesanan !== "string"
    || typeof payload.alasan_pembatalan !== "string"
  ) {
    return jsonResponse({ error: "Data pembatalan tidak valid." }, 400);
  }

  const token = payload.token_pesanan.trim().toUpperCase();
  const reason = payload.alasan_pembatalan.trim();
  if (!/^SK-[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/.test(token)) {
    return jsonResponse({ error: "Token pesanan tidak valid." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Konfigurasi Supabase notifikasi pembatalan pembeli belum lengkap.");
    return jsonResponse({ error: "Notifikasi belum dapat diproses." }, 500);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  let rateLimit: RateLimitDecision;
  try {
    rateLimit = await consumeRateLimit(
      serviceClient,
      `notify-buyer-cancelled:${token}`,
      5,
      60,
    );
  } catch (error) {
    console.error("Rate limit notifikasi pembatalan gagal diperiksa:", error);
    return jsonResponse({ error: "Rate limit notifikasi tidak dapat diperiksa." }, 500);
  }
  if (!rateLimit.allowed) {
    await auditRateLimitDenied(
      serviceClient,
      "RATE_LIMIT_DENIED_NOTIFY_CANCELLED",
      `notify-buyer-cancelled:${token.slice(0, 12)}`,
      5,
      60,
      rateLimit.retry_after_seconds,
      {
        ...getAuditRequestContext(request),
        metadata: { token_prefix: token.slice(0, 12) },
      },
    );
    return rateLimitResponse(corsHeaders, rateLimit.retry_after_seconds);
  }

  if (!reason || reason.length > 500) {
    return jsonResponse({ error: "Alasan pembatalan tidak valid." }, 400);
  }

  const { data: order, error: orderError } = await serviceClient
    .from("orders")
    .select("phone, nomor_pesanan, status, alasan_pembatalan, tenant_id")
    .eq("token_pesanan", token)
    .maybeSingle();
  if (orderError) {
    console.error("Gagal memuat order untuk notifikasi pembatalan pembeli.");
    return jsonResponse({ error: "Notifikasi belum dapat diproses." }, 500);
  }
  if (!order || order.status !== "Dibatalkan") {
    return jsonResponse({ error: "Pesanan tidak ditemukan atau belum dibatalkan." }, 404);
  }

  const savedReason = typeof order.alasan_pembatalan === "string"
    ? order.alasan_pembatalan.trim()
    : "";
  if (!savedReason || savedReason !== reason) {
    return jsonResponse({ error: "Data pembatalan tidak cocok." }, 403);
  }

  const phone = typeof order.phone === "string" ? order.phone.replace(/\D/g, "") : "";
  if (!/^628\d{8,13}$/.test(phone)) {
    console.error("Nomor WhatsApp order pembatalan tidak valid.");
    return jsonResponse({ error: "Notifikasi belum dapat diproses." }, 422);
  }

  const { data: tenant, error: tenantError } = await serviceClient
    .from("tenants")
    .select("nama_tenant")
    .eq("id", order.tenant_id)
    .maybeSingle();
  if (tenantError || !tenant || typeof tenant.nama_tenant !== "string") {
    console.error("Nama tenant untuk notifikasi pembatalan tidak dapat dimuat.");
    return jsonResponse({ error: "Notifikasi belum dapat diproses." }, 500);
  }

  const tenantName = cleanMessageText(tenant.nama_tenant, 120);
  const orderNumber = typeof order.nomor_pesanan === "string"
    ? cleanMessageText(order.nomor_pesanan, 100)
    : "";
  if (!tenantName || !orderNumber) {
    console.error("Data tenant atau nomor pesanan untuk notifikasi pembatalan tidak valid.");
    return jsonResponse({ error: "Notifikasi belum dapat diproses." }, 500);
  }
  const message = [
    "Pesanan Dibatalkan oleh Kantin",
    `Pesanan ${orderNumber} Anda di ${tenantName} telah dibatalkan.`,
    `Alasan: ${cleanMessageText(savedReason, 500)}`,
  ].join("\n");

  try {
    const whatsapp = await notifyByWhatsApp({ phone, message });
    return jsonResponse({ success: true, whatsapp });
  } catch (error) {
    console.error("Notifikasi WhatsApp pembatalan pembeli gagal dikirim:", error);
    return jsonResponse({ success: true, whatsapp: "failed" });
  }
});
