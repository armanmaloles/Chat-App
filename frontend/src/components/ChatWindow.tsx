import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth, useUser } from "@clerk/clerk-react";
import {
  getConversationMessages,
  sendMessage,
  deleteMessage,
  downloadMessageAttachment,
  previewMessageAttachment,
  setTypingStatus,
  getTypingStatus,
} from "../lib/api";
import { io, type Socket } from "socket.io-client";
import MessageBubble from "./MessageBubble";
import MessageInput from "./MessageInput";
import DocumentPreview from "./DocumentPreview";

type MessageAttachment = {
  kind: "image" | "video" | "document";
  mimeType: string;
  fileName: string;
  fileSize: number;
  dataUrl: string;
  url?: string;
  extension: string;
};

type BackendMessage = {
  id: string;
  content: string;
  createdAt?: string;
  sender?: {
    id?: string;
    name?: string | null;
    imageUrl?: string | null;
  };
};

type ChatMessage = {
  id: string;
  author: string;
  content: string;
  senderId: string;
  avatarUrl?: string | null;
  attachments?: MessageAttachment[];
  createdAt?: string;
  deleted?: boolean;
  deletedByName?: string;
  isSystemMessage?: boolean;
};

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const parseMessagePayload = (content: string) => {
  if (!content) {
      return {
        text: "",
        attachments: undefined as MessageAttachment[] | undefined,
        deleted: false,
        deletedByName: undefined,
      };
    }

    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === "object") {
        if (parsed.deleted) {
          return {
            text: "",
            attachments: undefined as MessageAttachment[] | undefined,
            deleted: true,
            deletedByName: typeof parsed.deletedByName === "string" ? parsed.deletedByName : undefined,
          };
        }

        const rawAttachments = Array.isArray(parsed.attachments)
          ? parsed.attachments
          : parsed.attachment
          ? [parsed.attachment]
          : undefined;

        const attachments = rawAttachments?.map(
          (attachment: MessageAttachment & { extension?: string }) => {
            const extensionFromName = attachment.fileName?.split(".").pop()?.toLowerCase() ?? "";
            return {
              ...attachment,
              kind: attachment.kind ?? getAttachmentKind(attachment.mimeType),
              extension: attachment.extension ?? extensionFromName,
              fileSize: attachment.fileSize ?? 0,
              dataUrl: attachment.dataUrl ?? "",
              url: attachment.url,
              mimeType: attachment.mimeType ?? "",
              fileName: attachment.fileName ?? "file",
            };
          },
        );

        return {
          text: typeof parsed.text === "string" ? parsed.text : "",
          attachments,
          deleted: false,
          deletedByName: undefined,
        };
      }
    } catch {
      // Fall back to plain text content.
    }

    return {
      text: content,
      attachments: undefined as MessageAttachment[] | undefined,
      deleted: false,
      deletedByName: undefined,
    };
  };

const getAttachmentKind = (mimeType: string) => {
  if (!mimeType) return "document" as const;
  if (mimeType.startsWith("image/")) return "image" as const;
  if (mimeType.startsWith("video/")) return "video" as const;
  return "document" as const;
};

const isSystemMessageContent = (content: string): boolean => {
  return /(.+\s)?(joined|left)\s(the\s)?group/.test(content);
};

type SocketMessage = BackendMessage & {
  conversation?: { id?: string };
  conversationId?: string;
};

