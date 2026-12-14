import { expect, test } from "@playwright/test";
import { humanClick, humanFill, humanNavigate } from "../fixtures/human";

test("admin can browse read-only dashboard pages", async ({ page }, testInfo) => {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  test.skip(!email || !password, "Email dan password akun admin test diperlukan.");

  await humanNavigate(page, "/admin/login");
  await humanFill(page, "#adminEmail", email!);
  await humanFill(page, "#adminPassword", password!);
  await humanClick(page, "#adminLoginButton");
  await expect(page).toHaveURL(/\/admin\/dashboard(?:[/?#]|$)/, { timeout: 15_000 });
  await testInfo.attach("admin-dashboard.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await humanNavigate(page, "/admin/pantau-pesanan");
  await expect(page.getByRole("heading", { name: "Pantau Pesanan" })).toBeVisible();
  await expect(page.locator("#orderStatusFilter")).toBeVisible();
  await testInfo.attach("admin-pantau-pesanan.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await humanNavigate(page, "/admin/laporan-keuangan");
  await expect(page.getByRole("heading", { name: "Laporan Keuangan" })).toBeVisible();
  await expect(page.locator("#filterTime")).toBeVisible();
  await testInfo.attach("admin-laporan-keuangan.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await humanNavigate(page, "/admin/audit-log");
  await expect(page.getByRole("heading", { name: "Audit Log" })).toBeVisible();
  await expect(page.locator("#auditSeverityFilter")).toBeVisible();
  await expect(page.locator("#auditRows")).toBeVisible();
  await testInfo.attach("admin-audit-log.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
