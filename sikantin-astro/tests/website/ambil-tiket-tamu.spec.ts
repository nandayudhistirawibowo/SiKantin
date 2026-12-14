import { expect, test } from "@playwright/test";
import { humanClick, humanFill, humanNavigate } from "../fixtures/human";

test.afterEach(async ({ page }) => {
  if (!page.url().startsWith("http")) return;
  await page.evaluate(() => localStorage.removeItem("sikantin_guest_ticket"));
});

test("guest can create a ticket with a five-hour local session", async ({ page }, testInfo) => {
  await page.setExtraHTTPHeaders({
    "User-Agent": `E2E-WebsiteTest-${Date.now()}`,
  });
  await humanNavigate(page, "/ambil-tiket-tamu");
  const phone = `628${String(Date.now()).slice(-10)}`;
  await humanFill(page, "#guestTicketName", "E2E Tamu");
  await humanFill(page, "#guestTicketPhone", phone);
  await humanClick(page, "#createGuestTicketButton");

  await page.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });
  await expect(page.locator("#guestTicketCreatedNotice")).toBeVisible();
  await expect(page.locator("#guestTicketCreatedNotice")).toContainText(
    /Tiket Tamu (aktif|berhasil dibuat)/,
  );
  const storedTicket = await page.evaluate(() => localStorage.getItem("sikantin_guest_ticket"));
  expect(storedTicket).not.toBeNull();

  const ticket = JSON.parse(storedTicket!) as {
    ticket_id: string;
    nama: string;
    phone: string;
    expires_at: number;
  };
  expect(ticket).toMatchObject({
    ticket_id: expect.any(String),
    nama: "E2E Tamu",
    phone,
    expires_at: expect.any(Number),
  });

  const remainingMs = ticket.expires_at - Date.now();
  expect(remainingMs).toBeGreaterThan(4 * 60 * 60 * 1000);
  expect(remainingMs).toBeLessThanOrEqual(5 * 60 * 60 * 1000);

  await testInfo.attach("guest-ticket-created.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});
