// Tests storage.rules against the Storage emulator: profile pictures only.
// Run with `npm run test:rules` in e2e/.
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { after, before, beforeEach, describe, test } = require("node:test");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");

let env;

const bytes = (size) => new Uint8Array(size);
const storageAs = (uid) =>
  (uid
    ? env.authenticatedContext(uid)
    : env.unauthenticatedContext()
  ).storage();
const upload = (uid, filePath, data, contentType) =>
  storageAs(uid).ref(filePath).put(data, { contentType });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-codecolab",
    storage: {
      rules: readFileSync(path.join(__dirname, "../../storage.rules"), "utf8"),
    },
  });
});
beforeEach(() => env.clearStorage());
after(() => env.cleanup());

describe("profile_images/{uid}", () => {
  test("you can upload your own picture", async () => {
    await assertSucceeds(
      upload("alice", "profile_images/alice", bytes(1024), "image/png"),
    );
  });

  test("you cannot replace someone else's picture", async () => {
    await assertFails(
      upload("bob", "profile_images/alice", bytes(1024), "image/png"),
    );
  });

  test("only images are accepted", async () => {
    await assertFails(
      upload("alice", "profile_images/alice", bytes(1024), "application/pdf"),
    );
  });

  test("pictures must be under 5 MB", async () => {
    await assertFails(
      upload(
        "alice",
        "profile_images/alice",
        bytes(5 * 1024 * 1024),
        "image/png",
      ),
    );
  });

  test("signed-in users can see pictures, signed-out visitors cannot", async () => {
    await env.withSecurityRulesDisabled((context) =>
      context
        .storage()
        .ref("profile_images/alice")
        .put(bytes(10), { contentType: "image/png" }),
    );
    await assertSucceeds(
      storageAs("bob").ref("profile_images/alice").getDownloadURL(),
    );
    await assertFails(
      storageAs(null).ref("profile_images/alice").getDownloadURL(),
    );
  });
});

test("nothing can be uploaded anywhere else", async () => {
  await assertFails(upload("alice", "other/alice.png", bytes(10), "image/png"));
});
