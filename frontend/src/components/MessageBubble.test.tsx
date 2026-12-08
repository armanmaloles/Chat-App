import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MessageBubble from "./MessageBubble";

describe("MessageBubble", () => {
  it("displays received message content and sender", () => {
    render(<MessageBubble author="Ada" content="Hello" />);
    expect(screen.getByText("Ada")).toBeInTheDocument();
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });

  it("renders timestamp and distinguishes own messages", () => {
    const { container } = render(
      <MessageBubble author="You" content="Own message" isOwn createdAt="2024-01-01T12:30:00Z" />,
    );
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(container.querySelector(".message-thread--own")).toBeInTheDocument();
  });

  it("supports deleted state and delete action", async () => {
    const onDelete = vi.fn();
    const user = userEvent.setup();
    render(<MessageBubble author="You" content="Old" isOwn onDelete={onDelete} />);
    await user.click(screen.getByRole("button", { name: "Delete message" }));
    expect(onDelete).toHaveBeenCalledOnce();

    render(<MessageBubble author="You" content="" deleted />);
    expect(screen.getByText("Message deleted")).toBeInTheDocument();
  });

  it("renders image, video, and document attachments", () => {
    render(
      <MessageBubble
        author="Ada"
        content=""
        attachments={[
          { kind: "image", mimeType: "image/png", fileName: "photo.png", fileSize: 2048, dataUrl: "image-data", extension: "png" },
          { kind: "video", mimeType: "video/mp4", fileName: "clip.mp4", fileSize: 4096, dataUrl: "video-data", extension: "mp4" },
          { kind: "document", mimeType: "application/pdf", fileName: "notes.pdf", fileSize: 1024, dataUrl: "pdf-data", extension: "pdf" },
        ]}
      />,
    );
    expect(screen.getByAltText("photo.png")).toHaveClass(
      "message-bubble__media",
      "message-bubble__media--image",
    );
    expect(document.querySelector("video")).toHaveClass(
      "message-bubble__media",
      "message-bubble__media--video",
    );
    expect(screen.getByRole("link", { name: /notes\.pdf/i })).toBeInTheDocument();
  });

  it("opens a larger image preview and closes it with Escape or the close button", async () => {
    const user = userEvent.setup();
    render(
      <MessageBubble
        author="Ada"
        content=""
        attachments={[
          { kind: "image", mimeType: "image/png", fileName: "photo.png", fileSize: 2048, dataUrl: "image-data", extension: "png" },
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "View larger image: photo.png" }));
    expect(screen.getByRole("dialog", { name: "Image preview: photo.png" })).toBeInTheDocument();
    expect(screen.getAllByAltText("photo.png")).toHaveLength(2);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Image preview: photo.png" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "View larger image: photo.png" }));
    await user.click(screen.getByRole("button", { name: "Close preview" }));
    expect(screen.queryByRole("dialog", { name: "Image preview: photo.png" })).not.toBeInTheDocument();
  });

  it("handles missing optional properties", () => {
    const { rerender } = render(<MessageBubble author="" content="" />);
    expect(screen.queryByText("Message deleted")).not.toBeInTheDocument();
    rerender(<MessageBubble author="Ada" content="" avatarUrl="https://example.com/avatar.png" showAuthor={false} />);
    expect(document.querySelector('img[src="https://example.com/avatar.png"]')).toBeInTheDocument();
  });

  it("renders system messages and old dates", () => {
    render(
      <MessageBubble
        author="System"
        content="Ada joined the group"
        isSystemMessage
        createdAt="2020-01-01T12:30:00Z"
      />,
    );
    expect(screen.getByText("Ada joined the group")).toBeInTheDocument();
    expect(screen.queryByText("System")).not.toBeInTheDocument();
  });

  it("renders avatar initials when no image is available", () => {
    render(<MessageBubble author="Ada" content="Hello" />);
    expect(screen.getByText("A")).toBeInTheDocument();
    expect(screen.queryByText("Message deleted")).not.toBeInTheDocument();
  });
});
