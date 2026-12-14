import { expect, test } from "@playwright/test";

test("anon complaint direct insert is blocked", async ({ request }) => {
  const supabaseUrl = process.env.E2E_SUPABASE_URL;
  const anonKey = process.env.E2E_SUPABASE_ANON_KEY;
  test.skip(!supabaseUrl || !anonKey, "Supabase URL dan anon key diperlukan.");

  const response = await request.post(
    `${supabaseUrl!.replace(/\/+$/, "")}/rest/v1/complaints`,
    {
      headers: {
        apikey: anonKey!,
        Authorization: `Bearer ${anonKey!}`,
        "Content-Type": "application/json",
      },
      data: {
        nama_guest: "e2e-test",
        kategori: "Lainnya",
        subjek: "e2e",
        pesan: "e2e",
        status: "Baru",
      },
    },
  );

  expect([401, 403]).toContain(response.status());
});
