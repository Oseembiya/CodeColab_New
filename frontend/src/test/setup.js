// Runs before every test file (see `test.setupFiles` in vite.config.js).
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";
// Adds DOM matchers such as toBeInTheDocument() and toBeDisabled().
import "@testing-library/jest-dom/vitest";

// No test may talk to the real Firebase project. Every import of
// services/firebase gets this stand-in; a test sets `auth.currentUser` when it
// needs a signed-in user.
vi.mock("../services/firebase", () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  googleProvider: {},
  githubProvider: {},
}));

// Unmount whatever a test rendered, so tests cannot affect each other.
afterEach(() => {
  cleanup();
});
