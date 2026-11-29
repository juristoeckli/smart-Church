import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CircleAlert, Info, MessageCircle, Pencil, Plus, Search, Send, Shield, Trash2, UserPlus, Users, X } from "lucide-react";
import type { ModuleContext } from "../../module-registry";
import { formatUserDate } from "../../date-format";
import { translateChatUi } from "./chat-translations";
import "./chat.css";
import "./chat-details.css";

type PresenceStatus = "offline" | "online" | "away";
type Contact = { id: string; displayName: string; online: boolean; presenceStatus?: PresenceStatus; isAdmin?: boolean; role?: "owner" | "admin" | "member" };
type Participant = Contact;
type Conversation = {
  id: string;
  kind: "direct" | "group";
  groupId?: string | null;
  eventId?: string | null;
  eventDate?: string | null;
  name: string | null;
  createdBy: string;
  titleSuffix: string | null;
  participants: Participant[];
  lastMessage: string | null;
  unreadCount: number;
  latestUnreadMessage?: { id: string; body: string; author: string } | null;
  updatedAt: string;
};
type ChatMessage = { id: string; userId: string; author: string; body: string; createdAt: string; seenBy: string[] };
type ConversationsResponse = { conversations: Conversation[]; currentUserId: string; canModerate: boolean };
type ChurchGroupChatOption = { id: string; name: string; role: string; hasChat: boolean; canCreate: boolean };

function timeLabel(value: string) {
  return formatUserDate(value, true);
}

function presenceStatus(person: Contact): PresenceStatus {
  return person.presenceStatus ?? (person.online ? "online" : "offline");
}

function chatSuffixStorageKey(userId: string, conversationId: string) {
  return `smart-church-chat-suffix:${userId}:${conversationId}`;
}

function readChatSuffix(userId: string, conversationId: string) {
  try { return window.localStorage.getItem(chatSuffixStorageKey(userId, conversationId)) ?? ""; }
  catch { return ""; }
}

function presenceDot(status: PresenceStatus, t: (value: string) => string) {
  if (status === "offline") return null;
  return <i className={`chat-online-dot${status === "away" ? " chat-online-dot-away" : ""}`} title={t(status === "away" ? "Online; page unfocused and notifications disabled" : "Online")} aria-label={t(status === "away" ? "Online, page unfocused and notifications disabled" : "Online")} />;
}

function getPresenceSessionId() {
  const key = "smart-church-chat-presence-session";
  const stored = window.sessionStorage.getItem(key);
  if (stored) return stored;
  const id = window.crypto.randomUUID();
  window.sessionStorage.setItem(key, id);
  return id;
}

function conversationTitle(conversation: Conversation, currentUserId: string, t: (value: string) => string) {
  const others = conversation.participants.filter((person) => person.id !== currentUserId).map((person) => person.displayName);
  if (conversation.kind === "group") {
    const title = (conversation.name ?? others.join(", ")) || t("Group chat");
    return conversation.eventDate ? `${title} · ${formatUserDate(conversation.eventDate)}` : title;
  }
  const suffix = conversation.titleSuffix?.trim();
  return `${others[0] ?? t("Direct message")}${suffix ? ` · ${suffix}` : ""}`;
}

export function ChatModule(context: ModuleContext) {
  return <ChatWorkspace key={context.departmentId} {...context} />;
}

