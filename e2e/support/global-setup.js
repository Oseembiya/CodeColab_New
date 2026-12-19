// Runs once before the end-to-end tests: empties the emulators, so every run
// starts from the same state.
const { PROJECT_ID, AUTH_EMULATOR, FIRESTORE_EMULATOR } = require("./config");

const clear = async (url, name) => {
  let res;
  try {
    res = await fetch(url, { method: "DELETE" });
  } catch {
    throw new Error(
      `The ${name} emulator is not running. Use \`npm test\` in e2e/, which ` +
        "starts the emulators, or start them with `npm run emulators`.",
    );
  }
  if (!res.ok)
    throw new Error(`Could not clear the ${name} emulator: ${res.status}`);
};

module.exports = async () => {
  await clear(
    `http://${AUTH_EMULATOR}/emulator/v1/projects/${PROJECT_ID}/accounts`,
    "Auth",
  );
  await clear(
    `http://${FIRESTORE_EMULATOR}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    "Firestore",
  );
};
