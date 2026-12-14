import { expect, test } from "@playwright/test";
import { humanClick, humanFill, humanNavigate } from "../fixtures/human";

test("admin audit-log rejects a student account", async ({ page }) => {
  const nim = process.env.E2E_STUDENT_NIM;
  const password = process.env.E2E_STUDENT_PASSWORD;
  test.skip(!nim || !password, "NIM dan password akun mahasiswa test diperlukan.");

  await humanNavigate(page, "/mahasiswa-login");
  await humanFill(page, "#studentNim", nim!);
  await humanFill(page, "#studentPassword", password!);
  await humanClick(page, "#studentLoginButton");
  await expect(page).toHaveURL(/\/(mahasiswa-dashboard|profile)(\?|$)/, { timeout: 20_000 });

  await humanNavigate(page, "/admin/audit-log");
  await expect.poll(async () => {
    const pathname = new URL(page.url()).pathname;
    const message = await page.locator("#message").textContent().catch(() => "");
    return pathname !== "/admin/audit-log" || /hanya untuk (akun )?admin/i.test(message || "");
  }).toBeTruthy();
});
