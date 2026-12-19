import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Bell, Link2, MessageCircle, Newspaper, Send, Trash2 } from "lucide-react";
import type { ModuleContext } from "../../module-registry";
import { translateModuleText } from "../../module-registry";
import { formatUserDate } from "../../date-format";
import { isGroupAccessChange } from "../../group-access-realtime";
import { translationsForModule } from "../translations";
import { PostBody, PostBodyEditor, type PostBodyFormat } from "./PostBody";
import { DigestPreferences } from "./DigestPreferences";
import { EmailHistory } from "./EmailHistory";
import { GroupSubscriptions, type FeedGroup, type PostAudienceLimit, type PostVisibility } from "./GroupSubscriptions";
import { FeedPostAudience } from "./FeedPostAudience";
import { emptyFeedPostFilters, FeedPostFilters, type FeedPostFilterValues, type FeedPostScope } from "./FeedPostFilters";
import { GroupPostAlertPreferences } from "./GroupPostAlertPreferences";
import { ExternalFeedSubscriptions, useExternalFeedPosts, type ExternalFeedSubscription } from "./ExternalFeedSubscriptions";
import "./community-feed.css";
import "./community-feed-details.css";

type FeedComment = { id: string; body: string; authorId: string; authorName: string; createdAt: string };
type FeedAttachment = { id: string; filename: string; contentType: string; url: string };
type FeedLink = { type: "person" | "group" | "wiki" | "song"; id: string; label: string };
type EntityOption = { id: string; label: string };
type FeedNotification = { id: string; postId: string; kind: "post" | "reaction" | "comment" | "mention"; createdAt: string; readAt: string | null; actorName: string | null; postTitle: string; summary: string };
type FeedReport = { id: string; postId: string; title: string; body: string; authorName: string; reporterName: string; reason: "spam" | "inappropriate" | "harmful" | "other"; details: string; status: "open" | "dismissed" | "actioned"; createdAt: string };
type FeedNotificationPreferences = { posts: boolean; reactions: boolean; comments: boolean; emailPosts: boolean; emailReactions: boolean; emailComments: boolean };
type FeedPost = {
  id: string;
  title: string;
  body: string;
  bodyFormat?: PostBodyFormat;
  authorId: string;
  authorName: string;
  createdAt: string;
  publishAt: string | null;
  publishedAt?: string | null;
  expiresAt: string | null;
  expiredAt: string | null;
  commentsEnabled: boolean;
  groupId: string | null;
  groupName: string | null;
  visibility: PostVisibility;
  publicAudience?: boolean;
  myReaction: "like" | "love" | "pray" | "celebrate" | null;
  reactions: Partial<Record<"like" | "love" | "pray" | "celebrate", number>>;
  likeCount: number;
  likedByMe: boolean;
  canDelete: boolean;
  canEdit?: boolean;
  canPublish?: boolean;
  canChangeVisibility?: boolean;
  editableUntil?: string | null;
  maximumVisibility?: PostAudienceLimit;
  editedAt?: string | null;
  comments: FeedComment[];
  attachments: FeedAttachment[];
  links: FeedLink[];
};

function clearGroupScopedLinks(post: FeedPost): FeedPost {
  const links = post.links.filter(link => link.type === "person");
  return links.length === post.links.length ? post : { ...post, links };
}

function changesPostingGroups(payload: unknown) {
  if (!payload || typeof payload !== "object") return false;
  const { action, path, method } = payload as { action?: string; path?: string; method?: string };
  return (path === "/api/groups" && method === "POST")
    || (path === "/api/groups/:id" && method === "PUT")
    || action === "duplicated" || action === "types-updated" || action === "churchtools-structure-imported"
    || action === "registration-group-created" || action === "registration-groups-scheduled";
}

function formatPostDate(value: string) {
  return formatUserDate(value, true);
}

function isScheduled(post: FeedPost) {
  return Boolean(post.publishAt && new Date(post.publishAt).getTime() > Date.now());
}

function canEditPost(post: FeedPost, now = Date.now()) {
  return (post.canEdit ?? post.canDelete) && (!post.editableUntil || Date.parse(post.editableUntil) > now);
}

function PublicationTime({ post, t }: { post: FeedPost; t: (message: string) => string }) {
  const scheduledAt = isScheduled(post) ? post.publishAt : null;
  const displayedTime = scheduledAt ?? post.publishedAt ?? post.createdAt;
  return <time dateTime={displayedTime}>
    {scheduledAt ? `${t("Scheduled for")} ${formatPostDate(displayedTime)}` : formatPostDate(displayedTime)}
  </time>;
}

function EditedTime({ editedAt, t }: { editedAt: string; t: (message: string) => string }) {
  return <time className="community-post-edited" dateTime={editedAt}>
    {t("Edited {date}").replace("{date}", formatPostDate(editedAt))}
  </time>;
}

function EditWindowStatus({ post, now, t }: { post: FeedPost; now: number; t: (message: string) => string }) {
  if (!post.editableUntil) return null;
  return canEditPost(post, now)
    ? <time className="community-post-edit-window" dateTime={post.editableUntil}>
      {t("Editable until {date}").replace("{date}", formatPostDate(post.editableUntil))}
    </time>
    : <small className="community-post-edit-window">{t("Editing closed")}</small>;
}

const noExternalSubscriptions: ExternalFeedSubscription[] = [];
type FeedDiscovery = { groups: { id: string; name: string }[]; sites: { origin: string; label: string }[] };
const emptyDiscovery: FeedDiscovery = { groups: [], sites: [] };
type ExternalPost = ReturnType<typeof useExternalFeedPosts>["posts"][number];

function ExternalPostCard({ post, t }: { post: ExternalPost; t: (message: string) => string }) {
  const groupUrl = new URL("/group/" + post.groupId, post.origin).href;
  const postUrl = new URL("/community-post/" + post.id, post.origin).href;
  return <article className="community-post-card">
    <header className="community-post-header"><div className="community-post-author">
      <strong data-no-translate>{post.locationName}</strong>
      <small data-no-translate>{new URL(post.origin).host}</small>
      <time dateTime={post.publishedAt}>{formatPostDate(post.publishedAt)}</time>
    </div></header>
    <a className="community-post-group" href={groupUrl} target="_blank" rel="noreferrer" data-no-translate>{post.groupName}</a>
    {post.title && <h2 data-no-translate>{post.title}</h2>}
    <p className="community-post-body" data-no-translate>{post.body}</p>
    <div className="community-post-actions"><a className="community-post-details" href={postUrl} target="_blank" rel="noreferrer">{t("Open original post")}</a></div>
  </article>;
}

function groupFromFeedNavigation(state: string) {
  return /^group-posts:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(state)?.[1].toLowerCase() ?? "";
}

function publicationDateFormatter(timeZone: string) {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }); }
  catch { return new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }); }
}

