import type { Page } from "@playwright/test";

export async function humanClick(page: Page, selector: string): Promise<void> {
  const target = page.locator(selector);
  await target.scrollIntoViewIfNeeded();
  await target.hover();
  await page.waitForTimeout(200);
  await target.click();
  await page.waitForTimeout(300);
}

export async function humanFill(page: Page, selector: string, text: string): Promise<void> {
  const target = page.locator(selector);
  await target.click();
  await target.fill("");
  await target.pressSequentially(text, { delay: 80 });
  await page.waitForTimeout(200);
}

export async function humanType(page: Page, selector: string, text: string): Promise<void> {
  await humanFill(page, selector, text);
}

export async function humanPause(page: Page, ms = 500): Promise<void> {
  await page.waitForTimeout(ms);
}

export async function humanNavigate(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
}
