import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EditorToolbar from "./EditorToolbar";
import { LANGUAGES } from "../../utils/languages";

const renderToolbar = (props = {}) => {
  const handlers = {
    handleLanguageChange: vi.fn(),
    handleRunCode: vi.fn(),
    handleChallengeButtonClick: vi.fn(),
    onToggleVideoChat: vi.fn(),
    setShowEditorTools: vi.fn(),
    setShowChallengeDetailsModal: vi.fn(),
    toggleFullscreen: vi.fn(),
  };
  render(
    <EditorToolbar language="javascript" sessionId="abc" isRunning={false} {...handlers} {...props} />
  );
  return handlers;
};

describe("EditorToolbar", () => {
  test("offers every supported language and shows the current one", () => {
    renderToolbar({ language: "cpp" });
    const select = screen.getByRole("combobox");
    expect(select).toHaveValue("cpp");
    expect(screen.getAllByRole("option").map((o) => o.value)).toEqual(LANGUAGES.map((l) => l.id));
  });

  test("changing the language calls the handler", async () => {
    const { handleLanguageChange } = renderToolbar();
    await userEvent.selectOptions(screen.getByRole("combobox"), "python");
    expect(handleLanguageChange).toHaveBeenCalledTimes(1);
  });

  test("Run Code runs the code, and is disabled while running", async () => {
    const { handleRunCode } = renderToolbar();
    await userEvent.click(screen.getByRole("button", { name: /run code/i }));
    expect(handleRunCode).toHaveBeenCalledTimes(1);

    renderToolbar({ isRunning: true });
    expect(screen.getByRole("button", { name: /running/i })).toBeDisabled();
  });

  test("a collaborative session shows video and challenge buttons", () => {
    renderToolbar();
    expect(screen.getByRole("button", { name: /video call/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /challenges/i })).toBeInTheDocument();
  });

  test("the standalone editor hides them", () => {
    renderToolbar({ sessionId: "new" });
    expect(screen.queryByRole("button", { name: /video call/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /challenges/i })).not.toBeInTheDocument();
  });

  test("an active challenge is shown and opens its details", async () => {
    const { setShowChallengeDetailsModal } = renderToolbar({
      currentChallenge: { title: "Two Sum", difficulty: "Easy" },
    });
    await userEvent.click(screen.getByTitle("View challenge details"));
    expect(setShowChallengeDetailsModal).toHaveBeenCalledWith(true);
    expect(screen.getByRole("button", { name: /change challenge/i })).toBeInTheDocument();
  });
});
