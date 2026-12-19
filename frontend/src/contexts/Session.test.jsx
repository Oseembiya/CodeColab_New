import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { SessionProvider, useSession } from "./Session";
import { useAuth } from "./Auth";
import { useSocket } from "./Socket";
import { apiClient, publicApiClient } from "../utils/api";

vi.mock("./Auth", () => ({ useAuth: vi.fn() }));
vi.mock("./Socket", () => ({ useSocket: vi.fn() }));
vi.mock("../utils/api", () => ({
  apiClient: { get: vi.fn(), post: vi.fn() },
  publicApiClient: { get: vi.fn() },
}));

const ok = (data) => ({ data: { status: "success", data } });

// A fake socket that records emits and lets the test trigger server events.
const createFakeSocket = () => {
  const listeners = new Map();
  return {
    emit: vi.fn(),
    on: vi.fn((event, fn) => listeners.set(event, fn)),
    off: vi.fn((event) => listeners.delete(event)),
    serverSends: (event, data) => listeners.get(event)?.(data),
  };
};

const mySessions = [
  { id: "mine", name: "Mine", createdBy: "alice", status: "active" },
  { id: "theirs", name: "Theirs", createdBy: "bob", status: "active" },
];
const publicSessions = [
  { id: "pub", name: "Public", createdBy: "bob", status: "active" },
];

let socket;

const renderSession = async () => {
  const hook = renderHook(() => useSession(), { wrapper: SessionProvider });
  await waitFor(() => {
    expect(hook.result.current.loading).toBe(false);
    expect(hook.result.current.allSessionsLoading).toBe(false);
  });
  return hook;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  socket = createFakeSocket();
  vi.mocked(useAuth).mockReturnValue({ currentUser: { uid: "alice" } });
  vi.mocked(useSocket).mockReturnValue({ socket });
  vi.mocked(apiClient.get).mockResolvedValue(ok(mySessions));
  vi.mocked(publicApiClient.get).mockResolvedValue(ok(publicSessions));
});

describe("loading", () => {
  test("loads the user's sessions and the public sessions", async () => {
    const { result } = await renderSession();
    expect(apiClient.get).toHaveBeenCalledWith("/api/sessions");
    expect(publicApiClient.get).toHaveBeenCalledWith("/api/sessions/public");
    expect(result.current.sessions).toEqual(mySessions);
    expect(result.current.publicSessions).toEqual(publicSessions);
  });

  test("signed out: no personal sessions are requested", async () => {
    vi.mocked(useAuth).mockReturnValue({ currentUser: null });
    const { result } = await renderSession();
    expect(apiClient.get).not.toHaveBeenCalled();
    expect(result.current.sessions).toEqual([]);
  });
});

describe("ownership", () => {
  test("isSessionOwner uses createdBy", async () => {
    const { result } = await renderSession();
    expect(result.current.isSessionOwner("mine")).toBe(true);
    expect(result.current.isSessionOwner("theirs")).toBe(false);
    expect(result.current.isSessionOwner("unknown")).toBe(false);
  });
});

describe("joinSession", () => {
  test("sends the join code only when one is given", async () => {
    vi.mocked(apiClient.post).mockResolvedValue(
      ok({ id: "pub", createdBy: "bob" }),
    );
    const { result } = await renderSession();

    await act(() => result.current.joinSession("pub"));
    expect(apiClient.post).toHaveBeenLastCalledWith(
      "/api/sessions/pub/join",
      {},
    );

    await act(() => result.current.joinSession("pub", "ABC234"));
    expect(apiClient.post).toHaveBeenLastCalledWith("/api/sessions/pub/join", {
      code: "ABC234",
    });
    expect(result.current.currentSession).toEqual({
      id: "pub",
      createdBy: "bob",
    });
  });

  test("passes server errors on to the page", async () => {
    vi.mocked(apiClient.post).mockRejectedValue(new Error("403"));
    const { result } = await renderSession();
    await expect(result.current.joinSession("pub")).rejects.toThrow("403");
  });
});

describe("exitCollaboration", () => {
  test("the owner ends the session for everyone, then leaves", async () => {
    vi.mocked(apiClient.post).mockResolvedValue({
      data: { status: "success" },
    });
    const { result } = await renderSession();

    let outcome;
    await act(async () => {
      outcome = await result.current.exitCollaboration("mine");
    });

    expect(outcome).toEqual({ left: true, isOwner: true });
    expect(apiClient.post).toHaveBeenCalledWith("/api/sessions/mine/end", {});
    expect(socket.emit).toHaveBeenCalledWith("leave-session", {
      sessionId: "mine",
    });
    expect(result.current.sessions.find((s) => s.id === "mine").status).toBe(
      "ended",
    );
  });

  test("if ending fails, the owner stays (so they can try again)", async () => {
    vi.mocked(apiClient.post).mockRejectedValue(new Error("network"));
    const { result } = await renderSession();

    let outcome;
    await act(async () => {
      outcome = await result.current.exitCollaboration("mine");
    });

    expect(outcome).toEqual({ left: false, isOwner: true });
    expect(socket.emit).not.toHaveBeenCalledWith(
      "leave-session",
      expect.anything(),
    );
    expect(result.current.sessions.find((s) => s.id === "mine").status).toBe(
      "active",
    );
  });

  test("a participant just leaves; the session goes on", async () => {
    const { result } = await renderSession();

    let outcome;
    await act(async () => {
      outcome = await result.current.exitCollaboration("theirs");
    });

    expect(outcome).toEqual({ left: true, isOwner: false });
    expect(apiClient.post).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledWith("leave-session", {
      sessionId: "theirs",
    });
  });
});

describe("live updates", () => {
  test("a session-status-changed event marks the card as ended", async () => {
    const { result } = await renderSession();
    expect(socket.on).toHaveBeenCalledWith(
      "session-status-changed",
      expect.any(Function),
    );

    act(() =>
      socket.serverSends("session-status-changed", {
        sessionId: "pub",
        status: "ended",
      }),
    );

    expect(result.current.publicSessions[0].status).toBe("ended");
  });

  test("the listener is removed on unmount", async () => {
    const { unmount } = await renderSession();
    unmount();
    expect(socket.off).toHaveBeenCalledWith(
      "session-status-changed",
      expect.any(Function),
    );
  });
});

describe("session code cache", () => {
  test("keeps code per session, and returns null when there is none", async () => {
    const { result } = await renderSession();
    expect(result.current.getSessionCode("mine")).toBeNull();

    act(() => result.current.updateSessionCode("mine", "print(1)", "python"));

    expect(result.current.getSessionCode("mine")).toMatchObject({
      code: "print(1)",
      language: "python",
    });
    expect(result.current.getSessionCode("theirs")).toBeNull();
  });
});
