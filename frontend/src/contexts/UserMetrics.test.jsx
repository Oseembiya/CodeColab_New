import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { UserMetricsProvider, useUserMetrics } from "./UserMetrics";
import { useAuth } from "./Auth";
import { apiClient } from "../utils/api";

vi.mock("./Auth", () => ({ useAuth: vi.fn() }));
vi.mock("../utils/api", () => ({ apiClient: { get: vi.fn() } }));

const stats = {
  totalSessions: 2,
  collaborations: 1,
  linesOfCode: 30,
  hoursSpent: 1.5,
};

const renderMetrics = () =>
  renderHook(() => useUserMetrics(), { wrapper: UserMetricsProvider });

beforeEach(() => {
  vi.mocked(apiClient.get).mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("UserMetricsProvider", () => {
  test("signed out: no request, no metrics", async () => {
    vi.mocked(useAuth).mockReturnValue({ currentUser: null });
    const { result } = renderMetrics();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.metrics).toBeNull();
    expect(apiClient.get).not.toHaveBeenCalled();
  });

  test("signed in: loads the stats from the server", async () => {
    vi.mocked(useAuth).mockReturnValue({ currentUser: { uid: "alice" } });
    vi.mocked(apiClient.get).mockResolvedValue({
      data: { status: "success", data: stats },
    });

    const { result } = renderMetrics();

    await waitFor(() => expect(result.current.metrics).toEqual(stats));
    expect(apiClient.get).toHaveBeenCalledWith("/api/metrics");
    expect(result.current.loading).toBe(false);
  });

  test("a failed request shows zeros instead of crashing", async () => {
    vi.mocked(useAuth).mockReturnValue({ currentUser: { uid: "alice" } });
    vi.mocked(apiClient.get).mockRejectedValue(new Error("offline"));

    const { result } = renderMetrics();

    await waitFor(() =>
      expect(result.current.metrics).toEqual({
        totalSessions: 0,
        hoursSpent: 0,
        linesOfCode: 0,
        collaborations: 0,
      }),
    );
  });

  test("refreshMetrics fetches the latest values", async () => {
    vi.mocked(useAuth).mockReturnValue({ currentUser: { uid: "alice" } });
    vi.mocked(apiClient.get).mockResolvedValue({
      data: { status: "success", data: stats },
    });
    const { result } = renderMetrics();
    await waitFor(() => expect(result.current.metrics).toEqual(stats));

    const newer = { ...stats, linesOfCode: 31 };
    vi.mocked(apiClient.get).mockResolvedValue({
      data: { status: "success", data: newer },
    });
    await act(() => result.current.refreshMetrics());

    expect(result.current.metrics).toEqual(newer);
  });

  test("the hook outside its provider explains the mistake", () => {
    // React reports the thrown error as a window "error" event too; marking
    // it handled keeps the expected error out of the test output.
    const handled = (event) => event.preventDefault();
    window.addEventListener("error", handled);
    expect(() => renderHook(() => useUserMetrics())).toThrow(
      /UserMetricsProvider/,
    );
    window.removeEventListener("error", handled);
  });
});
