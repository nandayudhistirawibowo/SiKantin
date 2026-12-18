import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-retry-count, traceparent, tracestate, baggage",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
};

type GuestItem = { menu_item_id: string; qty: number; addon_ids: string[] };
type MenuAddon = { id: string; name: string; price: number };
type OrderItem = { nama_menu: string; jumlah: number; subtotal: number };
type WhatsAppNotification =
  | { phone: string; message: string }
  | {
    phone: string;
    notificationType: "tenant_order";
    tenantName: string;
    queueNumber: string;
    buyerName: string;
    orderType: "ambil" | "antar";
    deliveryAddress: string | null;
    desiredTime: string;
    paymentMethod: "qris" | "tunai";
    total: number;
    items: OrderItem[];
  }
  | {
    phone: string;
    tenantName: string;
    queueNumber: string;
    orderToken: string;
    orderNumber: string;
    total: number;
    items: OrderItem[];
  };
const MAX_TRANSFER_PROOF_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_OVERHEAD_BYTES = 128 * 1024;

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type TenantOperatingStatus = {
  jam_buka: string | null;
  jam_tutup: string | null;
  override_until: string | null;
  status_buka: boolean;
};

function parseTimeMinutes(value: string | null): number | null {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function isTenantOpenAt(tenant: TenantOperatingStatus, now = new Date()): boolean {
  const open = parseTimeMinutes(tenant.jam_buka);
  const close = parseTimeMinutes(tenant.jam_tutup);
  if (open === null || close === null) return tenant.status_buka === true;

  const overrideUntil = Date.parse(tenant.override_until || "");
  if (Number.isFinite(overrideUntil) && overrideUntil > now.getTime()) {
    return tenant.status_buka === true;
  }

  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  const hour = part("hour");
  const minute = part("minute");
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || open === close) {
    return tenant.status_buka === true;
  }

  const current = hour * 60 + minute;
  return open < close
    ? current >= open && current < close
    : current >= open || current < close;
}

function getConfiguredAddons(value: unknown): MenuAddon[] | null {
  if (!Array.isArray(value) || value.length > 20) return null;
  const addons: MenuAddon[] = [];
  const ids = new Set<string>();
  for (const rawAddon of value) {
    if (
      !isRecord(rawAddon)
      || typeof rawAddon.id !== "string"
      || !rawAddon.id.trim()
      || typeof rawAddon.name !== "string"
      || !rawAddon.name.trim()
      || typeof rawAddon.price !== "number"
      || !Number.isSafeInteger(rawAddon.price)
      || Number(rawAddon.price) < 0
      || ids.has(rawAddon.id.trim())
    ) {
      return null;
    }
    ids.add(rawAddon.id.trim());
    addons.push({
      id: rawAddon.id.trim(),
      name: rawAddon.name.trim(),
      price: Number(rawAddon.price),
    });
  }
  return addons;
}

function normalizeWhatsAppPhone(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  const normalized = digits.startsWith("0")
    ? `62${digits.slice(1)}`
    : digits.startsWith("8")
      ? `62${digits}`
      : digits;
  return /^628\d{8,13}$/.test(normalized) ? normalized : null;
}

function resolveDesiredTime(value: unknown): string | null {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return null;
  }

  const [hour, minute] = value.split(":").map(Number);
  const nowParts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: string) => Number(nowParts.find((item) => item.type === type)?.value);
  const year = part("year");
  const month = part("month");
  const day = part("day");
  const currentMinute = part("hour") * 60 + part("minute");
  if (![year, month, day, currentMinute].every(Number.isFinite)) {
    return null;
  }

  const desiredDate = new Date(Date.UTC(year, month - 1, day));
  if (hour * 60 + minute <= currentMinute) {
    desiredDate.setUTCDate(desiredDate.getUTCDate() + 1);
  }
  return new Date(Date.UTC(
    desiredDate.getUTCFullYear(),
    desiredDate.getUTCMonth(),
    desiredDate.getUTCDate(),
    hour - 7,
    minute,
  )).toISOString();
}