export function CommunityFeedModule({
  department, departmentId, csrfToken, language, canManageSite, onNavigateEntity, state, onStateChange, realtime,
}: ModuleContext) {
  const t = (message: string) => translateModuleText(message, translationsForModule("community-feed"), language);
  const canReviewReports = canManageSite || (department.modulePermissions?.["community-feed"] ?? []).includes("moderate");
  const [posts, setPosts] = useState<FeedPost[]>([]);
  const [groups, setGroups] = useState<FeedGroup[]>([]);
  const [groupsLocationId, setGroupsLocationId] = useState("");
  const [discovery, setDiscovery] = useState<{ departmentId: string; data: FeedDiscovery } | null>(null);
  const [subscriptionBusy, setSubscriptionBusy] = useState(false);
  const subscriptionRequest = useRef(false);
  const [groupId, setGroupId] = useState(() => groupFromFeedNavigation(state));
  const [groupFilter, setGroupFilter] = useState(() => groupFromFeedNavigation(state));
  const [postSearch, setPostSearch] = useState("");
  const [submittedPostSearch, setSubmittedPostSearch] = useState("");
  const [appliedFilters, setAppliedFilters] = useState<{ departmentId: string; values: FeedPostFilterValues } | null>(null);
  const postFilters = appliedFilters?.departmentId === departmentId ? appliedFilters.values : emptyFeedPostFilters;
  const [feedScope, setFeedScope] = useState<FeedPostScope>(
    () => groupFromFeedNavigation(state) ? "groups" : "all",
  );
  const [externalSelection, setExternalSelection] = useState<{ departmentId: string; items: ExternalFeedSubscription[] } | null>(null);
  const externalSubscriptions = externalSelection?.departmentId === departmentId ? externalSelection.items : noExternalSubscriptions;
  const setExternalSubscriptions = useCallback((items: ExternalFeedSubscription[]) => {
    setExternalSelection({ departmentId, items });
  }, [departmentId]);
  const showExternal = (feedScope === "all" || feedScope === "following") && !postFilters.authorId
    && (!postFilters.visibility || postFilters.visibility === "group");
  const externalFeed = useExternalFeedPosts(departmentId, showExternal ? externalSubscriptions : noExternalSubscriptions);
  const [visibilityOverride, setVisibilityOverride] = useState<PostVisibility | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [bodyFormat, setBodyFormat] = useState<PostBodyFormat>("plain");
  const [mentionedPeople, setMentionedPeople] = useState<EntityOption[]>([]);
  const [publishAt, setPublishAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [commentsOverride, setCommentsOverride] = useState<boolean | null>(null);
  const currentGroups = groupsLocationId === departmentId ? groups : [];
  const recommendations = discovery?.departmentId === departmentId ? discovery.data : emptyDiscovery;
  const recommendedIds = new Map(recommendations.groups.map((group, index) => [group.id, index]));
  const postableGroups = currentGroups.filter(group => group.canPost).sort((left, right) =>
    (recommendedIds.get(left.id) ?? recommendedIds.size) - (recommendedIds.get(right.id) ?? recommendedIds.size));
  const groupFilterOptions = [...recommendations.groups, ...currentGroups.filter(group => !recommendedIds.has(group.id))];
  const selectedGroup = currentGroups.find(group => group.id === groupId);
  const invitationGroup = groupId ? selectedGroup : feedScope === "groups" ? currentGroups.find(group => group.id === groupFilter) : undefined;
  const postingInvitation = invitationGroup?.postPolicy?.postingInvitation;
  const audienceLimited = selectedGroup?.postPolicy?.maxVisibility === "members";
  const visibility = audienceLimited ? "members" : visibilityOverride ?? selectedGroup?.postPolicy?.defaultVisibility ?? "location";
  const commentsEnabled = commentsOverride ?? selectedGroup?.postPolicy?.defaultCommentsEnabled ?? true;
  const groupDestinationUnavailable = Boolean(groupId && !selectedGroup?.canPost);
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [commentMentionOpen, setCommentMentionOpen] = useState<Record<string, boolean>>({});
  const [commentMentionQueries, setCommentMentionQueries] = useState<Record<string, string>>({});
  const [commentMentionOptions, setCommentMentionOptions] = useState<Record<string, EntityOption[]>>({});
  const [commentMentionPeople, setCommentMentionPeople] = useState<Record<string, EntityOption[]>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [detailsPost, setDetailsPost] = useState<FeedPost | null>(null);
  const currentDetails = detailsPost ? posts.find(post => post.id === detailsPost.id) ?? detailsPost : null;
  const [editClock, setEditClock] = useState(Date.now);
  const now = Math.max(editClock, Date.now());
  const openedSharedPost = useRef("");
  const accessRevision = useRef(0);
  const [editingDetails, setEditingDetails] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editBody, setEditBody] = useState("");
  const [editBodyFormat, setEditBodyFormat] = useState<PostBodyFormat>("plain");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [linkType, setLinkType] = useState<FeedLink["type"]>("person");
  const [linkQuery, setLinkQuery] = useState("");
  const [entityOptions, setEntityOptions] = useState<EntityOption[]>([]);
  const [postLinks, setPostLinks] = useState<FeedLink[]>([]);
  const canMentionPeople = canManageSite || department.role === "site_admin" || (department.permissions ?? []).includes("people_view_private") || (department.permissions ?? []).includes("people_manage");
  const [notifications, setNotifications] = useState<FeedNotification[]>([]);
  const [notificationPreferences, setNotificationPreferences] = useState<FeedNotificationPreferences>({ posts: true, reactions: true, comments: true, emailPosts: true, emailReactions: true, emailComments: true });
  const [notificationPreferencesLoaded, setNotificationPreferencesLoaded] = useState(false);
  const [savingNotificationPreferences, setSavingNotificationPreferences] = useState(false);
  const [reportTarget, setReportTarget] = useState<FeedPost | null>(null);
  const [reportReason, setReportReason] = useState<FeedReport["reason"]>("inappropriate");
  const [reportDetails, setReportDetails] = useState("");
  const [reports, setReports] = useState<FeedReport[]>([]);
  const [showReports, setShowReports] = useState(false);
  const [reportStatus, setReportStatus] = useState<FeedReport["status"]>("open");

  useEffect(() => { if (!canMentionPeople && linkType === "person") setLinkType("group"); }, [canMentionPeople, linkType]);

  useEffect(() => {
    const destination = groupFromFeedNavigation(state);
    if (!destination) return;
    setFeedScope("groups");
    setGroupFilter(destination);
    setGroupId(destination);
    setVisibilityOverride(null);
    setCommentsOverride(null);
    setPostSearch("");
    setSubmittedPostSearch("");
    onStateChange("");
  }, [state, onStateChange]);

  useEffect(() => {
    if (!detailsPost) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === "Escape") setDetailsPost(null); };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [detailsPost]);

  useEffect(() => {
    const currentTime = Date.now();
    const nextUpdate = [...posts, ...(currentDetails ? [currentDetails] : [])]
      .flatMap(post => [post.editableUntil, post.canPublish ? post.publishAt : null])
      .reduce((next, date) => {
        const time = date ? Date.parse(date) : NaN;
        return time > currentTime ? Math.min(next, time) : next;
      }, Infinity);
    if (!Number.isFinite(nextUpdate)) return;
    const timeout = window.setTimeout(() => setEditClock(Date.now()), Math.min(nextUpdate - currentTime + 1, 2_147_483_647));
    return () => window.clearTimeout(timeout);
  }, [posts, currentDetails, editClock]);

  const postsRequest = useRef(0);
  const load = useCallback(async (signal?: AbortSignal) => {
    const requestId = ++postsRequest.current;
    const revision = accessRevision.current;
    const isCurrent = () => !signal?.aborted && postsRequest.current === requestId && accessRevision.current === revision;
    setError("");
    try {
      const parameters = new URLSearchParams({ scope: feedScope });
      if (feedScope === "groups" && groupFilter) parameters.set("groupId", groupFilter);
      if (submittedPostSearch) parameters.set("q", submittedPostSearch);
      for (const [name, value] of Object.entries(postFilters)) {
        if (value) parameters.set(name, value);
      }
      const sharedPostId = new URLSearchParams(window.location.search).get("communityPost")?.toLowerCase();
      const sharedPostKey = sharedPostId && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(sharedPostId)
        ? departmentId + ":" + sharedPostId : "";
      if (sharedPostId && sharedPostKey && openedSharedPost.current !== sharedPostKey) parameters.set("postId", sharedPostId);
      const response = await fetch(`/api/modules/community-feed/posts?${parameters}`, { headers: { "x-department-id": departmentId }, signal, cache: "no-store" });
      const result = await response.json() as FeedPost[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? t("Could not load community posts.") : t("Could not load community posts."));
      if (!isCurrent()) return;
      setPosts(result);
      if (!sharedPostKey || openedSharedPost.current === sharedPostKey
        || new URLSearchParams(window.location.search).get("communityPost")?.toLowerCase() !== sharedPostId) return;
      const sharedPost = result.find((post) => post.id === sharedPostId);
      if (sharedPost) {
        openedSharedPost.current = sharedPostKey;
        setDetailsPost(sharedPost);
      }
    } catch (reason) {
      if (isCurrent()) setError(reason instanceof Error ? t(reason.message) : t("Could not load the community feed."));
    } finally { if (isCurrent()) setLoading(false); }
  }, [departmentId, feedScope, groupFilter, submittedPostSearch, postFilters, language]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const unsubscribe = realtime?.subscribe("module:community-feed:changed", event => {
      const action = (event.payload as { action?: string } | undefined)?.action;
      if (event.departmentId === departmentId && (action === "author-edit-window" || action === "visibility-updated")) {
        void load(controller.signal);
      }
    });
    return () => {
      controller.abort();
      unsubscribe?.();
    };
  }, [load, departmentId, realtime]);

  useEffect(() => {
    let pending: AbortController | undefined;
    function loadGroups() {
      pending?.abort();
      const controller = new AbortController();
      pending = controller;
      void fetch("/api/modules/community-feed/groups", {
        headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
      }).then(async response => {
        const result = await response.json() as FeedGroup[] | { error?: string };
        if (!response.ok || !Array.isArray(result)) throw new Error("Could not load groups for posting.");
        if (controller.signal.aborted) return;
        setGroups(result);
        setGroupsLocationId(departmentId);
      }).catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? t(reason.message) : t("Could not load groups for posting."));
      });
    }
    loadGroups();
    const subscriptions = [
      realtime?.subscribe("core:groups:changed", event => {
        if (event.departmentId !== departmentId) return;
        const recheckAccess = isGroupAccessChange(event.payload);
        if (!recheckAccess && !changesPostingGroups(event.payload)) return;
        if (recheckAccess) setGroups([]);
        loadGroups();
      }),
      realtime?.subscribe("module:community-feed:changed", event => {
        const payload = event.payload as { action?: string } | undefined;
        if (event.departmentId === departmentId && payload?.action === "group-post-policy") loadGroups();
      }),
    ];
    return () => {
      pending?.abort();
      subscriptions.forEach(unsubscribe => unsubscribe?.());
    };
  }, [departmentId, language, realtime]);

  useEffect(() => {
    let pending: AbortController | undefined;
    function loadDiscovery(clear: boolean) {
      pending?.abort();
      if (clear) setDiscovery(null);
      const controller = new AbortController();
      pending = controller;
      void fetch("/api/modules/community-feed/discovery", {
        signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
      }).then(async response => {
        if (!response.ok) return;
        const data = await response.json() as FeedDiscovery;
        if (!controller.signal.aborted && Array.isArray(data.groups) && Array.isArray(data.sites)) {
          setDiscovery({ departmentId, data });
        }
      }).catch(() => { /* Keep the Feed usable when recommendations are unavailable. */ });
    }
    loadDiscovery(true);
    const groupChanged = realtime?.subscribe("core:groups:changed", event => {
      if (event.departmentId !== departmentId) return;
      const accessChanged = isGroupAccessChange(event.payload);
      if (accessChanged || changesPostingGroups(event.payload)) loadDiscovery(accessChanged);
    });
    const settingsChanged = realtime?.subscribe("module:community-feed:changed", event => {
      const payload = event.payload as { action?: string } | undefined;
      if (event.departmentId === departmentId && payload?.action === "feed-discovery-changed") loadDiscovery(true);
    });
    return () => {
      pending?.abort();
      groupChanged?.();
      settingsChanged?.();
    };
  }, [departmentId, realtime]);

  const loadNotifications = useCallback(async () => {
    const revision = accessRevision.current;
    try {
      const response = await fetch("/api/modules/community-feed/notifications", { headers: { "x-department-id": departmentId }, cache: "no-store" });
      const result = await response.json() as { items?: FeedNotification[] };
      if (accessRevision.current === revision && response.ok && Array.isArray(result.items)) setNotifications(result.items);
    } catch { /* Keep the feed available if the inbox request fails. */ }
  }, [departmentId]);

  useEffect(() => { void loadNotifications(); }, [loadNotifications]);

  useEffect(() => realtime?.subscribe("core:groups:changed", event => {
    if (event.departmentId !== departmentId || !isGroupAccessChange(event.payload)) return;
    accessRevision.current++;
    setPosts(current => current.filter(post => !post.groupId).map(clearGroupScopedLinks));
    setDetailsPost(current => current && !current.groupId ? clearGroupScopedLinks(current) : null);
    setEditingDetails(false);
    setReportTarget(current => current && !current.groupId ? clearGroupScopedLinks(current) : null);
    setPostLinks(current => current.filter(link => link.type === "person"));
    if (linkType !== "person") setLinkQuery("");
    setEntityOptions([]);
    setShowReports(false);
    setReports([]);
    setNotifications([]);
    setLoading(true);
    void load();
    void loadNotifications();
  }), [departmentId, linkType, load, loadNotifications, realtime]);

  const loadNotificationPreferences = useCallback(async () => {
    try {
      const response = await fetch("/api/modules/community-feed/notification-preferences", { headers: { "x-department-id": departmentId } });
      const result = await response.json() as FeedNotificationPreferences;
      if (response.ok && typeof result.posts === "boolean" && typeof result.reactions === "boolean" && typeof result.comments === "boolean" && typeof result.emailPosts === "boolean" && typeof result.emailReactions === "boolean" && typeof result.emailComments === "boolean") { setNotificationPreferences(result); setNotificationPreferencesLoaded(true); }
    } catch { /* Leave preference controls disabled if loading fails, so a save cannot overwrite unseen settings. */ }
  }, [departmentId]);

  useEffect(() => { void loadNotificationPreferences(); }, [loadNotificationPreferences]);

  async function sendMutation(path: string, method: string, payload?: object): Promise<Record<string, unknown>> {
    const response = await fetch(path, {
      method,
      headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, ...(payload ? { "content-type": "application/json" } : {}) },
      ...(payload ? { body: JSON.stringify(payload) } : {}),
    });
    const result = await response.json() as Record<string, unknown> & { error?: string };
    if (!response.ok) throw new Error(result.error ? t(result.error) : t("The request could not be completed."));
    return result;
  }

  useEffect(() => {
    if (!linkQuery.trim() || (linkType === "person" && !canMentionPeople)) { setEntityOptions([]); return; }
    const controller = new AbortController();
    const revision = accessRevision.current;
    const timer = window.setTimeout(() => void fetch(`/api/modules/community-feed/entities?${new URLSearchParams({ type: linkType, q: linkQuery })}`, {
      headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
    }).then(async response => {
      const options = await response.json() as EntityOption[];
      if (response.ok && Array.isArray(options) && !controller.signal.aborted
        && (linkType === "person" || accessRevision.current === revision)) setEntityOptions(options);
    }).catch(() => undefined), 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [departmentId, linkType, linkQuery, canMentionPeople]);

  useEffect(() => {
    if (!canMentionPeople) { setCommentMentionOptions({}); return; }
    const controllers: AbortController[] = [];
    const timers = Object.entries(commentMentionQueries).map(([postId, query]) => {
      if (!commentMentionOpen[postId] || !query.trim()) {
        setCommentMentionOptions((current) => ({ ...current, [postId]: [] }));
        return undefined;
      }
      const controller = new AbortController();
      controllers.push(controller);
      return window.setTimeout(() => void fetch(`/api/modules/community-feed/entities?${new URLSearchParams({ type: "person", q: query })}`, { headers: { "x-department-id": departmentId }, signal: controller.signal })
        .then((response) => response.json() as Promise<EntityOption[]>).then((options) => setCommentMentionOptions((current) => ({ ...current, [postId]: options }))).catch(() => undefined), 180);
    });
    return () => { controllers.forEach((controller) => controller.abort()); timers.forEach((timer) => { if (timer !== undefined) window.clearTimeout(timer); }); };
  }, [departmentId, commentMentionOpen, commentMentionQueries, canMentionPeople]);

  function addLink(option: EntityOption) {
    if (linkType === "person") {
      if (canMentionPeople && !mentionedPeople.some((person) => person.id === option.id)) {
        setMentionedPeople((current) => [...current, option]);
        setBody((current) => `${current}${current && !current.endsWith(" ") ? " " : ""}@${option.label}`);
      }
    } else if (!postLinks.some((link) => link.type === linkType && link.id === option.id)) setPostLinks((current) => [...current, { type: linkType, ...option }]);
    setLinkQuery(""); setEntityOptions([]);
  }

  async function uploadAttachment(postId: string, file: File) {
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1] ?? ""); reader.onerror = () => reject(new Error("Could not read the attachment.")); reader.readAsDataURL(file);
    });
    await sendMutation(`/api/modules/community-feed/posts/${postId}/attachments`, "POST", { filename: file.name, contentType: file.type, data });
  }

  function changePostDestination(nextGroupId: string) {
    setGroupId(nextGroupId);
    setVisibilityOverride(null);
    setCommentsOverride(null);
  }

  async function publish(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    if (saving || groupDestinationUnavailable || !body.trim()) return;
    setSaving(true); setError(""); setFeedback("");
    try {
      const validMentions = mentionedPeople.filter((person) => body.includes(`@${person.label}`));
      const result = await sendMutation("/api/modules/community-feed/posts", "POST", { title: title.trim(), body: body.trim(), bodyFormat, mentions: validMentions.map((person) => person.id), publishAt: publishAt ? new Date(publishAt).toISOString() : null, expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null, commentsEnabled, groupId: groupId || null, visibility });
      const postId = String(result.id);
      if (!postId || postId === "undefined") throw new Error("The post was created, but its attachments could not be saved. Refresh the feed and edit the post.");
      for (const file of files) await uploadAttachment(postId, file);
      for (const link of postLinks) await sendMutation(`/api/modules/community-feed/posts/${postId}/links`, "POST", { type: link.type, entityId: link.id });
      setTitle(""); setBody(""); setBodyFormat("plain"); setFiles([]); setPostLinks([]); setMentionedPeople([]); setPublishAt(""); setExpiresAt("");
      changePostDestination(feedScope === "groups" && groupFilter === groupId ? groupId : "");
      setFeedback(publishAt ? t("Your post was scheduled.") : t("Your post was published."));
      await load();
    } catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not publish the post.")); }
    finally { setSaving(false); }
  }

  async function setReaction(post: FeedPost, reaction: "like" | "love" | "pray" | "celebrate") {
    try {
      const removing = post.myReaction === reaction;
      await sendMutation(`/api/modules/community-feed/posts/${post.id}/reactions`, removing ? "DELETE" : "POST", removing ? undefined : { reaction });
      await load();
      await loadNotifications();
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not update your reaction.")); }
  }

  async function toggleComments(post: FeedPost) {
    if (!canEditPost(post)) return;
    try {
      await sendMutation(`/api/modules/community-feed/posts/${post.id}/comments`, "PATCH", { commentsEnabled: !post.commentsEnabled });
      await load();
    } catch (reason) {
      await load();
      setError(reason instanceof Error ? t(reason.message) : t("Could not update comments."));
    }
  }

  async function publishNow(post: FeedPost) {
    if (!(post.canPublish ?? post.canDelete) || !isScheduled(post)) return;
    try {
      await sendMutation(`/api/modules/community-feed/posts/${post.id}/publish`, "POST");
      setFeedback(t("Your scheduled post was published."));
      await load();
      await loadNotifications();
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not publish the scheduled post.")); }
  }

  async function toggleHidden(post: FeedPost) {
    try {
      await sendMutation(`/api/modules/community-feed/posts/${post.id}/hide`, feedScope === "hidden" ? "DELETE" : "POST");
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not update your hidden posts.")); }
  }

  async function toggleSubscription(group: FeedGroup) {
    if (subscriptionRequest.current || groupsLocationId !== departmentId) return;
    subscriptionRequest.current = true;
    setSubscriptionBusy(true);
    try {
      await sendMutation(`/api/modules/community-feed/groups/${group.id}/subscription`, group.isSubscribed ? "DELETE" : "POST");
      setGroups((current) => current.map((item) => item.id === group.id ? { ...item, isSubscribed: !item.isSubscribed } : item));
      if (feedScope === "following") await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not update group subscription.")); }
    finally { subscriptionRequest.current = false; setSubscriptionBusy(false); }
  }

  async function openNotification(notification: FeedNotification) {
    const revision = accessRevision.current;
    try {
      await sendMutation(`/api/modules/community-feed/notifications/${notification.id}/read`, "POST");
      if (accessRevision.current !== revision) return;
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item));
      const response = await fetch(`/api/modules/community-feed/posts?${new URLSearchParams({ scope: "all" })}`, { headers: { "x-department-id": departmentId }, cache: "no-store" });
      const result = await response.json() as FeedPost[];
      if (accessRevision.current !== revision) return;
      const post = Array.isArray(result) ? result.find((item) => item.id === notification.postId) : null;
      if (post) setDetailsPost(post);
      else setFeedback(t("This post is no longer available to you."));
    } catch (reason) {
      if (accessRevision.current === revision) setError(reason instanceof Error ? reason.message : t("Could not open this notification."));
    }
  }

  async function markNotificationsRead() {
    try {
      await sendMutation("/api/modules/community-feed/notifications/read-all", "POST");
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not update notifications.")); }
  }

  async function saveNotificationPreferences() {
    setSavingNotificationPreferences(true); setError(""); setFeedback("");
    try {
      const saved = await sendMutation("/api/modules/community-feed/notification-preferences", "PUT", notificationPreferences) as FeedNotificationPreferences;
      setNotificationPreferences(saved);
      setFeedback(t("Notification preferences saved."));
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not save notification preferences.")); }
    finally { setSavingNotificationPreferences(false); }
  }

  async function sharePost(post: FeedPost, publicLink = false) {
    const url = publicLink ? new URL("/community-post/" + post.id, window.location.origin) : new URL(window.location.href);
    if (publicLink) {
      const response = await fetch("/api/public/community-posts/" + post.id, { credentials: "omit", cache: "no-store" }).catch(() => null);
      if (!response?.ok) {
        setError(t("This post is no longer publicly available."));
        return;
      }
    } else {
      url.searchParams.set("communityPost", post.id);
    }
    try {
      await navigator.clipboard.writeText(url.toString());
      setFeedback(t(publicLink ? "Public post link copied." : "Post link copied."));
    } catch {
      window.prompt(t("Copy this post link"), url.toString());
    }
  }

  function beginEdit(post: FeedPost) {
    if (!canEditPost(post)) return;
    setEditError("");
    setDetailsPost(post);
    setEditTitle(post.title);
    setEditBody(post.body);
    setEditBodyFormat(post.bodyFormat ?? "plain");
    setEditingDetails(true);
  }

  async function savePostEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!currentDetails || !canEditPost(currentDetails) || editSaving || !editBody.trim()) return;
    setEditSaving(true);
    setEditError("");
    try {
      await sendMutation(`/api/modules/community-feed/posts/${currentDetails.id}`, "PATCH", { title: editTitle.trim(), body: editBody.trim(), bodyFormat: editBodyFormat });
      setEditingDetails(false);
      setDetailsPost(null);
      setFeedback(t("Your post was updated."));
      await load();
    } catch (reason) {
      await load();
      setEditError(reason instanceof Error ? t(reason.message) : t("Could not update your post."));
    } finally {
      setEditSaving(false);
    }
  }

  async function updatePostAudience(post: FeedPost, visibility: PostVisibility) {
    if (!post.canChangeVisibility || !canEditPost(post)) throw new Error("Editing closed");
    const saved = await sendMutation(`/api/modules/community-feed/posts/${post.id}/visibility`, "PATCH", { visibility }) as {
      visibility: PostVisibility; editedAt: string | null;
    };
    setDetailsPost(current => current?.id === post.id ? { ...current, ...saved } : current);
    setPosts(current => current.map(item => item.id === post.id ? { ...item, ...saved } : item));
    setFeedback(t("Post audience updated."));
    await load();
  }

  async function comment(post: FeedPost, formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault();
    const commentBody = (commentDrafts[post.id] ?? "").trim();
    if (!commentBody) return;
    try {
      const mentions = (commentMentionPeople[post.id] ?? []).filter((person) => commentBody.includes(`@${person.label}`));
      await sendMutation(`/api/modules/community-feed/posts/${post.id}/comments`, "POST", { body: commentBody, mentions: mentions.map((person) => person.id) });
      setCommentDrafts((current) => ({ ...current, [post.id]: "" }));
      setCommentMentionPeople((current) => ({ ...current, [post.id]: [] }));
      setCommentMentionQueries((current) => ({ ...current, [post.id]: "" }));
      setCommentMentionOptions((current) => ({ ...current, [post.id]: [] }));
      await load();
      await loadNotifications();
    } catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not add your comment.")); }
  }

  async function deletePost(post: FeedPost) {
    if (!window.confirm(t("Delete this post and its comments?"))) return;
    try {
      await sendMutation(`/api/modules/community-feed/posts/${post.id}`, "DELETE");
      setPosts((current) => current.filter((item) => item.id !== post.id));
      setFeedback(t("The post was deleted."));
    } catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not delete the post.")); }
  }

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportTarget) return;
    try {
      await sendMutation(`/api/modules/community-feed/posts/${reportTarget.id}/reports`, "POST", { reason: reportReason, details: reportDetails });
      setReportTarget(null); setReportDetails(""); setFeedback(t("The report was sent to the site administrators for review."));
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not submit this report.")); }
  }

  async function loadReports(status = reportStatus) {
    const revision = accessRevision.current;
    try {
      const response = await fetch(`/api/modules/community-feed/reports?status=${status}`, { headers: { "x-department-id": departmentId } });
      const result = await response.json() as FeedReport[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? t("Could not load post reports.") : t("Could not load post reports."));
      if (accessRevision.current === revision) setReports(result);
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not load post reports.")); }
  }

  async function reviewReport(report: FeedReport, status: "dismissed" | "actioned") {
    try {
      await sendMutation(`/api/modules/community-feed/reports/${report.id}`, "PATCH", { status });
      await loadReports();
      setFeedback(status === "dismissed" ? t("The report was dismissed.") : t("The report was marked as actioned."));
    } catch (reason) { setError(reason instanceof Error ? reason.message : t("Could not update this report.")); }
  }

  const searchTerm = submittedPostSearch.toLocaleLowerCase(language);
  const subscribed = new Set(externalSubscriptions.map(item => item.origin + ":" + item.groupId));
  const hasPostFilters = Boolean(submittedPostSearch || groupFilter && feedScope === "groups" || Object.values(postFilters).some(Boolean));
  const dateFormatter = postFilters.from || postFilters.through ? publicationDateFormatter(department.timeZone) : null;
  const externalMatches = showExternal ? externalFeed.posts.filter(post => {
    if (!subscribed.has(post.origin + ":" + post.groupId)) return false;
    if (dateFormatter) {
      const date = dateFormatter.format(new Date(post.publishedAt));
      if ((postFilters.from && date < postFilters.from) || (postFilters.through && date > postFilters.through)) return false;
    }
    return !searchTerm || [post.title, post.body, post.locationName, post.groupName].some(value => value.toLocaleLowerCase(language).includes(searchTerm));
  }) : [];
  const sharedPostId = new URLSearchParams(window.location.search).get("communityPost")?.toLowerCase();
  const timeline = [
    ...posts.map(local => ({ local, published: Date.parse(local.publishedAt ?? local.publishAt ?? local.createdAt), pinned: local.id === sharedPostId })),
    ...externalMatches.map(external => ({ external, published: Date.parse(external.publishedAt), pinned: false })),
  ];
  if (externalMatches.length) timeline.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.published - a.published);

  return <main className="community-feed-page">
    <header className="page-heading"><div><div className="eyebrow">{t("CHURCH LIFE")}</div><h1>{t("Community")}</h1><p className="page-subtitle">{t("Share news, encouragement, and updates with your church.")}</p></div></header>
    <form className="community-post-composer" onSubmit={(event) => void publish(event)}>
      <div className="community-feed-card-heading"><span className="community-feed-icon"><Newspaper size={18} /></span><div><strong>{t("Share an update")}</strong><small>{visibility === "members" ? t("Only members of the selected group can see this post.")
        : visibility === "group" ? t(selectedGroup?.publicAudience
          ? "Anyone with the link can read this post while the group is public."
          : "This post follows who can view the selected group.")
          : t("Your post will be visible to signed-in members of this location.")}</small></div></div>
      {postingInvitation && <p className="community-post-invitation" data-no-translate>{postingInvitation}</p>}
      <input aria-label={t("Post title")} maxLength={120} placeholder={t("Title (optional)")} value={title} onChange={(event) => setTitle(event.target.value)} />
      <PostBodyEditor label={t("Post text")} placeholder={t("What would you like the church to know?")} value={body} onChange={setBody} format={bodyFormat} onFormatChange={setBodyFormat} t={t} />
      <label>{t("Photos and files (up to five, 1 MiB each)")}<input type="file" multiple accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,text/plain" onChange={(event) => { const chosen = Array.from(event.target.files ?? []).slice(0, 5); const invalid = chosen.find((file) => file.size > 1_048_576); if (invalid) { setError(t("Each attachment must be 1 MiB or smaller.")); setFiles([]); } else { setError(""); setFiles(chosen); } }} /></label>{files.length > 0 && <small>{files.map((file) => file.name).join(" · ")}</small>}
      <div className="community-post-composer-options"><label>{t("Link or mention")}<select value={linkType} onChange={(event) => setLinkType(event.target.value as FeedLink["type"])}><option value="person" disabled={!canMentionPeople}>{t("Mention a person")}</option><option value="group">{t("Group")}</option><option value="wiki">{t("Wiki page")}</option><option value="song">{t("Song")}</option></select></label><label>{t("Search this location")}<input value={linkQuery} onChange={(event) => setLinkQuery(event.target.value)} placeholder={t("Type a name…")} /></label>{entityOptions.length > 0 && <div role="listbox" className="community-entity-options">{entityOptions.map((option) => <button type="button" key={option.id} onClick={() => addLink(option)}>{option.label}</button>)}</div>}</div>{mentionedPeople.length > 0 && <div className="community-post-link-chips">{mentionedPeople.map((person) => <button type="button" key={`mention:${person.id}`} onClick={() => { setMentionedPeople((current) => current.filter((item) => item.id !== person.id)); setBody((current) => current.replace(`@${person.label}`, "").replace(/\s{2,}/g, " ")); }}>@{person.label} ×</button>)}</div>}{postLinks.length > 0 && <div className="community-post-link-chips">{postLinks.map((link) => <button type="button" key={`${link.type}:${link.id}`} onClick={() => setPostLinks((current) => current.filter((item) => item.id !== link.id || item.type !== link.type))}>{link.type}: {link.label} ×</button>)}</div>}
      <div className="community-post-composer-options">
        <label>{t("Post to group (optional)")}<select value={groupId} onChange={event => changePostDestination(event.target.value)}>
          <option value="">{t("Everyone in this location")}</option>
          {groupDestinationUnavailable && <option value={groupId} disabled>{selectedGroup?.name ?? t("Selected group")}</option>}
          {postableGroups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select></label>
        {groupId && !groupDestinationUnavailable && <label>{t("Who can see this post?")}
          <select value={visibility} onChange={event => setVisibilityOverride(event.target.value as PostVisibility)}>
            <option value="location" disabled={audienceLimited}>{t("Everyone in this location")}</option>
            <option value="group" disabled={audienceLimited}>{t("Follow group visibility")}</option>
            <option value="members">{t("Group members only")}</option>
          </select>
        </label>}
        {selectedGroup && <button className="community-post-details" type="button" disabled={subscriptionBusy}
          onClick={() => void toggleSubscription(selectedGroup)}>{selectedGroup.isSubscribed ? t("Unfollow group") : t("Follow group")}</button>}
      </div>
      {groupDestinationUnavailable && groupsLocationId === departmentId && <p role="status">{t("Choose another destination to publish a post.")}</p>}
      <div className="community-post-composer-options"><label>{t("Schedule publication")}<input type="datetime-local" min={new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)} value={publishAt} onChange={(event) => setPublishAt(event.target.value)} /></label><label>{t("Automatically remove after")}<input type="datetime-local" min={publishAt || new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16)} value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></label><label className="community-post-checkbox"><input type="checkbox" checked={commentsEnabled} onChange={(event) => setCommentsOverride(event.target.checked)} />{t("Allow comments")}</label></div>
      <div className="community-post-composer-footer"><small>{body.length}/4000</small><button className="button button-primary" type="submit" disabled={saving || groupDestinationUnavailable || !body.trim()}><Send size={15} />{saving ? t("Saving…") : publishAt ? t("Schedule post") : t("Publish")}</button></div>
    </form>
    {error && <p className="community-feed-error" role="alert">{error}</p>}
    {feedback && <p className="community-feed-feedback" role="status">{feedback}</p>}
    <section className="community-feed-notifications" aria-label={t("Community notifications")}>
      <div className="community-feed-notifications-heading"><strong><Bell size={16} /> {t("Notifications")}{notifications.some((item) => !item.readAt) ? ` · ${notifications.filter((item) => !item.readAt).length}` : ""}</strong>{notifications.some((item) => !item.readAt) && <button type="button" className="community-post-details" onClick={() => void markNotificationsRead()}>{t("Mark all read")}</button>}</div>
      <GroupPostAlertPreferences key={departmentId + ":" + accessRevision.current} departmentId={departmentId} csrfToken={csrfToken} t={t} />
      <details className="community-notification-preferences"><summary>{t("Notification preferences")}</summary><div className="community-notification-preference-group"><strong>{t("In-app alerts")}</strong><div className="community-notification-preference-options"><label><input type="checkbox" disabled={!notificationPreferencesLoaded} checked={notificationPreferences.posts} onChange={(event) => setNotificationPreferences((current) => ({ ...current, posts: event.target.checked }))} />{t("New post notifications")}</label><label><input type="checkbox" disabled={!notificationPreferencesLoaded} checked={notificationPreferences.reactions} onChange={(event) => setNotificationPreferences((current) => ({ ...current, reactions: event.target.checked }))} />{t("Reaction notifications")}</label><label><input type="checkbox" disabled={!notificationPreferencesLoaded} checked={notificationPreferences.comments} onChange={(event) => setNotificationPreferences((current) => ({ ...current, comments: event.target.checked }))} />{t("Comment notifications")}</label></div></div><div className="community-notification-preference-group"><strong>{t("Email alerts")}</strong><p>{t("Email alerts also require Email notifications to be enabled in Notifications for this location.")}</p><div className="community-notification-preference-options"><label><input type="checkbox" disabled={!notificationPreferencesLoaded} checked={notificationPreferences.emailPosts} onChange={(event) => setNotificationPreferences((current) => ({ ...current, emailPosts: event.target.checked }))} />{t("New post email alerts")}</label><label><input type="checkbox" disabled={!notificationPreferencesLoaded} checked={notificationPreferences.emailReactions} onChange={(event) => setNotificationPreferences((current) => ({ ...current, emailReactions: event.target.checked }))} />{t("Reaction email alerts")}</label><label><input type="checkbox" disabled={!notificationPreferencesLoaded} checked={notificationPreferences.emailComments} onChange={(event) => setNotificationPreferences((current) => ({ ...current, emailComments: event.target.checked }))} />{t("Comment email alerts")}</label><button type="button" className="community-post-details" disabled={!notificationPreferencesLoaded || savingNotificationPreferences} onClick={() => void saveNotificationPreferences()}>{savingNotificationPreferences ? t("Saving…") : t("Save preferences")}</button></div></div><DigestPreferences key={departmentId} departmentId={departmentId} language={language} t={t} sendMutation={sendMutation} /></details>
      {notifications.length ? <ul>{notifications.slice(0, 8).map((item) => <li key={item.id} className={item.readAt ? "is-read" : "is-unread"}><button type="button" onClick={() => void openNotification(item)}><span>{item.actorName ? `${item.actorName} ${t(item.summary)}` : item.summary}{item.postTitle ? ` · ${item.postTitle}` : ""}</span><time dateTime={item.createdAt}>{formatPostDate(item.createdAt)}</time></button></li>)}</ul> : <p>{t("You have no community notifications yet.")}</p>}
      <EmailHistory key={departmentId} departmentId={departmentId} t={t} />
    </section>
    <div className="community-feed-filters">
      <form className="community-post-search" role="search" onSubmit={(event) => { event.preventDefault(); setSubmittedPostSearch(postSearch.trim()); }}>
        <label>{t("Search posts")}<input type="search" value={postSearch} maxLength={100} onChange={(event) => {
          setPostSearch(event.target.value);
          if (!event.target.value.trim()) setSubmittedPostSearch("");
        }} /></label>
        <button type="submit" className="community-post-details">{t("Search")}</button>
      </form>
      <label>{t("Show")}<select value={feedScope} onChange={(event) => setFeedScope(event.target.value as FeedPostScope)}><option value="all">{t("All posts")}</option><option value="groups">{t("Group posts")}</option><option value="following">{t("Following")}</option><option value="mine">{t("My posts")}</option><option value="hidden">{t("Hidden posts")}</option>{canReviewReports && <option value="expired">{t("Expired posts")}</option>}</select></label>{feedScope === "groups" && <label>{t("Group")}<select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}><option value="">{t("All my groups")}</option>{groupFilter && !groupFilterOptions.some(group => group.id === groupFilter) && <option value={groupFilter}>{t("Selected group")}</option>}{groupFilterOptions.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>}{canReviewReports && <button type="button" className="community-post-details" onClick={() => { const next = !showReports; setShowReports(next); if (next) void loadReports(); }}>{showReports ? t("Hide reports") : t("Review reports")}</button>}</div>
    <FeedPostFilters departmentId={departmentId} t={t} filters={postFilters} scope={feedScope}
      onApply={values => {
        if (postFilters === values) return;
        setLoading(true);
        setAppliedFilters({ departmentId, values });
      }} />
    {recommendations.groups.length > 0 && <nav className="community-inline-actions" aria-label={t("Recommended groups")}>
      <strong>{t("Recommended groups")}</strong>
      {recommendations.groups.map(group => <button key={group.id} type="button" className="button button-secondary"
        aria-pressed={feedScope === "groups" && groupFilter === group.id} onClick={() => {
          setFeedScope("groups");
          setGroupFilter(group.id);
          setPostSearch("");
          setSubmittedPostSearch("");
          changePostDestination(postableGroups.some(item => item.id === group.id) ? group.id : "");
        }}><span data-no-translate>{group.name}</span></button>)}
    </nav>}
    {groupsLocationId === departmentId && <GroupSubscriptions key={departmentId} groups={groups} busy={subscriptionBusy}
      language={language} t={t} onToggle={(group) => void toggleSubscription(group)} />}
    <ExternalFeedSubscriptions key={departmentId} departmentId={departmentId} csrfToken={csrfToken} t={t}
      recommendedSites={recommendations.sites} onSubscriptionsChange={setExternalSubscriptions} />
    {showExternal && externalSubscriptions.length > 0 && <div className="community-inline-actions">
      <button type="button" className="community-post-details" disabled={externalFeed.loading} onClick={externalFeed.refresh}>
        {t(externalFeed.loading ? "Refreshing external posts…" : "Refresh external posts")}
      </button>
      {externalFeed.unavailableCount > 0 && <p role="status">{t("Some external groups are unavailable.")}</p>}
    </div>}
    {showReports && <section className="community-post-list" aria-label={t("Post reports")}><div className="community-feed-filters"><label>{t("Report status")}<select value={reportStatus} onChange={(event) => { const next = event.target.value as FeedReport["status"]; setReportStatus(next); void loadReports(next); }}><option value="open">{t("Open")}</option><option value="dismissed">{t("Dismissed")}</option><option value="actioned">{t("Actioned")}</option></select></label></div>{reports.length ? reports.map((report) => <article className="community-post-card" key={report.id}><header className="community-post-header"><div className="community-post-author"><strong>{report.title || t("Community update")}</strong><time>{t("Reported by")} {report.reporterName} · {formatPostDate(report.createdAt)}</time></div></header><p>{t("Post by")} {report.authorName} · {t(report.reason)}{report.details ? ` — ${report.details}` : ""}</p><p className="community-post-body">{report.body}</p>{report.status === "open" && <div className="community-post-actions"><button type="button" className="community-post-details" onClick={() => void reviewReport(report, "dismissed")}>{t("Dismiss report")}</button><button type="button" className="community-post-details" onClick={() => void reviewReport(report, "actioned")}>{t("Mark actioned")}</button></div>}</article>) : <p className="community-feed-empty">{t("There are no reports in this status.")}</p>}</section>}
    <section className="community-post-list" aria-label={t("Community posts")}>
      {loading ? <p className="community-feed-empty">{t("Loading posts…")}</p> : timeline.length ? timeline.map(entry => {
        if ("external" in entry) {
          const post = entry.external;
          return <ExternalPostCard key={post.origin + ":" + post.groupId + ":" + post.id} post={post} t={t} />;
        }
        const post = entry.local;
        return <article className="community-post-card" key={post.id}>
        <header className="community-post-header"><span className="community-post-avatar">{post.authorName.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</span><div className="community-post-author"><strong>{post.authorName}</strong><PublicationTime post={post} t={t} />{post.editedAt && <EditedTime editedAt={post.editedAt} t={t} />}</div>{post.canDelete && <div className="community-post-owner-actions">{(post.canPublish ?? post.canDelete) && isScheduled(post) && <button type="button" className="community-post-details" onClick={() => void publishNow(post)}>{t("Publish now")}</button>}<button className="community-post-delete" type="button" aria-label={t("Delete post")} title={t("Delete post")} onClick={() => void deletePost(post)}><Trash2 size={16} /></button></div>}</header>
        {post.groupName && <span className="community-post-group">{post.groupName}{post.visibility === "members" ? ` · ${t("Group members")}` : post.visibility === "group" ? ` · ${t("Follows group visibility")}` : ""}</span>}{post.title && <h2>{post.title}</h2>}<PostBody value={post.body} format={post.bodyFormat} />{post.links?.length > 0 && <div className="community-post-link-chips">{post.links.map((link) => {
          const navigable = link.type === "person" || link.type === "group" || link.type === "wiki" || link.type === "song";
          return navigable && onNavigateEntity
            ? <button type="button" className="community-post-link-chip community-post-link-chip-button" key={`${link.type}:${link.id}`} aria-label={t("Open linked record")} onClick={() => onNavigateEntity(link.type, link.id)}>{link.type}: {link.label}</button>
            : <span className="community-post-link-chip" key={`${link.type}:${link.id}`}>{link.type}: {link.label}</span>;
        })}</div>}{post.attachments?.length > 0 && <div className="community-post-attachments">{post.attachments.map((file) => file.contentType.startsWith("image/") ? <a key={file.id} href={file.url} target="_blank" rel="noreferrer"><img src={file.url} alt={file.filename} loading="lazy" /></a> : <a key={file.id} href={file.url} target="_blank" rel="noreferrer">{file.filename}</a>)}</div>}
        <div className="community-post-actions">{(["like", "love", "pray", "celebrate"] as const).map((reaction) => { const labels = { like: "Like", love: "Love", pray: "Pray", celebrate: "Celebrate" }; const icons = { like: "👍", love: "❤️", pray: "🙏", celebrate: "🎉" }; return <button key={reaction} type="button" className={post.myReaction === reaction ? "community-post-like is-liked" : "community-post-like"} onClick={() => void setReaction(post, reaction)} aria-pressed={post.myReaction === reaction} aria-label={t(labels[reaction])} title={t(labels[reaction])}>{icons[reaction]} {post.reactions?.[reaction] ?? 0}</button>; })}<span><MessageCircle size={16} />{post.comments.length} {t(post.comments.length === 1 ? "comment" : "comments")}</span><button type="button" className="community-post-details" onClick={() => { setDetailsPost(post); setEditingDetails(false); }}>{t("View details")}</button><button type="button" className="community-post-details" onClick={() => void sharePost(post)}><Link2 size={14} /> {t("Share")}</button>{post.publicAudience && <button type="button" className="community-post-details" onClick={() => void sharePost(post, true)}>{t("Copy public link")}</button>}<button type="button" className="community-post-details" onClick={() => void toggleHidden(post)}>{feedScope === "hidden" ? t("Show again") : t("Hide post")}</button>{!post.canDelete && feedScope !== "hidden" && <button type="button" className="community-post-details" onClick={() => { setReportTarget(post); setReportReason("inappropriate"); setReportDetails(""); }}>{t("Report post")}</button>}{canEditPost(post, now) && <><button type="button" className="community-post-details" onClick={() => void toggleComments(post)}>{post.commentsEnabled ? t("Turn comments off") : t("Turn comments on")}</button><button type="button" className="community-post-details" onClick={() => beginEdit(post)}>{t("Edit")}</button></>}<EditWindowStatus post={post} now={now} t={t} /></div>
        {post.comments.length > 0 && <div className="community-post-comments">{post.comments.map((item) => <div className="community-post-comment" key={item.id}><strong>{item.authorName}</strong><p>{item.body}</p><time dateTime={item.createdAt}>{formatPostDate(item.createdAt)}</time></div>)}</div>}
        {post.commentsEnabled && !isScheduled(post) && <><form className="community-comment-form" onSubmit={(event) => void comment(post, event)}><input aria-label={t("Write a comment…")} maxLength={1000} placeholder={t("Write a comment…")} value={commentDrafts[post.id] ?? ""} onChange={(event) => setCommentDrafts((current) => ({ ...current, [post.id]: event.target.value }))} /><button type="submit" className="community-comment-submit" disabled={!(commentDrafts[post.id] ?? "").trim()} aria-label={t("Post comment")}><Send size={16} /></button></form>{canMentionPeople && <div className="community-comment-mention-editor"><button type="button" className="community-post-details" aria-expanded={Boolean(commentMentionOpen[post.id])} onClick={() => setCommentMentionOpen((current) => ({ ...current, [post.id]: !current[post.id] }))}>{t("Mention a person")}</button>{commentMentionOpen[post.id] && <><input aria-label={t("Search this location")} placeholder={t("Search this location")} value={commentMentionQueries[post.id] ?? ""} onChange={(event) => setCommentMentionQueries((current) => ({ ...current, [post.id]: event.target.value }))} />{(commentMentionOptions[post.id] ?? []).length > 0 && <div role="listbox" className="community-entity-options">{commentMentionOptions[post.id]!.map((person) => <button type="button" key={person.id} onClick={() => { setCommentMentionPeople((current) => ({ ...current, [post.id]: [...(current[post.id] ?? []).filter((item) => item.id !== person.id), person] })); setCommentDrafts((current) => ({ ...current, [post.id]: `${current[post.id] ?? ""}${current[post.id]?.trim() ? " " : ""}@${person.label}`.slice(0, 1000) })); setCommentMentionQueries((current) => ({ ...current, [post.id]: "" })); setCommentMentionOptions((current) => ({ ...current, [post.id]: [] })); }}>{person.label}</button>)}</div>}{(commentMentionPeople[post.id] ?? []).length > 0 && <div className="community-post-link-chips">{commentMentionPeople[post.id]!.map((person) => <button type="button" key={person.id} onClick={() => { setCommentMentionPeople((current) => ({ ...current, [post.id]: current[post.id]?.filter((item) => item.id !== person.id) ?? [] })); setCommentDrafts((current) => ({ ...current, [post.id]: (current[post.id] ?? "").replace(`@${person.label}`, "").replace(/\s{2,}/g, " ") })); }}>@{person.label} ×</button>)}</div>}</>}</div>}</>}
      </article>;
      }) : <p className="community-feed-empty">{t(externalFeed.loading && showExternal ? "Loading posts…" : hasPostFilters ? "No posts match these filters." : "There are no posts yet. Share the first update with your church.")}</p>}
    </section>
    {currentDetails && <div className="modal-backdrop" role="presentation" onMouseDown={event => event.target === event.currentTarget && setDetailsPost(null)}>
      <section className="modal community-post-details-modal" role="dialog" aria-modal="true" aria-labelledby="community-post-details-title">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">{t("Church life")}</span>
            <h2 id="community-post-details-title">{editingDetails ? t("Edit post") : currentDetails.title || t("Community update")}</h2>
            <p>{currentDetails.authorName} · <PublicationTime post={currentDetails} t={t} /></p>
            {currentDetails.editedAt && <EditedTime editedAt={currentDetails.editedAt} t={t} />}
          </div>
          <button className="icon-button" type="button" aria-label={t("Close dialog")} onClick={() => { setDetailsPost(null); setEditingDetails(false); }}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <EditWindowStatus post={currentDetails} now={now} t={t} />
        {editingDetails ? <form className="community-post-edit-form" onSubmit={event => void savePostEdit(event)}>
          <input aria-label={t("Post title")} maxLength={120} value={editTitle} onChange={event => setEditTitle(event.target.value)} />
          <PostBodyEditor label={t("Post text")} value={editBody} onChange={setEditBody} format={editBodyFormat} onFormatChange={setEditBodyFormat} t={t} />
          {editError && <p role="alert">{editError}</p>}
          <div className="form-actions">
            <button className="button button-secondary" type="button" onClick={() => setEditingDetails(false)}>{t("Cancel")}</button>
            <button className="button button-primary" type="submit" disabled={editSaving || !canEditPost(currentDetails, now) || !editBody.trim()}>
              {editSaving ? t("Saving…") : t("Save changes")}
            </button>
          </div>
        </form> : <>
          <PostBody value={currentDetails.body} format={currentDetails.bodyFormat} className="community-post-details-body" />
          {currentDetails.groupId && <FeedPostAudience key={`${currentDetails.id}:${currentDetails.visibility}`}
            visibility={currentDetails.visibility} maximum={currentDetails.maximumVisibility ?? "members"}
            publicGroup={currentGroups.find(group => group.id === currentDetails.groupId)?.publicAudience ?? currentDetails.publicAudience ?? false}
            canChange={Boolean(currentDetails.canChangeVisibility) && canEditPost(currentDetails, now)}
            save={visibility => updatePostAudience(currentDetails, visibility)} t={t} />}
          <section className="community-post-details-comments">
            <h3>{t("Comments ({count})").replace("{count}", String(currentDetails.comments.length))}</h3>
            {currentDetails.comments.length
              ? <ul>{currentDetails.comments.map(item => <li key={item.id}><strong>{item.authorName}</strong><p>{item.body}</p><time dateTime={item.createdAt}>{formatPostDate(item.createdAt)}</time></li>)}</ul>
              : <p>{t("No comments yet.")}</p>}
          </section>
          <div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setDetailsPost(null)}>{t("Close")}</button></div>
        </>}
      </section>
    </div>}
    {reportTarget && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setReportTarget(null)}><section className="modal community-post-details-modal" role="dialog" aria-modal="true" aria-labelledby="community-report-title"><div className="modal-heading"><div><span className="eyebrow">{t("Community moderation")}</span><h2 id="community-report-title">{t("Report post")}</h2><p>{reportTarget.title || t("Community update")}</p></div><button className="icon-button" type="button" aria-label={t("Close dialog")} onClick={() => setReportTarget(null)}><span aria-hidden="true">×</span></button></div><form className="community-post-edit-form" onSubmit={(event) => void submitReport(event)}><label>{t("Reason")}<select value={reportReason} onChange={(event) => setReportReason(event.target.value as FeedReport["reason"])}><option value="inappropriate">{t("Inappropriate")}</option><option value="spam">{t("Spam")}</option><option value="harmful">{t("Harmful")}</option><option value="other">{t("Other")}</option></select></label><label>{t("Details (optional)")}<textarea maxLength={500} rows={4} value={reportDetails} onChange={(event) => setReportDetails(event.target.value)} /></label><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setReportTarget(null)}>{t("Cancel")}</button><button className="button button-primary" type="submit">{t("Send report")}</button></div></form></section></div>}
  </main>;
}
