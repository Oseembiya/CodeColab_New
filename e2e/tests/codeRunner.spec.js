// Running code goes browser -> backend -> Judge0. Here Judge0 is the stub in
// support/judge0-stub.js, so the output is always the same.
const { test, expect } = require("@playwright/test");
const { JUDGE0_STUB_URL } = require("../support/config");

test("the standalone editor runs code without signing in", async ({ page }) => {
  await page.goto("/standalone-editor");
  await expect(page.locator(".monaco-editor").first()).toBeVisible();

  await page.locator(".language-selector select").selectOption("python");
  await page.getByRole("button", { name: "Run Code" }).click();

  await expect(page.locator(".output-content")).toContainText(
    "Hello from the Judge0 stub",
  );

  // The backend sent Judge0 the id for Python.
  const submission = await (
    await fetch(`${JUDGE0_STUB_URL}/last-submission`)
  ).json();
  expect(submission.language_id).toBe(71);
});

test("C++ is offered and runs with the C++ compiler", async ({ page }) => {
  await page.goto("/standalone-editor");
  await page.locator(".language-selector select").selectOption("cpp");
  await page.getByRole("button", { name: "Run Code" }).click();

  await expect(page.locator(".output-content")).toContainText(
    "Hello from the Judge0 stub",
  );
  const submission = await (
    await fetch(`${JUDGE0_STUB_URL}/last-submission`)
  ).json();
  expect(submission.language_id).toBe(54);
});
