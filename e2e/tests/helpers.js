// Steps that several end-to-end tests share. Each one does what a user would
// do in the browser, so the tests read like user journeys.
const { expect } = require("@playwright/test");
const {
  PROJECT_ID,
  FIRESTORE_EMULATOR,
  AUTH_EMULATOR,
} = require("../support/config");

const PASSWORD = "secret123";
const suffix = () =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// Session titles are limited to 20 characters by the form.
const uniqueTitle = (prefix) => `${prefix} ${suffix()}`.slice(0, 20);

// Creates an account through the register form; ends on the dashboard.
async function signUp(page, name) {
  const email = `${name.toLowerCase()}-${suffix()}@example.test`;
  await page.goto("/auth");
  await page.getByRole("button", { name: "Create Account" }).click();
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Get Started" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return { name, email, password: PASSWORD };
}

// Creates a session from Live Sessions and opens it. Returns its id, and the
// join code for a private session.
async function createSession(page, { title, isPublic = true }) {
  await page.goto("/sessions");
  await page.getByRole("button", { name: "New Session" }).click();
  await page.getByLabel("Session Title").fill(title);
  if (!isPublic) await page.getByLabel("Make this session public").uncheck();
  await page.getByRole("button", { name: "Create Session" }).click();

  await expect(
    page.getByRole("heading", { name: "Session Created!" }),
  ).toBeVisible();
  const code = isPublic
    ? null
    : (await page.locator(".session-code").textContent()).trim();

  await page.getByRole("button", { name: "Continue to Session" }).click();
  await expect(page).toHaveURL(/\/session\/[^/]+$/);
  return { sessionId: page.url().split("/session/")[1], code };
}

// The card for a session on the Live Sessions page.
const sessionCard = (page, title) =>
  page.locator(".session-card", { hasText: title });

// Waits until the participants panel lists `count` people, which means the
// socket has joined the session room and will receive live updates.
async function waitForParticipants(page, count) {
  await expect(page.locator(".participants-header h3")).toHaveText(
    `Participants (${count})`,
  );
}

// Replaces the content of the Monaco editor by typing, like a user.
async function replaceEditorText(page, text) {
  const editor = page.locator(".monaco-editor").first();
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Delete");
  await page.keyboard.type(text);
}

// What the Monaco editor shows (Monaco renders spaces as non-breaking ones).
async function editorText(page) {
  const text = await page
    .locator(".monaco-editor .view-lines")
    .first()
    .innerText();
  return text.replace(/ /g, " ");
}

// Reads documents straight from the Firestore emulator. "Bearer owner" is the
// emulator's admin access, which skips the security rules.
async function readCollection(collection) {
  const res = await fetch(
    `http://${FIRESTORE_EMULATOR}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${collection}`,
    { headers: { Authorization: "Bearer owner" } },
  );
  return (await res.json()).documents || [];
}

// The link in the last password reset email to an address. The Auth emulator
// sends no real emails; it keeps the links and lists them here.
async function passwordResetLink(email) {
  const res = await fetch(
    `http://${AUTH_EMULATOR}/emulator/v1/projects/${PROJECT_ID}/oobCodes`,
  );
  const { oobCodes = [] } = await res.json();
  return oobCodes
    .filter((c) => c.email === email && c.requestType === "PASSWORD_RESET")
    .at(-1)?.oobLink;
}

module.exports = {
  passwordResetLink,
  PASSWORD,
  uniqueTitle,
  signUp,
  createSession,
  sessionCard,
  waitForParticipants,
  replaceEditorText,
  editorText,
  readCollection,
};
