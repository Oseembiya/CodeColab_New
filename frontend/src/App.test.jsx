// Routing: which page each URL shows, signed in or out. The pages themselves
// are replaced by stubs, so this tests App.jsx only (and stays fast: no
// Monaco, Fabric or PeerJS in jsdom).
import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import App from "./App";
import { useAuth } from "./contexts/Auth";

vi.mock("./contexts/Auth", () => ({ useAuth: vi.fn() }));

// vi.mock calls are moved to the top of the file before anything else runs,
// so the helpers they use must be created with vi.hoisted.
const { passThrough, stub } = vi.hoisted(() => ({
  passThrough: ({ children }) => children,
  stub: (name) => ({ default: () => <h1>{name} page</h1> }),
}));
vi.mock("./contexts/Socket", () => ({ SocketProvider: passThrough }));
vi.mock("./contexts/UserMetrics", () => ({ UserMetricsProvider: passThrough }));
vi.mock("./contexts/Session", () => ({ SessionProvider: passThrough }));
vi.mock("./components/layout/Sidebar", () => ({
  default: () => <nav>Sidebar</nav>,
}));

vi.mock("./pages/Dashboard", () => stub("Dashboard"));
vi.mock("./pages/Login", () => stub("Login"));
vi.mock("./pages/ResetPassword", () => stub("Reset password"));
vi.mock("./pages/Demo", () => stub("Demo"));
vi.mock("./pages/Profile", () => stub("Profile"));
vi.mock("./pages/Session", () => stub("Session"));
vi.mock("./pages/Whiteboard", () => stub("Whiteboard"));
vi.mock("./pages/StandaloneEditor", () => stub("Standalone editor"));
vi.mock("./pages/StandaloneWhiteboard", () => stub("Standalone whiteboard"));
vi.mock("./pages/LiveSessions", () => stub("Live sessions"));

const visit = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("signed out", () => {
  beforeEach(() => vi.mocked(useAuth).mockReturnValue({ currentUser: null }));

  test.each([
    "/dashboard",
    "/profile",
    "/sessions",
    "/session/abc",
    "/whiteboard/abc",
  ])("%s redirects to the login page", (path) => {
    visit(path);
    expect(heading()).toBe("Login page");
  });

  test("/ goes to the login page", () => {
    visit("/");
    expect(heading()).toBe("Login page");
  });

  test.each([
    ["/standalone-editor", "Standalone editor page"],
    ["/standalone-whiteboard", "Standalone whiteboard page"],
    ["/demo", "Demo page"],
    ["/reset-password", "Reset password page"],
  ])("%s is public", (path, page) => {
    visit(path);
    expect(heading()).toBe(page);
  });

  test("no sidebar", () => {
    visit("/standalone-editor");
    expect(screen.queryByText("Sidebar")).not.toBeInTheDocument();
  });
});

describe("signed in", () => {
  beforeEach(() =>
    vi.mocked(useAuth).mockReturnValue({ currentUser: { uid: "alice" } }),
  );

  test.each([
    ["/", "Dashboard page"],
    ["/auth", "Dashboard page"],
    ["/reset-password", "Dashboard page"],
    ["/dashboard", "Dashboard page"],
    ["/sessions", "Live sessions page"],
    ["/session/abc", "Session page"],
    ["/whiteboard/abc", "Whiteboard page"],
    ["/profile", "Profile page"],
  ])("%s shows the %s", (path, page) => {
    visit(path);
    expect(heading()).toBe(page);
  });

  test("old 'new' URLs go to the standalone pages", () => {
    visit("/session/new");
    expect(heading()).toBe("Standalone editor page");
  });

  test("shows the sidebar", () => {
    visit("/dashboard");
    expect(screen.getByText("Sidebar")).toBeInTheDocument();
  });
});
