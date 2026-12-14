import { randomUUID } from "node:crypto";
import { expect, test, type APIResponse } from "@playwright/test";

test("rate-limit validate-nim", async ({ request }) => {
  const supabaseUrl = process.env.E2E_SUPABASE_URL;
  const anonKey = process.env.E2E_SUPABASE_ANON_KEY;
  const nim = process.env.E2E_STUDENT_NIM;
  test.skip(!supabaseUrl || !anonKey || !nim, "Supabase URL, anon key, dan NIM test diperlukan.");

  const userAgent = `E2E-SecurityTest-${randomUUID()}`;
  const endpoint = `${supabaseUrl!.replace(/\/+$/, "")}/functions/v1/validate-nim`;
  const statuses: number[] = [];
  let eleventhResponse: APIResponse | undefined;

  for (let call = 1; call <= 11; call += 1) {
    const response = await request.post(endpoint, {
      headers: {
        apikey: anonKey!,
        "Content-Type": "application/json",
        "User-Agent": userAgent,
      },
      data: { nim },
    });
    statuses.push(response.status());
    if (call === 11) eleventhResponse = response;
  }

  for (const [index, status] of statuses.slice(0, 10).entries()) {
    expect(
      status === 200 || (status >= 400 && status < 500 && status !== 429),
      `Call ${index + 1} returned unexpected status ${status}.`,
    ).toBeTruthy();
  }

  expect(eleventhResponse?.status()).toBe(429);
  expect(eleventhResponse?.headers()["retry-after"]).toBeTruthy();
});
