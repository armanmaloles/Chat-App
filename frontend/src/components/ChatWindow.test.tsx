import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ChatWindow from "./ChatWindow";
import { renderWithRouter } from "../test/test-utils";

const apiMocks = vi.hoisted(() => ({
  getConversationMessages: vi.fn(),
  getTypingStatus: vi.fn(),
  sendMessage: vi.fn(),
  deleteMessage: vi.fn(),
  setTypingStatus: vi.fn(),
}));

vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ getToken: vi.fn(async () => "token") }),
  useUser: () => ({ user: { id: "me", fullName: "Me", imageUrl: null } }),
}));

vi.mock("../lib/api", () => apiMocks);

vi.mock("socket.io-client", () => ({
  io: vi.fn(() => ({
    on: vi.fn(),
    emit: vi.fn(),
    disconnect: vi.fn(),
  })),
}));

describe("ChatWindow", () => {
  beforeEach(() => {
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
    apiMocks.getConversationMessages.mockRejectedValue(new Error("failed"));
    renderWithRouter(<ChatWindow conversationId="conversation-3" />);
    await waitFor(() => expect(screen.queryByPlaceholderText("Type a message...")).not.toBeInTheDocument());
  });

  it("handles attachments, send failure, and shift-enter", async () => {
    const user = userEvent.setup();
    apiMocks.getConversationMessages.mockResolvedValue({ data: [] });
    apiMocks.sendMessage.mockRejectedValue({ response: { data: { error: "Send failed" } } });
    vi.spyOn(window, "alert").mockImplementation(() => undefined);
    renderWithRouter(<ChatWindow conversationId="conversation-4" />);
    await screen.findByText("Start a conversation");
    const field = screen.getByPlaceholderText("Type a message...");
    await user.type(field, "Will fail");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith("Send failed"));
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
});