async function notifyByWhatsApp(
  notification: WhatsAppNotification,
): Promise<"sent" | "not_configured" | "failed"> {
  const gatewayUrl = Deno.env.get("WA_GATEWAY_URL");
  const apiKey = Deno.env.get("WA_API_KEY");
  if (!gatewayUrl || !apiKey) {
    console.error("WhatsApp tidak dikonfigurasi: WA_GATEWAY_URL atau WA_API_KEY belum tersedia.");
    return "not_configured";
  }

  let message: string;
  if ("message" in notification) {
    message = notification.message;
  } else {
    const configuredAppUrl = Deno.env.get("APP_URL");
    if (!configuredAppUrl) {
      console.error("APP_URL belum dikonfigurasi; tautan notifikasi WhatsApp tidak dapat dibuat.");
      return "failed";
    }

    let appUrl: URL;
    try {
      appUrl = new URL(configuredAppUrl);
    } catch {
      console.error("APP_URL bukan URL yang valid.");
      return "failed";
    }
    if (appUrl.protocol !== "https:" && appUrl.hostname !== "localhost" && appUrl.hostname !== "127.0.0.1") {
      console.error("APP_URL harus HTTPS, kecuali aplikasi localhost.");
      return "failed";
    }

    if ("notificationType" in notification) {
      const deliveryLines = notification.orderType === "antar"
        ? [`Alamat Pengantaran: ${notification.deliveryAddress}`]
        : [];
      message = [
        `Halo Pemilik ${notification.tenantName},`,
        "Ada pesanan baru masuk dengan detail berikut:",
        "",
        `No. Antrean: ${notification.queueNumber}`,
        `Nama Pemesan: ${notification.buyerName}`,
        `Tipe Pesanan: ${notification.orderType === "antar" ? "Di Antar" : "Ambil di Tempat"}`,
        `Waktu Diinginkan: ${notification.desiredTime}`,
        ...deliveryLines,
        `Metode Bayar: ${notification.paymentMethod === "qris" ? "QRIS" : "Tunai"}`,
        "",
        "Rincian Menu:",
        ...notification.items.map((item) =>
          `- ${item.nama_menu} x ${item.jumlah} = Rp ${Math.round(item.subtotal).toLocaleString("id-ID")}`
        ),
        "",
        `Total: Rp ${Math.round(notification.total).toLocaleString("id-ID")}`,
        `Link Dashboard: ${appUrl.origin}/tenant-dashboard`,
      ].join("\n");
    } else {
      message = [
        `Halo! Pesanan Anda di ${notification.tenantName} berhasil.`,
        `Nomor Antrean: ${notification.queueNumber}`,
        "---------------------",
        "Rincian Pesanan:",
        ...notification.items.map((item) =>
          `- ${item.jumlah}x ${item.nama_menu} = Rp ${Math.round(item.subtotal).toLocaleString("id-ID")}`
        ),
        "---------------------",
        `Total: Rp ${Math.round(notification.total).toLocaleString("id-ID")}`,
        `Silakan cek status pesanan Anda di: ${appUrl.origin}/cek-pesanan?token=${encodeURIComponent(notification.orderToken)}`,
        `Nomor pesanan: ${notification.orderNumber}`,
      ].join("\n");
    }
  }

  let endpoint: URL;
  try {
    endpoint = new URL("/send", gatewayUrl);
  } catch {
    console.error("WA_GATEWAY_URL bukan URL yang valid.");
    return "failed";
  }
  if (endpoint.protocol !== "https:" && endpoint.hostname !== "localhost" && endpoint.hostname !== "127.0.0.1") {
    console.error("WA_GATEWAY_URL harus HTTPS, kecuali gateway localhost.");
    return "failed";
  }

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "1",
      },
      body: JSON.stringify({ nomor_wa: notification.phone, pesan: message }),
      signal: AbortSignal.timeout(6000),
    });
    const responseBody = await response.json().catch(() => null);
    if (!response.ok || responseBody?.success !== true) {
      console.error(
        `Gateway WhatsApp gagal mengirim pesan (HTTP ${response.status}):`,
        responseBody?.message || "Respons bukan JSON sukses; periksa URL tunnel ngrok dan status gateway."
      );
      return "failed";
    }
    return "sent";
  } catch (error) {
    console.error("Notifikasi WhatsApp gagal dikirim:", error);
    return "failed";
  }
}

