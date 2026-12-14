import { expect, test } from "@playwright/test";
import { humanClick, humanFill, humanNavigate } from "../fixtures/human";

test("student can browse dashboard and order history pages read-only", async ({ page }, testInfo) => {
  const nim = process.env.E2E_STUDENT_NIM;
  const password = process.env.E2E_STUDENT_PASSWORD;
  test.skip(!nim || !password, "NIM dan password akun mahasiswa test diperlukan.");

  await humanNavigate(page, "/mahasiswa-login");
  await humanFill(page, "#studentNim", nim!);
  await humanFill(page, "#studentPassword", password!);
  await humanClick(page, "#studentLoginButton");
  await expect(page).toHaveURL(/\/mahasiswa-dashboard(?:[/?#]|$)/, { timeout: 15_000 });
  await testInfo.attach("mahasiswa-dashboard.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await humanNavigate(page, "/mahasiswa-status-pesanan");
  await expect(page.getByRole("heading", { name: "Status Pesanan" })).toBeVisible();
  await expect(page.locator("#studentOrderHistory")).toBeVisible();
  await testInfo.attach("mahasiswa-status-pesanan.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await humanNavigate(page, "/mahasiswa-riwayat");
  await expect(page.getByRole("heading", { name: "Riwayat Pesanan" })).toBeVisible();
  await expect(page.locator("#studentOrderHistory")).toBeVisible();
  await testInfo.attach("mahasiswa-riwayat.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
