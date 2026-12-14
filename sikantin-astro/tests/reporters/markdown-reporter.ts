import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";

type TestStatus = "passed" | "failed" | "skipped";

interface AuditTestRecord {
  title: string;
  file: string;
  status: TestStatus;
  durationMs: number;
  error?: string;
  stack?: string;
  videoPath?: string;
  screenshotPath?: string;
}

interface TestGroup {
  title: "Security" | "Test Website";
  records: AuditTestRecord[];
  outputName: string;
}

const reporterDirectory = dirname(fileURLToPath(import.meta.url));
const appDirectory = resolve(reporterDirectory, "../..");
const securityDirectory = resolve(appDirectory, "../SECURITY");

function safeText(value: string): string {
  let text = value;
  for (const secret of [
    process.env.E2E_ADMIN_EMAIL,
    process.env.E2E_ADMIN_PASSWORD,
    process.env.E2E_STUDENT_NIM,
    process.env.E2E_STUDENT_PASSWORD,
    process.env.E2E_SUPABASE_ANON_KEY,
  ]) {
    if (secret) text = text.split(secret).join("[REDACTED]");
  }
  return text;
}

function escapeTableText(value: string): string {
  return safeText(value).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function formatWibDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day} ${values.hour}:${values.minute}:${values.second} WIB`;
}

function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function statusLabel(status: TestStatus): string {
  if (status === "passed") return "✅ PASS";
  if (status === "skipped") return "⏭️ SKIP";
  return "❌ FAIL";
}

function attachmentLink(filePath: string | undefined, label: string): string {
  if (!filePath) return "—";
  const appRelativePath = relative(appDirectory, filePath).replace(/\\/g, "/");
  const rootRelativePath = `../sikantin-astro/${appRelativePath}`;
  return `[${label}](${encodeURI(rootRelativePath)})`;
}

function testStatus(result: TestResult): TestStatus {
  if (result.status === "passed") return "passed";
  if (result.status === "skipped") return "skipped";
  return "failed";
}

function groupForFile(file: string): "security" | "website" | null {
  const normalized = file.replace(/\\/g, "/");
  if (normalized.startsWith("tests/security/") || normalized.includes("/tests/security/")) return "security";
  if (normalized.startsWith("tests/website/") || normalized.includes("/tests/website/")) return "website";
  return null;
}

function renderReport(group: TestGroup, startedAt: Date, durationMs: number): string {
  const passed = group.records.filter((record) => record.status === "passed").length;
  const failed = group.records.filter((record) => record.status === "failed").length;
  const skipped = group.records.filter((record) => record.status === "skipped").length;
  const lines = [
    `# Hasil Audit ${group.title} — SiKantin UYM`,
    "",
    `- Tanggal run: ${formatWibDate(startedAt)}`,
    `- Total test: ${group.records.length}`,
    `- Passed: ${passed}`,
    `- Failed: ${failed}`,
    `- Skipped: ${skipped}`,
    `- Duration: ${formatDuration(durationMs)}`,
    "",
    "## Ringkasan per Test",
    "",
    "| # | Test | File | Status | Durasi | Video |",
    "|---:|---|---|---|---:|---|",
  ];

  group.records.forEach((record, index) => {
    const fileName = record.file.split("/").pop() || record.file;
    lines.push(
      `| ${index + 1} | ${escapeTableText(record.title)} | ${escapeTableText(fileName)} | ${statusLabel(record.status)} | ${formatDuration(record.durationMs)} | ${attachmentLink(record.videoPath, "video")} |`,
    );
  });

  lines.push("", "## Detail Test", "");
  group.records.forEach((record, index) => {
    const fileName = statusLabel(record.status);
    lines.push(
      `### ${fileName} ${index + 1}. ${escapeTableText(record.title)}`,
      "",
      `- File: \`${escapeTableText(record.file)}\``,
      `- Durasi: ${formatDuration(record.durationMs)}`,
      `- Video: ${attachmentLink(record.videoPath, "rekaman")}`,
      `- Screenshot: ${attachmentLink(record.screenshotPath, "screenshot")}`,
    );
    if (record.error) {
      lines.push(`- Error: \`${escapeTableText(record.error)}\``);
    }
    if (record.stack) {
      lines.push("", "Stack trace (ringkas):", "", "```text", safeText(record.stack), "```");
    }
    lines.push("");
  });

  return `${lines.join("\n")}\n`;
}

export default class MarkdownReporter implements Reporter {
  private startedAt = new Date();
  private readonly records: AuditTestRecord[] = [];

  onBegin(_config: FullConfig, _suite: Suite): void {
    this.startedAt = new Date();
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const video = result.attachments.find((attachment) =>
      attachment.contentType.startsWith("video/") || /video/i.test(attachment.name)
    );
    const screenshot = result.attachments.find((attachment) =>
      attachment.contentType.startsWith("image/") || /screenshot/i.test(attachment.name)
    );
    const error = result.error || result.errors[0];
    this.records.push({
      title: test.titlePath().slice(1).join(" › ") || test.title,
      file: relative(appDirectory, test.location.file).replace(/\\/g, "/"),
      status: testStatus(result),
      durationMs: result.duration,
      error: error?.message,
      stack: error?.stack?.split(/\r?\n/).slice(0, 6).join("\n"),
      videoPath: video?.path,
      screenshotPath: screenshot?.path,
    });
  }

  async onEnd(_result: FullResult): Promise<void> {
    const groups: Record<"security" | "website", TestGroup> = {
      security: {
        title: "Security",
        records: [],
        outputName: "hasil-audit-security.md",
      },
      website: {
        title: "Test Website",
        records: [],
        outputName: "hasil-audit-test-website.md",
      },
    };

    for (const record of this.records) {
      const group = groupForFile(record.file);
      if (group) groups[group].records.push(record);
    }

    mkdirSync(securityDirectory, { recursive: true });
    const durationMs = Date.now() - this.startedAt.getTime();
    for (const group of Object.values(groups)) {
      if (group.records.length === 0) continue;
      const outputPath = resolve(securityDirectory, group.outputName);
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, renderReport(group, this.startedAt, durationMs), "utf8");
    }
  }
}
