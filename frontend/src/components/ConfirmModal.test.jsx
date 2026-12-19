import { describe, expect, test, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ConfirmModal from "./ConfirmModal";

const renderModal = (props = {}) => {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmModal
      title="End session?"
      message="Everyone will be sent back."
      confirmLabel="End session"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    />,
  );
  return { onConfirm, onCancel };
};

describe("ConfirmModal", () => {
  test("shows the title, message and confirm label", () => {
    renderModal();
    expect(
      screen.getByRole("heading", { name: /end session\?/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("Everyone will be sent back.")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "End session" }),
    ).toBeInTheDocument();
  });

  test("has a default title", () => {
    renderModal({ title: undefined });
    expect(
      screen.getByRole("heading", { name: /confirm action/i }),
    ).toBeInTheDocument();
  });

  test("the confirm button confirms", async () => {
    const { onConfirm, onCancel } = renderModal();
    await userEvent.click(screen.getByRole("button", { name: "End session" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  test("the cancel button cancels", async () => {
    const { onConfirm, onCancel } = renderModal();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  test("clicking outside the dialog cancels, clicking inside does not", async () => {
    const { onCancel } = renderModal();
    await userEvent.click(screen.getByText("Everyone will be sent back."));
    expect(onCancel).not.toHaveBeenCalled();

    // The overlay is the dialog's outer element.
    await userEvent.click(document.querySelector(".modal-overlay"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
