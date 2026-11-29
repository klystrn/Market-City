/**
 * End-to-end run of one complete study session in a real browser.
 * Not part of `npm test` (it needs a running server and Chromium):
 *
 *   npm run dev -- -p 3100   # in another terminal
 *   node tests/e2e/study.e2e.mjs http://127.0.0.1:3100 [screenshot-dir]
 *
 * Answers are arbitrary test inputs, labelled pilot, and the run deletes the
 * records it created at the end. It never produces study data.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
// Playwright is pre-installed globally in this environment, not a project dependency.
const { chromium } = createRequire(import.meta.url)("playwright");

(async () => {
  const base = process.argv[2] || "http://127.0.0.1:3100";
  const shots = process.argv[3];
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(`${base}/study/`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Start pilot session" }).click();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: /I agree/ }).click();
  await page.getByRole("radio", { name: /^3/ }).check();
  await page.getByRole("radio", { name: "laptop" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  let shot = 0;
  const answer = async () => {
    await page.locator(".study-question fieldset input[type=radio]").first().check();
    await page.getByLabel("Confidence").fill("70");
    if (shots && shot < 4) await page.screenshot({ path: `${shots}/study-${shot++}.png` });
    await page.getByRole("button", { name: "Submit answer" }).click();
  };
  await page.waitForTimeout(3000);
  await answer(); // practice, first interface
  await page.waitForTimeout(1500);
  await answer(); // practice, second interface
  await page.getByRole("button", { name: "Start the tasks" }).click();
  for (let condition = 0; condition < 2; condition++) {
    for (let k = 0; k < 6; k++) {
      await page.waitForTimeout(1200);
      await answer();
    }
    await page.getByRole("button", { name: "Continue" }).click();
    for (const s of await page.locator("input[type=range]").all()) await s.fill("40");
    await page.getByRole("button", { name: "Continue" }).click();
  }
  for (const group of await page.locator(".sus-row").all()) await group.locator("input").nth(2).check();
  await page.getByRole("radio", { name: "No preference" }).check();
  await page.getByRole("button", { name: "Finish" }).click();
  await page.getByRole("heading", { name: "Thank you" }).waitFor();
  const rows = await page.locator(".analysis-table tbody tr").count();
  assert.equal(rows, 12, "debrief lists twelve scored answers");
  if (shots) await page.screenshot({ path: `${shots}/study-debrief.png`, fullPage: true });
  await page.getByRole("button", { name: "Finish" }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download responses/ }).click()]);
  const csv = readFileSync(await download.path(), "utf8").trim().split("\n");
  assert.equal(csv.length, 13, "header plus twelve rows");
  assert.ok(csv[0].startsWith("data_kind,participant_id"));
  assert.ok(csv.slice(1).every((l) => l.startsWith("pilot,")));
  await page.getByRole("button", { name: /Delete all records/ }).click();
  assert.deepEqual(errors, []);
  console.log("study e2e passed:", csv.length - 1, "exported rows");
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
