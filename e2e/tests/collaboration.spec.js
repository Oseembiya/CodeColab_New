// Two people in two separate browsers (separate sign-ins), working together.
const { test, expect } = require("@playwright/test");
const {
  uniqueTitle,
  signUp,
  createSession,
  sessionCard,
  waitForParticipants,
  replaceEditorText,
  editorText,
} = require("./helpers");

test.describe("a public session", () => {
  let ownerContext;
  let guestContext;
  let owner;
  let guest;

  test.beforeEach(async ({ browser }) => {
    ownerContext = await browser.newContext();
    guestContext = await browser.newContext();
    owner = await ownerContext.newPage();
    guest = await guestContext.newPage();
    await signUp(owner, "Owner");
    await signUp(guest, "Guest");
  });

  test.afterEach(async () => {
    await ownerContext.close();
    await guestContext.close();
  });

  test("two people code together, then the owner ends it for everyone", async () => {
    const title = uniqueTitle("Pairing");
    const { sessionId } = await createSession(owner, { title, isPublic: true });

    // The guest finds it on Live Sessions and joins.
    await guest.goto("/sessions");
    await sessionCard(guest, title)
      .getByRole("button", { name: "Join Session" })
      .click();
    await expect(guest).toHaveURL(new RegExp(`/session/${sessionId}$`));

    // Both are in the room.
    await waitForParticipants(owner, 2);
    await waitForParticipants(guest, 2);

    // Edits sync both ways.
    await replaceEditorText(owner, "const fromOwner = 1");
    await expect.poll(() => editorText(guest)).toContain("const fromOwner = 1");

    await replaceEditorText(guest, "const fromGuest = 2");
    await expect.poll(() => editorText(owner)).toContain("const fromGuest = 2");

    // The owner leaves, which ends the session (after confirming).
    await owner.getByRole("button", { name: "Exit Collaboration" }).click();
    await owner.getByRole("button", { name: "End Session" }).click();

    await expect(owner).toHaveURL(/\/sessions$/);
    await expect(
      sessionCard(owner, title).getByRole("button", { name: "Completed" }),
    ).toBeDisabled();

    // The guest is told and sent back too.
    await expect(
      guest.getByText("The session owner has ended this session"),
    ).toBeVisible();
    await expect(guest).toHaveURL(/\/sessions$/);
    await expect(
      sessionCard(guest, title).getByRole("button", { name: "Completed" }),
    ).toBeDisabled();
  });

  test("the saved code is there for someone who joins later", async () => {
    const title = uniqueTitle("Saved");
    const { sessionId } = await createSession(owner, { title });
    await waitForParticipants(owner, 1);
    await replaceEditorText(owner, "const saved = true");
    // The server saves 2 s after the last edit.
    await owner.waitForTimeout(3000);

    await guest.goto("/sessions");
    await sessionCard(guest, title)
      .getByRole("button", { name: "Join Session" })
      .click();
    await expect(guest).toHaveURL(new RegExp(`/session/${sessionId}$`));
    await expect.poll(() => editorText(guest)).toContain("const saved = true");
  });

  test("a participant who leaves does not end the session", async () => {
    const title = uniqueTitle("Stay");
    await createSession(owner, { title });

    await guest.goto("/sessions");
    await sessionCard(guest, title)
      .getByRole("button", { name: "Join Session" })
      .click();
    await waitForParticipants(owner, 2);

    await guest.getByRole("button", { name: "Exit Collaboration" }).click();
    await expect(guest).toHaveURL(/\/standalone-editor$/);

    await waitForParticipants(owner, 1);
    await expect(owner).toHaveURL(/\/session\//);
  });
});
