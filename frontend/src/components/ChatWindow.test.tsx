import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ChatWindow from "./ChatWindow";
import { renderWithRouter } from "../test/test-utils";

const apiMocks = vi.hoisted(() => ({
  getConversationMessages: vi.fn(),
  getTypingStatus: vi.fn(),
  sendMessage: vi.fn(),
  deleteMessage: vi.fn(),
  downloadMessageAttachment: vi.fn(),
  previewMessageAttachment: vi.fn(),
  setTypingStatus: vi.fn(),
  getToken: vi.fn(async () => "token"),
}));

const socketMocks = vi.hoisted(() => {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  return {
    listeners,
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) =>
      listeners.set(event, listener),
    ),
    emit: vi.fn(),
    disconnect: vi.fn(),
  };
});

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: apiMocks.getToken }),
  useUser: () => ({ user: { id: "me", fullName: "Me", imageUrl: null } }),
}));

vi.mock("../lib/api", () => apiMocks);

vi.mock("socket.io-client", () => ({
  io: vi.fn(() => socketMocks),
}));

describe("ChatWindow", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    socketMocks.listeners.clear();
    socketMocks.on.mockClear();
    socketMocks.emit.mockClear();
    socketMocks.disconnect.mockClear();
    apiMocks.getConversationMessages.mockResolvedValue({
      data: [
        { id: "1", content: "Hello", sender: { id: "other", name: "Ada" }, createdAt: "2024-01-01T12:00:00Z" },
      ],
    });
    apiMocks.getTypingStatus.mockResolvedValue({ data: [] });
  });

  it("renders a conversation and messages", async () => {
    renderWithRouter(<ChatWindow conversationId="conversation-1" />);
    expect(await screen.findByText("Hello")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Type a message...")).toBeInTheDocument();
  });

  it("requests and opens a document page preview", async () => {
    const user = userEvent.setup();
    apiMocks.getConversationMessages.mockResolvedValueOnce({
      data: [
        {
          id: "document-message",
          content: JSON.stringify({
            attachments: [
              {
                kind: "document",
                mimeType: "application/pdf",
                fileName: "report.pdf",
                fileSize: 1024,
                dataUrl: "",
                url: "https://res.cloudinary.com/demo/image/upload/report.pdf",
                extension: "pdf",
              },
            ],
          }),
          sender: { id: "other", name: "Ada" },
          createdAt: "2024-01-01T12:00:00Z",
        },
      ],
    });
    apiMocks.previewMessageAttachment.mockResolvedValueOnce({
      data: undefined,
    });

    renderWithRouter(<ChatWindow conversationId="conversation-preview" />);
    await user.click(await screen.findByRole("button", { name: "Preview pages" }));

    expect(apiMocks.previewMessageAttachment).toHaveBeenCalledWith(
      "document-message",
      0,
      "token",
    );
    expect(await screen.findByRole("dialog", { name: "Pages preview: report.pdf" })).toBeInTheDocument();
  });

  it("joins the conversation room after the socket connects", async () => {
    renderWithRouter(<ChatWindow conversationId="conversation-join" />);
    await waitFor(() => expect(socketMocks.listeners.has("connect")).toBe(true));

    socketMocks.listeners.get("connect")?.();

    expect(socketMocks.emit).toHaveBeenCalledWith("join", "conversation-join");
  });

  it("scrolls to the latest message after opening a conversation", async () => {
    type MessageResponse = {
      data: Array<{
        id: string;
        content: string;
        sender: { id: string; name: string };
        createdAt: string;
      }>;
    };
    let resolveMessageResponse!: (response: MessageResponse) => void;
    apiMocks.getConversationMessages.mockImplementationOnce(
      () =>
        new Promise<MessageResponse>((resolve) => {
          resolveMessageResponse = resolve;
        }),
    );

    renderWithRouter(<ChatWindow conversationId="conversation-latest" />);
    await waitFor(() =>
      expect(apiMocks.getConversationMessages).toHaveBeenCalled(),
    );
    await new Promise<void>((resolve) =>
      window.requestAnimationFrame(() => resolve()),
    );

    const scrollIntoView = vi.mocked(Element.prototype.scrollIntoView);
    scrollIntoView.mockClear();
    resolveMessageResponse({
      data: [
        {
          id: "latest",
          content: "Latest message",
          sender: { id: "other", name: "Ada" },
          createdAt: "2024-01-01T12:02:00Z",
        },
        {
          id: "older",
          content: "Older message",
          sender: { id: "other", name: "Ada" },
          createdAt: "2024-01-01T12:01:00Z",
        },
      ],
    });

    expect(await screen.findByText("Latest message")).toBeInTheDocument();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it("renders the empty state and sends a message", async () => {
    const user = userEvent.setup();
    apiMocks.getConversationMessages.mockResolvedValue({ data: [] });
    apiMocks.sendMessage.mockResolvedValue({
      data: { id: "2", content: "Sent", sender: { id: "me", name: "Me" }, createdAt: "2024-01-01T12:01:00Z" },
    });
    renderWithRouter(<ChatWindow conversationId="conversation-2" />);
    expect(await screen.findByText("Start a conversation")).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText("Type a message..."), "Sent");
    await user.click(screen.getByRole("button", { name: "Send message" }));
    await waitFor(() => expect(apiMocks.sendMessage).toHaveBeenCalled());
  });

  it("handles message load errors as an unloaded conversation", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    apiMocks.getConversationMessages.mockRejectedValue(new Error("failed"));
    renderWithRouter(<ChatWindow conversationId="conversation-3" />);
    await waitFor(() => expect(screen.queryByPlaceholderText("Type a message...")).not.toBeInTheDocument());
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to load messages",
      expect.any(Error),
    );
  });

  it("handles attachments, send failure, and shift-enter", async () => {
    const user = userEvent.setup();
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    apiMocks.getConversationMessages.mockResolvedValue({ data: [] });
    apiMocks.sendMessage.mockRejectedValue({ response: { data: { error: "Send failed" } } });
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
    renderWithRouter(<ChatWindow conversationId="conversation-4" />);
    await screen.findByText("Start a conversation");
    const field = screen.getByPlaceholderText("Type a message...");
    await user.type(field, "Will fail");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Send failed"));
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to send message",
      expect.objectContaining({ response: expect.any(Object) }),
    );
  });

  it("handles JSON text and deleted message payloads", async () => {
    apiMocks.getConversationMessages.mockResolvedValue({
      data: [
        { id: "json", content: JSON.stringify({ text: "JSON message", attachments: [{ kind: "image", mimeType: "image/png", fileName: "a.png", fileSize: 12, dataUrl: "data:image/png,x" }] }), sender: { id: "other", name: "Ada" } },
        { id: "deleted", content: JSON.stringify({ deleted: true, deletedByName: "Ada" }), sender: { id: "me", name: "Me" } },
      ],
    });
    renderWithRouter(<ChatWindow conversationId="conversation-5" isGroupConversation />);
    expect(await screen.findByText("JSON message")).toBeInTheDocument();
    expect(screen.getByText("Message deleted")).toBeInTheDocument();
  });

  it("deletes own messages", async () => {
    const user = userEvent.setup();
    apiMocks.getConversationMessages.mockResolvedValue({
      data: [{ id: "1", content: "Own", sender: { id: "me", name: "Me" } }],
    });
    apiMocks.deleteMessage.mockResolvedValue({ data: { content: JSON.stringify({ deleted: true }) } });
    renderWithRouter(<ChatWindow conversationId="conversation-6" />);
    await screen.findByText("Own");
    await user.click(screen.getByRole("button", { name: "Delete message" }));
    await waitFor(() => expect(apiMocks.deleteMessage).toHaveBeenCalledWith("1", "token"));
    await waitFor(() => expect(apiMocks.deleteMessage).toHaveReturned());
  });

  it("handles file selection and remove attachment", async () => {
    const user = userEvent.setup();
    apiMocks.getConversationMessages.mockResolvedValue({ data: [] });
    renderWithRouter(<ChatWindow conversationId="conversation-file" />);
    await screen.findByText("Start a conversation");
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["image"], "photo.png", { type: "image/png" });
    await user.upload(input, file);
    expect(await screen.findByText("photo.png")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove attachment" }));
    expect(screen.queryByText("photo.png")).not.toBeInTheDocument();
  });

  it("sends selected files with only API-supported attachment fields", async () => {
    const user = userEvent.setup();
    const file = new File(["signature"], "e-sig.png", { type: "image/png" });
    apiMocks.getConversationMessages.mockResolvedValue({ data: [] });
    apiMocks.sendMessage.mockResolvedValue({
      data: {
        id: "file-message",
        content: "",
        sender: { id: "me", name: "Me" },
        createdAt: "2024-01-01T12:01:00Z",
      },
    });
    renderWithRouter(<ChatWindow conversationId="conversation-file-send" />);

    await screen.findByPlaceholderText("Type a message...");
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, file);
    await screen.findByText("e-sig.png");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    await waitFor(() =>
      expect(apiMocks.sendMessage).toHaveBeenCalledWith(
        "conversation-file-send",
        {
          senderId: "me",
          content: "",
          attachments: [
            {
              fileName: "e-sig.png",
              mimeType: "image/png",
              fileSize: file.size,
              dataUrl: expect.stringMatching(/^data:image\/png;base64,/),
            },
          ],
        },
        "token",
      ),
    );
  });

  it("does not send empty drafts and supports typing status", async () => {
    const user = userEvent.setup();
    apiMocks.getConversationMessages.mockResolvedValue({ data: [] });
    renderWithRouter(<ChatWindow conversationId="conversation-typing" />);
    await screen.findByText("Start a conversation");
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(apiMocks.sendMessage).not.toHaveBeenCalled();
    await user.type(screen.getByPlaceholderText("Type a message..."), "Hi");
    await waitFor(() => expect(apiMocks.setTypingStatus).toHaveBeenCalled());
  });

  it("shows no input until a conversation loads", () => {
    renderWithRouter(<ChatWindow />);
    expect(screen.queryByPlaceholderText("Type a message...")).not.toBeInTheDocument();
  });

  it("loads older messages when scrolled to the top", async () => {
    apiMocks.getConversationMessages
      .mockResolvedValueOnce({
        data: {
          data: [
            { id: "2", content: "Newer", sender: { id: "other", name: "Ada" }, createdAt: "2024-01-01T12:02:00Z" },
            { id: "1", content: "Older", sender: { id: "other", name: "Ada" }, createdAt: "2024-01-01T12:01:00Z" },
          ],
          pagination: { limit: 20, hasMore: true, nextCursor: "next-cursor" },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: [
            { id: "0", content: "Oldest", sender: { id: "other", name: "Ada" }, createdAt: "2024-01-01T12:00:00Z" },
          ],
          pagination: { limit: 20, hasMore: false, nextCursor: null },
        },
      });

    renderWithRouter(<ChatWindow conversationId="conversation-scroll" />);
    expect(await screen.findByText("Older")).toBeInTheDocument();
    const container = document.querySelector(".chat-window__messages");
    expect(container).not.toBeNull();
    Object.defineProperty(container, "scrollTop", { value: 0, writable: true });
    Object.defineProperty(container, "scrollHeight", { value: 100, configurable: true });
    fireEvent.scroll(container as Element);

    await waitFor(() => {
      expect(apiMocks.getConversationMessages).toHaveBeenCalledWith(
        "conversation-scroll",
        "token",
        { limit: 20, cursor: "next-cursor" },
      );
    });
    expect(await screen.findByText("Oldest")).toBeInTheDocument();
  });

  it("handles socket-created, socket-typing, and duplicate messages", async () => {
    renderWithRouter(<ChatWindow conversationId="conversation-socket" />);
    await waitFor(() => expect(socketMocks.listeners.has("message.created")).toBe(true));

    socketMocks.listeners.get("message.created")?.({
      id: "socket-1",
      content: JSON.stringify({ text: "Socket hello", attachments: [{ kind: "document", fileName: "report.pdf", mimeType: "application/pdf", fileSize: 5, dataUrl: "", url: "/report.pdf" }] }),
      sender: { id: "other", name: "Ada" },
      conversation: { id: "conversation-socket" },
    });
    expect(await screen.findByText("Socket hello")).toBeInTheDocument();

    socketMocks.listeners.get("message.created")?.({
      id: "socket-1",
      content: "Duplicate",
      conversation: { id: "conversation-socket" },
    });
    expect(screen.queryByText("Duplicate")).not.toBeInTheDocument();

    socketMocks.listeners.get("typing.updated")?.([
      { userId: "other", userName: "Ada" },
      { userId: "me", userName: "Me" },
    ]);
    expect(await screen.findByText("Ada is typing…")).toBeInTheDocument();
  });

  it("rejects unsupported and oversized attachments", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
    apiMocks.getConversationMessages.mockResolvedValue({ data: [] });
    renderWithRouter(<ChatWindow conversationId="conversation-invalid-files" />);
    await screen.findByPlaceholderText("Type a message...");
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    const user = userEvent.setup();

    await user.upload(
      input,
      new File(["bad"], "bad.exe", { type: "application/x-msdownload" }),
    );
    await user.upload(
      input,
      new File([new Uint8Array(10 * 1024 * 1024 + 1)], "large.pdf", { type: "application/pdf" }),
    );

    await waitFor(() =>
      expect(window.alert).toHaveBeenCalledWith(
        "Please choose a supported file smaller than 10MB.",
      ),
    );
    expect(consoleError).toHaveBeenCalledWith(
      "Failed to prepare attachment",
      expect.any(Error),
    );
  });

  it("handles typing status and delete failures", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    apiMocks.getConversationMessages.mockResolvedValue({
      data: [{ id: "own", content: "Own", sender: { id: "me", name: "Me" } }],
    });
    apiMocks.getTypingStatus.mockRejectedValue(new Error("typing unavailable"));
    apiMocks.setTypingStatus.mockRejectedValue(new Error("typing update failed"));
    apiMocks.deleteMessage.mockRejectedValue(new Error("delete failed"));

    const user = userEvent.setup();
    renderWithRouter(<ChatWindow conversationId="conversation-failures" />);
    await screen.findByText("Own");
    await user.type(screen.getByPlaceholderText("Type a message..."), "Hi");
    await user.click(screen.getByRole("button", { name: "Delete message" }));
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to delete message",
        expect.any(Error),
      ),
    );
  });
});
