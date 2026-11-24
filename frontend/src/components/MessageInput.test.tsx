import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MessageInput from "./MessageInput";

describe("MessageInput", () => {
  it("allows typing and sends on button click", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const onSend = vi.fn();
    const { rerender } = render(<MessageInput value="" onChange={onChange} onSend={onSend} />);

    const field = screen.getByPlaceholderText("Type a message...");
    await user.type(field, "Hello");
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.calls.map((call) => call[0])).toEqual(["H", "e", "l", "l", "o"]);

    rerender(<MessageInput value="Hello" onChange={onChange} onSend={onSend} />);
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(onSend).toHaveBeenCalledOnce();
  });

  it("sends on Enter but not on Shift+Enter", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    render(<MessageInput value="Hello" onChange={vi.fn()} onSend={onSend} />);
    const field = screen.getByPlaceholderText("Type a message...");

    await user.type(field, "{Enter}");
    expect(onSend).toHaveBeenCalledOnce();
    await user.type(field, "{Shift>}{Enter}{/Shift}");
    expect(onSend).toHaveBeenCalledOnce();
  });

  it("supports file selection and attachment removal", async () => {
    const user = userEvent.setup();
    const onFileSelect = vi.fn();
    const onRemoveAttachment = vi.fn();
    const file = new File(["hello"], "hello.pdf", { type: "application/pdf" });
    const { container } = render(
      <MessageInput
        value=""
        onChange={vi.fn()}
        onSend={vi.fn()}
        onFileSelect={onFileSelect}
        pendingAttachments={[{ kind: "document", mimeType: "application/pdf", fileName: "hello.pdf", fileSize: 5, dataUrl: "data:", extension: "pdf" }]}
        onRemoveAttachment={onRemoveAttachment}
      />,
    );

    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, file);
    expect(onFileSelect).toHaveBeenCalledWith([file]);
    await user.click(screen.getByRole("button", { name: "Remove attachment" }));
    expect(onRemoveAttachment).toHaveBeenCalledWith(0);
  });

  it("disables controls while sending", () => {
    render(<MessageInput value="Hello" onChange={vi.fn()} onSend={vi.fn()} disabled isSending />);
    expect(screen.getByPlaceholderText("Type a message...")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sending message" })).toBeDisabled();
  });
});
