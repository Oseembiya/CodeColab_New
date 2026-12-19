const { test, expect } = require("@playwright/test");
const {
  uniqueTitle,
  signUp,
  createSession,
  sessionCard,
} = require("./helpers");

test("a private session is hidden from others and joined with its code", async ({
  browser,
}) => {
  const ownerContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const guest = await guestContext.newPage();
  await signUp(owner, "Owner");
  await signUp(guest, "Guest");

  const title = uniqueTitle("Secret");
  const { sessionId, code } = await createSession(owner, {
    title,
    isPublic: false,
  });
  expect(code).toMatch(/^[A-Z2-9]{6}$/);

  // Not listed for the guest.
  await guest.goto("/sessions");
  await expect(
    guest.getByRole("heading", { name: "Live Sessions" }),
  ).toBeVisible();
  await expect(sessionCard(guest, title)).toHaveCount(0);

  // A wrong code is refused.
  await guest.getByRole("button", { name: "Join with Code" }).click();
  await guest.getByLabel("Session Code").fill("ZZZZZZ");
  await guest
    .locator(".modal-overlay")
    .getByRole("button", { name: "Join Session" })
    .click();
  await expect(guest.getByText(/invalid session code/i)).toBeVisible();

  // The right code (in lower case) gets the guest in.
  await guest.getByRole("button", { name: "Join with Code" }).click();
  await guest.getByLabel("Session Code").fill(code.toLowerCase());
  await guest
    .locator(".modal-overlay")
    .getByRole("button", { name: "Join Session" })
    .click();
  await expect(guest).toHaveURL(new RegExp(`/session/${sessionId}$`));

  // Now it is the guest's session too, so it is listed for them.
  await guest.goto("/sessions");
  await expect(sessionCard(guest, title)).toHaveCount(1);

  await ownerContext.close();
  await guestContext.close();
});
