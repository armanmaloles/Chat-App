import { Outlet, Link, useLocation } from "react-router-dom";
import Sidebar from "../components/Sidebar";
import ConversationList from "../pages/ConversationList";
import Groups from "../pages/Groups";
import Notifications from "../pages/Notifications";
import Settings from "../pages/Settings";
import { useAuth, useUser } from "@clerk/clerk-react";
import { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import NotificationsModal from "../components/NotificationsModal";
import { io, type Socket } from "socket.io-client";
import {
  getUserConversations,
  getConversationMessages,

  heartbeatUser,
  clearHeartbeatUser,
  getUser as getUserApi,
} from "../lib/api";

type NotificationSummary = {
  conversationId: string;
  conversationName: string;
  unreadCount: number;
  latestAt: string;
  isGroup?: boolean;
  otherMemberId?: string;
  otherMemberName?: string | null;
  otherMemberImage?: string | null;
};

type ConversationMember = {
  user?: {
    id?: string;
    name?: string | null;
    email?: string | null;
    imageUrl?: string | null;
  };
};

type ConversationMessage = {
  content: string;
  createdAt?: string;
  sender?: {
    id?: string;
    name?: string | null;
  };
};

type IncomingSocketMessage = {
  sender?: {
    id?: string;
    name?: string | null;
  };
  conversation?: {
    id?: string;
    name?: string | null;
  };
  conversationId?: string;
  content?: string;
};

type ConversationMessagesPayload =
  | ConversationMessage[]
  | { data: ConversationMessage[] };

type Conversation = {
  id: string;
  name?: string | null;
  isGroup?: boolean;
  members?: ConversationMember[];
  messages?: ConversationMessage[];
};

type UserConversationItem = {
  conversation: Conversation;
  notificationsEnabled: boolean;
};

const unwrapConversationMessages = (
  payload: ConversationMessagesPayload,
): ConversationMessage[] => (Array.isArray(payload) ? payload : payload.data);

function NotificationBell() {
  const { getToken } = useAuth();
  const { user } = useUser();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasNewActivity, setHasNewActivity] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const joinedConversationIdsRef = useRef<Set<string>>(new Set());

  const getConversationTitle = useCallback(
    (conversation: Conversation) => {
      if (conversation.isGroup) {
        return conversation.name || "Group chat";
      }

      const otherMember = conversation.members?.find(
        (member: ConversationMember) => member.user?.id !== user?.id,
      )?.user;

      return otherMember?.name || otherMember?.email || "Conversation";
    },
    [user?.id],
  );

  const getNotificationPreview = (content: string, senderName: string) => {
    if (!content) return `${senderName}:`;

    try {
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === "object") {
        if (parsed.deleted) {
          return "Message deleted";
        }

        const hasAttachments =
          (Array.isArray(parsed.attachments) && parsed.attachments.length > 0) ||
          Boolean(parsed.attachment);

        if (hasAttachments) {
          return senderName === "You"
            ? "You sent an attachment"
            : `${senderName} sent an attachment`;
        }

        if (typeof parsed.text === "string" && parsed.text.trim()) {
          return `${senderName}: ${parsed.text}`;
        }
      }
    } catch {
      // fallback to raw content
    }

    return `${senderName}: ${content}`;
  };

  const formatNotificationTime = (dateString?: string) => {
    if (!dateString) return "";
    const date = new Date(dateString);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const getLastReadDate = (conversationId: string) => {
    const stored = localStorage.getItem(
      `chatApp:conversation:read:${conversationId}`,
    );
    return stored ? new Date(stored) : new Date(0);
  };

  const loadNotifications = useCallback(async () => {
    if (!user?.id) {
      setNotifications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const token = await getToken();
      const response = await getUserConversations(user.id, token);
      const userConversations = response.data as UserConversationItem[];

      userConversations.forEach((item) => {
        const conversationId = item.conversation?.id;
        if (!conversationId || joinedConversationIdsRef.current.has(conversationId)) {
          return;
        }

        joinedConversationIdsRef.current.add(conversationId);
        socketRef.current?.emit("join", conversationId);
      });

      const summaries = await Promise.all(
        userConversations
          .filter((item) => item.notificationsEnabled)
          .map(async (item) => {
            const conversationId = item.conversation.id;
            if (!conversationId) return null;

            const lastReadDate = getLastReadDate(conversationId);
            const messagesResponse = await getConversationMessages(
              conversationId,
              token,
              lastReadDate,
            );
            const unreadMessages = unwrapConversationMessages(
              messagesResponse.data as ConversationMessagesPayload,
            ).filter(
              (message): message is ConversationMessage & { createdAt: string } => {
                if (!message.createdAt) return false;
                if (message.sender?.id === user.id) return false;
                return new Date(message.createdAt) > lastReadDate;
              },
            );

            if (!unreadMessages.length) return null;

            const latestUnread = unreadMessages.reduce((latest, message) =>
              new Date(message.createdAt).getTime() > new Date(latest.createdAt).getTime()
                ? message
                : latest,
            );

            const isGroup = Boolean(item.conversation?.isGroup);
            let otherMemberId: string | undefined;
            let otherMemberName: string | null | undefined;
            let otherMemberImage: string | null | undefined;

            if (!isGroup) {
              const other = item.conversation.members?.find(
                (m: ConversationMember) => m.user?.id !== user?.id,
              )?.user;
              if (other) {
                otherMemberId = other.id;
                otherMemberName = other.name ?? other.email ?? null;
                otherMemberImage = other.imageUrl ?? null;
              }
            }

            return {
              conversationId,
              conversationName: getConversationTitle(item.conversation),
              unreadCount: unreadMessages.length,
              latestAt: latestUnread.createdAt || new Date().toISOString(),
              isGroup,
              otherMemberId,
              otherMemberName,
              otherMemberImage,
            };
          }),
      );

      const filteredSummaries = (summaries.filter(Boolean) as NotificationSummary[]);
      filteredSummaries.sort(
        (a, b) => new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime(),
      );
      setNotifications(filteredSummaries);
      setHasNewActivity(filteredSummaries.length > 0);
    } catch (fetchError) {
      console.error("Failed to load notifications", fetchError);
      setError("Unable to fetch notifications. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [getToken, user?.id, getConversationTitle]);

  useEffect(() => {
    const load = async () => {
      await loadNotifications();
    };

    void load();
  }, [loadNotifications]);

  useEffect(() => {
    if (!user?.id) return;

    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        Notification.requestPermission().catch(() => {
          // ignore error
        });
      }
    }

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
    const joinedConversationIds = joinedConversationIdsRef.current;

    socket.on("connect", () => {
      joinedConversationIds.forEach((conversationId) => {
        socket.emit("join", conversationId);
      });
    });

    socket.on("message.created", async (message: IncomingSocketMessage) => {
      if (!message) return;
      if (message.sender?.id === user.id) return;

      const senderName = message.sender?.name || "New message";
      const conversationName = message.conversation?.name || "Chat";
      const preview = getNotificationPreview(message.content || "", senderName);
      const messageTime = message.conversation?.id
        ? formatNotificationTime(new Date().toISOString())
        : "";

      if (
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "granted" &&
        document.hidden
      ) {
        const unreadSummary = await (async () => {
          try {
            const lastReadDate = message.conversation?.id ? getLastReadDate(message.conversation.id) : new Date(0);
            const messagesResponse = await getConversationMessages(
              message.conversation?.id ?? "",
              await getToken(),
              lastReadDate,
            );
            const unreadMessages = unwrapConversationMessages(
              messagesResponse.data as ConversationMessagesPayload,
            ).filter(
              (msg): msg is ConversationMessage & { createdAt: string } => {
                if (!msg.createdAt) return false;
                if (msg.sender?.id === user.id) return false;
                return new Date(msg.createdAt) > lastReadDate;
              },
            );

            return unreadMessages.length;
          } catch {
            return 1;
          }
        })();

        new Notification(`${conversationName} • ${unreadSummary} new`, {
          body: `${preview} ${messageTime ? `• ${messageTime}` : ""}`.trim(),
        });
      }

      setHasNewActivity(true);
      window.dispatchEvent(new CustomEvent("newIncomingMessage"));
      void loadNotifications();
    });

    return () => {
      try {
        joinedConversationIds.forEach((conversationId) => {
          socket.emit("leave", conversationId);
        });
        joinedConversationIds.clear();
        socket.disconnect();
      } catch {
        // ignore
      }
      socketRef.current = null;
    };
  }, [getToken, loadNotifications, user?.id]);

  useEffect(() => {
    if (!open) return;

    const load = async () => {
      await loadNotifications();
    };

    void load();
  }, [open, loadNotifications]);

  useEffect(() => {
    if (open) return;

    const handleRead = () => {
      setHasNewActivity(false);
      void loadNotifications();
    };

    const handleIncomingMessage = () => {
      setHasNewActivity(true);
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key?.startsWith("chatApp:conversation:read:")) {
        handleRead();
      }
    };

    const handleConversationUpdate = () => {
      void loadNotifications();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void loadNotifications();
      }
    };

    window.addEventListener("conversationRead", handleRead);
    window.addEventListener("storage", handleStorage);
    window.addEventListener("conversationUpdated", handleConversationUpdate);
    window.addEventListener("newIncomingMessage", handleIncomingMessage);
    window.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("conversationRead", handleRead);
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("conversationUpdated", handleConversationUpdate);
      window.removeEventListener("newIncomingMessage", handleIncomingMessage);
      window.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [loadNotifications, open]);

  const handleNotificationBellClick = () => {
    if (open) {
      setOpen(false);
      return;
    }

    setOpen(true);
  };

  const notificationCount = notifications.length || (hasNewActivity ? 1 : 0);
  const shouldShowIndicator = notificationCount > 0;

  return (
    <div className="notification-bell__container">
      <button
        className={`app-icon notification-bell${open ? " notification-bell--open" : ""}`}
        aria-label="Notifications"
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={handleNotificationBellClick}
        type="button"
      >
        🔔
      </button>
      {shouldShowIndicator && (
        <span className="notification-bell__badge" aria-hidden="true">
          {notificationCount}
        </span>
      )}
      {open && (
        <div style={{ position: "absolute", right: 0, top: 44, zIndex: 60 }}>
          <NotificationsModal
            notifications={notifications}
            loading={loading}
            error={error}
            onClose={() => setOpen(false)}
            onRefresh={() => {
              void loadNotifications();
            }}
            onConversationClick={(conversationId, isGroup) => {
              setOpen(false);
              if (isGroup) {
                try {
                  localStorage.setItem("chatApp:activeGroupId", conversationId);
                } catch {
                  // ignore
                }
                // notify other components in this window that active group changed
                try {
                  window.dispatchEvent(
                    new CustomEvent("activeGroupChanged", {
                      detail: { activeGroupId: conversationId },
                    }),
                  );
                } catch {
                  // ignore
                }
                navigate(`/app/groups/${conversationId}`);
                return;
              }

              try {
                localStorage.removeItem("chatApp:activeGroupId");
              } catch {
                // ignore
              }
              try {
                window.dispatchEvent(
                  new CustomEvent("activeGroupChanged", {
                    detail: { activeGroupId: null },
                  }),
                );
              } catch {
                // ignore
              }
              navigate(`/app/chat/${conversationId}`);
            }}
          />
        </div>
      )}
    </div>
  );
}

const ChatLayout = () => {
  const { isSignedIn, getToken, isLoaded } = useAuth();
  const { user } = useUser();
  const navigate = useNavigate();
  const location = useLocation();
  const path = location.pathname || "";
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("chatApp:sidebarCollapsed") === "1";
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [conversationCollapsed, setConversationCollapsed] = useState<boolean>(
    () => {
      try {
        return (
          localStorage.getItem("chatApp:conversationListCollapsed") === "1"
        );
      } catch {
        return false;
      }
    },
  );
  const [activeStatusEnabled, setActiveStatusEnabled] = useState<boolean>(
    () => {
      try {
        return localStorage.getItem("chatApp:activeStatusEnabled") !== "0";
      } catch {
        return true;
      }
    },
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        "chatApp:sidebarCollapsed",
        sidebarCollapsed ? "1" : "0",
      );
    } catch {
      /* noop */
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "chatApp:conversationListCollapsed",
        conversationCollapsed ? "1" : "0",
      );
    } catch {
      /* noop */
    }
  }, [conversationCollapsed]);

  const toggleSidebar = () => setSidebarCollapsed((value) => !value);
  const toggleMobileSidebar = () => setMobileSidebarOpen((value) => !value);
  const closeMobileSidebar = () => setMobileSidebarOpen(false);
  const toggleConversationCollapsed = () =>
    setConversationCollapsed((value) => !value);

  useEffect(() => {
    const handler = () => toggleConversationCollapsed();
    window.addEventListener("toggleConversationList", handler as EventListener);
    return () =>
      window.removeEventListener(
        "toggleConversationList",
        handler as EventListener,
      );
  }, []);

  useEffect(() => {
    const preferenceHandler = (event: Event) => {
      const customEvent = event as CustomEvent<{ enabled: boolean }>;
      setActiveStatusEnabled(customEvent.detail.enabled);
    };

    window.addEventListener(
      "activeStatusPreferenceChanged",
      preferenceHandler as EventListener,
    );
    return () =>
      window.removeEventListener(
        "activeStatusPreferenceChanged",
        preferenceHandler as EventListener,
      );
  }, []);

  useEffect(() => {
    if (isLoaded && !isSignedIn) navigate("/");
  }, [isLoaded, isSignedIn, navigate]);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 767);
    };

    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const showMobileChat =
    isMobile &&
    (path.startsWith("/app/chat/") ||
      (path.startsWith("/app/groups/") && path !== "/app/groups"));

  useEffect(() => {
    const loadActiveStatusPreference = async () => {
      if (!isSignedIn || !user?.id) return;

      try {
        const token = await getToken();
        const response = await getUserApi(user.id, token);
        const enabled = response.data.activeStatusEnabled;
        if (typeof enabled === "boolean") {
          setActiveStatusEnabled(enabled);
          try {
            localStorage.setItem(
              "chatApp:activeStatusEnabled",
              enabled ? "1" : "0",
            );
          } catch {
            /* ignore */
          }
          if (!enabled) {
            await clearHeartbeatUser(token);
          }
        }
      } catch (error) {
        console.error("Failed to load active status preference", error);
      }
    };

    void loadActiveStatusPreference();
  }, [getToken, isSignedIn, user?.id]);

  useEffect(() => {
    const heartbeat = async () => {
      if (!isSignedIn || !activeStatusEnabled) return;
      try {
        const token = await getToken();
        await heartbeatUser(token);
      } catch (error) {
        console.error("Failed to heartbeat active user", error);
      }
    };

    if (activeStatusEnabled) {
      void heartbeat();
    }

    const intervalId = window.setInterval(() => void heartbeat(), 15000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [getToken, isSignedIn, activeStatusEnabled]);

  const showChatPlaceholder = !(
    path.startsWith("/app/chat/") ||
    (path.startsWith("/app/groups/") && path !== "/app/groups")
  );
  const hideChatOnSettings = path.startsWith("/app/settings");
  const mobileBackPath = path.startsWith("/app/groups/")
    ? "/app/groups"
    : "/app/conversations";

  // When viewing Settings, ignore the conversation list collapsed state
  // so the Settings view remains static and unaffected by collapsing.
  const conversationCollapsedEffective = hideChatOnSettings
    ? false
    : conversationCollapsed;

  let content;
  if (path.startsWith("/app/groups")) {
    content = <Groups />;
  } else if (path.startsWith("/app/notifications")) {
    content = <Notifications />;
  } else if (path.startsWith("/app/settings")) {
    content = <Settings />;
  } else {
    content = (
      <ConversationList
        collapsed={conversationCollapsed}
        onToggle={toggleConversationCollapsed}
      />
    );
  }

  return (
    <div className="app-root">
      <header className="app-navbar">
        <div className="app-navbar__left">
          {showMobileChat ? (
            <button
              type="button"
              className="app-navbar__menu-btn app-navbar__back-btn"
              onClick={() => navigate(mobileBackPath)}
              aria-label="Back to list"
            >
              ←
            </button>
          ) : (
            <>
              <button
                type="button"
                className="app-navbar__menu-btn"
                onClick={toggleMobileSidebar}
                aria-label="Open menu"
                aria-expanded={mobileSidebarOpen}
              >
                ☰
              </button>
              <Link to="/app/conversations" className="app-logo">
                💬 Chat App
              </Link>
            </>
          )}
        </div>

        <div className="app-navbar__right">
          <div style={{ position: "relative" }}>
            <NotificationBell />
          </div>
        </div>
      </header>

      {mobileSidebarOpen && (
        <>
          <div className="app-sidebar-backdrop" onClick={closeMobileSidebar} />
          <aside className="app-sidebar app-sidebar--overlay">
            <Sidebar
              collapsed={false}
              onToggle={toggleSidebar}
              onNavigate={closeMobileSidebar}
              onClose={closeMobileSidebar}
              isOverlay={true}
            />
          </aside>
        </>
      )}

      <div
        className={`app-content${sidebarCollapsed ? " app-content--sidebar-collapsed" : ""}${conversationCollapsedEffective ? " app-content--conversation-collapsed" : ""}${showMobileChat ? " app-content--mobile-chat" : ""}`}
      >
        {!showMobileChat && (
          <>
            <aside className="app-sidebar">
              <Sidebar collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
            </aside>
            <section  className="app-conversations">{content}</section>
          </>
        )}

        {!hideChatOnSettings && (!isMobile || showMobileChat) && (
          <section className={`app-chat${showMobileChat ? " app-chat--mobile-full" : ""}`}>
            {showChatPlaceholder ? (
              <div className="app-chat__empty">
                <h2>Select a conversation</h2>
                <p>
                  Choose a chat from the list to start messaging. Your selected
                  conversation will appear here.
                </p>
              </div>
            ) : (
              <Outlet />
            )}
          </section>
        )}
      </div>
    </div>
  );
};

export default ChatLayout;
