import { expect, test } from "@playwright/test";
import { humanClick, humanFill, humanNavigate, humanPause } from "../fixtures/human";

test("guest can submit a complaint from bantuan", async ({ page }, testInfo) => {
  await page.setExtraHTTPHeaders({
    "User-Agent": `E2E-WebsiteTest-${Date.now()}`,
  });
  await humanNavigate(page, "/bantuan");

  const form = page.locator("#guestComplaintForm");
  await form.scrollIntoViewIfNeeded();
  await humanFill(page, "#guestComplaintName", `E2E-Guest-${Date.now()}`);
  await page.locator("#guestComplaintCategory").selectOption("Lainnya");
  await humanPause(page, 200);
  await humanFill(page, "#guestComplaintSubject", "E2E Test Complaint");
  await humanFill(
    page,
    "#guestComplaintMessage",
    "Pesan test otomatis dari Playwright. Safe to delete.",
  );
  await humanClick(page, "#guestComplaintSubmit");

  await expect(page.locator("#guestComplaintSuccess")).toBeVisible({ timeout: 5_000 });
  await expect(page.locator("#guestComplaintSuccess")).toContainText("Laporan berhasil dikirim.");
  await testInfo.attach("bantuan-complaint-submitted.png", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
});

// Side effect: creates one complaints row with nama_guest prefix E2E-Guest-.
// Clean it up manually via SQL or the admin inbox. Limit: 3 per 10 minutes per
// fingerprint and 10 per hour per IP; the unique UA helps separate test runs.