function ChatWorkspace({ department, departmentId, csrfToken, language, systemNotificationsEnabled = false, realtime, requestedChatConversationId, onChatConversationOpened, onActiveChatChange, onNavigateEntity, refreshCsrfToken }: ModuleContext) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [churchGroups, setChurchGroups] = useState<ChurchGroupChatOption[]>([]);
  const [currentUserId, setCurrentUserId] = useState("");
  const [canModerate, setCanModerate] = useState(false);
  const [activeId, setActiveId] = useState("");
  const [messageThread, setMessageThread] = useState<{ id: string; messages: ChatMessage[] }>();
  const [typingThread, setTypingThread] = useState<{ id: string; names: string[] }>();
  const [loading, setLoading] = useState(true);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [composerFocused, setComposerFocused] = useState(false);
  const [error, setError] = useState("");
  const [draftThread, setDraftThread] = useState<{ id: string; text: string }>();
  const [composing, setComposing] = useState(false);
  const [groupChatPicker, setGroupChatPicker] = useState(false);
  const [selectedChurchGroupId, setSelectedChurchGroupId] = useState("");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [managingConversation, setManagingConversation] = useState(false);
  const [conversationDetailsOpen, setConversationDetailsOpen] = useState(false);
  const [conversationEditName, setConversationEditName] = useState("");
  const [conversationEditSuffix, setConversationEditSuffix] = useState("");
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [savingConversation, setSavingConversation] = useState(false);
  const legacySuffixSyncs = useRef(new Set<string>());
  const overviewRequest = useRef(0);
  const [presenceSessionId] = useState(getPresenceSessionId);
  const t = useCallback((value: string) => translateChatUi(value, language), [language]);

  const activeConversation = useMemo(() => conversations.find((conversation) => conversation.id === activeId) ?? null, [conversations, activeId]);
  const messages = messageThread?.id === activeId ? messageThread.messages : [];
  const typingUsers = typingThread?.id === activeId ? typingThread.names : [];
  const draft = draftThread?.id === activeId ? draftThread.text : "";
  const isTyping = composerFocused && draft.trim().length > 0;

  const loadOverview = useCallback(async (quiet = false) => {
    const request = ++overviewRequest.current;
    try {
      const [conversationResponse, contactsResponse, groupResponse] = await Promise.all([
        fetch("/api/modules/chat/conversations", { headers: { "x-department-id": departmentId } }),
        fetch("/api/modules/chat/contacts", { headers: { "x-department-id": departmentId } }),
        fetch("/api/modules/chat/group-options", { headers: { "x-department-id": departmentId } }),
      ]);
      const [conversationResult, contactsResult, groupResult] = await Promise.all([
        conversationResponse.json() as Promise<ConversationsResponse | { error?: string }>,
        contactsResponse.json() as Promise<{ contacts: Contact[] } | { error?: string }>,
        groupResponse.json() as Promise<{ groups: ChurchGroupChatOption[] } | { error?: string }>,
      ]);
      if (request !== overviewRequest.current) return;
      if (!conversationResponse.ok || !("conversations" in conversationResult)) throw new Error("error" in conversationResult ? conversationResult.error ?? "Could not load conversations." : "Could not load conversations.");
      if (!contactsResponse.ok || !("contacts" in contactsResult)) throw new Error("error" in contactsResult ? contactsResult.error ?? "Could not load location members." : "Could not load location members.");
      if (!groupResponse.ok || !("groups" in groupResult)) throw new Error("error" in groupResult ? groupResult.error ?? "Could not load group chats." : "Could not load group chats.");
      setConversations(conversationResult.conversations.map((conversation) => ({
        ...conversation,
        titleSuffix: conversation.titleSuffix ?? null,
      })));
      setContacts(contactsResult.contacts);
      setChurchGroups(groupResult.groups);
      setCurrentUserId(conversationResult.currentUserId);
      setCanModerate(conversationResult.canModerate);
      setActiveId((current) => current || conversationResult.conversations[0]?.id || "");
      setError("");
    } catch (reason) {
      if (!quiet && request === overviewRequest.current) setError(t(reason instanceof Error ? reason.message : "Could not load chat."));
    } finally { if (request === overviewRequest.current) setLoading(false); }
  }, [departmentId, t]);

  useEffect(() => {
    if (!currentUserId) return;
    for (const conversation of conversations) {
      if (conversation.kind !== "direct" || conversation.titleSuffix) continue;
      const suffix = readChatSuffix(currentUserId, conversation.id);
      if (!suffix) continue;
      const key = `${currentUserId}:${conversation.id}`;
      if (legacySuffixSyncs.current.has(key)) continue;
      legacySuffixSyncs.current.add(key);
      void mutate(`/api/modules/chat/conversations/${encodeURIComponent(conversation.id)}`, "PATCH", { titleSuffix: suffix, onlyIfEmpty: true })
        .then(() => {
          try { window.localStorage.removeItem(chatSuffixStorageKey(currentUserId, conversation.id)); } catch { /* The shared suffix is saved on the server. */ }
          void loadOverview(true);
        })
        .catch(() => { legacySuffixSyncs.current.delete(key); });
    }
  }, [conversations, currentUserId, loadOverview]);

  const sendPresence = useCallback(() => {
    const focused = document.visibilityState === "visible" && document.hasFocus();
    const notificationsEnabled = systemNotificationsEnabled && typeof Notification !== "undefined" && Notification.permission === "granted";
    realtime?.send("module:chat:presence", { sessionId: presenceSessionId, focused, notificationsEnabled });
  }, [presenceSessionId, realtime, systemNotificationsEnabled]);

  useEffect(() => {
    void loadOverview();
    void sendPresence();
    const presenceTimer = window.setInterval(() => { void sendPresence(); }, 15_000);
    const unsubscribeChanged = realtime?.subscribe("module:chat:changed", () => { void loadOverview(true); });
    const unsubscribeGroupChanged = realtime?.subscribe("core:groups:changed", () => { void loadOverview(true); });
    const unsubscribePresence = realtime?.subscribe("module:chat:presence", () => { void loadOverview(true); });
    const unsubscribeConnected = realtime?.subscribe("realtime:connected", () => { void loadOverview(true); sendPresence(); });
    const refreshPresenceAndOverview = () => { void sendPresence(); void loadOverview(true); };
    document.addEventListener("visibilitychange", refreshPresenceAndOverview);
    window.addEventListener("focus", refreshPresenceAndOverview);
    window.addEventListener("blur", refreshPresenceAndOverview);
    return () => {
      window.clearInterval(presenceTimer);
      unsubscribeChanged?.();
      unsubscribeGroupChanged?.();
      unsubscribePresence?.();
      unsubscribeConnected?.();
      document.removeEventListener("visibilitychange", refreshPresenceAndOverview);
      window.removeEventListener("focus", refreshPresenceAndOverview);
      window.removeEventListener("blur", refreshPresenceAndOverview);
      realtime?.send("module:chat:presence:leave", { sessionId: presenceSessionId });
    };
  }, [departmentId, loadOverview, presenceSessionId, realtime, sendPresence]);

  useEffect(() => {
    onActiveChatChange?.(activeId || null);
    return () => onActiveChatChange?.(null);
  }, [activeId, onActiveChatChange]);

  useEffect(() => {
    if (!requestedChatConversationId) return;
    setActiveId(requestedChatConversationId);
    setComposing(false);
    setGroupChatPicker(false);
    setManagingConversation(false);
    onChatConversationOpened?.(requestedChatConversationId);
  }, [requestedChatConversationId, onChatConversationOpened]);

  useEffect(() => {
    if (!conversationDetailsOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setConversationDetailsOpen(false); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [conversationDetailsOpen]);

  useEffect(() => {
    if (!activeId) { setMessageThread(undefined); return; }
    let cancelled = false;
    let latestRequest = 0;
    async function loadMessages(quiet: boolean) {
      const request = ++latestRequest;
      if (!quiet) setMessagesLoading(true);
      try {
        const response = await fetch(`/api/modules/chat/conversations/${encodeURIComponent(activeId)}/messages`, { headers: { "x-department-id": departmentId } });
        if (cancelled || request !== latestRequest) return;
        if (response.status === 404) {
          ++overviewRequest.current;
          setConversations((current) => current.filter((conversation) => conversation.id !== activeId));
          setMessageThread((current) => current?.id === activeId ? undefined : current);
          setDraftThread((current) => current?.id === activeId ? undefined : current);
          setActiveId((current) => current === activeId ? "" : current);
          setManagingConversation(false);
          setConversationDetailsOpen(false);
          void loadOverview(true);
          return;
        }
        const result = await response.json() as { messages: ChatMessage[] } | { error?: string };
        if (!response.ok || !("messages" in result)) throw new Error("error" in result ? result.error ?? "Could not load messages." : "Could not load messages.");
        if (!cancelled && request === latestRequest) {
          setMessageThread({ id: activeId, messages: result.messages });
          setConversations((current) => current.map((conversation) => conversation.id === activeId ? { ...conversation, unreadCount: 0 } : conversation));
        }
      } catch (reason) {
        if (!quiet && !cancelled && request === latestRequest) setError(t(reason instanceof Error ? reason.message : "Could not load messages."));
      } finally { if (!cancelled && request === latestRequest) setMessagesLoading(false); }
    }
    void loadMessages(false);
    const refreshVisibleChat = () => {
      if (document.visibilityState === "visible") void loadMessages(true);
    };
    const unsubscribeChanged = realtime?.subscribe("module:chat:changed", () => { void loadMessages(true); });
    const unsubscribeConnected = realtime?.subscribe("realtime:connected", () => { void loadMessages(true); });
    document.addEventListener("visibilitychange", refreshVisibleChat);
    window.addEventListener("focus", refreshVisibleChat);
    return () => {
      cancelled = true;
      unsubscribeChanged?.();
      unsubscribeConnected?.();
      document.removeEventListener("visibilitychange", refreshVisibleChat);
      window.removeEventListener("focus", refreshVisibleChat);
    };
  }, [activeId, departmentId, loadOverview, realtime, t]);

  useEffect(() => {
    if (!activeId) { setTypingThread(undefined); return; }
    let cancelled = false;
    async function loadTyping() {
      try {
        const response = await fetch(`/api/modules/chat/conversations/${encodeURIComponent(activeId)}/typing`, { headers: { "x-department-id": departmentId } });
        const result = await response.json() as { typingUsers: string[] } | { error?: string };
        if (response.ok && "typingUsers" in result && !cancelled) setTypingThread({ id: activeId, names: result.typingUsers });
      } catch { /* Typing indicators are best effort; messages remain available. */ }
    }
    void loadTyping();
    const unsubscribeTyping = realtime?.subscribe("module:chat:typing", () => { void loadTyping(); });
    const unsubscribeConnected = realtime?.subscribe("realtime:connected", () => { void loadTyping(); });
    return () => { cancelled = true; unsubscribeTyping?.(); unsubscribeConnected?.(); };
  }, [activeId, departmentId, realtime]);

  useEffect(() => {
    if (!activeId || !isTyping || composing) return;
    const refreshTyping = () => realtime?.send("module:chat:typing", { conversationId: activeId, typing: true });
    void refreshTyping();
    const timer = window.setInterval(() => { void refreshTyping(); }, 3000);
    return () => {
      window.clearInterval(timer);
      realtime?.send("module:chat:typing", { conversationId: activeId, typing: false });
    };
  }, [activeId, composing, isTyping, realtime]);

  async function mutate(path: string, method: string, body?: object) {
    const send = (token: string) => fetch(path, {
      method,
      headers: { "x-department-id": departmentId, "x-csrf-token": token, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    let response = await send(csrfToken);
    let result = await response.json() as { error?: string; id?: string };
    if (response.status === 403 && result.error?.includes("session token")) {
      const freshToken = await refreshCsrfToken?.();
      if (freshToken) {
        response = await send(freshToken);
        result = await response.json() as { error?: string; id?: string };
      }
    }
    if (!response.ok) throw new Error(t(result.error ?? "The request failed."));
    return result;
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await sendMessage();
  }

  async function sendMessage() {
    const body = draft.trim();
    if (!body || !activeConversation || sending) return;
    setSending(true); setError("");
    try {
      await mutate(`/api/modules/chat/conversations/${encodeURIComponent(activeConversation.id)}/messages`, "POST", { body });
      setDraftThread((current) => current?.id === activeConversation.id && current.text === draft ? undefined : current);
      const response = await fetch(`/api/modules/chat/conversations/${encodeURIComponent(activeConversation.id)}/messages`, { headers: { "x-department-id": departmentId } });
      const result = await response.json() as { messages: ChatMessage[] };
      if (response.ok) setMessageThread((current) => current?.id === activeConversation.id ? { id: activeConversation.id, messages: result.messages } : current);
      await loadOverview(true);
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not send the message.")); }
    finally { setSending(false); }
  }

  async function remove(message: ChatMessage) {
    if (!activeConversation) return;
    setError("");
    try {
      await mutate(`/api/modules/chat/conversations/${encodeURIComponent(activeConversation.id)}/messages/${encodeURIComponent(message.id)}`, "DELETE");
      setMessageThread((current) => current?.id === activeConversation.id
        ? { ...current, messages: current.messages.filter((item) => item.id !== message.id) } : current);
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not delete the message.")); }
  }

  async function createConversation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedIds.length) return;
    setError("");
    try {
      const result = await mutate("/api/modules/chat/conversations", "POST", { userIds: selectedIds, ...(selectedIds.length > 1 && groupName.trim() ? { name: groupName.trim() } : {}) });
      await loadOverview(true);
      setActiveId(result.id ?? "");
      setComposing(false); setManagingConversation(false); setSelectedIds([]); setSearch(""); setGroupName("");
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not start the conversation.")); }
  }

  async function openChurchGroupChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedChurchGroupId) return;
    setError("");
    try {
      const result = await mutate(`/api/modules/chat/groups/${encodeURIComponent(selectedChurchGroupId)}/conversation`, "POST", {});
      await loadOverview(true);
      setActiveId(result.id ?? ""); setGroupChatPicker(false); setComposing(false); setManagingConversation(false);
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not open this group chat.")); }
  }

  async function deleteConversation(conversation: Conversation) {
    const title = conversationTitle(conversation, currentUserId, t);
    if (conversation.groupId || conversation.eventId) return;
    if (!window.confirm(t(`Delete “${title}” and all its messages for everyone in this chat?`))) return;
    setError("");
    try {
      await mutate(`/api/modules/chat/conversations/${encodeURIComponent(conversation.id)}`, "DELETE");
      const remaining = conversations.filter((item) => item.id !== conversation.id);
      setConversations(remaining);
      if (activeId === conversation.id) {
        setActiveId(remaining[0]?.id ?? "");
        setMessageThread(undefined);
        setManagingConversation(false);
      }
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not delete the chat.")); }
  }

  function toggleContact(id: string) {
    setSelectedIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function beginManagingConversation(conversation: Conversation) {
    setConversationEditName(conversation.name ?? "");
    setConversationEditSuffix(conversation.titleSuffix ?? readChatSuffix(currentUserId, conversation.id));
    setSelectedMemberIds([]);
    setSearch("");
    setManagingConversation(true);
  }

  async function saveConversationEdits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeConversation) return;
    setSavingConversation(true);
    setError("");
    try {
      if (activeConversation.kind === "group") {
        await mutate(`/api/modules/chat/conversations/${encodeURIComponent(activeConversation.id)}`, "PATCH", { name: conversationEditName });
      } else {
        const suffix = conversationEditSuffix.trim();
        await mutate(`/api/modules/chat/conversations/${encodeURIComponent(activeConversation.id)}`, "PATCH", { titleSuffix: suffix });
        try { window.localStorage.removeItem(chatSuffixStorageKey(currentUserId, activeConversation.id)); } catch { /* The shared server name is saved; an old local fallback can be ignored. */ }
      }
      await loadOverview(true);
      setManagingConversation(false);
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not update this chat.")); }
    finally { setSavingConversation(false); }
  }

  async function addGroupMembers(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeConversation || activeConversation.kind !== "group" || !selectedMemberIds.length) return;
    setSavingConversation(true);
    setError("");
    try {
      for (const userId of selectedMemberIds) {
        await mutate(`/api/modules/chat/conversations/${encodeURIComponent(activeConversation.id)}/members`, "POST", { userId });
      }
      setSelectedMemberIds([]);
      await loadOverview(true);
    } catch (reason) {
      await loadOverview(true);
      setError(t(reason instanceof Error ? reason.message : "Could not add group members."));
    } finally { setSavingConversation(false); }
  }

  async function removeGroupMember(person: Participant) {
    if (!activeConversation || activeConversation.kind !== "group") return;
    if (!window.confirm(t(`Remove ${person.displayName} from this group chat?`))) return;
    setError("");
    try {
      await mutate(`/api/modules/chat/conversations/${encodeURIComponent(activeConversation.id)}/members/${encodeURIComponent(person.id)}`, "DELETE");
      await loadOverview(true);
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not remove this group member.")); }
  }

  async function changeGroupMemberRole(person: Participant) {
    if (!activeConversation || activeConversation.kind !== "group") return;
    const role = person.role === "admin" ? "member" : "admin";
    setError("");
    try {
      await mutate(`/api/modules/chat/conversations/${encodeURIComponent(activeConversation.id)}/members/${encodeURIComponent(person.id)}`, "PATCH", { role });
      await loadOverview(true);
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not update this group member.")); }
  }

  const filteredContacts = contacts.filter((contact) => contact.displayName.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  const activeRole = activeConversation?.participants.find((person) => person.id === currentUserId)?.role;
  const canManageActiveGroup = activeConversation?.kind === "group" && !activeConversation.eventId && (activeRole === "owner" || activeRole === "admin");
  const isGroupCreator = activeConversation?.kind === "group" && activeConversation.createdBy === currentUserId;

  return <>
    <div className={`demo-notice ${error ? "demo-notice-error" : ""}`}><span className="demo-dot" />{error ? t(error) : t("Chat for {location} · {count} conversations").replace("{location}", department.location).replace("{count}", String(conversations.length))}</div>
    <section className="page-heading chat-page-heading">
      <div><div className="eyebrow">{t("Your Community")}</div><h1>{t("Chat")}</h1><p className="page-subtitle">{t("Private conversations for {location}.").replace("{location}", department.location)}</p></div>
    </section>

    {error && <p className="chat-feedback" role="alert"><CircleAlert size={14} />{error}</p>}
    <section className="directory-card chat-layout" aria-label={t("Chat")}>
      <aside className="chat-sidebar">
        <div className="chat-sidebar-heading"><div><h2>{t("Messages")}</h2><p>{t("Direct messages and group chats.")}</p></div><div className="chat-sidebar-actions"><button className="button button-secondary" type="button" onClick={() => { setGroupChatPicker(true); setComposing(false); setActiveId(""); setManagingConversation(false); }}>{t("Group chat")}</button><button className="button button-primary chat-new-button" type="button" onClick={() => { setComposing(true); setGroupChatPicker(false); setActiveId(""); setManagingConversation(false); setSelectedIds([]); setGroupName(""); }}><Plus size={14} />{t("New chat")}</button></div></div>
        {loading ? <p className="chat-empty" role="status">{t("Loading conversations…")}</p> : conversations.length === 0 && !composing ? <div className="chat-sidebar-empty"><MessageCircle size={18} /><span>{t("Your conversations will appear here.")}</span></div> : <div className="chat-conversation-list">
          {conversations.map((conversation) => {
            const title = conversationTitle(conversation, currentUserId, t);
            const others = conversation.participants.filter((person) => person.id !== currentUserId);
            const groupPresence = others.some((person) => presenceStatus(person) === "online") ? "online" : others.some((person) => presenceStatus(person) === "away") ? "away" : "offline";
            return <div className="chat-conversation-row" key={conversation.id}>
              <button className={`chat-conversation${conversation.id === activeId && !composing ? " chat-conversation-active" : ""}`} type="button" onClick={() => { setActiveId(conversation.id); setComposing(false); setManagingConversation(false); }}>
                <span className={`chat-avatar${conversation.kind === "group" ? " chat-avatar-group" : ""}`}>{conversation.kind === "group" ? <Users size={16} /> : title.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>
                <span className="chat-conversation-copy"><span className="chat-conversation-title">{presenceDot(groupPresence, t)}{title}</span><span className="chat-conversation-preview">{conversation.lastMessage ?? (conversation.kind === "group" ? t("{count} participants").replace("{count}", String(conversation.participants.length)) : t("Start a conversation"))}</span></span>
                {conversation.unreadCount > 0 && <span className="chat-unread-count" aria-label={t(conversation.unreadCount === 1 ? "{count} unread message" : "{count} unread messages").replace("{count}", String(conversation.unreadCount))}>{conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}</span>}
              </button>
              {!conversation.groupId && !conversation.eventId && <button className="chat-conversation-delete" type="button" aria-label={t("Delete chat with {title}").replace("{title}", title)} title={t("Delete chat for everyone")} onClick={() => void deleteConversation(conversation)}><Trash2 size={14} /></button>}
            </div>;
          })}
        </div>}
        <div className="chat-online-note" aria-label={t("Presence key")}><span>{t("No dot: offline")}</span><span>{presenceDot("online", t)} {t("Online")}</span><span>{presenceDot("away", t)} {t("Unfocused, no notifications")}</span></div>
      </aside>

      <div className="chat-main">
        {groupChatPicker ? <section className="chat-new-panel"><div className="chat-thread-heading"><div><h2>{t("Church group chat")}</h2><p>{t("Group chat membership follows active group membership and leader roles.")}</p></div><button className="chat-close-button" type="button" onClick={() => setGroupChatPicker(false)} aria-label={t("Close group chat picker")}><X size={17} /></button></div><form className="chat-create-form" onSubmit={openChurchGroupChat}><label>{t("Group")}<select required value={selectedChurchGroupId} onChange={(event) => setSelectedChurchGroupId(event.target.value)}><option value="">{t("Choose a group")}</option>{churchGroups.map((group) => <option key={group.id} value={group.id}>{group.name}{group.hasChat ? ` · ${t("Chat ready")}` : group.canCreate ? ` · ${t("Create chat")}` : ` · ${t("Leader setup required")}`}</option>)}</select></label><p className="chat-group-link-note">{t("Only active members with location accounts can use the chat. Group leaders manage membership through the group record.")}</p>{!churchGroups.length && <p className="chat-empty">{t("You do not have an active group membership with a linked account.")}</p>}<div className="chat-create-footer"><span>{t("Existing group chats open for members; a leader creates the first chat.")}</span><button className="button button-primary" type="submit" disabled={!selectedChurchGroupId || (!churchGroups.find((group) => group.id === selectedChurchGroupId)?.hasChat && !churchGroups.find((group) => group.id === selectedChurchGroupId)?.canCreate)}><MessageCircle size={14} />{t("Open group chat")}</button></div></form></section> : composing ? <section className="chat-new-panel">
          <div className="chat-thread-heading"><div><h2>{t("New chat")}</h2><p>{t("Choose one person for a direct message or multiple people for a group.")}</p></div><button className="chat-close-button" type="button" onClick={() => { setComposing(false); setSelectedIds([]); setGroupName(""); }} aria-label={t("Close new conversation")}><X size={17} /></button></div>
          <form className="chat-create-form" onSubmit={createConversation}>
            <label className="chat-contact-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Find a person")} aria-label={t("Find a person")} /></label>
            {selectedIds.length > 1 && <label className="chat-group-name">{t("Group name")} <span className="optional-label">{t("Optional")}</span><input value={groupName} onChange={(event) => setGroupName(event.target.value)} maxLength={80} placeholder={t("e.g. Sunday volunteers")} /></label>}
            <div className="chat-contact-list">
              {filteredContacts.length === 0 ? <p className="chat-empty">{t("No matching people.")}</p> : filteredContacts.map((contact) => <label className="chat-contact-option" key={contact.id}>
                <input type="checkbox" checked={selectedIds.includes(contact.id)} onChange={() => toggleContact(contact.id)} />
                <span className="chat-contact-avatar">{contact.displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>
                <span>{contact.displayName}{contact.isAdmin && <small>{t("Server Administrator")}</small>}</span>
                <small>{presenceStatus(contact) === "offline" ? t("Offline") : <>{presenceDot(presenceStatus(contact), t)}{presenceStatus(contact) === "away" ? t("Away") : t("Online")}</>}</small>
              </label>)}
            </div>
            <div className="chat-create-footer"><span>{selectedIds.length ? t("{count} selected").replace("{count}", String(selectedIds.length)) : t("Select one or more people")}</span><button className="button button-primary" type="submit" disabled={!selectedIds.length}><MessageCircle size={14} />{selectedIds.length > 1 ? t("Create group") : t("Start chat")}</button></div>
          </form>
        </section> : activeConversation ? <>
          <div className="chat-thread-heading">
            <span className="chat-avatar">{conversationTitle(activeConversation, currentUserId, t).split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span>
            <div className="chat-thread-title"><h2>{conversationTitle(activeConversation, currentUserId, t)}</h2><p>{activeConversation.kind === "group" ? `${t("{count} participants").replace("{count}", String(activeConversation.participants.length))} · ${t("Group chat")}` : (() => { const other = activeConversation.participants.find((person) => person.id !== currentUserId); const status = other ? presenceStatus(other) : "offline"; return status === "offline" ? t("Direct message") : status === "away" ? t("Away") : t("Online"); })()}</p></div>
            <button className="chat-close-button" type="button" onClick={() => setConversationDetailsOpen(true)} aria-label={t("Conversation details")} title={t("Conversation details")}><Info size={15} /></button>
            {activeConversation.eventId && onNavigateEntity && <button className="button button-secondary" type="button"
              onClick={() => { if (activeConversation.eventId) onNavigateEntity("event", activeConversation.eventId); }}>
              {t("Open event")}
            </button>}
            {(activeConversation.kind === "direct" || (canManageActiveGroup && !activeConversation.groupId)) && <button className="chat-close-button" type="button" onClick={() => managingConversation ? setManagingConversation(false) : beginManagingConversation(activeConversation)} aria-label={t(managingConversation ? "Close chat settings" : "Edit chat settings")} title={t(managingConversation ? "Close chat settings" : "Edit chat settings")}><Pencil size={15} /></button>}
          </div>
          {managingConversation ? <section className="chat-management-panel">
            {activeConversation.kind === "direct" ? <>
              <div><h3>{t("Shared chat name")}</h3><p>{t("Both participants will see this suffix after the other person’s name.")}</p></div>
              <form className="chat-management-form" onSubmit={saveConversationEdits}>
                <label>{t("Shared suffix")} <span className="optional-label">{t("Optional")}</span><input value={conversationEditSuffix} onChange={(event) => setConversationEditSuffix(event.target.value)} maxLength={60} placeholder={t("e.g. Choir")} /></label>
                <p className="chat-name-preview">{t("Preview:")} {activeConversation.participants.find((person) => person.id !== currentUserId)?.displayName ?? t("Direct message")}{conversationEditSuffix.trim() ? ` · ${conversationEditSuffix.trim()}` : ""}</p>
                <div className="chat-management-actions"><button className="button button-secondary" type="button" onClick={() => setManagingConversation(false)}>{t("Cancel")}</button><button className="button button-primary" type="submit" disabled={savingConversation}>{savingConversation ? t("Saving…") : t("Save name")}</button></div>
              </form>
            </> : <>
              <div><h3>{t("Group chat settings")}</h3><p>{t("Admins can rename the group and manage its members. Only the creator can change admin roles.")}</p></div>
              <form className="chat-management-form" onSubmit={saveConversationEdits}>
                <label>{t("Group name")} <span className="optional-label">{t("Optional")}</span><input value={conversationEditName} onChange={(event) => setConversationEditName(event.target.value)} maxLength={80} placeholder={t("e.g. Sunday volunteers")} /></label>
                <div className="chat-management-actions"><button className="button button-secondary" type="button" onClick={() => setManagingConversation(false)}>{t("Close")}</button><button className="button button-primary" type="submit" disabled={savingConversation}>{savingConversation ? t("Saving…") : t("Save name")}</button></div>
              </form>
              <div className="chat-managed-members"><h4>{t("Members ({count})").replace("{count}", String(activeConversation.participants.length))}</h4>
                {activeConversation.participants.map((person) => <div className="chat-managed-member" key={person.id}>
                  <span className="chat-managed-member-name">{person.displayName}{person.id === currentUserId && <small>{t("You")}</small>}</span>
                  <span className="chat-managed-member-role">{person.id === activeConversation.createdBy ? t("Creator · Admin") : person.role === "admin" ? t("Admin") : t("Member")}</span>
                  {isGroupCreator && person.id !== activeConversation.createdBy && <button className="chat-member-action" type="button" onClick={() => void changeGroupMemberRole(person)} title={t(person.role === "admin" ? "Remove admin role" : "Make admin")}><Shield size={14} />{person.role === "admin" ? t("Demote") : t("Make admin")}</button>}
                  {canManageActiveGroup && person.id !== activeConversation.createdBy && (isGroupCreator || person.role !== "admin") && <button className="chat-member-action chat-member-remove" type="button" onClick={() => void removeGroupMember(person)} title={t("Remove from group")}><Trash2 size={14} />{t("Remove")}</button>}
                </div>)}
              </div>
              <form className="chat-management-form chat-add-members" onSubmit={addGroupMembers}>
                <h4><UserPlus size={15} />{t("Add people")}</h4>
                <label className="chat-contact-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t("Find a person")} aria-label={t("Find a person to add")} /></label>
                <div className="chat-contact-list">
                  {filteredContacts.filter((contact) => !activeConversation.participants.some((person) => person.id === contact.id)).length === 0 ? <p className="chat-empty">{t("No more matching people.")}</p> : filteredContacts.filter((contact) => !activeConversation.participants.some((person) => person.id === contact.id)).map((contact) => <label className="chat-contact-option" key={contact.id}>
                    <input type="checkbox" checked={selectedMemberIds.includes(contact.id)} onChange={() => setSelectedMemberIds((current) => current.includes(contact.id) ? current.filter((id) => id !== contact.id) : [...current, contact.id])} />
                    <span className="chat-contact-avatar">{contact.displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span><span>{contact.displayName}</span>
                  </label>)}
                </div>
                <div className="chat-management-actions"><span>{selectedMemberIds.length ? t("{count} selected").replace("{count}", String(selectedMemberIds.length)) : t("Select people to add")}</span><button className="button button-primary" type="submit" disabled={!selectedMemberIds.length || savingConversation}>{savingConversation ? t("Adding…") : t("Add to group")}</button></div>
              </form>
            </>}
          </section> : <>
          {typingUsers.length > 0 && <p className="chat-typing-indicator" role="status">{typingUsers[0]} {t("is typing…")}</p>}
          <div className="chat-message-list">
            {messagesLoading ? <p className="chat-empty" role="status">{t("Loading messages…")}</p> : messages.length === 0 ? <div className="chat-empty-state"><span><MessageCircle size={20} /></span><strong>{t("Start the conversation")}</strong><p>{t("Send a private message to {name}.").replace("{name}", conversationTitle(activeConversation, currentUserId, t))}</p></div> : messages.map((message) => {
              const own = message.userId === currentUserId;
              return <article className={`chat-message${own ? " chat-message-own" : ""}`} key={message.id}>
                <div className="chat-message-meta"><strong>{own ? t("You") : message.author}</strong><time dateTime={message.createdAt}>{timeLabel(message.createdAt)}</time></div>
                <p>{message.body}</p>
                {own && message.seenBy.length > 0 && <small className="chat-seen-receipt">{t("Seen by")} {message.seenBy.join(", ")}</small>}
                {(own || canModerate) && <button type="button" className="chat-delete" onClick={() => void remove(message)} aria-label={t("Delete message from {author}").replace("{author}", message.author)} title={t(canModerate && !own ? "Moderate message" : "Delete your message")}><Trash2 size={13} /></button>}
              </article>;
            })}
          </div>
          <form className="chat-compose" onSubmit={send}>
            <label className="chat-compose-label" htmlFor="chat-message">{t("Message")}</label>
            <textarea id="chat-message" value={draft} onFocus={() => setComposerFocused(true)} onBlur={() => setComposerFocused(false)} onChange={(event) => setDraftThread({ id: activeId, text: event.target.value })} onKeyDown={(event) => { if (event.key === "Enter" && !event.altKey && !event.nativeEvent.isComposing) { event.preventDefault(); void sendMessage(); } }} maxLength={2000} rows={2} placeholder={t("Write a message… (Enter to send, Alt+Enter for a new line)")} aria-describedby="chat-character-count" />
            <div className="chat-compose-footer"><span id="chat-character-count">{draft.length}/2000</span><button className="button button-primary" type="submit" disabled={sending || !draft.trim()}><Send size={14} />{sending ? t("Sending…") : t("Send")}</button></div>
          </form>
          </>}
        </> : <div className="chat-select-empty"><span><MessageCircle size={23} /></span><strong>{t("Select a conversation")}</strong><p>{t("Select a conversation or start a new chat with one or more people.")}</p><button className="button button-primary" type="button" onClick={() => { setComposing(true); setManagingConversation(false); setSelectedIds([]); }}><Plus size={14} />{t("New chat")}</button></div>}
      </div>
    </section>
      {conversationDetailsOpen && activeConversation && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setConversationDetailsOpen(false)}><section className="modal chat-details-modal" role="dialog" aria-modal="true" aria-labelledby="chat-details-title"><div className="modal-heading"><div><span className="eyebrow">{t(activeConversation.kind === "group" ? "Group chat" : "Direct message")}</span><h2 id="chat-details-title">{conversationTitle(activeConversation, currentUserId, t)}</h2><p>{t("Conversation details")}</p></div><button className="icon-button" type="button" aria-label={t("Close dialog")} onClick={() => setConversationDetailsOpen(false)}><X size={19} /></button></div><dl className="chat-details-grid"><div><dt>{t("Participants")}</dt><dd>{activeConversation.participants.length}</dd></div><div><dt>{t("Last activity")}</dt><dd>{timeLabel(activeConversation.updatedAt)}</dd></div><div className="chat-details-wide"><dt>{t("Latest message")}</dt><dd>{activeConversation.lastMessage || t("No messages yet.")}</dd></div></dl><section className="chat-details-participants"><h3>{t("Participants")}</h3><ul>{activeConversation.participants.map((person) => <li key={person.id}><span className="chat-contact-avatar">{person.displayName.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span><span><strong>{person.displayName}{person.id === currentUserId ? ` · ${t("You")}` : ""}</strong><small>{person.id === activeConversation.createdBy ? t("Creator") : person.role === "admin" ? t("Admin") : t("Member")}</small></span><small>{presenceStatus(person) === "offline" ? t("Offline") : presenceStatus(person) === "away" ? t("Away") : t("Online")}</small></li>)}</ul></section><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setConversationDetailsOpen(false)}>{t("Close")}</button></div></section></div>}
      <footer className="page-footer"><span>{t("Conversations are private to their participants in {location}.").replace("{location}", department.location)}</span><span>{t("Direct chat suffixes sync between both participants; group settings are managed by admins.")}</span></footer>
  </>;
}
