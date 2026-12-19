import { beforeEach, describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import ResetPassword from "./ResetPassword";
import { useAuth } from "../contexts/Auth";

vi.mock("../contexts/Auth", () => ({ useAuth: vi.fn() }));

const renderPage = (auth = {}, state) => {
  const value = {
    resetPassword: vi.fn(),
    clearMessages: vi.fn(),
    error: "",
    success: "",
    isLoading: false,
    ...auth,
  };
  vi.mocked(useAuth).mockReturnValue(value);
  render(
    <MemoryRouter initialEntries={[{ pathname: "/reset-password", state }]}>
      <ResetPassword />
    </MemoryRouter>,
  );
  return value;
};

describe("ResetPassword", () => {
  beforeEach(() => vi.mocked(useAuth).mockReset());

  test("sends the typed email address, without surrounding spaces", async () => {
    const { resetPassword } = renderPage();
    await userEvent.type(screen.getByLabelText("Email"), " ada@example.test ");
    await userEvent.click(
      screen.getByRole("button", { name: "Send reset link" }),
    );
    expect(resetPassword).toHaveBeenCalledExactlyOnceWith("ada@example.test");
  });

  test("an empty form is not sent", async () => {
    const { resetPassword } = renderPage();
    await userEvent.click(
      screen.getByRole("button", { name: "Send reset link" }),
    );
    expect(resetPassword).not.toHaveBeenCalled();
  });

  test("starts with the address typed on the login page", () => {
    renderPage({}, { email: "ada@example.test" });
    expect(screen.getByLabelText("Email")).toHaveValue("ada@example.test");
  });

  test("shows the result, and clears old messages when it opens", () => {
    const { clearMessages } = renderPage({ success: "Check your inbox" });
    expect(clearMessages).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Check your inbox");
  });

  test("cannot be sent twice while sending", () => {
    renderPage({ isLoading: true });
    expect(screen.getByRole("button", { name: "Sending..." })).toBeDisabled();
  });

  test("links back to the login page", () => {
    renderPage();
    expect(
      screen.getByRole("link", { name: "Back to sign in" }),
    ).toHaveAttribute("href", "/auth");
  });
});
