import { expect, test } from "@playwright/test";
import { humanClick, humanFill, humanNavigate } from "../fixtures/human";

test("admin audit-log loads for an admin", async ({ page }) => {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  test.skip(!email || !password, "Email dan password akun admin test diperlukan.");

  await humanNavigate(page, "/admin/login");
  await humanFill(page, "#adminEmail", email!);
  await humanFill(page, "#adminPassword", password!);
  await humanClick(page, "#adminLoginButton");
  await expect(page).toHaveURL(/\/admin\/dashboard/, { timeout: 20_000 });

  await humanNavigate(page, "/admin/audit-log");
  await expect(page).toHaveURL(/\/admin\/audit-log/);
  await expect(page.getByRole("heading", { name: "Audit Log" })).toBeVisible();
  await expect(page.locator("#auditSeverityFilter")).toBeVisible();
  await expect(page.locator("#auditRows")).toBeVisible();
  await expect(page.locator("table")).toBeVisible();
});
