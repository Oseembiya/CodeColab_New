const { test, expect } = require("@playwright/test");
const { signUp, readCollection, passwordResetLink } = require("./helpers");

test("signed-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/auth$/);
  await expect(
    page.getByRole("button", { name: "Sign In" }).last(),
  ).toBeVisible();
});

test("a new user can sign up, sign out and sign in again", async ({ page }) => {
  const user = await signUp(page, "Ada");
  await expect(
    page.getByRole("heading", { name: /welcome to codecolab/i }),
  ).toBeVisible();

  // The profile document was written by the browser, and the Firestore
  // rules allowed it: only profile fields, no stats.
  await expect
    .poll(async () =>
      (await readCollection("users")).find(
        (d) => d.fields.email?.stringValue === user.email,
      ),
    )
    .toBeTruthy();
  const profile = (await readCollection("users")).find(
    (d) => d.fields.email?.stringValue === user.email,
  );
  expect(profile.fields.displayName.stringValue).toBe("Ada");
  expect(profile.fields.metrics).toBeUndefined();

  await page.getByTitle("Logout").click();
  await expect(page).toHaveURL(/\/auth$/);

  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign In" }).last().click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("after signing up you can go straight to another page", async ({
  page,
}) => {
  await signUp(page, "Barbara");
  await page.getByTitle("Live Sessions").click();
  await expect(page).toHaveURL(/\/sessions$/);
  // A delayed redirect used to pull new users back to the dashboard 2 s later.
  await page.waitForTimeout(2500);
  await expect(page).toHaveURL(/\/sessions$/);
});

test("a wrong password shows an error and stays on the login page", async ({
  page,
}) => {
  const user = await signUp(page, "Grace");
  await page.getByTitle("Logout").click();

  await page.getByLabel("Email").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("wrong-pass");
  await page.getByRole("button", { name: "Sign In" }).last().click();

  await expect(page.locator(".error-message")).toBeVisible();
  await expect(page).toHaveURL(/\/auth$/);
});

test("a forgotten password can be reset by email", async ({ page }) => {
  const user = await signUp(page, "Edsger");
  await page.getByTitle("Logout").click();

  // The address typed on the login page is carried over.
  await page.getByLabel("Email").fill(user.email);
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/reset-password$/);
  await expect(page.getByLabel("Email")).toHaveValue(user.email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("If an account exists");

  // Open the link from the email and choose a new password. (Here the
  // emulator plays the part of Firebase's page.) Longer than 12 characters,
  // which the login form used to cut off.
  const newPassword = "a-much-longer-secret-456";
  const link = await passwordResetLink(user.email);
  expect(link).toBeTruthy();
  const res = await fetch(`${link}&newPassword=${newPassword}`);
  expect(res.ok).toBe(true);

  await page.getByRole("link", { name: "Back to sign in" }).click();
  // Both pages have an Email field, and the URL changes just before the page
  // does, so wait for something only the login page has.
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await page.getByLabel("Email").fill(user.email);
  // Typed key by key: unlike fill(), this respects a maxlength.
  await page
    .getByLabel("Password", { exact: true })
    .pressSequentially(newPassword);
  await page.getByRole("button", { name: "Sign In" }).last().click();
  await expect(page).toHaveURL(/\/dashboard$/);
});

test("an unknown address gets the same answer, and no email", async ({
  page,
}) => {
  await page.goto("/reset-password");
  await page.getByLabel("Email").fill("nobody@example.test");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("If an account exists");
  expect(await passwordResetLink("nobody@example.test")).toBeUndefined();
});