const ChatWindow = ({
  conversationId,
  isGroupConversation = false,
}: {
  conversationId?: string;
  isGroupConversation?: boolean;
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [documentPreview, setDocumentPreview] = useState<{
    requestId: number;
    fileName: string;
    data?: Blob;
  } | null>(null);
  const [draft, setDraft] = useState("");
  const [pendingAttachmentsByConversation, setPendingAttachmentsByConversation] = useState<Record<string, MessageAttachment[]>>({});
  const [isSending, setIsSending] = useState(false);
  const [isConversationLoaded, setIsConversationLoaded] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextMessageCursor, setNextMessageCursor] = useState<string | null>(null);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [typingUsers, setTypingUsers] = useState<Array<{ userId: string; userName: string }>>([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const isLoadingOlderRef = useRef(false);
  const typingDebounceRef = useRef<number | null>(null);
  const { getToken } = useAuth();
  const { user } = useUser();
  const socketRef = useRef<Socket | null>(null);
  const previewRequestRef = useRef(0);

  const markConversationRead = (conversationId?: string) => {
    if (!conversationId) return;
    const now = new Date().toISOString();
    localStorage.setItem(`chatApp:conversation:read:${conversationId}`, now);
    window.dispatchEvent(new Event("conversationRead"));
  };

  const prevConversationIdRef = useRef<string | undefined>(undefined);

  const getDraftKey = (id?: string) => `chatApp:draft:${id}`;

  const saveDraft = useCallback((id?: string, text: string = "") => {
    if (!id) return;
    localStorage.setItem(getDraftKey(id), text);
  }, []);

  const loadDraft = useCallback((id?: string) => {
    if (!id) return "";
    return localStorage.getItem(getDraftKey(id)) || "";
  }, []);

  useEffect(() => {
    // Save previous conversation's draft
    if (prevConversationIdRef.current) {
      saveDraft(prevConversationIdRef.current, draft);
    }

    // Load current conversation's draft asynchronously to avoid synchronous state update in effect.
    const newDraft = loadDraft(conversationId);
    const timeoutId = window.setTimeout(() => setDraft(newDraft), 0);

    // Update ref
    prevConversationIdRef.current = conversationId;

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [conversationId, draft, loadDraft, saveDraft]);

  const currentPendingAttachments = conversationId ? pendingAttachmentsByConversation[conversationId] || [] : [];

  const setCurrentPendingAttachments = (attachments: MessageAttachment[]) => {
    if (!conversationId) return;
    setPendingAttachmentsByConversation((current) => ({
      ...current,
      [conversationId]: attachments,
    }));
  };

  useEffect(() => {
    // Save draft to localStorage whenever it changes
    saveDraft(conversationId, draft);
  }, [draft, conversationId, saveDraft]);

  useEffect(() => {
    const loadMessages = async () => {
      if (!conversationId) {
        setIsConversationLoaded(false);
        return;
      }
      setIsConversationLoaded(false);
      setHasMoreMessages(false);
      setNextMessageCursor(null);
      setIsLoadingOlder(false);
      isLoadingOlderRef.current = false;

      try {
        const token = await getToken();
        const messagesResponse = await getConversationMessages(
          conversationId,
          token,
          { limit: 20 },
        );

        const responseData = messagesResponse.data as
          | BackendMessage[]
          | { data?: BackendMessage[]; pagination?: { hasMore?: boolean; nextCursor?: string | null } };
        const rawMessages = Array.isArray(responseData)
          ? responseData
          : responseData.data ?? [];
        const pagination = !Array.isArray(responseData)
          ? responseData.pagination
          : undefined;

        setMessages(
          [...rawMessages]
            .reverse()
            .map((message: BackendMessage) => {
              const parsedContent = parseMessagePayload(message.content);
              return {
                id: message.id,
                author:
                  message.sender?.id === user?.id
                    ? "You"
                    : message.sender?.name || "Unknown",
                content: parsedContent.text,
                senderId: message.sender?.id || "",
                avatarUrl: message.sender?.imageUrl ?? null,
                attachments: parsedContent.attachments,
                createdAt: message.createdAt,
                deleted: parsedContent.deleted,
                deletedByName: parsedContent.deletedByName,
                isSystemMessage: isSystemMessageContent(parsedContent.text),
              };
            })
            .filter((msg: ChatMessage, index: number, self: ChatMessage[]) => index === self.findIndex((m) => m.id === msg.id)),
        );
        setHasMoreMessages(pagination?.hasMore ?? false);
        setNextMessageCursor(pagination?.nextCursor ?? null);

        try {
          const typingResponse = await getTypingStatus(conversationId, token);
          setTypingUsers(
            typingResponse.data.filter(
              (typingUser: { userId: string }) =>
                typingUser.userId !== user?.id,
            ),
          );
        } catch (typingError) {
          console.warn("Failed to load typing status", typingError);
          setTypingUsers([]);
        }

        setIsConversationLoaded(true);
        markConversationRead(conversationId);
      } catch (error) {
        console.error("Failed to load messages", error);
        setIsConversationLoaded(false);
      }
    };

    void loadMessages();
    return () => {
    };
  }, [conversationId, getToken, user?.id]);

  useEffect(() => {
    const API_URL = import.meta.env.VITE_API_URL;
    const WS_URL = API_URL.replace(/\/api\/?$/, "");

    const socket = io(WS_URL, {
      withCredentials: true,
      auth: (callback) => {
        void getToken().then(
          (token) => callback({ token: token ?? "" }),
          (error: unknown) => {
            console.error("Failed to authenticate socket", error);
            callback({ token: "" });
          },
        );
      },
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      if (conversationId) {
        socket.emit("join", conversationId);
      }
    });

    socket.on("message.created", (message: SocketMessage) => {
      if (!message) return;
      const conversationIdFromMsg = message.conversation?.id || message.conversationId;
      if (!conversationId || conversationIdFromMsg !== conversationId) return;

      const parsedContent = parseMessagePayload(message.content || "");
      const newChatMessage: ChatMessage = {
        id: message.id,
        author: message.sender?.id === user?.id ? "You" : message.sender?.name || "Unknown",
        content: parsedContent.text,
        senderId: message.sender?.id || "",
        avatarUrl: message.sender?.imageUrl ?? null,
        attachments: parsedContent.attachments,
        createdAt: message.createdAt,
      };

      setMessages((current) => {
        // prevent duplicates
        if (current.find((m) => m.id === newChatMessage.id)) return current;
        return [...current, newChatMessage];
      });

      window.dispatchEvent(new CustomEvent("newIncomingMessage"));
    });

    socket.on("typing.updated", (typingUsersPayload: Array<{ userId: string; userName: string }>) => {
      if (!conversationId) return;
      setTypingUsers(typingUsersPayload.filter((t) => t.userId !== user?.id));
    });

    return () => {
      try {
        socket.disconnect();
      } catch (error) {
        console.error("Failed to disconnect socket", error);
      }
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [getToken, user?.id, conversationId]);

  const loadOlderMessages = useCallback(async () => {
    if (
      !conversationId ||
      !hasMoreMessages ||
      !nextMessageCursor ||
      isLoadingOlderRef.current
    ) {
      return;
    }

    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);
    const container = messagesContainerRef.current;
    const previousHeight = container?.scrollHeight ?? 0;

    try {
      const token = await getToken();
      const response = await getConversationMessages(
        conversationId,
        token,
        { limit: 20, cursor: nextMessageCursor },
      );
      const rawMessages = (response.data as {
        data?: BackendMessage[];
        pagination?: { hasMore?: boolean; nextCursor?: string | null };
      }).data ?? [];
      const pagination = (response.data as {
        pagination?: { hasMore?: boolean; nextCursor?: string | null };
      }).pagination;
      const olderMessages = [...rawMessages]
        .reverse()
        .map((message: BackendMessage) => {
          const parsedContent = parseMessagePayload(message.content);
          return {
            id: message.id,
            author:
              message.sender?.id === user?.id
                ? "You"
                : message.sender?.name || "Unknown",
            content: parsedContent.text,
            senderId: message.sender?.id || "",
            avatarUrl: message.sender?.imageUrl ?? null,
            attachments: parsedContent.attachments,
            createdAt: message.createdAt,
            deleted: parsedContent.deleted,
            deletedByName: parsedContent.deletedByName,
            isSystemMessage: isSystemMessageContent(parsedContent.text),
          };
        });

      setMessages((current) => {
        const existingIds = new Set(current.map((message) => message.id));
        return [
          ...olderMessages.filter((message) => !existingIds.has(message.id)),
          ...current,
        ];
      });
      setHasMoreMessages(pagination?.hasMore ?? false);
      setNextMessageCursor(pagination?.nextCursor ?? null);

      requestAnimationFrame(() => {
        if (container) {
          const heightDifference = container.scrollHeight - previousHeight;
          container.scrollTop += heightDifference;
        }
      });
    } catch (error) {
      console.error("Failed to load older messages", error);
    } finally {
      isLoadingOlderRef.current = false;
      setIsLoadingOlder(false);
    }
  }, [
    conversationId,
    getToken,
    hasMoreMessages,
    nextMessageCursor,
    user?.id,
  ]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  };

  useEffect(() => {
    if (isConversationLoaded) {
      requestAnimationFrame(() => scrollToBottom());
    }
  }, [isConversationLoaded, currentPendingAttachments.length]);

  const updateTypingStatus = async (typing: boolean) => {
    if (!conversationId || !user?.id) return;

    try {
      const token = await getToken();
      await setTypingStatus(
        conversationId,
        { userId: user.id, isTyping: typing },
        token,
      );
    } catch (error) {
      console.error("Failed to update typing status", error);
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);

    if (!conversationId || !user?.id) return;

    updateTypingStatus(true);

    if (typingDebounceRef.current) {
      window.clearTimeout(typingDebounceRef.current);
    }

    typingDebounceRef.current = window.setTimeout(() => {
      void updateTypingStatus(false);
      typingDebounceRef.current = null;
    }, 1500);
  };

  const readFileAsAttachment = (file: File): Promise<MessageAttachment> =>
    new Promise((resolve, reject) => {
      const allowedMimeTypes = [
        "image/png",
        "image/jpeg",
        "image/jpg",
        "image/gif",
        "image/webp",
        "image/svg+xml",
        "video/mp4",
        "video/webm",
        "video/quicktime",
        "application/pdf",
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        "text/csv",
      ];

      // accept files by mime type or by extension fallback
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
      const allowedExtensions = ["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "csv"];
      const mimeTypeByExtension: Record<string, string> = {
        pdf: "application/pdf",
        doc: "application/msword",
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        xls: "application/vnd.ms-excel",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        ppt: "application/vnd.ms-powerpoint",
        pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        csv: "text/csv",
      };
      const mimeType = file.type || mimeTypeByExtension[extension] || "application/octet-stream";
      const isAllowed =
        allowedMimeTypes.includes(mimeType) ||
        mimeType.startsWith("image/") ||
        allowedExtensions.includes(extension);
      if (!isAllowed) {
        reject(new Error("Unsupported file type"));
        return;
      }

      if (file.size > MAX_FILE_SIZE) {
        reject(new Error("File too large"));
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        resolve({
          kind: getAttachmentKind(mimeType),
          mimeType,
          fileName: file.name,
          fileSize: file.size,
          dataUrl,
          extension,
        });
      };
      reader.onerror = () => reject(new Error("Failed to read file"));
      reader.readAsDataURL(file);
    });

  const handleFileSelect = (files: File[] | null) => {
    if (!conversationId) return;
    if (!files || files.length === 0) {
      setCurrentPendingAttachments([]);
      return;
    }

    files.forEach((file) => {
      void readFileAsAttachment(file)
        .then((attachment) => {
          setPendingAttachmentsByConversation((current) => {
            const currentAttachments = current[conversationId] || [];
            return {
              ...current,
              [conversationId]: [...currentAttachments, attachment],
            };
          });
        })
        .catch((error) => {
          console.error("Failed to prepare attachment", error);
          window.alert("Please choose a supported file smaller than 10MB.");
        });
    });
  };

  const handleRemoveAttachment = (index: number) => {
    setCurrentPendingAttachments(currentPendingAttachments.filter((_, idx) => idx !== index));
  };

  const handleDeleteMessage = async (messageId: string) => {
    if (!conversationId || !user?.id) return;

    try {
      const token = await getToken();
      const response = await deleteMessage(messageId, token);
      const deletedMessage = response.data;
      const parsedContent = parseMessagePayload(deletedMessage.content);

      setMessages((current) =>
        current.map((message) =>
          message.id === messageId
            ? {
                ...message,
                content: parsedContent.text,
                attachments: parsedContent.attachments,
                deleted: parsedContent.deleted,
                deletedByName: parsedContent.deletedByName,
              }
            : message,
        ),
      );

      window.dispatchEvent(
        new CustomEvent("conversationUpdated", {
          detail: {
            conversationId,
            content: parsedContent.deleted ? "Message deleted" : parsedContent.text,
            senderId: user.id,
            senderName: "You",
            createdAt: new Date().toISOString(),
          },
        }),
      );
    } catch (error) {
      console.error("Failed to delete message", error);
    }
  };

  const handleDownloadAttachment = async (
    messageId: string,
    attachmentIndex: number,
    fileName: string,
  ) => {
    try {
      const token = await getToken();
      const response = await downloadMessageAttachment(
        messageId,
        attachmentIndex,
        token,
      );
      const objectUrl = window.URL.createObjectURL(response.data);
      const downloadLink = document.createElement("a");
      downloadLink.href = objectUrl;
      downloadLink.download = fileName;
      document.body.appendChild(downloadLink);
      downloadLink.click();
      downloadLink.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      console.error("Failed to download attachment", error);
      window.alert("Failed to download attachment. Please try again.");
    }
  };

  const handlePreviewAttachment = async (
    messageId: string,
    attachmentIndex: number,
    fileName: string,
  ) => {
    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    setDocumentPreview({ requestId, fileName });

    try {
      const token = await getToken();
      const response = await previewMessageAttachment(
        messageId,
        attachmentIndex,
        token,
      );
      if (requestId === previewRequestRef.current) {
        setDocumentPreview({ requestId, fileName, data: response.data });
      }
    } catch (error) {
      console.error("Failed to preview attachment", error);
      if (requestId === previewRequestRef.current) {
        setDocumentPreview(null);
        window.alert("Failed to prepare document preview. Please try again.");
      }
    }
  };

  const closeDocumentPreview = () => {
    previewRequestRef.current += 1;
    setDocumentPreview(null);
  };

  const handleSend = async () => {
    if ((!draft.trim() && currentPendingAttachments.length === 0) || !conversationId || !user?.id) return;

    setIsSending(true);

    try {
      const token = await getToken();
      const response = await sendMessage(
        conversationId,
        {
          senderId: user.id,
          content: draft.trim(),
          attachments: currentPendingAttachments.length > 0
            ? currentPendingAttachments.map(({ fileName, mimeType, fileSize, dataUrl }) => ({
                fileName,
                mimeType,
                fileSize,
                dataUrl,
              }))
            : undefined,
        },
        token,
      );

      const createdMessage = response.data;
      const parsedContent = parseMessagePayload(createdMessage.content);
      const newChatMessage = {
        id: createdMessage.id,
        author:
          createdMessage.sender?.id === user.id
            ? "You"
            : createdMessage.sender?.name || "You",
        content: parsedContent.text,
        senderId: createdMessage.sender?.id || user.id,
        avatarUrl: createdMessage.sender?.imageUrl ?? user.imageUrl ?? null,
        attachments: parsedContent.attachments,
        createdAt: createdMessage.createdAt || new Date().toISOString(),
      };

      setMessages((current) => {
        if (current.find((message) => message.id === newChatMessage.id)) {
          return current;
        }
        return [...current, newChatMessage];
      });
      setDraft("");
      setCurrentPendingAttachments([]);
      void updateTypingStatus(false);
      requestAnimationFrame(() => scrollToBottom());

      window.dispatchEvent(
        new CustomEvent("conversationUpdated", {
          detail: {
            conversationId,
            content: parsedContent.text,
            senderId: createdMessage.sender?.id || user.id,
            senderName:
              createdMessage.sender?.id === user.id
                ? "You"
                : createdMessage.sender?.name || "Unknown",
            createdAt: createdMessage.createdAt || new Date().toISOString(),
          },
        }),
      );
    } catch (error) {
      console.error("Failed to send message", error);
      const responseError =
        error && typeof error === "object" && "response" in error
          ? (error as { response?: { data?: { error?: string } } }).response?.data?.error
          : undefined;
      window.alert(responseError || "Failed to send message. Please try again.");
    } finally {
      setIsSending(false);
    }
  };

  const hasAttachments = currentPendingAttachments.length > 0;

  return (
    <section className={`chat-window ${hasAttachments ? "has-attachments" : ""}`}>
      <div
        ref={messagesContainerRef}
        className="chat-window__messages"
        onScroll={(event) => {
          if (event.currentTarget.scrollTop <= 40) {
            void loadOlderMessages();
          }
        }}
      >
        {isLoadingOlder && (
          <div className="chat-window__loading-older" role="status">
            Loading older messages…
          </div>
        )}
        {messages.length === 0 ? (
          <div className="chat-window__empty">
            <div className="chat-window__empty-icon">💬</div>
            <h2>Start a conversation</h2>
            <p>Send the first message to begin chatting</p>
          </div>
        ) : (
          messages.map((message) => (
            <MessageBubble
              key={message.id}
              author={message.author}
              content={message.content}
              avatarUrl={message.avatarUrl}
              attachments={message.attachments}
              onDownloadAttachment={(attachmentIndex) =>
                void handleDownloadAttachment(
                  message.id,
                  attachmentIndex,
                  message.attachments?.[attachmentIndex]?.fileName || "download",
                )
              }
              onPreviewAttachment={(attachmentIndex) => {
                const attachment = message.attachments?.[attachmentIndex];
                if (attachment) {
                  void handlePreviewAttachment(
                    message.id,
                    attachmentIndex,
                    attachment.fileName,
                  );
                }
              }}
              createdAt={message.createdAt}
              isOwn={message.senderId === user?.id}
              deleted={message.deleted}
              deletedByName={message.deletedByName}
              onDelete={message.senderId === user?.id && !message.deleted ? () => void handleDeleteMessage(message.id) : undefined}
              isSystemMessage={message.isSystemMessage}
              showAuthor={isGroupConversation}
            />
          ))
        )}
        <div ref={messagesEndRef} />
      </div>
      {documentPreview && (
        <DocumentPreview
          key={documentPreview.requestId}
          fileName={documentPreview.fileName}
          data={documentPreview.data}
          onClose={closeDocumentPreview}
        />
      )}
      <div className="chat-window__footer">
        {typingUsers.length > 0 && (
          <div className="chat-window__typing-indicator">
            {typingUsers.length === 1 ? (
              <span>{typingUsers[0].userName} is typing…</span>
            ) : (
              <span>Multiple people are typing…</span>
            )}
          </div>
        )}
        {isConversationLoaded && conversationId && (
          <MessageInput
            value={draft}
            onChange={handleDraftChange}
            onSend={() => { void handleSend(); }}
            onFileSelect={handleFileSelect}
            pendingAttachments={currentPendingAttachments}
            onRemoveAttachment={handleRemoveAttachment}
            disabled={isSending}
            isSending={isSending}
          />
        )}
      </div>
    </section>
  );
};

export default ChatWindow;
