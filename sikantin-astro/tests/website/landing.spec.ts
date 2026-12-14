import { expect, test } from "@playwright/test";
import { humanClick, humanNavigate, humanPause } from "../fixtures/human";

test("landing page shows tenant discovery and navigation", async ({ page }, testInfo) => {
  await humanNavigate(page, "/");
  await expect(page.getByRole("heading", { name: /Mau Makan Apa/ })).toBeVisible();
  await testInfo.attach("landing-before.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });

  await humanClick(page, "#showTenantDiscovery");
  await page.locator("#daftar-tenant").scrollIntoViewIfNeeded();

  const tenantCards = page.locator("#tenantCardGrid [data-tenant-card]");
  const tenantCount = await tenantCards.count();
  if (tenantCount > 0) {
    const firstCard = tenantCards.first();
    await expect(firstCard).toBeVisible();
    await firstCard.hover();
    await humanPause(page, 300);

    await humanClick(page, "#tenantCardGrid [data-tenant-card]:first-of-type a.arrow-action");
    await page.waitForURL((url) => url.pathname !== "/", { timeout: 15_000 });
    expect(new URL(page.url()).pathname).not.toBe("/");
    await humanNavigate(page, "/");
  } else {
    await expect(
      page.locator("#daftar-tenant").getByText(/Daftar kantin belum tersedia|Kantin sedang bersiap/),
    ).toBeVisible();
  }

  if (await page.locator("#tenant-discovery").isHidden()) {
    await humanClick(page, "#showTenantDiscovery");
  }
  await page.locator("#daftar-tenant").scrollIntoViewIfNeeded();
  await testInfo.attach("landing-after.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
