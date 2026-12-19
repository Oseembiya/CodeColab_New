// resetPassword in the Auth context: which message the user gets to see.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { sendPasswordResetEmail } from "firebase/auth";
import { AuthProvider, useAuth } from "./Auth";

vi.mock("firebase/auth", async (importOriginal) => ({
  ...(await importOriginal()),
  // Report "signed out" straight away, so the provider renders its children.
  onAuthStateChanged: vi.fn((_auth, callback) => {
    callback(null);
    return () => {};
  }),
  sendPasswordResetEmail: vi.fn(),
}));

const reset = async (email) => {
  const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
  await act(() => result.current.resetPassword(email));
  return result.current;
};
const failWith = (code) =>
  vi
    .mocked(sendPasswordResetEmail)
    .mockRejectedValue(Object.assign(new Error(`Firebase: ${code}`), { code }));

describe("resetPassword", () => {
  beforeEach(() => {
    vi.mocked(sendPasswordResetEmail).mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  test("asks Firebase to send the email", async () => {
    vi.mocked(sendPasswordResetEmail).mockResolvedValue();
    const auth = await reset("ada@example.test");
    expect(sendPasswordResetEmail).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      "ada@example.test",
    );
    expect(auth.success).toMatch(/if an account exists/i);
    expect(auth.error).toBe("");
    expect(auth.isLoading).toBe(false);
  });

  test("an unknown address gets the same answer as a known one", async () => {
    vi.mocked(sendPasswordResetEmail).mockResolvedValue();
    const known = await reset("ada@example.test");
    failWith("auth/user-not-found");
    const unknown = await reset("ada@example.test");
    expect(unknown.success).toBe(known.success);
    expect(unknown.error).toBe("");
  });

  test.each([
    ["auth/invalid-email", /valid email/i],
    ["auth/too-many-requests", /too many/i],
    ["auth/network-request-failed", /connection/i],
    ["auth/something-else", /could not send/i],
  ])("%s shows a readable error", async (code, message) => {
    failWith(code);
    const auth = await reset("ada@example.test");
    expect(auth.error).toMatch(message);
    expect(auth.success).toBe("");
    expect(auth.isLoading).toBe(false);
  });
});