Deno.serve(async (request: Request): Promise<Response> => {
  try {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method tidak diizinkan." }, 405);
  }
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_TRANSFER_PROOF_BYTES + MAX_MULTIPART_OVERHEAD_BYTES) {
    return jsonResponse({ error: "Ukuran permintaan terlalu besar. Bukti transfer maksimal 5 MB." }, 413);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Konfigurasi Supabase Edge Function belum lengkap." }, 500);
  }

  let payload: Record<string, unknown>;
  let proofFile: File | null = null;
  let proofBytes: Uint8Array | null = null;
  try {
    const formData = await request.formData();
    const rawItems = formData.get("items");
    const rawPaymentMethod = formData.get("metode_pembayaran");
    const rawOrderType = formData.get("tipe_pesanan");
    const rawDeliveryAddress = formData.get("alamat_antar");
    const rawDesiredTime = formData.get("waktu_diinginkan");
    const rawProof = formData.get("proof");
    if (typeof rawItems !== "string") {
      return jsonResponse({ error: "Data item pesanan wajib dikirim." }, 400);
    }
    if (rawPaymentMethod !== "qris" && rawPaymentMethod !== "tunai") {
      return jsonResponse({ error: "Metode pembayaran tidak valid." }, 400);
    }
    if (rawPaymentMethod === "qris" && !(rawProof instanceof File)) {
      return jsonResponse({ error: "File bukti transfer wajib dikirim untuk pembayaran QRIS." }, 400);
    }
    const parsedItems: unknown = JSON.parse(rawItems);
    payload = {
      tenant_slug: formData.get("tenant_slug"),
      nim: formData.get("nim"),
      phone: formData.get("phone"),
      metode_pembayaran: rawPaymentMethod,
      tipe_pesanan: rawOrderType,
      alamat_antar: rawDeliveryAddress,
      waktu_diinginkan: rawDesiredTime,
      is_tamu: formData.get("is_tamu") === "true",
      guest_ticket_id: formData.get("guest_ticket_id"),
      nama_mahasiswa: formData.get("nama_mahasiswa"),
      items: parsedItems,
    };
    proofFile = rawProof instanceof File ? rawProof : null;
  } catch {
    return jsonResponse({ error: "Form pesanan atau JSON item tidak valid." }, 400);
  }

  const slug = typeof payload.tenant_slug === "string" ? payload.tenant_slug.trim() : "";
  const paymentMethod = payload.metode_pembayaran;
  const orderType = payload.tipe_pesanan;
  const deliveryAddress = typeof payload.alamat_antar === "string" ? payload.alamat_antar.trim() : "";
  const desiredTime = resolveDesiredTime(payload.waktu_diinginkan);
  const nim = typeof payload.nim === "string" ? payload.nim.trim() : "";
  const phone = typeof payload.phone === "string" ? payload.phone.replace(/[\s()+-]/g, "") : "";
  const guestTicketId = typeof payload.guest_ticket_id === "string" ? payload.guest_ticket_id.trim() : "";
  const guestName = typeof payload.nama_mahasiswa === "string" ? payload.nama_mahasiswa.trim() : "";
  const validGuestTicketId = /^tamu-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(guestTicketId);
  const isGuest = payload.is_tamu === true || validGuestTicketId;
  if (paymentMethod !== "qris" && paymentMethod !== "tunai") {
    return jsonResponse({ error: "Metode pembayaran tidak valid." }, 400);
  }
  if (orderType !== "ambil" && orderType !== "antar") {
    return jsonResponse({ error: "Tipe pesanan tidak valid." }, 400);
  }
  if (!desiredTime) {
    return jsonResponse({ error: "Perkiraan waktu pengambilan atau pengantaran tidak valid." }, 400);
  }
  if (orderType === "antar" && (!deliveryAddress || deliveryAddress.length > 1000)) {
    return jsonResponse({ error: "Alamat pengantaran wajib diisi dan maksimal 1000 karakter." }, 400);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    return jsonResponse({ error: "Tenant tidak valid." }, 400);
  }
  if (!isGuest && !nim) {
    return jsonResponse({ error: "Sesi login tidak valid. Silakan login kembali." }, 401);
  }
  if (!isGuest && !/^\d{6,20}$/.test(nim)) {
    return jsonResponse({ error: "NIM tidak valid." }, 400);
  }
  if (
    isGuest
    && (
      !validGuestTicketId
      || !guestName
      || guestName.length > 120
    )
  ) {
    return jsonResponse({ error: "Tiket tamu atau nama lengkap tidak valid." }, 400);
  }
  if (!/^628\d{8,13}$/.test(phone)) {
    return jsonResponse({ error: "Nomor HP harus memakai format 628 yang valid." }, 400);
  }
  let proofType: string | null = null;
  let proofExtension: string | null = null;
  if (paymentMethod === "qris") {
    if (!proofFile) {
      return jsonResponse({ error: "File bukti transfer wajib dikirim untuk pembayaran QRIS." }, 400);
    }
    if (proofFile.size < 1 || proofFile.size > MAX_TRANSFER_PROOF_BYTES) {
      return jsonResponse({ error: "Ukuran bukti transfer harus antara 1 byte dan 5 MB." }, 400);
    }
    const proofMime = proofFile.type.toLowerCase();
    if (proofMime && !["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(proofMime)) {
      return jsonResponse({ error: "Bukti transfer hanya boleh berupa file JPG, PNG, atau WEBP." }, 400);
    }
    proofBytes = new Uint8Array(await proofFile.arrayBuffer());
    const isPng = proofBytes.length >= 8
      && proofBytes[0] === 0x89
      && proofBytes[1] === 0x50
      && proofBytes[2] === 0x4e
      && proofBytes[3] === 0x47
      && proofBytes[4] === 0x0d
      && proofBytes[5] === 0x0a
      && proofBytes[6] === 0x1a
      && proofBytes[7] === 0x0a;
    const isJpeg = proofBytes.length >= 3
      && proofBytes[0] === 0xff
      && proofBytes[1] === 0xd8
      && proofBytes[2] === 0xff;
    const isWebp = proofBytes.length >= 12
      && proofBytes[0] === 0x52
      && proofBytes[1] === 0x49
      && proofBytes[2] === 0x46
      && proofBytes[3] === 0x46
      && proofBytes[8] === 0x57
      && proofBytes[9] === 0x45
      && proofBytes[10] === 0x42
      && proofBytes[11] === 0x50;
    proofType = isPng ? "image/png" : isJpeg ? "image/jpeg" : isWebp ? "image/webp" : null;
    if (!proofType) {
      return jsonResponse({ error: "Isi file tidak sesuai dengan format JPG, PNG, atau WEBP." }, 400);
    }
    proofExtension = proofType === "image/png" ? "png" : proofType === "image/webp" ? "webp" : "jpg";
  }
  if (!Array.isArray(payload.items) || payload.items.length < 1 || payload.items.length > 20) {
    return jsonResponse({ error: "Pilih 1 sampai 20 item menu." }, 400);
  }

  const orderLines = new Map<string, GuestItem>();
  for (const rawItem of payload.items) {
    if (!isRecord(rawItem) || typeof rawItem.menu_item_id !== "string" || !rawItem.menu_item_id.trim()) {
      return jsonResponse({ error: "Item menu tidak valid." }, 400);
    }
    if (!Number.isInteger(rawItem.qty) || Number(rawItem.qty) < 1 || Number(rawItem.qty) > 50) {
      return jsonResponse({ error: "Jumlah setiap menu harus antara 1 sampai 50." }, 400);
    }
    const id = rawItem.menu_item_id.trim();
    const rawAddonIds = rawItem.addon_ids ?? [];
    if (
      !Array.isArray(rawAddonIds)
      || rawAddonIds.length > 20
      || rawAddonIds.some((addonId) => typeof addonId !== "string" || !addonId.trim())
      || new Set(rawAddonIds).size !== rawAddonIds.length
    ) {
      return jsonResponse({ error: "Pilihan add-on pada item tidak valid." }, 400);
    }
    const addonIds = (rawAddonIds as string[]).slice().sort();
    const lineKey = `${id}\u0000${addonIds.join(",")}`;
    const existing = orderLines.get(lineKey);
    orderLines.set(lineKey, {
      menu_item_id: id,
      qty: (existing?.qty || 0) + Number(rawItem.qty),
      addon_ids: addonIds,
    });
  }
  const menuIds = [...new Set([...orderLines.values()].map((item) => item.menu_item_id))];
  const menuQuantities = new Map<string, number>();
  for (const line of orderLines.values()) {
    menuQuantities.set(line.menu_item_id, (menuQuantities.get(line.menu_item_id) || 0) + line.qty);
  }
  if (
    orderLines.size > 20
    || [...menuQuantities.values()].some((quantity) => quantity > 50)
    || menuIds.length > 20
  ) {
    return jsonResponse({ error: "Jumlah menu melebihi batas pesanan." }, 400);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  let authenticatedStudentId: string | null = null;
  let guestNim: string | null = null;
  if (!isGuest) {
    const bearerToken = /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") || "")?.[1];
    let sessionUserId: string | null = null;
    if (bearerToken && bearerToken !== anonKey) {
      const { data: { user } } = await serviceClient.auth.getUser(bearerToken);
      sessionUserId = user?.id ?? null;
    }

    if (sessionUserId) {
      const { data: authenticatedProfile, error: authenticatedProfileError } = await serviceClient
        .from("profiles")
        .select("id, nim, no_telepon, peran")
        .eq("id", sessionUserId)
        .maybeSingle();
      if (authenticatedProfileError) {
        return jsonResponse({ error: `Gagal memvalidasi profil mahasiswa: ${authenticatedProfileError.message}` }, 500);
      }
      if (authenticatedProfile?.peran === "mahasiswa") {
        if (authenticatedProfile.nim !== nim) {
          return jsonResponse({ error: "NIM tidak sesuai dengan profil akun yang login." }, 400);
        }
        const profilePhone = typeof authenticatedProfile.no_telepon === "string"
          ? authenticatedProfile.no_telepon.replace(/[\s()+-]/g, "")
          : "";
        if (!/^628\d{8,13}$/.test(profilePhone)) {
          return jsonResponse({ error: "Silakan isi No HP di Profil dulu sebelum membuat pesanan." }, 400);
        }
        if (profilePhone !== phone) {
          return jsonResponse({ error: "Nomor HP harus sesuai dengan Profil akun yang login." }, 400);
        }
        authenticatedStudentId = sessionUserId;
      }
    }

    if (!authenticatedStudentId) {
      // Known limitation: Guest NIM flow trusts client-verified password (via validate-nim-password modal).
      // A direct API call with nim but without password verification would bypass the UI gate.
      // Improvement (HMAC proof token) planned for future hardening.
      guestNim = nim;
    }
  }

  const profileLookup = isGuest
    ? Promise.resolve({ data: null, error: null })
    : serviceClient.from("profiles").select("id, nama").eq("nim", nim).eq("peran", "mahasiswa").maybeSingle();
  const [{ data: profile, error: profileError }, { data: tenant, error: tenantError }] = await Promise.all([
    profileLookup,
    serviceClient.from("tenants")
      .select("id, nama_tenant, no_telepon, status_buka, jam_buka, jam_tutup, override_until")
      .eq("slug", slug)
      .maybeSingle(),
  ]);
  if (!isGuest && profileError) return jsonResponse({ error: `Gagal memvalidasi NIM: ${profileError.message}` }, 500);
  if (!isGuest && !profile) return jsonResponse({ error: "NIM tidak terdaftar sebagai mahasiswa." }, 400);
  if (tenantError) return jsonResponse({ error: `Gagal memuat tenant: ${tenantError.message}` }, 500);
  if (!tenant) return jsonResponse({ error: "Tenant tidak ditemukan." }, 404);
  if (!isTenantOpenAt(tenant, new Date())) {
    return jsonResponse({ error: "Tenant sedang tutup dan belum dapat menerima pesanan." }, 409);
  }
  const orderName = isGuest ? guestName : profile?.nama;
  if (typeof orderName !== "string" || !orderName.trim()) {
    return jsonResponse({ error: "Nama pemesan tidak valid." }, 400);
  }

  const { data: menuItems, error: menuError } = await serviceClient
    .from("menu_items")
    .select("id, nama_menu, harga, tenant_id, tersedia, add_ons")
    .eq("tenant_id", tenant.id)
    .in("id", menuIds)
    .eq("tersedia", true);
  if (menuError) return jsonResponse({ error: `Gagal memvalidasi menu: ${menuError.message}` }, 500);
  if (!menuItems || menuItems.length !== menuIds.length) {
    return jsonResponse({ error: "Satu atau lebih menu sudah tidak tersedia. Muat ulang halaman." }, 409);
  }

  const menuItemById = new Map<string, (typeof menuItems)[number]>();
  menuItems.forEach((item) => menuItemById.set(item.id, item));
  const orderItems: Array<{
    menu_item_id: string;
    nama_menu: string;
    harga_satuan: number;
    jumlah: number;
    subtotal: number;
    catatan: null;
    add_ons: MenuAddon[];
  }> = [];
  for (const line of orderLines.values()) {
    const item = menuItemById.get(line.menu_item_id);
    if (!item) return jsonResponse({ error: "Satu atau lebih menu sudah tidak tersedia. Muat ulang halaman." }, 409);
    const configuredAddons = getConfiguredAddons(item.add_ons);
    if (!configuredAddons) {
      console.error(`Konfigurasi add-on tidak valid untuk menu ${item.id}.`);
      return jsonResponse({ error: "Konfigurasi add-on menu tidak valid. Hubungi pengelola kantin." }, 500);
    }
    const addonById = new Map<string, MenuAddon>();
    configuredAddons.forEach((addon) => addonById.set(addon.id, addon));
    const selectedAddons: MenuAddon[] = [];
    for (const addonId of line.addon_ids) {
      const addon = addonById.get(addonId);
      if (!addon) {
        return jsonResponse({ error: `Add-on untuk menu "${item.nama_menu}" sudah tidak tersedia. Muat ulang halaman.` }, 409);
      }
      selectedAddons.push(addon);
    }
    const jumlah = line.qty;
    const harga = Number(item.harga);
    const hargaAddons = selectedAddons.reduce((sum, addon) => sum + addon.price, 0);
    const subtotal = (harga + hargaAddons) * jumlah;
    if (!Number.isSafeInteger(harga) || harga < 0 || !Number.isSafeInteger(subtotal)) {
      return jsonResponse({ error: "Harga menu atau add-on tidak valid." }, 400);
    }
    orderItems.push({
      menu_item_id: item.id,
      nama_menu: item.nama_menu,
      harga_satuan: harga,
      jumlah,
      subtotal,
      catatan: null,
      add_ons: selectedAddons,
    });
  }
  const total = orderItems.reduce((sum, item) => sum + item.subtotal, 0);
  if (!Number.isSafeInteger(total) || total <= 0) {
    return jsonResponse({ error: "Total pesanan tidak valid." }, 400);
  }

  const tokenPesanan = `SK-${crypto.randomUUID().toUpperCase()}`;
  const nomorPesanan = `SK-${Date.now()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  let proofUrl: string | null = null;
  let proofPath: string | null = null;
  if (paymentMethod === "qris") {
    if (!proofFile || !proofBytes || !proofType || !proofExtension) {
      return jsonResponse({ error: "Data bukti transfer tidak valid untuk pembayaran QRIS." }, 400);
    }
    proofPath = `${tenant.id}/${tokenPesanan}.${proofExtension}`;
    const { error: uploadError } = await serviceClient.storage
      .from("bukti-transfer")
      .upload(proofPath, proofBytes, {
        contentType: proofType,
        cacheControl: "3600",
        upsert: false,
      });
    if (uploadError) {
      return jsonResponse({ error: `Gagal mengunggah bukti transfer: ${uploadError.message}` }, 500);
    }
    const { data: proofUrlData } = serviceClient.storage.from("bukti-transfer").getPublicUrl(proofPath);
    proofUrl = proofUrlData.publicUrl;
  }
  const cleanupUploadedProof = async () => {
    if (!proofPath) return null;
    const { error: cleanupError } = await serviceClient.storage.from("bukti-transfer").remove([proofPath]);
    return cleanupError;
  };

  const { data: queueData, error: queueError } = await serviceClient.rpc("next_tenant_queue_number", {
    p_tenant_id: tenant.id,
  });
  if (queueError) {
    const cleanupError = await cleanupUploadedProof();
    return jsonResponse({
      error: `Gagal membuat nomor antrean: ${queueError.message}`,
      ...(cleanupError ? { proof_cleanup_error: cleanupError.message } : {}),
    }, 500);
  }
  if (
    !isRecord(queueData)
    || typeof queueData.nomor_antrean !== "string"
    || !/^A-\d{2,}$/.test(queueData.nomor_antrean)
    || typeof queueData.tanggal_antrean !== "string"
    || !/^\d{4}-\d{2}-\d{2}$/.test(queueData.tanggal_antrean)
  ) {
    const cleanupError = await cleanupUploadedProof();
    return jsonResponse({
      error: "Database tidak mengembalikan nomor antrean yang valid.",
      ...(cleanupError ? { proof_cleanup_error: cleanupError.message } : {}),
    }, 500);
  }
  const nomorAntrean = queueData.nomor_antrean;
  const tanggalAntrean = queueData.tanggal_antrean;
  const initialOrderStatus = paymentMethod === "tunai" ? "Menunggu" : "Menunggu Verifikasi";

  const { data: order, error: orderError } = await serviceClient
    .from("orders")
    .insert({
      tenant_id: tenant.id,
      mahasiswa_id: authenticatedStudentId,
      nim_guest: guestNim,
      tipe_pesanan: orderType,
      alamat_antar: orderType === "antar" ? deliveryAddress : null,
      waktu_diinginkan: desiredTime,
      phone,
      nama_mahasiswa: orderName,
      nomor_pesanan: nomorPesanan,
      nomor_antrean: nomorAntrean,
      tanggal_antrean: tanggalAntrean,
      token_pesanan: tokenPesanan,
      status: initialOrderStatus,
      total,
      metode_pembayaran: paymentMethod,
      bukti_transfer: proofUrl,
      tenant_whatsapp: "pending",
    })
    .select("id, created_at, token_pesanan, nomor_pesanan, nomor_antrean, total")
    .single();
  if (orderError || !order) {
    const cleanupError = await cleanupUploadedProof();
    return jsonResponse({
      error: `Gagal membuat pesanan: ${orderError?.message || "Data pesanan tidak dikembalikan."}`,
      ...(cleanupError ? { proof_cleanup_error: cleanupError.message } : {}),
    }, 500);
  }

  const { error: itemsError } = await serviceClient
    .from("order_items")
    .insert(orderItems.map((item) => ({ ...item, order_id: order.id })));
  if (itemsError) {
    const { error: rollbackError } = await serviceClient.from("orders").delete().eq("id", order.id);
    const cleanupError = await cleanupUploadedProof();
    return jsonResponse({
      error: `Rincian pesanan gagal disimpan: ${itemsError.message}`,
      ...(rollbackError ? { rollback_error: rollbackError.message } : {}),
      ...(cleanupError ? { proof_cleanup_error: cleanupError.message } : {}),
    }, 500);
  }

  const { data: savedOrderItems, error: savedItemsError } = await serviceClient
    .from("order_items")
    .select("nama_menu, jumlah, subtotal")
    .eq("order_id", order.id)
    .order("nama_menu");
  let whatsapp: "sent" | "not_configured" | "failed";
  if (savedItemsError || !savedOrderItems?.length) {
    console.error(
      "Rincian pesanan tersimpan tidak dapat dimuat untuk notifikasi WhatsApp:",
      savedItemsError?.message || "Tidak ada item pesanan tersimpan."
    );
    whatsapp = "failed";
  } else {
    try {
      whatsapp = await notifyByWhatsApp({
        phone,
        tenantName: tenant.nama_tenant,
        queueNumber: order.nomor_antrean,
        orderToken: order.token_pesanan,
        orderNumber: order.nomor_pesanan,
        total: Number(order.total),
        items: savedOrderItems,
      });
    } catch (error) {
      console.error("Notifikasi WhatsApp pelanggan gagal dikirim:", error);
      whatsapp = "failed";
    }
  }
  let tenantWhatsapp: "sent" | "not_configured" | "failed";
  const tenantPhone = typeof tenant.no_telepon === "string"
    ? normalizeWhatsAppPhone(tenant.no_telepon)
    : null;
  if (!tenantPhone) {
    tenantWhatsapp = "failed";
    console.error(`Notifikasi pemilik tenant ${tenant.id} tidak dikirim: nomor WhatsApp tenant tidak valid atau belum diisi.`);
  } else {
    try {
      tenantWhatsapp = await notifyByWhatsApp({
        phone: tenantPhone,
        notificationType: "tenant_order",
        tenantName: tenant.nama_tenant,
        queueNumber: order.nomor_antrean,
        buyerName: orderName.trim(),
        orderType,
        deliveryAddress: orderType === "antar" ? deliveryAddress : null,
        desiredTime: new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Jakarta",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(new Date(desiredTime)) + " WIB",
        paymentMethod,
        total: Number(order.total),
        items: savedOrderItems,
      });
    } catch (error) {
      console.error("Notifikasi WhatsApp pemilik tenant gagal dikirim:", error);
      tenantWhatsapp = "failed";
    }
  }
  console.log("Tenant WA:", tenantWhatsapp);
  const { data: tenantWhatsappStatusOrder, error: tenantWhatsappStatusError } = await serviceClient
    .from("orders")
    .update({ tenant_whatsapp: tenantWhatsapp })
    .eq("id", order.id)
    .select("id")
    .maybeSingle();
  const tenantWhatsappStatusSaved = !tenantWhatsappStatusError && Boolean(tenantWhatsappStatusOrder);
  if (!tenantWhatsappStatusSaved) {
    console.error(
      `Status WhatsApp tenant gagal disimpan untuk pesanan ${order.id}:`,
      tenantWhatsappStatusError?.message || "Data pesanan tidak ditemukan saat menyimpan status."
    );
  }
  return jsonResponse({
    success: true,
    order: {
      token_pesanan: tokenPesanan,
      nomor_pesanan: nomorPesanan,
      nomor_antrean: nomorAntrean,
      tanggal_antrean: tanggalAntrean,
      tenant_nama: tenant.nama_tenant,
      status: initialOrderStatus,
      total,
      created_at: order.created_at,
      items: orderItems.map(({ nama_menu, jumlah, subtotal, add_ons }) => ({ nama_menu, jumlah, subtotal, add_ons })),
    },
    whatsapp,
    tenant_whatsapp: tenantWhatsapp,
    tenant_whatsapp_status_saved: tenantWhatsappStatusSaved,
    ...(!tenantWhatsappStatusSaved
      ? { tenant_whatsapp_status_error: "Status notifikasi tenant gagal disimpan. Pastikan migrasi kolom sudah diterapkan." }
      : {}),
  }, 201);
  } catch (error) {
    console.error("Kesalahan tidak terduga saat membuat guest order:", error);
    return jsonResponse({ error: "Terjadi kesalahan internal saat membuat pesanan." }, 500);
  }
});
