// Firebase Admin SDK: Firestore (`db`) and token verification (`auth`).
//
// Credentials come from environment variables, in this order:
//   1. FIREBASE_SERVICE_ACCOUNT  - the whole service-account JSON as one string
//   2. FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY
// If neither is present the server stops immediately with a clear message,
// instead of starting and failing later on the first database call.
const admin = require("firebase-admin");

const loadCredentials = () => {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } catch {
      throw new Error("FIREBASE_SERVICE_ACCOUNT is set but is not valid JSON");
    }
  }

  const { FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY } =
    process.env;
  if (FIREBASE_PROJECT_ID && FIREBASE_CLIENT_EMAIL && FIREBASE_PRIVATE_KEY) {
    return {
      project_id: FIREBASE_PROJECT_ID,
      client_email: FIREBASE_CLIENT_EMAIL,
      // .env files store the key on one line with literal "\n" sequences.
      private_key: FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
    };
  }

  throw new Error(
    "Firebase credentials missing: set FIREBASE_SERVICE_ACCOUNT, or " +
      "FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY " +
      "(copy backend/.env.example to .env.development / .env.production)",
  );
};

// Local Firebase emulators (used by the end-to-end tests, see e2e/README.md).
// The Admin SDK switches to them by itself when these variables are set. No
// credentials are loaded then, and the project id must start with "demo-":
// Firebase reserves such ids for emulators, so this mode can never reach
// real data.
const usingEmulators = Boolean(
  process.env.FIRESTORE_EMULATOR_HOST ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST,
);

if (!admin.apps.length) {
  if (usingEmulators) {
    const projectId = process.env.GCLOUD_PROJECT || "";
    if (!projectId.startsWith("demo-")) {
      throw new Error(
        "Firebase emulator variables are set, so GCLOUD_PROJECT must be a " +
          'demo project id (starting with "demo-")',
      );
    }
    admin.initializeApp({ projectId });
  } else {
    admin.initializeApp({
      credential: admin.credential.cert(loadCredentials()),
    });
  }
}

const db = admin.firestore();
const auth = admin.auth();
// Special values for updates: FieldValue.increment(n), FieldValue.arrayUnion(x)
const { FieldValue } = admin.firestore;

module.exports = { db, auth, FieldValue };
