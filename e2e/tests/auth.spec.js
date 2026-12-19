const { test, expect } = require("@playwright/test");
const { signUp, readCollection } = require("./helpers");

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
