import { afterEach, describe, expect, test, vi } from "vitest";
import { apiClient, publicApiClient, API_BASE_URL } from "./api";
import { auth } from "../services/firebase"; // the stand-in from src/test/setup.js

// Instead of sending a request, this axios adapter returns the request's
// Authorization header, so we can see what the interceptor added.
const echoAuthHeader = async (config) => ({
  data: config.headers.Authorization ?? null,
  status: 200,
  statusText: "OK",
  headers: {},
  config,
});

afterEach(() => {
  auth.currentUser = null;
});

describe("apiClient", () => {
  test("adds the signed-in user's ID token", async () => {
    const getIdToken = vi.fn().mockResolvedValue("id-token-123");
    auth.currentUser = { getIdToken };

    const res = await apiClient.get("/api/sessions", {
      adapter: echoAuthHeader,
    });

    expect(res.data).toBe("Bearer id-token-123");
    expect(getIdToken).toHaveBeenCalledTimes(1);
  });

  test("sends no token when nobody is signed in", async () => {
    const res = await apiClient.get("/api/sessions", {
      adapter: echoAuthHeader,
    });
    expect(res.data).toBeNull();
  });

  test("uses the configured backend URL", () => {
    expect(apiClient.defaults.baseURL).toBe(API_BASE_URL);
    expect(API_BASE_URL).toMatch(/^https?:\/\//);
  });
});

describe("publicApiClient", () => {
  test("never sends a token, even when signed in", async () => {
    auth.currentUser = { getIdToken: vi.fn().mockResolvedValue("secret") };
    const res = await publicApiClient.get("/api/sessions/public", {
      adapter: echoAuthHeader,
    });
    expect(res.data).toBeNull();
  });
});
