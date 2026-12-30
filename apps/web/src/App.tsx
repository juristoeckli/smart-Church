import { WikiAttachmentDownload } from "./WikiAttachmentDownload";
import { CreationConsentDateField, readCreationConsentFields, readCreationConsentPolicy, useCreationConsentPolicy } from "./person-creation-consent";
import { isPeopleTagLookup, peopleGroupNavigationState, peopleTagNavigationState } from "./people-group-navigation";
import { AccountSetupInvitation, PersonAccountOnboarding } from "./AccountSetupInvitation";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Bell,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  Church,
  CircleHelp,
  ContactRound,
  Copy,
  LayoutDashboard,
  KeyRound,
  Languages,
  Link2,
  LogOut,
  Menu,
  MessageCircle,
  GripVertical,
  Moon,
  Plus,
  Pencil,
  Search,
  Server,
  Settings2,
  SlidersHorizontal,
  Sun,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import { calendarAppointmentLinkFromHash, calendarAppointmentLinkPath, isWikiAttachmentDownloadPath } from "@smart-church/contracts";
import { calendarInfoScreenLinkFromHash } from "./modules/church-calendar/calendar-info-screen-link";
import type { AuthenticatedUser, AuthStatus, Contact, ContactStatus, CreateSiteUser, DepartmentProfile, HttpAccessMode, LocationPermission, PresenterPermission, ServerPermission, SiteUser, UserMenuPreferences, UserPhoneLabel, UserPhoneNumber, UserRelationshipInput, UserRelationshipKind, VideoPermission } from "@smart-church/contracts";
import { Authentication, DemoResetBanner, PasswordChangeRequired } from "./Authentication";
import { SelfSignupPage } from "./SelfSignup";
import { SelfSignupAdmin } from "./SelfSignupAdmin";
import { ServicesEvents } from "./ServicesEvents";
import { servicePlanLinkFromHash } from "./service-plan-link";
import { groupNoteLinkFromHash } from "./group-note-link";
import { groupDirectoryLinkFromHash, type GroupDirectoryFacet } from "./group-directory-link";
import { mergeModuleTranslationOverrides, translateKnownModuleUiOverrideMessage } from "./modules/ui-translation-overrides";
import { PublicEventRegistration } from "./PublicEventRegistration";
import { PublicGroup } from "./PublicGroup";
import { PublicCommunityPost } from "./PublicCommunityPost";
import { PublicGroupSignup } from "./PublicGroupSignup";
import { Overview } from "./Overview";
import { smartChurchBuildInfo } from "./build-info";
import { Groups } from "./Groups";
import { GlobalSearch, type FullSearchDestination } from "./GlobalSearch";
import { BookableResources } from "./BookableResources";
import { type CalendarAppointmentTarget, type CalendarAppointmentNavigation, type CheckInAppointmentTarget, type CheckInAppointmentNavigation, loadRegisteredModules, ModuleHost, ModuleIconHost, ModuleNavigationHost, ModuleSettingsHost, ModuleTranslationHost, moduleTranslation, registeredModules, translateModuleText, type ModuleContext } from "./module-registry";
import { translateKnownModuleMessage, translateModuleMessage, translationsForModule } from "./modules/translations";
import { PresenterRightsFieldset } from "./modules/presenter/PresenterRightsFieldset";
import { LocationAccess } from "./LocationAccess";
import { RuntimeDiagnosticsPanel } from "./RuntimeDiagnosticsPanel";
import { UserSessions } from "./UserSessions";
import { ServerEmailSettings } from "./ServerEmailSettings";
import { ServerLegalContactSettings } from "./ServerLegalContactSettings";
import { PrivacyAdministrationSettings } from "./PrivacyAdministrationSettings";
import { SupportAdministrationSettings } from "./SupportAdministrationSettings";
import { PrivacyConsentPrompt } from "./PrivacyConsentPrompt";
import { ConfidentialityAcceptance } from "./ConfidentialityAcceptance";
import "./server-legal-contact.css";
import { ServerPermissionsFieldset } from "./ServerPermissionsFieldset";
import { ApiKeySettings } from "./ApiKeySettings";
import { MfaSettings } from "./MfaSettings";
import { MfaAdminSettings, matchesMfaUserFilter, mfaUserStatus, type MfaUserFilter } from "./MfaAdminSettings";
import { mfaText } from "./mfa-copy";
import { OwnedServiceUsers } from "./OwnedServiceUsers";
import { configureRealtime, isRealtimeConnected, sendRealtime, subscribeRealtime } from "./realtime";
import { defaultDateTimeFormat, formatUserDate, setUserDateTimeFormat } from "./date-format";
import { browserDefaultLanguage, setActiveLanguage, translate, translateFor } from "./i18n";
import { ThemeControl, type ThemePreference } from "./ThemeControl";

const navigation = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "People", icon: UsersRound },
  { label: "Services & events", icon: CalendarDays },
  { label: "Groups", icon: ContactRound },
  { label: "Resources", icon: Building2 },
] as const;
type MenuSectionPreference = UserMenuPreferences["sections"][number];
type MenuDuplicatePreference = UserMenuPreferences["duplicates"][number];
type MenuItem = { id: string; label: string; targetId?: string; isDuplicate?: boolean; kind?: "module-sub"; moduleId?: string; moduleName?: string; state?: string; parentId?: string };
type MenuPreference = UserMenuPreferences;
const defaultMenuPreference: MenuPreference = { order: [], hidden: [], sections: [], hiddenSections: [], duplicates: [] };
function loadLegacyMenuPreference(userId: string): MenuPreference | null {
  try {
    const saved = localStorage.getItem(`smart-church-menu:${userId}`);
    if (!saved) return null;
    const parsed = JSON.parse(saved) as Partial<MenuPreference>;
    const sections = Array.isArray(parsed.sections) ? parsed.sections.filter((section): section is MenuSectionPreference => Boolean(section && typeof section.id === "string" && typeof section.name === "string" && Array.isArray(section.itemIds))).map((section) => ({ ...section, itemIds: section.itemIds.filter((id): id is string => typeof id === "string") })) : [];
    const duplicates = Array.isArray(parsed.duplicates) ? parsed.duplicates.filter((item): item is MenuDuplicatePreference => Boolean(item && typeof item.id === "string" && typeof item.targetId === "string")) : [];
    return { order: Array.isArray(parsed.order) ? parsed.order.filter((id): id is string => typeof id === "string") : [], hidden: Array.isArray(parsed.hidden) ? parsed.hidden.filter((id): id is string => typeof id === "string") : [], sections, hiddenSections: Array.isArray(parsed.hiddenSections) ? parsed.hiddenSections.filter((id): id is string => typeof id === "string") : [], duplicates };
  } catch { return null; }
}
const videoPermissionOptions: Array<{ value: VideoPermission; label: string; description: string }> = [
  { value: "video_basic", label: "Video Basic", description: "View streaming, routing, status and history." },
  { value: "streaming_operator", label: "Streaming Operator", description: "Start and stop streams; trigger Shelly power cycles." },
  { value: "stream_admin", label: "Stream Admin", description: "Change encoder settings and streaming profiles." },
  { value: "routing_user", label: "Routing User", description: "Change routes and manage routing presets." },
  { value: "routing_admin", label: "Routing Admin", description: "Lock routes and rename sources and destinations." },
];
const locationPermissionOptions: Array<{ value: LocationPermission; label: string; description: string }> = [
  { value: "people_view_private", label: "View private contact details", description: "See email addresses and phone numbers in People." },
  { value: "people_manage", label: "Manage people", description: "Add, edit, delete and import people." },
  { value: "events_manage", label: "Manage services and events", description: "Create, edit and delete schedule entries." },
  { value: "groups_manage", label: "Manage groups", description: "Create groups and manage their membership." },
  { value: "resources_manage", label: "Manage resources", description: "Manage rooms, equipment and booking approvals." },
];
const defaultLogoUrl = "/smart-church-mark.svg";
const THEME_PREFERENCE_STORAGE_KEY = "smart-church-theme-preference";
const initialPasswordCharacters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
const defaultDepartment: DepartmentProfile = {
  id: "",
  location: "Location not configured",
  timeZone: "Europe/Zurich",
  role: "member",
};

function departmentFetch(input: RequestInfo | URL, init: RequestInit = {}, departmentId = "") {
  const headers = new Headers(init.headers);
  if (departmentId) headers.set("x-department-id", departmentId);
  return fetch(input, { ...init, headers });
}

type WorkspacePage = "Overview" | "People" | "Services & events" | "Groups" | "Resources" | "Settings" | `module:${string}`;
type ChatNotification = { id: string; conversationId: string; author: string; body: string; receivedAt: number };
const SYSTEM_NOTIFICATIONS_STORAGE_KEY = "smart-church-system-notifications";
const modulePage = (id: string) => `module:${id}` as WorkspacePage;
const calendarPage = modulePage("church-calendar");
const CalendarInfoScreenDisplay = lazy(() => import("./modules/church-calendar/CalendarInfoScreenDisplay"));

function calendarWorkspaceLinkFromHash(hash: string) {
  return calendarAppointmentLinkFromHash(hash) ?? calendarInfoScreenLinkFromHash(hash);
}
function workspaceLocationLinkFromHash(hash: string) {
  const calendar = calendarWorkspaceLinkFromHash(hash);
  if (calendar) return { departmentId: calendar.departmentId, moduleId: "church-calendar" as const };
  const note = groupNoteLinkFromHash(hash);
  if (note) return { departmentId: note.departmentId, moduleId: "group-hierarchy" as const };
  const directory = groupDirectoryLinkFromHash(hash);
  return directory ? { departmentId: directory.departmentId, moduleId: null } : null;
}
const moduleForPage = (page: WorkspacePage) => page.startsWith("module:") ? registeredModules.find((module) => module.id === page.slice("module:".length)) : undefined;
function moduleAvailable(module: (typeof registeredModules)[number], department: DepartmentProfile, canManageSite: boolean) {
  const enabled = Boolean(module.required) || (department.enabledModules ?? []).includes(module.id);
  if (!enabled || (module.adminOnly && !canManageSite)) return false;
  try { return module.isAvailable?.({ department, canManageSite }) ?? true; }
  catch (error) { console.error(`Optional module availability check failed (${module.id}); the module will stay hidden.`, error); return false; }
}
function savedModuleState(moduleId: string, departmentId: string, fallback: string) {
  if (!departmentId) return fallback;
  try {
    const saved = localStorage.getItem(`smart-church-module-state:${moduleId}:${departmentId}`);
    if (saved !== null) return saved;
    if (moduleId === "video-steffisburg") return localStorage.getItem(`smart-church-video-tab:${departmentId}`) ?? fallback;
  } catch { /* Use the module default when storage is unavailable. */ }
  return fallback;
}
type PersonLinkOption = Pick<Contact, "id" | "firstName" | "lastName" | "email" | "importedFrom"> & { departmentId: string };
const workspacePageHashes: Record<WorkspacePage, string> = {
  Overview: "#overview",
  People: "#people",
  "Services & events": "#services-events",
  Groups: "#groups",
  Resources: "#resources",
  Settings: "#settings",
};
function workspacePageFromHash(hash: string): WorkspacePage | null {
  if (servicePlanLinkFromHash(hash)) return "Services & events";
  if (calendarWorkspaceLinkFromHash(hash)) return calendarPage;
  if (groupNoteLinkFromHash(hash) || groupDirectoryLinkFromHash(hash)) return "Groups";
  const entry = Object.entries(workspacePageHashes).find(([, route]) => route === hash);
  if (entry) return entry[0] as WorkspacePage;
  const oldModuleHash = { "#video-streaming": "video-steffisburg", "#module-video": "video-steffisburg", "#presenter": "presenter", "#sync": "sync", "#system-laptop": "remote-desktop", "#file-storage": "file-storage" }[hash as "#video-streaming" | "#module-video" | "#presenter" | "#sync" | "#system-laptop" | "#file-storage"];
  const parsedModuleId = hash.match(/^#module-([a-z0-9][a-z0-9-]*)$/)?.[1];
  const moduleId = ({ video: "video-steffisburg", "system-laptop": "remote-desktop" } as Record<string, string>)[parsedModuleId ?? ""] ?? parsedModuleId ?? oldModuleHash;
  return moduleId && registeredModules.some((module) => module.id === moduleId) ? modulePage(moduleId) : null;
}
function workspacePageHash(page: WorkspacePage) {
  const module = moduleForPage(page);
  return module ? `#module-${module.id}` : workspacePageHashes[page as Exclude<WorkspacePage, `module:${string}`>];
}
function navigationLabel(label: string, language: AuthenticatedUser["language"]) {
  switch (label) {
    case "Overview": return translateFor(language, "nav.overview");
    case "People": return translateFor(language, "nav.people");
    case "Services & events": return translateFor(language, "nav.events");
    case "Groups": return translateFor(language, "nav.groups");
    case "Resources": return translateFor(language, "nav.resources");
    case "Settings": return translateFor(language, "nav.settings");
    default: return label;
  }
}
function savedWorkspacePage(): WorkspacePage {
  try {
    const saved = localStorage.getItem("smart-church-page");
    if (saved === "Overview" || saved === "Services & events" || saved === "Groups" || saved === "Resources") return saved;
    if (saved === "File storage") return modulePage("file-storage");
    if (saved === "module:video") return modulePage("video-steffisburg");
    if (saved?.startsWith("module:") && registeredModules.some((module) => module.id === saved.slice("module:".length))) return saved as WorkspacePage;
    const legacyModuleIds = { "Video & streaming": "video-steffisburg", Presenter: "presenter", Sync: "sync", "System Laptop": "remote-desktop", "system-laptop": "remote-desktop", "module:system-laptop": "remote-desktop" } as Record<string, string>;
    if (saved && registeredModules.some((module) => module.id === legacyModuleIds[saved])) return modulePage(legacyModuleIds[saved]);
  } catch { /* Use the default page when local storage is unavailable. */ }
  return "People";
}

function initials(contact: Contact) {
  return `${contact.firstName[0] ?? ""}${contact.lastName[0] ?? ""}`.toUpperCase();
}

function importedProfileValue(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => importedProfileValue(item)).filter(Boolean).join(", ");
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (Array.isArray(record.customFields)) return importedProfileValue(record.customFields);
    if ("name" in record && record.name) return String(record.name);
    if ("value" in record) return String(record.value ?? "");
    return JSON.stringify(record);
  }
  return value === null || value === undefined ? "" : String(value);
}

const importedProfileLabels: Record<string, string> = {
  preferredName: "Preferred name", middleName: "Middle name", categoryId: "Category ID", accountStatus: "Account status",
  country: "Country", timezone: "Time zone", familyId: "Family ID", familyRelationship: "Family relationship",
  birthday: "Birthday", anniversary: "Anniversary", gender: "Gender", schoolGrade: "School grade",
  maritalStatus: "Marital status", mailingAddress: "Mailing address", archived: "Archived", contact: "Contact",
  volunteer: "Volunteer", developmentChild: "Development child", specialNeedsChild: "Special needs child",
  demographics: "Demographics", serviceTypes: "Service types", locations: "Locations", customFields: "Custom fields",
};

function parseContactsCsv(source: string): Array<Omit<Contact, "id"> & {consentDate?:string;consentMethodCode?:string;consentGrantor?:string}> {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const text = source.replace(/^\uFEFF/, "");
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"' && quoted && text[index + 1] === '"') { cell += '"'; index += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = []; cell = "";
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  if (quoted) throw new Error("This CSV has an unfinished quoted field.");
  if (rows.length < 2) throw new Error("The CSV needs a header and at least one person.");
  const headers = rows[0].map((header) => header.toLocaleLowerCase().replace(/[^a-z]/g, ""));
  const firstNameIndex = headers.indexOf("firstname");
  const lastNameIndex = headers.indexOf("lastname");
  if (firstNameIndex < 0 || lastNameIndex < 0) throw new Error("The CSV needs “firstName” and “lastName” columns.");
  const at = (values: string[], name: string) => { const column = headers.indexOf(name); return column < 0 ? "" : values[column] ?? ""; };
  return rows.slice(1).filter((values) => values.some(Boolean)).map((values) => {
    const statusValue = at(values, "status").toLocaleLowerCase();
    const status: ContactStatus = statusValue === "visitor" ? "visitor" : "member";
    const firstName = values[firstNameIndex] ?? "";
    const lastName = values[lastNameIndex] ?? "";
    if (!firstName || !lastName) throw new Error("Every CSV row needs a first and last name.");
    const email = at(values, "email");
    const phone = at(values, "phone");
    const consentDate=at(values,"consentdate")||at(values,"datastorageconsentdate")||at(values,"einwilligungsdatum");
    const consentMethodCode=at(values,"consentmethodcode")||at(values,"consentmethod")||at(values,"consentmethodname")||at(values,"einwilligungsart");
    const consentGrantor=at(values,"consentgrantor")||at(values,"grantor")||at(values,"eingewilligtvon");
    return { firstName, lastName, ...(email ? { email } : {}), ...(phone ? { phone } : {}), status, ...(consentDate?{consentDate}:{}), ...(consentMethodCode?{consentMethodCode}:{}), ...(consentGrantor?{consentGrantor}:{}) };
  });
}

function generateInitialPassword() {
  const limit = Math.floor(256 / initialPasswordCharacters.length) * initialPasswordCharacters.length;
  const password: string[] = [];
  while (password.length < 12) {
    const values = new Uint8Array(16);
    window.crypto.getRandomValues(values);
    for (const value of values) {
      if (value < limit) password.push(initialPasswordCharacters[value % initialPasswordCharacters.length]);
      if (password.length === 12) break;
    }
  }
  return password.join("");
}

function WorkspaceApp() {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() => {
    try {
      const saved = localStorage.getItem(THEME_PREFERENCE_STORAGE_KEY);
      if (saved === "dark" || saved === "light" || saved === "system") return saved;
      // Older versions stored the system's current light theme as an explicit
      // choice. Preserve old dark preferences, but let old light values follow
      // the browser/system setting.
      if (localStorage.getItem("smart-church-theme") === "dark") return "dark";
      return "system";
    } catch {
      return "system";
    }
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState(() => typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches === true);
  const theme = themePreference === "system" ? systemPrefersDark ? "dark" : "light" : themePreference;
  const [systemNotificationsEnabled, setSystemNotificationsEnabled] = useState(() => {
    try { return localStorage.getItem(SYSTEM_NOTIFICATIONS_STORAGE_KEY) === "true" && typeof Notification !== "undefined" && Notification.permission === "granted"; }
    catch { return false; }
  });
  const [systemNotificationPermission, setSystemNotificationPermission] = useState<NotificationPermission>(() =>
    typeof Notification === "undefined" ? "denied" : Notification.permission,
  );
  const [systemNotificationFeedback, setSystemNotificationFeedback] = useState("");
  const [dateTimeFormatFeedback, setDateTimeFormatFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [languageFeedback, setLanguageFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [startPageFeedback, setStartPageFeedback] = useState("");
  const [dateTimeFormatDraft, setDateTimeFormatDraft] = useState<AuthenticatedUser["dateTimeFormat"]>(defaultDateTimeFormat);
  const [isSavingDateTimeFormat, setIsSavingDateTimeFormat] = useState(false);
  const [startPageDraft, setStartPageDraft] = useState("");
  const [isSavingStartPage, setIsSavingStartPage] = useState(false);
  const [languageDraft, setLanguageDraft] = useState<AuthenticatedUser["language"] | "auto">("auto");
  const [isSavingLanguage, setIsSavingLanguage] = useState(false);
  const [isLanguageMenuOpen, setIsLanguageMenuOpen] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ContactStatus>("all");
  const [contactSort, setContactSort] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState<WorkspacePage>(() => workspacePageFromHash(window.location.hash) ?? savedWorkspacePage());
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [requestedChatConversationId, setRequestedChatConversationId] = useState<string | null>(null);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [chatNotifications, setChatNotifications] = useState<ChatNotification[]>([]);
  const deliveredSystemChatNotifications = useRef(new Set<string>());
  const activeChatIdRef = useRef<string | null>(null);
  const pageRef = useRef<WorkspacePage>(page);
  activeChatIdRef.current = activeChatId;
  pageRef.current = page;
  const [modulesReady, setModulesReady] = useState(false);
  const modulesLoadedForDepartment = useRef("");
  const departmentsLoadedForUser = useRef("");
  const [moduleState, setModuleState] = useState<{ moduleId: string; departmentId: string; value: string }>({ moduleId: "", departmentId: "", value: "" });
  const entityNavigationRequestId = useRef(0);
  const [pendingGroupNavigation, setPendingGroupNavigation] = useState<{ departmentId: string; id: string; requestId: number; noteId?: string } | null>(null);
  const [pendingGroupDirectoryNavigation, setPendingGroupDirectoryNavigation] = useState<{
    departmentId: string; kind: GroupDirectoryFacet; id: string; requestId: number;
  } | null>(null);
  const [pendingGroupCreateRequestId, setPendingGroupCreateRequestId] = useState(0);
  const [pendingSongNavigation, setPendingSongNavigation] = useState<{ id: string; requestId: number; arrangementId?: string | null } | null>(null);
  const [workspaceHash, setWorkspaceHash] = useState(window.location.hash);
  const openedSharedPlan = useRef("");
  const openedCalendarLink = useRef("");
  const openedGroupNoteLink = useRef("");
  const openedGroupDirectoryLink = useRef("");
  const [calendarAppointmentNavigation, setCalendarAppointmentNavigation] = useState<CalendarAppointmentNavigation | null>(null);
  const [checkInAppointmentNavigation, setCheckInAppointmentNavigation] = useState<CheckInAppointmentNavigation | null>(null);
  const [absenceOrigin, setAbsenceOrigin] = useState<{ departmentId: string; id: string; title: string; eventDate: string }>();
  useEffect(() => {
    if (page !== modulePage("event-absences")) setAbsenceOrigin(undefined);
  }, [page]);
  const [pendingEventNavigation, setPendingEventNavigation] = useState<{ id: string; requestId: number; cueTarget?: import("./module-registry").EventCueTarget; roleTarget?: import("./module-registry").EventRoleTarget; openAttachments?: boolean; openDuties?: boolean; dutyNumbers?: number[]; linkedCueId?: string; positionLink?: { number: number; revision?: string; roleId?: string }; openPositions?: boolean } | null>(null);
  const [pendingResourceNavigation, setPendingResourceNavigation] = useState<{ id: string; requestId: number } | null>(null);
  const [pendingDirectorySearch, setPendingDirectorySearch] = useState<{ destination: FullSearchDestination; departmentId: string; query: string; requestId: number } | null>(null);
  const finishDirectorySearch = useCallback((requestId: number) => {
    setPendingDirectorySearch((current) => current?.requestId === requestId ? null : current);
  }, []);
  const finishGroupNavigation = useCallback((requestId: number) => setPendingGroupNavigation((current) => current?.requestId === requestId ? null : current), []);
  const finishGroupDirectoryNavigation = useCallback((requestId: number) => {
    setPendingGroupDirectoryNavigation((current) => current?.requestId === requestId ? null : current);
  }, []);
  const finishSongNavigation = useCallback((requestId: number) => setPendingSongNavigation((current) => current?.requestId === requestId ? null : current), []);
  const finishEventNavigation = useCallback((requestId: number) => setPendingEventNavigation((current) => current?.requestId === requestId ? null : current), []);
  const finishResourceNavigation = useCallback((requestId: number) => setPendingResourceNavigation((current) => current?.requestId === requestId ? null : current), []);
  const [compactNavigation, setCompactNavigation] = useState(() => window.innerHeight < 900);
  const [collapsedNavSections, setCollapsedNavSections] = useState<Record<string, boolean>>({ core: false, modules: false });
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<Contact | null>(null);
  const [detailsContact, setDetailsContact] = useState<Contact | null>(null);
  const [pendingCorePersonNavigation, setPendingCorePersonNavigation] = useState<string | null>(null);
  const contactImportInput = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (page !== "People" || !pendingCorePersonNavigation) return;
    const person = contacts.find((contact) => contact.id === pendingCorePersonNavigation);
    if (!person) return;
    setDetailsContact(person);
    setPendingCorePersonNavigation(null);
  }, [page, pendingCorePersonNavigation, contacts]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPreferences, setMenuPreferences] = useState<MenuPreference>(defaultMenuPreference);
  const menuPreferenceSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const loadedMenuPreferencesUserId = useRef("");
  const [isMenuEditorOpen, setIsMenuEditorOpen] = useState(false);
  const [isAddingMenuSection, setIsAddingMenuSection] = useState(false);
  const [newMenuSectionName, setNewMenuSectionName] = useState("");
  const [renamingMenuSectionId, setRenamingMenuSectionId] = useState<string | null>(null);
  const [menuSectionNameDraft, setMenuSectionNameDraft] = useState("");
  const [draggedMenuItemId, setDraggedMenuItemId] = useState<string | null>(null);
  const [dragOverMenuItemId, setDragOverMenuItemId] = useState<string | null>(null);
  const [collapsedMenuEditorNodes, setCollapsedMenuEditorNodes] = useState<Record<string, boolean>>({});
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [logoUnavailable, setLogoUnavailable] = useState(false);
  const [isBrandingOpen, setIsBrandingOpen] = useState(false);
  const [brandingDraft, setBrandingDraft] = useState<string | null>(null);
  const [isBrandingSaving, setIsBrandingSaving] = useState(false);
  const [serverSettingsTab, setServerSettingsTab] = useState<"overview" | "personal" | "calendar-sync" | "location" | "switch" | "sites" | "users" | "modules" | "server">("personal");
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("calendarSync")) return;
    setPage("Settings");
    setServerSettingsTab("calendar-sync");
  }, []);
  const [selfSignupEnabled, setSelfSignupEnabled] = useState(false);
  const [selfSignupSites, setSelfSignupSites] = useState<Array<{ id: string; name: string }>>([]);
  const [serviceStatus, setServiceStatus] = useState<{ api: "ok" | "unavailable"; database: "ok" | "unavailable" } | null>(null);
  const [httpAccessMode, setHttpAccessMode] = useState<HttpAccessMode>("none");
  const [httpAccessModeDraft, setHttpAccessModeDraft] = useState<HttpAccessMode>("none");
  const [httpsOrigin, setHttpsOrigin] = useState<string | null>(null);
  const [isHttpAccessSaving, setIsHttpAccessSaving] = useState(false);
  const [httpAccessFeedback, setHttpAccessFeedback] = useState("");
  const [moduleManagementSiteId, setModuleManagementSiteId] = useState("");
  const [moduleDraftIds, setModuleDraftIds] = useState<string[]>([]);
  const [selectedModuleSettingsId, setSelectedModuleSettingsId] = useState("");
  const [isModuleSaving, setIsModuleSaving] = useState(false);
  const [moduleManagementFeedback, setModuleManagementFeedback] = useState("");
  const [installedModuleIds, setInstalledModuleIds] = useState<string[] | null>(null);
  const [moduleRegistrationProblems, setModuleRegistrationProblems] = useState<Array<{ id: string; message: string }>>([]);
  const [installedModuleCatalog, setInstalledModuleCatalog] = useState<Array<{ id: string; name: string; version: string; enabled: boolean; required: boolean; enabledByDefault: boolean }> | null>(null);
  const [moduleRegistryRevision, setModuleRegistryRevision] = useState(0);
  const [department, setDepartment] = useState<DepartmentProfile>(defaultDepartment);
  const creationConsent=useCreationConsentPolicy(department.id,isAddOpen&&!editingContact);
  const dismissGroupNoteLink = useCallback(({ groupId, noteId }: { groupId: string; noteId: string }) => {
    const note = groupNoteLinkFromHash(window.location.hash);
    if (window.location.pathname !== "/" || !note
      || note.departmentId !== department.id || note.groupId !== groupId || note.noteId !== noteId) return;
    const hash = workspacePageHashes.Groups;
    window.history.replaceState(window.history.state, "", hash);
    setWorkspaceHash(hash);
    setPendingGroupNavigation((current) =>
      current?.departmentId === note.departmentId && current.id === groupId && current.noteId === noteId ? null : current);
  }, [department.id]);
  const dismissGroupDirectoryLink = useCallback(() => {
    const link = groupDirectoryLinkFromHash(workspaceHash);
    if (window.location.pathname !== "/" || window.location.hash !== workspaceHash || link?.departmentId !== department.id) return;
    const hash = workspacePageHashes.Groups;
    window.history.replaceState(window.history.state, "", hash);
    setWorkspaceHash(hash);
    setPendingGroupDirectoryNavigation(null);
  }, [department.id, workspaceHash]);
  const [departments, setDepartments] = useState<DepartmentProfile[]>([]);
  const [departmentDraft, setDepartmentDraft] = useState(defaultDepartment);
  const [isAddingLocation, setIsAddingLocation] = useState(false);
  const [isDepartmentSaving, setIsDepartmentSaving] = useState(false);
  const [siteUsers, setSiteUsers] = useState<SiteUser[]>([]);
  const [peopleOptions, setPeopleOptions] = useState<PersonLinkOption[]>([]);
  const [isUsersLoading, setIsUsersLoading] = useState(false);
  const [isUserSaving, setIsUserSaving] = useState(false);
  const [isUserDeleting, setIsUserDeleting] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordSaved, setResetPasswordSaved] = useState(false);
  const [isPasswordResetting, setIsPasswordResetting] = useState(false);
  const [userAccessFeedback, setUserAccessFeedback] = useState<{ message: string; isError: boolean } | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [userListSearch, setUserListSearch] = useState("");
  const [mfaUserFilter, setMfaUserFilter] = useState<MfaUserFilter>("all");
  const [userMemberships, setUserMemberships] = useState<Record<string, { role: "site_admin" | "member"; contactId?: string; permissions: LocationPermission[]; videoPermissions: VideoPermission[]; presenterPermissions: PresenterPermission[]; modulePermissions?: Record<string, string[]> }>>({});
  const [userPhoneNumbers, setUserPhoneNumbers] = useState<UserPhoneNumber[]>([]);
  const [userRelationships, setUserRelationships] = useState<UserRelationshipInput[]>([]);
  const [serverPermissionsDraft, setServerPermissionsDraft] = useState<ServerPermission[]>([]);
  const [isServiceUserDraft, setIsServiceUserDraft] = useState(false);
  const [serviceUserOwnerIdDraft, setServiceUserOwnerIdDraft] = useState("");
  const [isAccountEnabledDraft, setIsAccountEnabledDraft] = useState(true);
  const [canChangePasswordDraft, setCanChangePasswordDraft] = useState(true);
  const [generatedPassword, setGeneratedPassword] = useState("");
  const [isPasswordSaved, setIsPasswordSaved] = useState(false);
  const [newAccountRole, setNewAccountRole] = useState<"server_admin" | "user">("user");
  const [authLoading, setAuthLoading] = useState(true);
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [pendingAuthUser, setPendingAuthUser] = useState<AuthenticatedUser | null>(null);
  const [supportAccessWindow,setSupportAccessWindow]=useState<{userId:string;expiresAt:string;deadline:number}|null>(null);
  const authStatusBarrier=useRef(0);
  const supportScopeActive=useRef(false);
  useEffect(() => {
    setCheckInAppointmentNavigation(current => current?.departmentId === department.id && current.accountId === authUser?.id ? current : null);
  }, [department.id, authUser?.id]);
  const appliedStartPageUserId = useRef("");
  const [csrfToken, setCsrfToken] = useState("");
  const [setupRequired, setSetupRequired] = useState(false);
  const [setupLocation, setSetupLocation] = useState("");
  const [authUnavailableMessage, setAuthUnavailableMessage] = useState("");

  useEffect(() => {
    configureRealtime(department.id, Boolean(authUser && !authUser.mustChangePassword));
    return () => configureRealtime("", false);
  }, [authUser?.id, authUser?.mustChangePassword, department.id]);

  const moduleRealtime = useMemo(() => ({ subscribe: subscribeRealtime, isConnected: isRealtimeConnected, send: sendRealtime }), []);

  const onActiveChatChange = useCallback((conversationId: string | null) => setActiveChatId(conversationId), []);
  const onChatConversationOpened = useCallback((conversationId: string) => {
    setRequestedChatConversationId((current) => current === conversationId ? null : current);
  }, []);
  const applyAuthStatus = useCallback((result: AuthStatus,requestStarted=performance.now()) => {
    if (requestStarted<authStatusBarrier.current) return;
    const user = result.authenticated ? result.user ?? null : null;
    if (!user && supportScopeActive.current) { clearAuthentication("Temporary support access has expired or was revoked."); return; }
    if (user?.supportAccessExpiresAt) {
      supportScopeActive.current=true;
      const remaining=user.supportAccessRemainingMs;
      const deadline=typeof remaining==="number" && Number.isFinite(remaining) ? requestStarted+remaining : performance.now();
      if (deadline<=performance.now()) { clearAuthentication("Temporary support access has expired."); return; }
      setSupportAccessWindow(current => current?.userId===user.id && current.expiresAt===user.supportAccessExpiresAt
        ? {...current,deadline:Math.min(current.deadline,deadline)} : {userId:user.id,expiresAt:user.supportAccessExpiresAt!,deadline});
    } else { supportScopeActive.current=false;setSupportAccessWindow(null); }
    const pending = user && (user.mustChangePassword || result.confidentialityRequired || user.confidentialityRequired);
    setPendingAuthUser(pending ? user : null);
    setAuthUser(pending ? null : user);
    setCsrfToken(result.csrfToken ?? "");
    setSelfSignupEnabled(result.selfSignupEnabled ?? false);
    setSelfSignupSites(result.selfSignupSites ?? []);
  }, []);

  const refreshAuthenticatedStatus = useCallback(async () => {
    const started=performance.now();
    const response = await fetch("/api/auth/status", { cache: "no-store" });
    const result = await response.json() as AuthStatus | { error?: string };
    if (!response.ok || !("authenticated" in result)) throw new Error("Could not check sign-in status.");
    applyAuthStatus(result,started);
    return Boolean(result.authenticated && result.user && !result.confidentialityRequired && !result.user.confidentialityRequired && !result.user.mustChangePassword);
  }, [applyAuthStatus]);

  function completeAuthentication(user: AuthenticatedUser) {
    setAuthUnavailableMessage("");
    setSetupRequired(false);
    setPendingAuthUser(user);
    setAuthUser(null);
    setAuthLoading(true);
    void refreshAuthenticatedStatus().catch((error: unknown) => {
      setPendingAuthUser(null);
      setCsrfToken("");
      setAuthUnavailableMessage(error instanceof Error ? error.message : "Could not check sign-in status.");
    }).finally(() => setAuthLoading(false));
  }

  const refreshCsrfToken = useCallback(async () => {
    const started=performance.now();
    const response = await fetch("/api/auth/status", { cache: "no-store" });
    const result = await response.json() as AuthStatus | { error?: string };
    if (!response.ok || !("authenticated" in result) || !result.authenticated || !result.csrfToken || result.user?.id !== authUser?.id) {
      if (authUser?.supportAccessExpiresAt) clearAuthentication("Temporary support access is unavailable.");
      throw new Error("Your sign-in expired. Refresh the page and sign in again.");
    }
    if (result.confidentialityRequired || result.user?.confidentialityRequired) {
      applyAuthStatus(result,started);
      throw new Error("Please accept the confidentiality declaration to continue.");
    }
    if (started<authStatusBarrier.current) throw new Error("Your sign-in expired. Sign in again.");
    setCsrfToken(result.csrfToken);
    return result.csrfToken;
  }, [authUser?.id,authUser?.supportAccessExpiresAt,applyAuthStatus]);

  // A managed support workspace is visible only within its most recently
  // verified grant. The conservative monotonic deadline avoids browser clock
  // skew and status checks react to revocation and background-tab wakeup.
  useEffect(()=>{
    if (!supportAccessWindow) return;
    const controller=new AbortController();
    const expires=()=>clearAuthentication("Temporary support access has expired or was revoked.");
    let timer:number|undefined;
    function scheduleExpiry(){
      const remaining=supportAccessWindow!.deadline-performance.now();
      if(remaining<=0){expires();return;}
      timer=window.setTimeout(scheduleExpiry,Math.min(remaining,2_147_483_647));
    }
    let checking=false;
    async function verify(){
      if(controller.signal.aborted||checking)return;
      if(performance.now()>=supportAccessWindow!.deadline){expires();return;}
      checking=true;
      const started=performance.now();
      try{
        const response=await fetch("/api/auth/status",{cache:"no-store",signal:controller.signal});
        const result=await response.json() as AuthStatus;
        if(controller.signal.aborted)return;
        if(!response.ok||!result.authenticated||result.user?.id!==supportAccessWindow!.userId||!result.user.supportAccessExpiresAt){expires();return;}
        applyAuthStatus(result,started);
      }catch{if(!controller.signal.aborted)expires();}
      finally{checking=false;}
    }
    scheduleExpiry();
    const unsubscribe=subscribeRealtime("realtime:disconnected",()=>void verify());
    window.addEventListener("focus",verify);
    document.addEventListener("visibilitychange",verify);
    const interval=window.setInterval(()=>void verify(),5000);
    return ()=>{
      controller.abort();unsubscribe();
      if(timer!==undefined)window.clearTimeout(timer);
      window.clearInterval(interval);window.removeEventListener("focus",verify);
      document.removeEventListener("visibilitychange",verify);
    };
  },[supportAccessWindow,applyAuthStatus]);

  useEffect(() => {
    if (!authUser) return;
    const controller = new AbortController();
    async function checkPolicy() {
      if (document.visibilityState === "hidden") return;
      try {
        const started=performance.now();
        const response = await fetch("/api/auth/status", { cache: "no-store", signal: controller.signal });
        if (!response.ok) return;
        const result = await response.json() as AuthStatus;
        if (!controller.signal.aborted && result.user?.id === authUser?.id && (result.confidentialityRequired || result.user?.confidentialityRequired)) applyAuthStatus(result,started);
      } catch { /* The authenticated API also enforces acceptance when the connection resumes. */ }
    }
    window.addEventListener("focus", checkPolicy);
    const interval = window.setInterval(() => void checkPolicy(), 60000);
    return () => {
      controller.abort();
      window.removeEventListener("focus", checkPolicy);
      window.clearInterval(interval);
    };
  }, [authUser?.id, applyAuthStatus]);

  const logoSrc = logoDataUrl || defaultLogoUrl;
  const activeNavSection = page.startsWith("module:") ? "modules" : "core";

  useEffect(() => {
    if (!authUser || !department.id) {
      setUnreadChatCount(0);
      setChatNotifications([]);
      return;
    }
    let cancelled = false;
    let initialized = false;
    let latestRefresh = 0;
    setChatNotifications([]);
    const seenUnreadIds = new Set<string>();
    async function refreshChatNotifications() {
      const refresh = ++latestRefresh;
      try {
        const response = await fetch("/api/modules/chat/conversations", { headers: { "x-department-id": department.id } });
        const result = await response.json() as { conversations?: Array<{ id: string; unreadCount: number; latestUnreadMessage?: { id: string; body: string; author: string } | null }> };
        if (!response.ok || !Array.isArray(result.conversations) || cancelled || refresh !== latestRefresh) return;
        const conversations = result.conversations;
        setUnreadChatCount(conversations.reduce((count, conversation) => count + conversation.unreadCount, 0));
        const unread = conversations.flatMap((conversation) => conversation.latestUnreadMessage
          ? [{ conversationId: conversation.id, ...conversation.latestUnreadMessage }]
          : []);
        if (!initialized) {
          unread.forEach((message) => seenUnreadIds.add(message.id));
          initialized = true;
          return;
        }
        const notifications = unread.filter((message) => !seenUnreadIds.has(message.id)).map((message) => {
          seenUnreadIds.add(message.id);
          return { ...message, receivedAt: Date.now() };
        }).filter((message) => !(pageRef.current === "module:chat" && activeChatIdRef.current === message.conversationId));
        if (seenUnreadIds.size > 500) {
          const recentIds = unread.map((message) => message.id);
          seenUnreadIds.clear();
          recentIds.forEach((id) => seenUnreadIds.add(id));
        }
        const visibleIds = new Set(conversations.map((conversation) => conversation.id));
        setChatNotifications((current) => {
          const visible = current.filter((message) => visibleIds.has(message.conversationId));
          return notifications.length || visible.length !== current.length ? [...visible, ...notifications].slice(-3) : current;
        });
      } catch { /* Chat alerts are best effort; the sidebar count refreshes when the API is available. */ }
    }
    void refreshChatNotifications();
    const unsubscribeChanged = subscribeRealtime("module:chat:changed", () => { void refreshChatNotifications(); });
    const unsubscribeConnected = subscribeRealtime("realtime:connected", () => { void refreshChatNotifications(); });
    return () => { cancelled = true; unsubscribeChanged(); unsubscribeConnected(); };
  }, [authUser?.id, csrfToken, department.id]);

  useEffect(() => {
    if (!chatNotifications.length) return;
    const timer = window.setInterval(() => {
      setChatNotifications((current) => current.filter((notification) => Date.now() - notification.receivedAt < 9000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [chatNotifications.length > 0]);

  useEffect(() => {
    if (!systemNotificationsEnabled || systemNotificationPermission !== "granted" || !chatNotifications.length) return;
    const deliveredIds: string[] = [];
    for (const notification of chatNotifications) {
      if (deliveredSystemChatNotifications.current.has(notification.id)) {
        deliveredIds.push(notification.id);
        continue;
      }
      try {
        const systemNotification = new Notification(notification.author, {
          body: notification.body,
          tag: `smart-church-chat-${notification.id}`,
        });
        deliveredSystemChatNotifications.current.add(notification.id);
        deliveredIds.push(notification.id);
        systemNotification.onclick = () => {
          window.focus();
          setRequestedChatConversationId(notification.conversationId);
          setPage(modulePage("chat"));
          systemNotification.close();
        };
      } catch { /* Keep the in-app alert if the browser cannot display a system notification. */ }
    }
    if (deliveredIds.length) {
      setChatNotifications((current) => current.filter((notification) => !deliveredIds.includes(notification.id)));
    }
    if (deliveredSystemChatNotifications.current.size > 500) deliveredSystemChatNotifications.current.clear();
  }, [chatNotifications, systemNotificationPermission, systemNotificationsEnabled]);

  async function updateSystemNotifications(enabled: boolean) {
    setSystemNotificationFeedback("");
    if (!enabled) {
      setSystemNotificationsEnabled(false);
      try { localStorage.setItem(SYSTEM_NOTIFICATIONS_STORAGE_KEY, "false"); } catch { /* The setting remains off until this page closes. */ }
      return;
    }
    if (typeof Notification === "undefined" || !window.isSecureContext) {
      setSystemNotificationFeedback("System notifications are not supported in this browser or connection.");
      return;
    }
    let permission = Notification.permission;
    if (permission === "default") {
      try { permission = await Notification.requestPermission(); }
      catch { permission = "denied"; }
    }
    setSystemNotificationPermission(permission);
    if (permission !== "granted") {
      setSystemNotificationsEnabled(false);
      setSystemNotificationFeedback("Allow notifications for this site in your browser settings, then turn this on again.");
      return;
    }
    setSystemNotificationsEnabled(true);
    try { localStorage.setItem(SYSTEM_NOTIFICATIONS_STORAGE_KEY, "true"); }
    catch { setSystemNotificationFeedback("System notifications are on for this session, but this browser could not save the preference."); }
  }

  useEffect(() => {
    let active = true;
    if (!authUser || !department.id) return () => { active = false; };
    void loadRegisteredModules(department.enabledModules ?? []).then(() => {
      if (!active) return;
      modulesLoadedForDepartment.current = department.id;
      setModuleRegistryRevision((revision) => revision + 1);
      setModulesReady(true);
      const hash = window.location.hash;
      if (workspaceLocationLinkFromHash(hash)) return;
      const routePage = workspacePageFromHash(hash);
      const savedPage = savedWorkspacePage();
      if (routePage?.startsWith("module:")) setPage(routePage);
      else if (!routePage && savedPage.startsWith("module:")) setPage(savedPage);
    });
    return () => { active = false; };
  }, [authUser?.id, department.id, department.enabledModules]);

  useEffect(() => {
    if (!authUser) {
      appliedStartPageUserId.current = "";
      return;
    }
    if (!department.id || !modulesReady || appliedStartPageUserId.current === authUser.id) return;
    appliedStartPageUserId.current = authUser.id;
    // Apply the preferred landing page only when no explicit workspace route was requested.
    if (workspaceLocationLinkFromHash(window.location.hash) || workspacePageFromHash(window.location.hash)) return;
    const startPageId = authUser.menuPreferences?.startPageId;
    if (!startPageId) return;
    const corePages: Record<string, WorkspacePage> = {
      "core:Overview": "Overview",
      "core:People": "People",
      "core:Services & events": "Services & events",
      "core:Groups": "Groups",
      "core:Resources": "Resources",
      "core:Settings": "Settings",
    };
    const corePage = corePages[startPageId];
    if (corePage) {
      if (corePage === "Settings") setServerSettingsTab("personal");
      setPage(corePage);
      return;
    }
    const canManageSite = department.role === "site_admin";
    const language = authUser.languageIsCustom ? authUser.language : browserDefaultLanguage();
    const moduleContext: ModuleContext = { language, department, departmentId: department.id, csrfToken, realtime: moduleRealtime, canManageSite, state: "", onStateChange: () => {} };
    const module = registeredModules.find((candidate) => startPageId === modulePage(candidate.id) || startPageId.startsWith(`sub:${candidate.id}:`));
    if (!module || module.hiddenFromNavigation || !moduleAvailable(module, department, canManageSite)) return;
    const modulePageId = modulePage(module.id);
    if (startPageId === modulePageId) {
      setPage(modulePageId);
      return;
    }
    const entry = module.navigationItems?.(moduleContext).find((candidate) => `sub:${module.id}:${candidate.id}` === startPageId);
    if (entry) {
      setModuleState({ moduleId: module.id, departmentId: department.id, value: entry.state });
      setPage(modulePageId);
    }
  }, [authUser?.id, authUser?.menuPreferences?.startPageId, authUser?.language, authUser?.languageIsCustom, department, csrfToken, moduleRealtime, modulesReady]);

  useEffect(() => {
    const updateNavigationDensity = () => setCompactNavigation(window.innerHeight < 900);
    window.addEventListener("resize", updateNavigationDensity);
    return () => window.removeEventListener("resize", updateNavigationDensity);
  }, []);

  useEffect(() => {
    if (compactNavigation) setCollapsedNavSections({ core: activeNavSection !== "core", modules: activeNavSection !== "modules" });
    else setCollapsedNavSections({ core: false, modules: false });
  }, [activeNavSection, compactNavigation]);

  useEffect(() => {
    if (!authUser) {
      loadedMenuPreferencesUserId.current = "";
      setMenuPreferences(defaultMenuPreference);
      return;
    }
    if (!csrfToken || loadedMenuPreferencesUserId.current === authUser.id) return;
    loadedMenuPreferencesUserId.current = authUser.id;
    if (authUser.menuPreferences) {
      setMenuPreferences(authUser.menuPreferences);
      try { localStorage.removeItem(`smart-church-menu:${authUser.id}`); } catch { /* No browser copy is needed once the server setting is available. */ }
      return;
    }
    const legacyPreferences = loadLegacyMenuPreference(authUser.id);
    setMenuPreferences(legacyPreferences ?? defaultMenuPreference);
    if (!legacyPreferences) return;
    menuPreferenceSaveQueue.current = menuPreferenceSaveQueue.current.catch(() => undefined).then(async () => {
      const response = await fetch("/api/auth/preferences", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ menuPreferences: legacyPreferences }),
      });
      const result = await response.json() as { menuPreferences?: MenuPreference; error?: string };
      if (!response.ok || !result.menuPreferences) throw new Error(result.error ?? "Could not import your saved menu.");
      try { localStorage.removeItem(`smart-church-menu:${authUser.id}`); } catch { /* The server copy is saved; legacy browser data can be ignored. */ }
    }).catch((reason: unknown) => setNotice(reason instanceof Error ? reason.message : "Could not import your saved menu."));
  }, [authUser, csrfToken]);

  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const updateSystemTheme = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches);
    media.addEventListener("change", updateSystemTheme);
    return () => media.removeEventListener("change", updateSystemTheme);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#191b23" : "#f6f7f4");
    try {
      localStorage.setItem(THEME_PREFERENCE_STORAGE_KEY, themePreference);
    } catch {
      // The theme remains usable when storage is disabled.
    }
  }, [theme, themePreference]);

  async function saveDateTimeFormat(dateTimeFormat: AuthenticatedUser["dateTimeFormat"]) {
    if (!authUser) return;
    setIsSavingDateTimeFormat(true);
    setDateTimeFormatFeedback(null);
    try {
      const response = await fetch("/api/auth/preferences", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ dateTimeFormat }),
      });
      const result = await response.json() as { dateTimeFormat?: AuthenticatedUser["dateTimeFormat"]; error?: string };
      if (!response.ok || !result.dateTimeFormat) throw new Error(result.error ?? "Could not save date and time format.");
      setAuthUser((current) => current ? { ...current, dateTimeFormat: result.dateTimeFormat! } : current);
      setDateTimeFormatDraft(result.dateTimeFormat);
      setDateTimeFormatFeedback({ message: translate("settings.personal.formatSaved"), error: false });
    } catch (reason) {
      setDateTimeFormatFeedback({ message: reason instanceof Error ? reason.message : "Could not save date and time format.", error: true });
    } finally {
      setIsSavingDateTimeFormat(false);
    }
  }

  async function saveLanguage(language: AuthenticatedUser["language"] | null): Promise<boolean> {
    if (!authUser) return false;
    setIsSavingLanguage(true);
    setLanguageFeedback(null);
    try {
      const response = await fetch("/api/auth/preferences", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ language }),
      });
      const result = await response.json() as { language?: AuthenticatedUser["language"]; languageIsCustom?: boolean; error?: string };
      if (!response.ok || !result.language) throw new Error(result.error ?? "Could not save language.");
      const languageIsCustom = result.languageIsCustom ?? language !== null;
      setAuthUser((current) => current ? { ...current, language: result.language!, languageIsCustom } : current);
      setLanguageDraft(languageIsCustom ? result.language : "auto");
      setLanguageFeedback({ message: translateFor(languageIsCustom ? result.language : browserDefaultLanguage(), "settings.personal.languageSaved"), error: false });
      return true;
    } catch (reason) {
      setLanguageFeedback({ message: reason instanceof Error ? reason.message : "Could not save language.", error: true });
      return false;
    } finally {
      setIsSavingLanguage(false);
    }
  }

  async function saveStartPage() {
    if (!authUser) return;
    setIsSavingStartPage(true);
    setStartPageFeedback("");
    const nextPreferences: MenuPreference = { ...menuPreferences, startPageId: startPageDraft || null };
    try {
      const save = menuPreferenceSaveQueue.current.catch(() => undefined).then(async () => {
        const token = csrfToken || await refreshCsrfToken();
        const response = await fetch("/api/auth/preferences", {
          method: "PUT",
          headers: { "content-type": "application/json", "x-csrf-token": token },
          body: JSON.stringify({ menuPreferences: nextPreferences }),
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? "Could not save your start page.");
      });
      menuPreferenceSaveQueue.current = save;
      await save;
      setMenuPreferences(nextPreferences);
      setAuthUser((current) => current ? { ...current, menuPreferences: nextPreferences } : current);
      setStartPageFeedback(translate("settings.personal.startPageSaved"));
    } catch (reason) {
      setStartPageFeedback(reason instanceof Error ? reason.message : "Could not save your start page.");
    } finally {
      setIsSavingStartPage(false);
    }
  }

  async function selectHeaderLanguage(language: AuthenticatedUser["language"] | null) {
    if (await saveLanguage(language)) setIsLanguageMenuOpen(false);
  }

  useEffect(() => {
    if (page !== "Settings" || serverSettingsTab !== "overview") return;
    let cancelled = false;
    const refreshStatus = async () => {
      try {
        const response = await fetch("/api/health", { cache: "no-store" });
        const result = await response.json() as { services?: { api?: string; database?: string } };
        if (!cancelled) setServiceStatus({ api: response.ok ? "ok" : "unavailable", database: result.services?.database === "ok" ? "ok" : "unavailable" });
      } catch {
        if (!cancelled) setServiceStatus({ api: "unavailable", database: "unavailable" });
      }
    };
    void refreshStatus();
    const timer = window.setInterval(() => void refreshStatus(), 30000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [page, serverSettingsTab]);

  useEffect(() => {
    try { localStorage.setItem("smart-church-page", page); } catch { /* Keep the current page for this session. */ }
  }, [page]);

  const activeModuleForState = moduleForPage(page);
  const activeModuleState = activeModuleForState
    ? moduleState.moduleId === activeModuleForState.id && moduleState.departmentId === department.id
      ? moduleState.value
      : savedModuleState(activeModuleForState.id, department.id, activeModuleForState.initialState ?? "")
    : "";
  useEffect(() => {
    if (!activeModuleForState || !department.id || moduleState.moduleId !== activeModuleForState.id || moduleState.departmentId !== department.id) return;
    try { localStorage.setItem(`smart-church-module-state:${activeModuleForState.id}:${department.id}`, moduleState.value); } catch { /* Keep module navigation usable for this session. */ }
  }, [activeModuleForState, department.id, moduleState]);

  useEffect(() => {
    if (!modulesReady) return;
    const hash = workspacePageHash(page);
    if (page === "Services & events" && servicePlanLinkFromHash(window.location.hash)) return;
    if (page === calendarPage && calendarWorkspaceLinkFromHash(window.location.hash)) return;
    if (page === "Groups" && (groupNoteLinkFromHash(window.location.hash) || groupDirectoryLinkFromHash(window.location.hash))) return;
    if (!window.location.hash && hash) {
      // A hashchange for the provisional saved page can race the preferred start page.
      window.history.replaceState(window.history.state, "", hash);
      setWorkspaceHash(hash);
    } else if (window.location.hash !== hash) window.location.hash = hash;
  }, [modulesReady, page]);

  useEffect(() => {
    const restorePageFromUrl = () => {
      setWorkspaceHash(window.location.hash);
      const routePage = workspacePageFromHash(window.location.hash);
      if (routePage) setPage(routePage);
    };
    window.addEventListener("hashchange", restorePageFromUrl);
    return () => window.removeEventListener("hashchange", restorePageFromUrl);
  }, []);

  const switchDepartment = useCallback((id: string, destination: WorkspacePage = "People") => {
    const selected = departments.find((item) => item.id === id);
    if (!selected || (selected.role === "unassigned" && authUser?.role !== "server_admin")) return;
    setDepartment(selected);
    setDepartmentDraft(selected);
    setContacts([]);
    setPage(destination);
    setPendingEventNavigation(null);
    setPendingGroupNavigation(null);
    setPendingGroupDirectoryNavigation(null);
    setPendingGroupCreateRequestId(0);
    setQuery("");
    setPendingDirectorySearch(null);
    setStatusFilter("all");
    setIsAddOpen(false);
    try { localStorage.setItem("smart-church-location", selected.id); } catch { /* The selection remains active until the page reloads. */ }
  }, [departments, authUser?.role]);

  useEffect(() => {
    const plan = servicePlanLinkFromHash(workspaceHash);
    if (!authUser || !plan) {
      openedSharedPlan.current = "";
      return;
    }
    if (!department.id || !modulesReady || page !== "Services & events" || workspaceHash !== window.location.hash
      || openedSharedPlan.current === workspaceHash) return;
    if (!departments.some(item => item.id === plan.departmentId && item.role !== "unassigned")) {
      openedSharedPlan.current = workspaceHash;
      setNotice("You do not have access to the location for this event link.");
      return;
    }
    if (plan.departmentId !== department.id) {
      switchDepartment(plan.departmentId, "Services & events");
      return;
    }
    openedSharedPlan.current = workspaceHash;
    setPendingEventNavigation({ id: plan.eventId, requestId: ++entityNavigationRequestId.current,
      linkedCueId: plan.linkedCueId, openPositions: plan.openPositions, positionLink: plan.positionLink, openAttachments: plan.openAttachments, openDuties: plan.openDuties, dutyNumbers: plan.dutyNumbers });
  }, [authUser, department.id, departments, modulesReady, page, workspaceHash, switchDepartment]);

  useEffect(() => {
    const link = calendarWorkspaceLinkFromHash(workspaceHash);
    if (!authUser || !link) {
      openedCalendarLink.current = "";
      return;
    }
    if (authUser.mustChangePassword || window.location.pathname !== "/" || departmentsLoadedForUser.current !== authUser.id
      || page !== calendarPage || workspaceHash !== window.location.hash || openedCalendarLink.current === workspaceHash) return;
    const destination = departments.find(item => item.id === link.departmentId && item.role !== "unassigned");
    if (!destination || !destination.enabledModules?.includes("church-calendar")) {
      openedCalendarLink.current = workspaceHash;
      setNotice(destination ? "Calendar is unavailable in the location for this link."
        : "screenId" in link ? "You do not have access to the location for this Info Screen." : "You do not have access to the location for this appointment link.");
      setPage("Overview");
      return;
    }
    if (department.id !== destination.id) {
      switchDepartment(destination.id, calendarPage);
      return;
    }
    if (modulesLoadedForDepartment.current !== department.id) return;
    openedCalendarLink.current = workspaceHash;
    const calendar = moduleForPage(calendarPage);
    if (!calendar || !moduleAvailable(calendar, department, department.role === "site_admin")) {
      setNotice("Calendar is unavailable in the location for this link.");
      setPage("Overview");
      return;
    }
    if ("appointmentId" in link) setCalendarAppointmentNavigation({ ...link, requestId: ++entityNavigationRequestId.current });
    else setCalendarAppointmentNavigation(null);
  }, [authUser, department, departments, moduleRegistryRevision, page, switchDepartment, workspaceHash]);

  useEffect(() => {
    const link = groupNoteLinkFromHash(workspaceHash);
    if (!authUser || !link) {
      openedGroupNoteLink.current = "";
      return;
    }
    if (authUser.mustChangePassword || window.location.pathname !== "/" || departmentsLoadedForUser.current !== authUser.id
      || page !== "Groups" || workspaceHash !== window.location.hash || openedGroupNoteLink.current === workspaceHash) return;
    const destination = departments.find((item) => item.id === link.departmentId && item.role !== "unassigned");
    if (!destination || !destination.enabledModules?.includes("group-hierarchy")) {
      openedGroupNoteLink.current = workspaceHash;
      setPendingGroupNavigation(null);
      setNotice("This group note is unavailable in this location.");
      setPage("Overview");
      return;
    }
    if (department.id !== destination.id) {
      switchDepartment(destination.id, "Groups");
      return;
    }
    openedGroupNoteLink.current = workspaceHash;
    setPendingDirectorySearch(null);
    setPendingGroupCreateRequestId(0);
    setPendingGroupNavigation({ departmentId: link.departmentId, id: link.groupId, noteId: link.noteId, requestId: ++entityNavigationRequestId.current });
  }, [authUser, department.id, departments, page, switchDepartment, workspaceHash]);

  useEffect(() => {
    const link = groupDirectoryLinkFromHash(workspaceHash);
    if (!authUser || !link) {
      openedGroupDirectoryLink.current = "";
      setPendingGroupDirectoryNavigation(null);
      return;
    }
    if (authUser.mustChangePassword || window.location.pathname !== "/" || departmentsLoadedForUser.current !== authUser.id
      || page !== "Groups" || workspaceHash !== window.location.hash || openedGroupDirectoryLink.current === workspaceHash) return;
    const destination = departments.find((item) => item.id === link.departmentId && item.role !== "unassigned");
    if (!destination) {
      openedGroupDirectoryLink.current = workspaceHash;
      setPendingGroupDirectoryNavigation(null);
      setNotice("You do not have access to the location for this group directory link.");
      setPage("Overview");
      return;
    }
    if (department.id !== destination.id) {
      switchDepartment(destination.id, "Groups");
      return;
    }
    openedGroupDirectoryLink.current = workspaceHash;
    setPendingDirectorySearch(null);
    setPendingGroupNavigation(null);
    setPendingGroupCreateRequestId(0);
    setPendingGroupDirectoryNavigation({ ...link, requestId: ++entityNavigationRequestId.current });
  }, [authUser, department.id, departments, page, switchDepartment, workspaceHash]);

  useEffect(() => {
    if (authUser && department.id) {
      try { localStorage.setItem("smart-church-location", department.id); } catch { /* Keep the current site for this session. */ }
    }
  }, [authUser, department.id]);

  useEffect(() => {
    const module = moduleForPage(page);
    if (page === calendarPage && calendarWorkspaceLinkFromHash(workspaceHash)) return;
    if (authUser && department.id && departments.length > 0 && page.startsWith("module:") && (!module || !moduleAvailable(module, department, department.role === "site_admin"))) setPage("People");
  }, [authUser, department.id, department.role, department.videoPermissions, department.presenterPermissions, department.enabledModules, departments.length, page, workspaceHash]);

  useEffect(() => {
    const started=performance.now();
    fetch("/api/auth/status")
      .then(async (response) => {
        const result = await response.json() as AuthStatus | { error?: string };
        if (!response.ok || !("authenticated" in result)) throw new Error("error" in result ? result.error ?? "Could not check sign-in status." : "Could not check sign-in status.");
        setSetupRequired(result.setupRequired);
        setSetupLocation(result.setupLocation ?? "");
        applyAuthStatus(result,started);
        setHttpAccessMode(result.httpAccessMode ?? "none");
        setHttpAccessModeDraft(result.httpAccessMode ?? "none");
        setHttpsOrigin(result.httpsOrigin ?? null);
      })
      .catch((error: unknown) => setAuthUnavailableMessage(error instanceof Error ? error.message : "The account service is unavailable."))
      .finally(() => setAuthLoading(false));
  }, []);

  useEffect(() => {
    if (authUser) setDateTimeFormatDraft(authUser.dateTimeFormat ?? defaultDateTimeFormat);
  }, [authUser?.id]);

  useEffect(() => {
    if (authUser) setStartPageDraft(authUser.menuPreferences?.startPageId ?? "");
  }, [authUser?.id]);

  useEffect(() => {
    if (authUser) setLanguageDraft(authUser.languageIsCustom ? authUser.language : "auto");
  }, [authUser?.id, authUser?.language, authUser?.languageIsCustom]);

  useEffect(() => {
    if (!authUser) return;
    if (!department.id) return;
    const controller = new AbortController();
    setIsLoading(true);
    setContacts([]);
    setLoadError("");
    const refreshContacts = async () => {
      try {
        const response = await departmentFetch("/api/contacts", { signal: controller.signal }, department.id);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Could not load contacts.");
        setContacts(result as Contact[]);
      } catch (error) {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Could not load contacts.");
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    };
    void refreshContacts();
    const unsubscribe = subscribeRealtime("core:contacts:changed", () => { void refreshContacts(); });
    const unsubscribeConnected = subscribeRealtime("realtime:connected", () => { void refreshContacts(); });
    return () => { controller.abort(); unsubscribe(); unsubscribeConnected(); };
  }, [authUser, department.id]);

  useEffect(() => {
    if (!authUser) return;
    fetch("/api/branding")
      .then(async (response) => {
        if (!response.ok) return;
        const result = await response.json() as { logoDataUrl: string | null };
        setLogoDataUrl(result.logoDataUrl);
      })
      .catch(() => {
        // The Smart-Church mark remains the default when local settings are unavailable.
      });
  }, [authUser]);

  useEffect(() => {
    if (!authUser) return;
    const controller = new AbortController();
    fetch("/api/departments", { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok || !Array.isArray(result)) throw new Error(result.error ?? "Could not load locations.");
        const availableDepartments = result as DepartmentProfile[];
        departmentsLoadedForUser.current = authUser.id;
        setDepartments(availableDepartments);
        let selectedId = "";
        try { selectedId = localStorage.getItem("smart-church-location") ?? ""; } catch { /* Use the first location when storage is unavailable. */ }
        const accessibleDepartments = availableDepartments.filter((item) => item.role !== "unassigned" || authUser.role === "server_admin");
        const hash = window.location.hash;
        const link = window.location.pathname === "/" ? workspaceLocationLinkFromHash(hash) : null;
        const opened = link?.moduleId === "group-hierarchy" ? openedGroupNoteLink.current
          : link?.moduleId === null ? openedGroupDirectoryLink.current : openedCalendarLink.current;
        const linkedDepartment = link && opened !== hash && accessibleDepartments.find((item) => item.id === link.departmentId
          && item.role !== "unassigned" && (link.moduleId === null || item.enabledModules?.includes(link.moduleId)));
        const selected = linkedDepartment || accessibleDepartments.find((item) => item.id === selectedId) || accessibleDepartments[0];
        if (selected) setDepartment(selected);
        else setDepartment(defaultDepartment);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Could not load locations.");
      });
    return () => controller.abort();
  }, [authUser]);

  useEffect(() => setLogoUnavailable(false), [logoSrc]);

  const activeContacts = useMemo(() => contacts.filter((contact) => !contact.archivedAt), [contacts]);
  const visibleContacts = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return activeContacts.filter((contact) => {
      const matchesStatus = statusFilter === "all" || contact.status === statusFilter;
      const matchesQuery = !normalizedQuery || [contact.firstName, contact.lastName, contact.email, contact.phone]
        .some((value) => value?.toLocaleLowerCase().includes(normalizedQuery));
      return matchesStatus && matchesQuery;
    }).sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`) * (contactSort === "asc" ? 1 : -1));
  }, [activeContacts, query, statusFilter, contactSort]);

  async function addContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const email = String(formData.get("email")).trim();
    const phone = String(formData.get("phone")).trim();
    const consent=readCreationConsentFields(formData);
    if(!editingContact&&!creationConsent.policy)return;
    const payload = {
      ...(!editingContact?consent:{}),
      firstName: String(formData.get("firstName")).trim(),
      lastName: String(formData.get("lastName")).trim(),
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
      status: String(formData.get("status")) as ContactStatus,
    };
    setIsSaving(true);
    try {
      const response = await departmentFetch(editingContact ? `/api/contacts/${encodeURIComponent(editingContact.id)}` : "/api/contacts", {
        method: editingContact ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }, department.id);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save this person.");
      const contact = result as Contact;
      setContacts((current) => editingContact ? current.map((item) => item.id === contact.id ? contact : item) : [...current, contact]);
      setLoadError("");
      setIsAddOpen(false);
      setEditingContact(null);
      form.reset();
      setNotice(`${contact.firstName} ${contact.lastName} was ${editingContact ? "updated" : "saved"}.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save this person.");
    } finally {
      setIsSaving(false);
    }
    window.setTimeout(() => setNotice(""), 4000);
  }

  async function importContactsCsv(file?: File) {
    if (!file || !(department.role === "site_admin" || (department.permissions ?? []).includes("people_manage"))) return;
    setIsSaving(true);
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("CSV files must be 2 MiB or smaller.");
      const imported = parseContactsCsv(await file.text());
      const policy=await readCreationConsentPolicy(department.id);
      if(policy.required&&imported.some(person=>!person.consentDate||!person.consentMethodCode||!person.consentGrantor))throw new Error("Include consentDate (YYYY-MM-DD), consentMethodCode (active method code or unique label), and consentGrantor (self or guardian) for every new person in this CSV.");
      if (imported.length > 1000) throw new Error("Import up to 1,000 people at a time.");
      const response = await departmentFetch("/api/contacts/import", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ contacts: imported }),
      }, department.id);
      const result = await response.json() as Contact[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not import people." : "Could not import people.");
      setContacts((current) => [...current, ...result]);
      setNotice(`Imported ${result.length} ${result.length === 1 ? "person" : "people"}.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not import people."); }
    finally { setIsSaving(false); if (contactImportInput.current) contactImportInput.current.value = ""; }
  }

  async function deleteContact(contact: Contact) {
    if (!(department.role === "site_admin" || (department.permissions ?? []).includes("people_manage")) || !window.confirm(translateModuleText(`Delete ${contact.firstName} ${contact.lastName} from this site? This also removes them from their groups.`, translationsForModule("core-people"), activeLanguage))) return;
    try {
      const response = await departmentFetch(`/api/contacts/${encodeURIComponent(contact.id)}`, { method: "DELETE" }, department.id);
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not delete this person.");
      setContacts((current) => current.filter((item) => item.id !== contact.id));
      setNotice(`${contact.firstName} ${contact.lastName} was deleted.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not delete this person."); }
  }

  function openBrandingSettings() {
    setBrandingDraft(logoDataUrl);
    setIsBrandingOpen(true);
  }

  function selectBrandingLogo(file: File | undefined) {
    if (!file) return;
    if (!new Set(["image/png", "image/jpeg", "image/webp"]).has(file.type)) {
      setNotice("Choose a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setNotice("The logo image must be under 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setBrandingDraft(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => setNotice("Could not read that logo image.");
    reader.readAsDataURL(file);
  }

  async function saveBranding() {
    setIsBrandingSaving(true);
    try {
      const uploadedLogo = typeof brandingDraft === "string" && brandingDraft.startsWith("data:image/")
        ? brandingDraft
        : null;
      const response = await fetch("/api/branding", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ logoDataUrl: uploadedLogo }),
      });
      const result = await response.json() as { logoDataUrl?: string | null; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save site branding.");
      setLogoDataUrl(result.logoDataUrl ?? null);
      setIsBrandingOpen(false);
      setNotice("Site logo saved.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save site branding.");
    } finally {
      setIsBrandingSaving(false);
    }
    window.setTimeout(() => setNotice(""), 4000);
  }


  async function saveDepartmentSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsDepartmentSaving(true);
    try {
      const response = await departmentFetch("/api/department", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ location: departmentDraft.location, timeZone: departmentDraft.timeZone }),
      }, department.id);
      const result = await response.json() as DepartmentProfile | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not save location settings." : "Could not save location settings.");
      setDepartment(result);
      setDepartments((current) => current.map((item) => item.id === result.id ? result : item));
        setNotice("Location settings saved.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save location settings.");
    } finally {
      setIsDepartmentSaving(false);
    }
    window.setTimeout(() => setNotice(""), 4000);
  }

  async function addLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const payload = { location: String(values.get("location")).trim(), timeZone: String(values.get("timeZone")).trim() };
    setIsDepartmentSaving(true);
    try {
      const response = await fetch("/api/departments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as DepartmentProfile | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not add this location." : "Could not add this location.");
      setDepartments((current) => [...current, result].sort((a, b) => a.location.localeCompare(b.location)));
      setDepartment(result);
      setDepartmentDraft(result);
      try { localStorage.setItem("smart-church-location", result.id); } catch { /* Keep the new location selected for this session. */ }
        setIsAddingLocation(false);
      setNotice(`${result.location} was added.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not add this location.");
    } finally {
      setIsDepartmentSaving(false);
    }
  }

  useEffect(() => {
    if (serverSettingsTab !== "modules" || !hasServerPermission("server_manage")) return;
    let cancelled = false;
    setInstalledModuleIds(null);
    void fetch("/api/installation/modules", { cache: "no-store" }).then(async response => {
      const result = await response.json() as { modules?: Array<{id:string;name:string;version:string;enabled:boolean;required:boolean;enabledByDefault:boolean}>; problems?: Array<{id:string;message:string}>; error?:string };
      if (!response.ok || !result.modules) throw new Error(result.error || "Update the API to load the installed module catalog.");
      if (!cancelled) {
        setModuleRegistrationProblems(result.problems ?? []);
        const moduleIds = result.modules.map(module => module.id);
        await loadRegisteredModules(result.modules.filter(module => module.enabled || module.required).map(module => module.id));
        setModuleRegistryRevision((revision) => revision + 1);
        setInstalledModuleCatalog(result.modules);
        setInstalledModuleIds(moduleIds);
        setModuleDraftIds(result.modules.filter(module => module.enabled).map(module => module.id));
      }
    }).catch(error => { if (!cancelled) { setInstalledModuleIds([]); setInstalledModuleCatalog([]); setModuleRegistrationProblems([]); setModuleManagementFeedback(error.message); } });
    return () => { cancelled = true; };
  }, [serverSettingsTab, authUser?.id]);

  function openModuleManagement() {
    const site = departments.find((item) => item.id === department.id) ?? departments[0];
    setModuleManagementSiteId(site?.id ?? "");
    setModuleManagementFeedback("");
    setSelectedModuleSettingsId("");
    setServerSettingsTab("modules");
  }

  function changeModuleManagementSite(siteId: string) {
    setModuleManagementSiteId(siteId);
    setModuleManagementFeedback("");
    setSelectedModuleSettingsId("");
  }

  async function saveModuleManagement() {
    setIsModuleSaving(true);
    setModuleManagementFeedback("");
    try {
      const response = await fetch("/api/installation/modules", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ moduleIds: moduleDraftIds }),
      });
      const result = await response.json() as { enabledModules?: string[]; error?: string };
      if (!response.ok || !Array.isArray(result.enabledModules)) throw new Error(result.error ?? "Could not save installation module settings.");
      await loadRegisteredModules(result.enabledModules);
      setModuleRegistryRevision((revision) => revision + 1);
      setDepartments((current) => current.map((site) => ({ ...site, enabledModules: result.enabledModules ?? [] })));
      setDepartment((current) => ({ ...current, enabledModules: result.enabledModules ?? [] }));
      setModuleDraftIds(result.enabledModules ?? []);
      setModuleManagementFeedback("Installation module settings saved for all locations.");
    } catch (error) {
      setModuleManagementFeedback(error instanceof Error ? error.message : "Could not save module settings.");
    } finally {
      setIsModuleSaving(false);
    }
  }

  async function saveHttpAccessMode() {
    setIsHttpAccessSaving(true);
    setHttpAccessFeedback("");
    try {
      const csrfToken = await refreshCsrfToken();
      const response = await fetch("/api/admin/web-settings/http-access", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ mode: httpAccessModeDraft }),
      });
      const result = await response.json() as { mode?: HttpAccessMode; httpsOrigin?: string | null; error?: string };
      if (!response.ok || !result.mode) throw new Error(result.error ?? "Could not save HTTP access behavior.");
      setHttpAccessMode(result.mode);
      setHttpAccessModeDraft(result.mode);
      setHttpsOrigin(result.httpsOrigin ?? null);
      setHttpAccessFeedback("Web access behavior saved.");
      if (window.location.protocol === "http:") window.location.reload();
    } catch (error) {
      setHttpAccessFeedback(error instanceof Error ? error.message : "Could not save HTTP access behavior.");
    } finally {
      setIsHttpAccessSaving(false);
    }
  }

  async function openUserAccess() {
    setServerSettingsTab("users");
    setPage("Settings");
    setIsUsersLoading(true);
    try {
      const [response, peopleResponse] = await Promise.all([fetch("/api/users"), fetch("/api/people-options")]);
      const [rawUsers, rawPeople] = await Promise.all([response.json(), peopleResponse.json()]);
      const result = rawUsers as SiteUser[] | { error?: string };
      const peopleResult = rawPeople as PersonLinkOption[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load users." : "Could not load users.");
      if (!peopleResponse.ok || !Array.isArray(peopleResult)) throw new Error(!Array.isArray(peopleResult) ? peopleResult.error ?? "Could not load people for account linking." : "Could not load people for account linking.");
      setSiteUsers(result);
      setPeopleOptions(peopleResult);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load users.");
    } finally {
      setIsUsersLoading(false);
    }
  }

  function editSiteUser(user: SiteUser) {
    setUserAccessFeedback(null);
    setEditingUserId(user.id);
    setNewAccountRole(user.accountRole);
    setServerPermissionsDraft(user.accountRole === "server_admin" ? [] : user.serverPermissions ?? []);
    setIsServiceUserDraft(Boolean(user.isServiceUser));
    setServiceUserOwnerIdDraft(user.serviceUserOwnerId ?? authUser?.id ?? "");
    setIsAccountEnabledDraft(user.isEnabled);
    setCanChangePasswordDraft(user.canChangePassword ?? true);
    setUserMemberships(Object.fromEntries(user.memberships.map(({ departmentId, role, contactId, permissions, videoPermissions, presenterPermissions, modulePermissions }) => [departmentId, { role, contactId: contactId ?? undefined, permissions: permissions ?? [], videoPermissions: videoPermissions ?? [], presenterPermissions: presenterPermissions ?? [], modulePermissions: modulePermissions ?? {} }])));
    setUserPhoneNumbers(user.phoneNumbers ?? []);
    setUserRelationships((user.relationships ?? []).map(({ relatedUserId, relationship }) => ({ relatedUserId, relationship })));
    setGeneratedPassword("");
    setIsPasswordSaved(false);
    setIsResettingPassword(false);
    setResetPassword("");
    setResetPasswordSaved(false);
  }

  function startNewSiteUser() {
    setUserAccessFeedback(null);
    setEditingUserId(null);
    setNewAccountRole("user");
    setServerPermissionsDraft([]);
    setIsServiceUserDraft(false);
    setServiceUserOwnerIdDraft(authUser?.id ?? "");
    setIsAccountEnabledDraft(true);
    setCanChangePasswordDraft(true);
    setUserMemberships(department.id ? { [department.id]: { role: "member", permissions: [], videoPermissions: [], presenterPermissions: [], modulePermissions: {} } } : {});
    setUserPhoneNumbers([]);
    setUserRelationships([]);
    setGeneratedPassword(generateInitialPassword());
    setIsPasswordSaved(false);
    setIsResettingPassword(false);
    setResetPassword("");
    setResetPasswordSaved(false);
  }

  async function saveSiteUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const isCreatingUser = !editingUserId;
    const values = new FormData(event.currentTarget);
    const memberships = Object.entries(userMemberships).map(([departmentId, membership]) => ({ departmentId, ...membership }));
    if (!memberships.length && newAccountRole !== "server_admin" && !isServiceUserDraft) {
      setUserAccessFeedback({ message: "Assign this account to at least one site.", isError: true });
      setNotice("Assign this account to at least one site.");
      return;
    }
    const payload = {
      email: !isServiceUserDraft ? String(values.get("email") ?? "").trim() || undefined : undefined,
      username: String(values.get("username") ?? "").trim() || undefined,
      displayName: isServiceUserDraft ? String(values.get("displayName") ?? "").trim() : [String(values.get("firstName") ?? "").trim(), String(values.get("lastName") ?? "").trim()].filter(Boolean).join(" "),
      ...(!isServiceUserDraft ? { firstName: String(values.get("firstName") ?? "").trim(), lastName: String(values.get("lastName") ?? "").trim() } : {}),
      birthday: String(values.get("birthday") ?? "").trim() || undefined,
      street: String(values.get("street") ?? "").trim() || undefined,
      streetNumber: String(values.get("streetNumber") ?? "").trim() || undefined,
      postalCode: String(values.get("postalCode") ?? "").trim() || undefined,
      city: String(values.get("city") ?? "").trim() || undefined,
      phoneNumbers: isServiceUserDraft ? [] : userPhoneNumbers.filter((phone) => phone.number.trim()).map((phone) => ({ ...phone, number: phone.number.trim() })),
      relationships: isServiceUserDraft ? [] : userRelationships.filter((relationship) => relationship.relatedUserId),
      memberships,
      adminNote: String(values.get("adminNote") ?? "").trim(),
      isEnabled: isAccountEnabledDraft,
      canChangePassword: isServiceUserDraft ? false : canChangePasswordDraft,
      ...(!editingUserId && !isServiceUserDraft ? { password: generatedPassword } : {}),
      accountRole: newAccountRole,
      ...(authUser?.role === "server_admin" ? { serverPermissions: isServiceUserDraft ? serverPermissionsDraft.filter((permission) => permission !== "server_api") : serverPermissionsDraft } : {}),
      ...(authUser?.role === "server_admin" ? { isServiceUser: isServiceUserDraft } : {}),
      ...(authUser?.role === "server_admin" && isServiceUserDraft ? { serviceUserOwnerId: serviceUserOwnerIdDraft } : {}),
    } as CreateSiteUser;
    if (!editingUserId && !isServiceUserDraft && generatedPassword.length < (canChangePasswordDraft ? 12 : 1)) {
      const message = canChangePasswordDraft ? "Generate a password with at least 12 characters." : "Enter an initial password.";
      setUserAccessFeedback({ message, isError: true });
      setNotice(message);
      return;
    }
    setUserAccessFeedback(null);
    setIsUserSaving(true);
    try {
      const response = await fetch(editingUserId ? `/api/users/${editingUserId}` : "/api/users", {
        method: editingUserId ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as SiteUser | { error?: string; message?: string };
      if (!response.ok || !("id" in result)) {
        const failure = result as { error?: string; message?: string };
        throw new Error(failure.message ?? failure.error ?? "Could not save user access.");
      }
      setSiteUsers((current) => editingUserId
        ? current.map((user) => user.id === result.id ? result : user)
        : [...current, result].sort((a, b) => a.displayName.localeCompare(b.displayName)));
      if (editingUserId === authUser?.id && result.accountRole !== authUser.role) {
        setAuthUser((current) => current ? { ...current, role: result.accountRole } : current);
        if (result.accountRole !== "server_admin") setServerSettingsTab("personal");
      }
      if (editingUserId === authUser?.id) {
        const membershipByDepartment = new Map(memberships.map((membership) => [membership.departmentId, membership]));
        setDepartments((current) => current.map((site) => {
          const membership = membershipByDepartment.get(site.id);
          return { ...site, role: membership?.role ?? "unassigned", permissions: membership?.permissions ?? [], videoPermissions: membership?.videoPermissions ?? [], presenterPermissions: membership?.presenterPermissions ?? [] };
        }));
        const nextSite = departments.find((site) => membershipByDepartment.has(site.id));
        if (nextSite) {
          const membership = membershipByDepartment.get(nextSite.id)!;
          setDepartment({ ...nextSite, role: membership.role, permissions: membership.permissions ?? [], videoPermissions: membership.videoPermissions ?? [], presenterPermissions: membership.presenterPermissions ?? [], modulePermissions: membership.modulePermissions ?? {} });
          try { localStorage.setItem("smart-church-location", nextSite.id); } catch { /* The selection remains active until the page reloads. */ }
        }
      }
      void fetch("/api/users").then(async (response) => {
        if (!response.ok) return;
        const refreshed = await response.json() as SiteUser[];
        setSiteUsers(refreshed);
      }).catch(() => { /* The saved profile remains available from the response. */ });
      setEditingUserId(result.id);
      setIsPasswordSaved(isCreatingUser);
      const message = editingUserId ? "User access updated." : "User account created.";
      setUserAccessFeedback({ message, isError: false });
      setNotice(message);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not save user access.";
      setUserAccessFeedback({ message, isError: true });
      setNotice(message);
    } finally {
      setIsUserSaving(false);
    }
  }

  async function deleteSiteUser() {
    if (!editingUser || editingUser.id === authUser?.id) return;
    const confirmed = window.confirm(translateModuleText(`Delete ${editingUser.displayName} (@${editingUser.username})? Their account, site access, and active sessions will be removed.`, translationsForModule("core-admin"), activeLanguage));
    if (!confirmed) return;
    setUserAccessFeedback(null);
    setIsUserDeleting(true);
    try {
      const response = await fetch(`/api/users/${editingUser.id}`, { method: "DELETE" });
      const result = await response.json() as { id?: string; error?: string };
      if (!response.ok || result.id !== editingUser.id) throw new Error(result.error ?? "Could not delete this user.");
      setSiteUsers((current) => current.filter((user) => user.id !== editingUser.id));
      startNewSiteUser();
      const message = `${editingUser.displayName} was deleted.`;
      setUserAccessFeedback({ message, isError: false });
      setNotice(message);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not delete this user.";
      setUserAccessFeedback({ message, isError: true });
      setNotice(message);
    } finally {
      setIsUserDeleting(false);
    }
  }

  async function copyGeneratedPassword() {
    try {
      await navigator.clipboard.writeText(generatedPassword);
      setNotice("Generated password copied.");
    } catch {
      setNotice("Copy is unavailable in this browser. Select and copy the password manually.");
    }
  }

  async function copyResetPassword() {
    try {
      await navigator.clipboard.writeText(resetPassword);
      setUserAccessFeedback({ message: "Temporary password copied.", isError: false });
    } catch {
      setUserAccessFeedback({ message: "Copy is unavailable in this browser. Select and copy the password manually.", isError: true });
    }
  }

  async function resetSiteUserPassword() {
    if (!editingUser || editingUser.id === authUser?.id || resetPassword.length < (canChangePasswordDraft ? 12 : 1)) return;
    if (!window.confirm(translateModuleText(`Reset the password for ${editingUser.displayName}? Their active sessions will end.`, translationsForModule("core-admin"), activeLanguage))) return;
    setUserAccessFeedback(null);
    setIsPasswordResetting(true);
    try {
      const response = await fetch(`/api/users/${editingUser.id}/reset-password`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: resetPassword, mustChangePassword: canChangePasswordDraft }) });
      const result = await response.json() as { id?: string; error?: string };
      if (!response.ok || result.id !== editingUser.id) throw new Error(result.error ?? "Could not reset this password.");
      setResetPasswordSaved(true);
      setUserAccessFeedback({ message: canChangePasswordDraft ? "Password reset. The user must choose a new password at their next sign-in." : "Password reset. The new password is ready for sign-in.", isError: false });
    } catch (error) {
      setUserAccessFeedback({ message: error instanceof Error ? error.message : "Could not reset this password.", isError: true });
    } finally {
      setIsPasswordResetting(false);
    }
  }

  async function signOut() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear the local view even if the API has gone offline; the server session expires on its own.
    } finally {
      clearAuthentication();
    }
  }

  function clearAuthentication(message="") {
      authStatusBarrier.current=performance.now();
      supportScopeActive.current=false;
      configureRealtime("",false);
      setSupportAccessWindow(null);
      setAuthUnavailableMessage(message);
      setAuthUser(null);
      setPendingAuthUser(null);
      setCsrfToken("");
      setContacts([]);
      setLogoDataUrl(null);
      setDepartment(defaultDepartment);
      setDepartments([]);
      departmentsLoadedForUser.current = "";
      modulesLoadedForDepartment.current = "";
      setCalendarAppointmentNavigation(null);
      setPendingGroupNavigation(null);
      setPendingGroupDirectoryNavigation(null);
      setPendingGroupCreateRequestId(0);
      setSiteUsers([]);
      setEditingUserId(null);
      setNewAccountRole("user");
      setUserMemberships({});
      setGeneratedPassword("");
      setIsPasswordSaved(false);
      setIsBrandingOpen(false);
  }

  const memberCount = activeContacts.filter((contact) => contact.status === "member").length;
  const visitorCount = activeContacts.filter((contact) => contact.status === "visitor").length;
  const hasServerPermission = (permission: ServerPermission) => authUser?.role === "server_admin" || authUser?.serverPermissions.includes(permission) === true;
  const moduleManagementModules = useMemo(() => {
    const installed = installedModuleCatalog ?? [];
    const ids = hasServerPermission("server_manage") ? installed.map((module) => module.id) : department.enabledModules ?? [];
    const entries = hasServerPermission("server_manage")
      ? installed
      : registeredModules.filter((module) => module.required || ids.includes(module.id)).map((module) => ({ id: module.id, name: module.name, version: "", enabled: ids.includes(module.id), required: Boolean(module.required), enabledByDefault: Boolean(module.enabledByDefault) }));
    return entries.filter((entry) => hasServerPermission("server_manage") || entry.required || ids.includes(entry.id)).map((entry) => {
      const registration = registeredModules.find((module) => module.id === entry.id);
      return {
        id: entry.id,
        name: entry.name,
        version: entry.version,
        enabled: entry.enabled,
        required: entry.required,
        enabledByDefault: entry.enabledByDefault,
        accessLabel: registration?.accessLabel,
        registration,
      };
    });
  }, [installedModuleCatalog, moduleRegistryRevision, department.enabledModules, authUser?.role, authUser?.serverPermissions]);

  if (window.location.pathname === "/signup" || window.location.pathname === "/signup/") return <SelfSignupPage confirmation={false} />;
  if (window.location.pathname === "/signup/confirm") return <SelfSignupPage confirmation />;
  if (authLoading) return <main className="auth-page"><section className="auth-card auth-loading" role="status"><span className="eyebrow">GFC WORKSPACE</span><p>Checking your sign-in…</p></section></main>;
  if (pendingAuthUser?.mustChangePassword) return <PasswordChangeRequired onChanged={completeAuthentication} themePreference={themePreference} onThemeChange={setThemePreference} />;
  if (pendingAuthUser) return <ConfidentialityAcceptance key={pendingAuthUser.id} csrfToken={csrfToken} onAccepted={refreshAuthenticatedStatus} onDeclined={signOut} themePreference={themePreference} onThemeChange={setThemePreference} />;
  if (!authUser) return <Authentication setupRequired={setupRequired} setupLocation={setupLocation} selfSignupEnabled={selfSignupEnabled} selfSignupSites={selfSignupSites} unavailableMessage={authUnavailableMessage} themePreference={themePreference} onThemeChange={setThemePreference} onAuthenticated={completeAuthentication} />;
  const wikiDownload = new URLSearchParams(window.location.search).get("wikiDownload");
  if (wikiDownload && isWikiAttachmentDownloadPath(wikiDownload)) return <WikiAttachmentDownload key={wikiDownload} path={wikiDownload} />;

  const userInitials = authUser.displayName.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || authUser.username[0]?.toUpperCase() || "U";
  const canManageSite = department.role === "site_admin";
  const hasLocationPermission = (permission: LocationPermission) => canManageSite || (department.permissions ?? []).includes(permission);
  const canManagePeople = hasLocationPermission("people_manage");
  const canManageEvents = hasLocationPermission("events_manage");
  const canManageEventAbsences = canManageEvents || (department.modulePermissions?.["event-absences"] ?? []).includes("manage");
  const canManageGroups = hasLocationPermission("groups_manage");
  const groupNotesEnabled = department.role !== "unassigned" && Boolean(department.enabledModules?.includes("group-hierarchy"));
  const canManageWiki = canManageSite || (department.modulePermissions?.wiki ?? []).includes("manage");
  const canManageResources = hasLocationPermission("resources_manage");
  const activeLanguage = authUser.languageIsCustom ? authUser.language : browserDefaultLanguage();
  const enabledDynamicModules = registeredModules.filter((module) => !module.hiddenFromNavigation && moduleAvailable(module, department, canManageSite));
  const calendarScreen = page === calendarPage && window.location.pathname === "/" && workspaceHash === window.location.hash
    ? calendarInfoScreenLinkFromHash(workspaceHash) : null;
  if (calendarScreen) {
    const ready = departmentsLoadedForUser.current === authUser.id && department.id === calendarScreen.departmentId
      && department.role !== "unassigned" && modulesLoadedForDepartment.current === department.id
      && enabledDynamicModules.some(module => module.id === "church-calendar");
    const pending = <main className="auth-page"><section className="auth-card auth-loading" role={loadError ? "alert" : "status"}>
      <p>{loadError || "Opening Calendar Info Screen…"}</p>{loadError && <a href="/#overview">Back to Smart Church</a>}
    </section></main>;
    return ready
      ? <Suspense fallback={pending}><CalendarInfoScreenDisplay key={`${authUser.id}:${department.id}:${calendarScreen.screenId}`}
        departmentId={department.id} screenId={calendarScreen.screenId} language={activeLanguage} /></Suspense>
      : pending;
  }
  const openEventChat = enabledDynamicModules.some((module) => module.id === "chat")
    ? (conversationId: string) => {
        setRequestedChatConversationId(conversationId);
        setPage(modulePage("chat"));
      }
    : undefined;
  const menuNavigationContext: ModuleContext = { language: activeLanguage, department, departmentId: department.id, csrfToken, realtime: moduleRealtime, canManageSite, state: "", onStateChange: () => {} };
  const coreMenuItems = [
    ...navigation.map((item) => ({ id: `core:${item.label}`, label: navigationLabel(item.label, activeLanguage) })),
    { id: "core:Settings", label: translateFor(activeLanguage, "nav.settings") },
    { id: "core:Help", label: translateFor(activeLanguage, "nav.help") },
  ];
  const moduleMenuItems = enabledDynamicModules.map((module) => ({ id: `module:${module.id}`, label: moduleTranslation(module.translations, activeLanguage, "name", module.name) }));
  const moduleSubMenuItems: MenuItem[] = enabledDynamicModules.flatMap((module) => (module.navigationItems?.(menuNavigationContext) ?? []).map((entry) => ({ id: `sub:${module.id}:${entry.id}`, label: translateModuleText(entry.label, module.translations, activeLanguage), targetId: `sub:${module.id}:${entry.id}`, kind: "module-sub" as const, moduleId: module.id, moduleName: moduleTranslation(module.translations, activeLanguage, "name", module.name), state: entry.state, ...(entry.parentId ? { parentId: `sub:${module.id}:${entry.parentId}` } : {}) })));
  const startPageOptions = [
    ...navigation.map((item) => ({ id: `core:${item.label}`, label: navigationLabel(item.label, activeLanguage) })),
    { id: "core:Settings", label: translateFor(activeLanguage, "nav.settings") },
    ...moduleMenuItems.map((item) => ({ id: item.id, label: item.label })),
    ...moduleSubMenuItems.filter((item) => item.state).map((item) => ({ id: item.id, label: `${item.moduleName} · ${item.label}` })),
  ];
  const baseMenuItems: MenuItem[] = [...coreMenuItems, ...moduleMenuItems, ...moduleSubMenuItems];
  const duplicateMenuItems: MenuItem[] = menuPreferences.duplicates.flatMap((duplicate) => {
    const target = baseMenuItems.find((item) => item.id === duplicate.targetId);
    return target ? [{ ...target, id: duplicate.id, targetId: duplicate.targetId, ...(duplicate.parentId === null ? { parentId: undefined } : duplicate.parentId ? { parentId: duplicate.parentId } : {}), isDuplicate: true }] : [];
  });
  const orderedMenuItems = <T extends { id: string; label: string }>(items: T[]): T[] => {
    const order = menuPreferences.order;
    return [...items].sort((left, right) => {
      const leftIndex = order.indexOf(left.id);
      const rightIndex = order.indexOf(right.id);
      return (leftIndex < 0 ? Number.MAX_SAFE_INTEGER : leftIndex) - (rightIndex < 0 ? Number.MAX_SAFE_INTEGER : rightIndex);
    });
  };
  const coreMenuItemsWithDuplicates = [...coreMenuItems, ...duplicateMenuItems.filter((item) => (item.targetId ?? item.id).startsWith("core:"))];
  const moduleMenuItemsWithDuplicates = [...moduleMenuItems, ...duplicateMenuItems.filter((item) => (item.targetId ?? item.id).startsWith("module:"))];
  const moduleSubMenuItemsWithDuplicates = [...moduleSubMenuItems, ...duplicateMenuItems.filter((item) => (item.targetId ?? item.id).startsWith("sub:"))];
  const sortedCoreMenuItems = orderedMenuItems(coreMenuItemsWithDuplicates);
  const sortedModuleMenuItems = orderedMenuItems(moduleMenuItemsWithDuplicates);
  const sortedModuleSubMenuItems = orderedMenuItems(moduleSubMenuItemsWithDuplicates);
  const allMenuItems: MenuItem[] = [...coreMenuItemsWithDuplicates, ...moduleMenuItemsWithDuplicates, ...moduleSubMenuItemsWithDuplicates];
  const assignedMenuItemIds = new Set(menuPreferences.sections.flatMap((section) => section.itemIds));
  const availableCoreMenuItems = sortedCoreMenuItems.filter((item) => !assignedMenuItemIds.has(item.id));
  const availableModuleMenuItems = sortedModuleMenuItems.filter((item) => !assignedMenuItemIds.has(item.id));
  const availableModuleSubMenuItems = sortedModuleSubMenuItems.filter((item) => !assignedMenuItemIds.has(item.id));
  const customMenuSections = menuPreferences.sections.map((section) => ({ ...section, items: orderedMenuItems(allMenuItems.filter((item) => section.itemIds.includes(item.id))) }));
  const menuItemsInSection = (sectionId: string): MenuItem[] => sectionId === "core"
    ? availableCoreMenuItems
    : sectionId === "modules"
      ? [...availableModuleMenuItems, ...availableModuleSubMenuItems]
      : customMenuSections.find((section) => section.id === sectionId)?.items ?? [];
  const itemModuleIdForMenu = (item: MenuItem): string => {
    if (item.moduleId) return item.moduleId;
    const targetId = item.targetId ?? item.id;
    return targetId.startsWith("module:") ? targetId.slice("module:".length) : "";
  };
  const menuItemSubtree = (rootId: string, items: MenuItem[]): MenuItem[] => {
    const result: MenuItem[] = [];
    const visited = new Set<string>();
    const visit = (item: MenuItem) => {
      if (visited.has(item.id)) return;
      visited.add(item.id);
      result.push(item);
      for (const child of items.filter((candidate) => candidate.parentId === item.id)) visit(child);
    };
    const root = items.find((item) => item.id === rootId);
    if (!root) return result;
    visit(root);
    const targetId = root.targetId ?? root.id;
    if (targetId.startsWith("module:")) {
      const moduleId = targetId.slice("module:".length);
      const moduleRootIds = new Set(items.filter((item) => item.kind !== "module-sub" && itemModuleIdForMenu(item) === moduleId).map((item) => item.id));
      const moduleChildren = items.filter((item) => item.kind === "module-sub" && item.moduleId === moduleId && (root.isDuplicate ? item.parentId === root.id : !item.parentId || !moduleRootIds.has(item.parentId)));
      for (const child of moduleChildren) visit(child);
    }
    return result;
  };
  const saveMenuPreferences = (next: MenuPreference) => {
    setMenuPreferences(next);
    if (!authUser) return;
    menuPreferenceSaveQueue.current = menuPreferenceSaveQueue.current.catch(() => undefined).then(async () => {
      const token = csrfToken || await refreshCsrfToken();
      const response = await fetch("/api/auth/preferences", {
        method: "PUT",
        headers: { "content-type": "application/json", "x-csrf-token": token },
        body: JSON.stringify({ menuPreferences: next }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save your menu preferences.");
    }).catch((reason: unknown) => setNotice(reason instanceof Error ? reason.message : "Could not save your menu preferences."));
  };
  const reorderMenuItems = (sourceId: string, targetId: string, targetSectionId: string, sourceSectionId: string) => {
    if (!sourceId || (sourceId === targetId && !targetSectionId.startsWith("custom:"))) return;
    const sourceItem = allMenuItems.find((item) => item.id === sourceId);
    const sourceTargetId = sourceItem?.targetId ?? sourceId;
    const isModuleEntry = sourceTargetId.startsWith("module:") || sourceTargetId.startsWith("sub:");
    if ((targetSectionId === "modules" && !isModuleEntry) || (targetSectionId === "core" && isModuleEntry)) return;
    const availableIds = allMenuItems.map((item) => item.id);
    const movingItems = menuItemSubtree(sourceId, menuItemsInSection(sourceSectionId));
    const movingIds = movingItems.map((item) => item.id);
    if (!movingIds.length || (targetId && movingIds.includes(targetId))) return;
    const order = [...new Set([...menuPreferences.order, ...availableIds])].filter((id) => !movingIds.includes(id));
    const to = order.indexOf(targetId);
    order.splice(to < 0 ? order.length : to, 0, ...movingIds);
    const sections = menuPreferences.sections.map((section) => ({ ...section, itemIds: section.itemIds.filter((id) => !movingIds.includes(id)) }));
    if (targetSectionId.startsWith("custom:")) {
      const destination = sections.find((section) => section.id === targetSectionId);
      if (destination) {
        const targetIndex = destination.itemIds.indexOf(targetId);
        destination.itemIds.splice(targetIndex < 0 ? destination.itemIds.length : targetIndex, 0, ...movingIds);
      }
    }
    saveMenuPreferences({ ...menuPreferences, order, sections });
  };
  const toggleMenuItem = (id: string, visible: boolean) => saveMenuPreferences({ ...menuPreferences, hidden: visible ? menuPreferences.hidden.filter((hiddenId) => hiddenId !== id) : [...menuPreferences.hidden, id] });
  const duplicateMenuItem = (item: MenuItem, sectionId: string) => {
    const sourceItems = menuItemsInSection(sectionId);
    const sourceSubtree = menuItemSubtree(item.id, sourceItems);
    const duplicateIds = new Map(sourceSubtree.map((source) => [source.id, `duplicate:${crypto.randomUUID()}`]));
    const duplicates = sourceSubtree.map((source) => {
      const targetId = source.targetId ?? source.id;
      const parentId = source.parentId ? duplicateIds.get(source.parentId) ?? source.parentId : undefined;
      return { id: duplicateIds.get(source.id)!, targetId, ...(parentId ? { parentId } : source.kind === "module-sub" && itemModuleIdForMenu(source) === itemModuleIdForMenu(item) && source.id !== item.id && !source.parentId ? { parentId: duplicateIds.get(item.id)! } : {}) };
    });
    const duplicateRootId = duplicateIds.get(item.id)!;
    const order = [...new Set([...menuPreferences.order, ...allMenuItems.map(({ id: itemId }) => itemId)])];
    const sourceIndex = order.indexOf(item.id);
    order.splice(sourceIndex < 0 ? order.length : sourceIndex + 1, 0, ...duplicates.map((duplicate) => duplicate.id));
    const sections = menuPreferences.sections.map((section) => ({ ...section, itemIds: [...section.itemIds] }));
    if (sectionId.startsWith("custom:")) {
      const destination = sections.find((section) => section.id === sectionId);
      if (destination) {
        const sourceIndexInSection = destination.itemIds.indexOf(item.id);
        destination.itemIds.splice(sourceIndexInSection < 0 ? destination.itemIds.length : sourceIndexInSection + 1, 0, ...duplicates.map((duplicate) => duplicate.id));
      }
    }
    saveMenuPreferences({ ...menuPreferences, duplicates: [...menuPreferences.duplicates, ...duplicates], order, sections });
  };
  const deleteDuplicateMenuItem = (id: string) => {
    const duplicateItems = allMenuItems.filter((item) => item.isDuplicate);
    const removedIds = new Set(menuItemSubtree(id, duplicateItems).map((item) => item.id));
    saveMenuPreferences({ ...menuPreferences, duplicates: menuPreferences.duplicates.filter((item) => !removedIds.has(item.id)), hidden: menuPreferences.hidden.filter((hiddenId) => !removedIds.has(hiddenId)), order: menuPreferences.order.filter((itemId) => !removedIds.has(itemId)), sections: menuPreferences.sections.map((section) => ({ ...section, itemIds: section.itemIds.filter((itemId) => !removedIds.has(itemId)) })) });
  };
  const toggleMenuSection = (id: string, visible: boolean) => saveMenuPreferences({ ...menuPreferences, hiddenSections: visible ? menuPreferences.hiddenSections.filter((hiddenId) => hiddenId !== id) : [...menuPreferences.hiddenSections, id] });
  const addMenuSection = () => {
    const name = newMenuSectionName.trim();
    if (!name) return;
    const id = `custom:${crypto.randomUUID()}`;
    saveMenuPreferences({ ...menuPreferences, sections: [...menuPreferences.sections, { id, name, itemIds: [] }] });
    setCollapsedNavSections((current) => ({ ...current, [id]: false }));
    setNewMenuSectionName("");
    setIsAddingMenuSection(false);
  };
  const deleteMenuSection = (id: string) => saveMenuPreferences({ ...menuPreferences, sections: menuPreferences.sections.filter((section) => section.id !== id) });
  const beginRenameMenuSection = (section: MenuSectionPreference) => { setRenamingMenuSectionId(section.id); setMenuSectionNameDraft(section.name); };
  const saveMenuSectionName = (id: string) => {
    const name = menuSectionNameDraft.trim();
    if (name) saveMenuPreferences({ ...menuPreferences, sections: menuPreferences.sections.map((section) => section.id === id ? { ...section, name } : section) });
    setRenamingMenuSectionId(null);
    setMenuSectionNameDraft("");
  };
  const selectedModuleSettings = registeredModules.find((module) => module.id === selectedModuleSettingsId && module.settings);
  const calendarSyncSettings = department.enabledModules?.includes("calendar-sync")
    ? registeredModules.find((module) => module.id === "calendar-sync" && module.settings)
    : undefined;
  const quickCreateWikiModule = registeredModules.find((module) => module.id === "wiki");
  const canQuickCreateWiki = Boolean(quickCreateWikiModule && enabledDynamicModules.some((module) => module.id === quickCreateWikiModule.id) && canManageWiki);
  const canSearchWiki = enabledDynamicModules.some((module) => module.id === "wiki");
  const canSearchPeople = canManagePeople || hasLocationPermission("people_view_private");
  const websiteDestination = canManageSite && !authUser?.isServiceUser && enabledDynamicModules.some(module => module.id === "website-pages")
    ? (section: "identity" | "branding" | "settings") => {
        setModuleState({ moduleId: "website-pages", departmentId: department.id, value: "profile:" + section });
        setPage(modulePage("website-pages"));
      } : undefined;
  const peopleDirectoryModule = enabledDynamicModules.find(module => module.id === "people-records");
  const openPersonalFollowups = canSearchPeople && peopleDirectoryModule && moduleAvailable(peopleDirectoryModule, department, canManageSite)
    ? () => {
        setPendingDirectorySearch(null);
        setModuleState({ moduleId: peopleDirectoryModule.id, departmentId: department.id, value: "personal-followups" });
        setMenuOpen(false);
        setPage(modulePage(peopleDirectoryModule.id));
      }
    : undefined;
  const openPeopleGroup = canSearchPeople && peopleDirectoryModule ? (groupId: string) => {
    const value = peopleGroupNavigationState(groupId, ++entityNavigationRequestId.current);
    if (!value) return;
    setPendingDirectorySearch(null);
    setModuleState({ moduleId: peopleDirectoryModule.id, departmentId: department.id, value });
    setMenuOpen(false);
    setPage(modulePage(peopleDirectoryModule.id));
  } : undefined;
  const fullSearchDestinations: FullSearchDestination[] = [
    ...(canSearchPeople ? ["people" as const] : []), "groups", ...(canSearchWiki ? ["wiki" as const] : []), "songs",
  ];
  const directorySearch = pendingDirectorySearch?.departmentId === department.id
    ? { ...pendingDirectorySearch, onHandled: finishDirectorySearch }
    : undefined;
  const directoryLink = groupDirectoryLinkFromHash(workspaceHash);
  const pendingDirectoryLink = pendingGroupDirectoryNavigation;
  const groupDirectoryNavigation = workspaceHash === window.location.hash && pendingDirectoryLink?.departmentId === department.id
    && directoryLink?.departmentId === department.id && pendingDirectoryLink.kind === directoryLink.kind
    && pendingDirectoryLink.id === directoryLink.id
    ? { kind: pendingDirectoryLink.kind, id: pendingDirectoryLink.id, requestId: pendingDirectoryLink.requestId,
      onHandled: finishGroupDirectoryNavigation }
    : undefined;
  const openFullSearch = (destination: FullSearchDestination, search: string) => {
    if (!fullSearchDestinations.includes(destination) || department.role === "unassigned") return;
    setMenuOpen(false);
    setPendingGroupNavigation(null);
    setPendingSongNavigation(null);
    if (destination === "people") {
      if (isPeopleTagLookup(search)) {
        if (!peopleDirectoryModule || !moduleAvailable(peopleDirectoryModule, department, canManageSite)) return;
        const value = peopleTagNavigationState(search, ++entityNavigationRequestId.current);
        if (!value) return;
        setPendingDirectorySearch(null);
        setModuleState({ moduleId: peopleDirectoryModule.id, departmentId: department.id, value });
        setPage(modulePage(peopleDirectoryModule.id));
        return;
      }
      setDetailsContact(null);
      setIsAddOpen(false);
      setPendingCorePersonNavigation(null);
      setStatusFilter("all");
      setQuery(search);
      setPage("People");
      return;
    }
    setPendingDirectorySearch({ destination, departmentId: department.id, query: search, requestId: ++entityNavigationRequestId.current });
    setPage(destination === "wiki" ? modulePage("wiki") : destination === "groups" ? "Groups" : "Services & events");
  };
  const startGlobalQuickCreate = (type: "person" | "group" | "wiki") => {
    const requestId = ++entityNavigationRequestId.current;
    if (type === "person" && canManagePeople) {
      setEditingContact(null); setDetailsContact(null); setIsAddOpen(true); setPage("People");
    } else if (type === "group" && canManageGroups) {
      setPendingGroupCreateRequestId(requestId); setPage("Groups");
    } else if (type === "wiki" && quickCreateWikiModule && canQuickCreateWiki) {
      setModuleState({ moduleId: quickCreateWikiModule.id, departmentId: department.id, value: `wiki-create:${requestId}` });
      setPage(modulePage(quickCreateWikiModule.id));
    }
  };
  const checkInDestination = canManageGroups ? enabledDynamicModules.find(module => module.id === "check-in") : undefined;
  const groupPostsDestination = enabledDynamicModules.find(
    module => module.id === "community-feed" && moduleAvailable(module, department, canManageSite),
  );
  const openGroupPosts = groupPostsDestination ? (groupId: string) => {
    setModuleState({ moduleId: groupPostsDestination.id, departmentId: department.id, value: `group-posts:${groupId}` });
    setPage(modulePage(groupPostsDestination.id));
  } : undefined;
  const moduleContext = {
    staffProfileIds: page === calendarPage && canSearchPeople
      ? new Set(contacts.filter(person => !person.archivedAt).map(person => person.id)) : undefined,
    onOpenSongArrangement: page === modulePage("reports") && canManageEvents ? (id: string, arrangementId: string | null) => {
      setPendingDirectorySearch(null);
      setPendingSongNavigation({ id, arrangementId, requestId: ++entityNavigationRequestId.current });
      setPage("Services & events");
    } : undefined,
    onOpenRunSheetItem: page === modulePage("reports") && canManageEvents ? (id: string, itemId: string) => {
      setPendingDirectorySearch(null);
      setPendingEventNavigation({ id, requestId: ++entityNavigationRequestId.current, linkedCueId: itemId.toLowerCase() });
      setPage("Services & events");
    } : undefined,
    onOpenEventCue: page === calendarPage ? (id: string, cueTarget: import("./module-registry").EventCueTarget) => {
      setPendingDirectorySearch(null);
      setPendingEventNavigation({ id, requestId: ++entityNavigationRequestId.current, cueTarget });
      setPage("Services & events");
    } : undefined,
    onOpenEventRole: (page === modulePage("event-absences") && canManageEventAbsences) || ((page === calendarPage || page === modulePage("reports")) && canManageEvents)
      ? (id: string, roleTarget: import("./module-registry").EventRoleTarget) => {
          setPendingEventNavigation({ id, requestId: ++entityNavigationRequestId.current, roleTarget });
          setPage("Services & events");
        } : undefined,
    absenceEvent: page === modulePage("event-absences") && canManageEventAbsences && absenceOrigin?.departmentId === department.id ? absenceOrigin : undefined,
    language: activeLanguage,
    department,
    departmentId: department.id,
    accountId: authUser?.id,
    csrfToken,
    realtime: moduleRealtime,
    systemNotificationsEnabled: systemNotificationsEnabled && systemNotificationPermission === "granted",
    canManageSite,
    state: activeModuleState,
    onStateChange: (value: string) => activeModuleForState && setModuleState({ moduleId: activeModuleForState.id, departmentId: department.id, value }),
    requestedChatConversationId,
    onChatConversationOpened,
    onActiveChatChange,
    refreshCsrfToken,
    directorySearch: directorySearch?.destination === "wiki" ? directorySearch : undefined,
    onOpenGroupPeople: openPeopleGroup,
    calendarAppointmentNavigation,
    checkInAppointmentNavigation,
    onCheckInAppointmentOpened: (requestId: number) => setCheckInAppointmentNavigation(current => current?.requestId === requestId ? null : current),
    onOpenCheckInAppointment: checkInDestination ? (target: CheckInAppointmentTarget) => {
      if (target.departmentId !== department.id || !authUser?.id) return;
      setCheckInAppointmentNavigation({ ...target, accountId: authUser.id, requestId: ++entityNavigationRequestId.current });
      setPage(modulePage(checkInDestination.id));
    } : undefined,
    onCalendarAppointmentOpened: (requestId: number) => setCalendarAppointmentNavigation((current) => current?.requestId === requestId ? null : current),
    onOpenCalendarAppointment: (target: CalendarAppointmentTarget) => {
      const calendarModule = enabledDynamicModules.find((module) => module.id === "church-calendar");
      if (!calendarModule || !moduleAvailable(calendarModule, department, canManageSite)) {
        setNotice("Calendar is unavailable in this location.");
        return;
      }
      setCalendarAppointmentNavigation({ ...target, departmentId: department.id, requestId: ++entityNavigationRequestId.current });
      setPage(modulePage(calendarModule.id));
    },
    onNavigateEntity: (type: "person" | "group" | "wiki" | "song" | "event" | "resource" | "booking", id: string, section?: "positions") => {
      if (!/^[a-z0-9-]{1,80}$/i.test(id)) return;
      setPendingDirectorySearch(null);
      if (type === "wiki") {
        const wikiModule = registeredModules.find((module) => module.id === "wiki");
        if (!wikiModule || !enabledDynamicModules.some((module) => module.id === wikiModule.id) || !moduleAvailable(wikiModule, department, canManageSite)) {
          setNotice("This Wiki page is unavailable in this location.");
          return;
        }
        const requestId = ++entityNavigationRequestId.current;
        setModuleState({ moduleId: wikiModule.id, departmentId: department.id, value: `wiki-page:${id}:${requestId}` });
        setPage(modulePage(wikiModule.id));
        return;
      }
      if (type === "person") {
        const peopleModule = registeredModules.find((module) => module.id === "people-records");
        if (peopleModule && enabledDynamicModules.some((module) => module.id === peopleModule.id) && moduleAvailable(peopleModule, department, canManageSite)) {
          const requestId = ++entityNavigationRequestId.current;
          setModuleState({ moduleId: peopleModule.id, departmentId: department.id, value: `person:${id}:${requestId}` });
          setPage(modulePage(peopleModule.id));
          return;
        }
        setPendingCorePersonNavigation(id);
        setPage("People");
        return;
      }
      const requestId = ++entityNavigationRequestId.current;
      if (type === "group") {
        setPendingGroupNavigation({ departmentId: department.id, id, requestId });
        setPage("Groups");
      } else if (type === "event") {
        setPendingEventNavigation({ id, requestId, openPositions: section === "positions" });
        setPage("Services & events");
      } else if (type === "resource" || type === "booking") {
        setPendingResourceNavigation({ id, requestId });
        setPage("Resources");
      } else {
        setPendingSongNavigation({ id, requestId });
        setPage("Services & events");
      }
    },
  };
  const openSearchAppointment = department.role !== "unassigned"
    && enabledDynamicModules.some(module => module.id === "church-calendar" && moduleAvailable(module, department, canManageSite))
    ? (target: CalendarAppointmentTarget & { departmentId: string }) => {
      if (target.departmentId !== department.id) return;
      const path = calendarAppointmentLinkPath(target);
      if (!path) return;
      const hash = path.slice(1);
      if (window.location.hash === hash) moduleContext.onOpenCalendarAppointment?.(target);
      else window.location.hash = hash;
    }
    : undefined;
  const globalNavigationActions = [
    ...navigation.map(({ label }) => ({
      id: `open:core:${label}`,
      label: `Open ${navigationLabel(label, activeLanguage)}`,
      run: () => { setPage(label as WorkspacePage); setMenuOpen(false); },
    })),
    ...enabledDynamicModules.map((module) => ({
      id: `open:module:${module.id}`,
      label: `Open ${moduleTranslation(module.translations, activeLanguage, "name", module.name)}`,
      run: () => { setPage(modulePage(module.id)); setMenuOpen(false); },
    })),
    ...moduleSubMenuItems.flatMap((item) => {
      const { moduleId, state } = item;
      if (!moduleId || !state) return [];
      return [{
        id: `open:${item.id}`,
        label: `Open ${item.label}`,
        description: item.moduleName,
        run: () => {
          setModuleState({ moduleId, departmentId: department.id, value: state });
          setPage(modulePage(moduleId));
          setMenuOpen(false);
        },
      }];
    }),
  ];
  const renderNavigationItem = (targetPage: WorkspacePage, label: string, Icon: typeof navigation[number]["icon"], itemKey: string) => {
    const registered = moduleForPage(targetPage);
    const active = page === targetPage;
    return <button className={`nav-item ${active ? "nav-item-active" : ""}`} type="button" key={itemKey} aria-current={active ? "page" : undefined} onClick={() => {
      setPage(targetPage);
      setMenuOpen(false);
    }}>
      {registered ? <ModuleIconHost module={registered} /> : <Icon size={18} strokeWidth={1.8} />}<span>{label}</span>{registered?.id === "chat" && unreadChatCount > 0 && <span className="nav-unread-badge" aria-label={`${unreadChatCount} unread ${unreadChatCount === 1 ? "message" : "messages"}`}>{unreadChatCount > 99 ? "99+" : unreadChatCount}</span>}{active && <span className="nav-indicator" />}
    </button>;
  };
  const renderStandardMenuItem = (item: MenuItem) => {
    const targetId = item.targetId ?? item.id;
    if (targetId === "core:Settings") return <button className={`nav-item ${page === "Settings" ? "nav-item-active" : ""}`} key={item.id} type="button" onClick={() => { setServerSettingsTab("personal"); setMenuOpen(false); setPage("Settings"); }}><Settings2 size={18} strokeWidth={1.8} /><span>{item.label}</span></button>;
    if (targetId === "core:Help") return <button className="nav-item" key={item.id} type="button" onClick={() => setNotice("Help will be added in a later step.")}><CircleHelp size={18} strokeWidth={1.8} /><span>{item.label}</span></button>;
    const navItem = navigation.find((candidate) => `core:${candidate.label}` === targetId);
    return navItem ? renderNavigationItem(navItem.label, item.label, navItem.icon, item.id) : null;
  };
  const renderModuleSubItem = (item: MenuItem) => {
    if (!item.moduleId || !item.state) return null;
    const active = page === modulePage(item.moduleId) && activeModuleState === item.state;
    return <button className={`nav-item nav-sub-item ${item.parentId ? "nav-sub-item-child" : ""} ${active ? "nav-item-active" : ""}`} type="button" key={item.id} aria-current={active ? "page" : undefined} onClick={() => { setPage(modulePage(item.moduleId!)); setModuleState({ moduleId: item.moduleId!, departmentId: department.id, value: item.state! }); setMenuOpen(false); }}><span>{item.label}</span>{active && <span className="nav-indicator" />}</button>;
  };
  const renderModuleMenuItem = (item: MenuItem, showSubmenu = true) => {
    const targetId = item.targetId ?? item.id;
    const moduleId = targetId.startsWith("module:") ? targetId.slice("module:".length) : "";
    const module = enabledDynamicModules.find((candidate) => candidate.id === moduleId);
    if (!module) return null;
    const subitems = availableModuleSubMenuItems.filter((subitem) => subitem.moduleId === module.id && !menuPreferences.hidden.includes(subitem.id) && (!subitem.parentId || (!menuPreferences.hidden.includes(subitem.parentId) && !assignedMenuItemIds.has(subitem.parentId))));
    return <div key={item.id}>{renderNavigationItem(modulePage(module.id), item.label, module.icon, item.id)}{showSubmenu && page === modulePage(module.id) && (module.navigationItems ? <div className="nav-submenu" aria-label={`${item.label} sections`}>{subitems.map(renderModuleSubItem)}</div> : <ModuleNavigationHost module={module} context={moduleContext} />)}</div>;
  };
  const renderCustomMenuItem = (item: MenuItem) => {
    const targetId = item.targetId ?? item.id;
    if (item.kind === "module-sub" || targetId.startsWith("sub:")) return renderModuleSubItem(item);
    if (targetId.startsWith("module:")) {
      return renderModuleMenuItem(item, false);
    }
    return renderStandardMenuItem(item);
  };
  const standaloneModuleSubMenuItems = availableModuleSubMenuItems.filter((item) => !menuPreferences.hidden.includes(item.id) && !availableModuleMenuItems.some((parent) => {
    const targetId = menuPreferences.duplicates.find((duplicate) => duplicate.id === parent.id)?.targetId ?? parent.id;
    return targetId === `module:${item.moduleId}` && !menuPreferences.hidden.includes(parent.id);
  }));
  const defaultModuleNavigationItems: MenuItem[] = orderedMenuItems<MenuItem>([...availableModuleMenuItems.filter((item) => !menuPreferences.hidden.includes(item.id)), ...standaloneModuleSubMenuItems]);
  const menuItemModuleId = (item: MenuItem) => {
    if (item.moduleId) return item.moduleId;
    const targetId = item.targetId ?? item.id;
    return targetId.startsWith("module:") ? targetId.slice("module:".length) : "";
  };
  const toggleMenuEditorNode = (id: string) => setCollapsedMenuEditorNodes((current) => ({ ...current, [id]: !current[id] }));
  const renderMenuEditorItemRow = (item: MenuItem, sectionId: string, depth = 0, hasChildren = false, collapseKey = `item:${item.id}`) => {
    const isCollapsed = Boolean(collapsedMenuEditorNodes[`${sectionId}:${collapseKey}`]);
    return <li key={item.id} style={depth ? { paddingLeft: `${6 + depth * 15}px` } : undefined} className={`${item.kind === "module-sub" ? "menu-editor-subitem" : ""} ${dragOverMenuItemId === item.id ? "menu-editor-drop-target" : ""} ${draggedMenuItemId === item.id ? "menu-editor-dragging" : ""}`} draggable onDragStart={(event) => { if ((event.target as HTMLElement).closest("button,input")) { event.preventDefault(); return; } setDraggedMenuItemId(item.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", item.id); }} onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setDragOverMenuItemId(item.id); }} onDrop={(event) => { event.preventDefault(); reorderMenuItems(event.dataTransfer.getData("text/plain") || draggedMenuItemId || "", item.id, sectionId, sectionId); setDraggedMenuItemId(null); setDragOverMenuItemId(null); }} onDragEnd={() => { setDraggedMenuItemId(null); setDragOverMenuItemId(null); }}>
      {hasChildren ? <button className={`menu-editor-tree-toggle ${isCollapsed ? "is-collapsed" : ""}`} type="button" aria-label={translate(isCollapsed ? "nav.expand" : "nav.collapse")} aria-expanded={!isCollapsed} onClick={() => toggleMenuEditorNode(`${sectionId}:${collapseKey}`)}><ChevronDown size={13} aria-hidden="true" /></button> : <span className="menu-editor-tree-spacer" aria-hidden="true" />}
      <GripVertical size={15} className="menu-editor-grip" aria-hidden="true" /><label><input type="checkbox" checked={!menuPreferences.hidden.includes(item.id)} onChange={(event) => toggleMenuItem(item.id, event.currentTarget.checked)} /><span>{item.label}</span></label><button className="menu-editor-row-action" type="button" title={translate("nav.duplicateItem")} aria-label={`${translate("nav.duplicateItem")}: ${item.label}`} onClick={(event) => { event.stopPropagation(); duplicateMenuItem(item, sectionId); }}><Copy size={13} /></button>{item.isDuplicate && <button className="menu-editor-row-action menu-editor-delete-duplicate" type="button" title={translate("nav.deleteDuplicate")} aria-label={`${translate("nav.deleteDuplicate")}: ${item.label}`} onClick={(event) => { event.stopPropagation(); deleteDuplicateMenuItem(item.id); }}><Trash2 size={13} /></button>}
    </li>;
  };
  const renderMenuEditorTree = (items: MenuItem[], sectionId: string): ReactNode[] => {
    const groups = new Map<string, MenuItem[]>();
    const sequence: Array<{ moduleId: string } | { item: MenuItem }> = [];
    for (const item of items) {
      const moduleId = menuItemModuleId(item);
      if (!moduleId) { sequence.push({ item }); continue; }
      if (!groups.has(moduleId)) { groups.set(moduleId, []); sequence.push({ moduleId }); }
      groups.get(moduleId)!.push(item);
    }
    const renderedRows: ReactNode[] = [];
    for (const node of sequence) {
      if ("item" in node) {
        renderedRows.push(renderMenuEditorItemRow(node.item, sectionId));
        continue;
      }
      const moduleItems = groups.get(node.moduleId) ?? [];
      const moduleEntries = moduleItems.filter((item) => item.kind === "module-sub");
      const moduleLinks = moduleItems.filter((item) => item.kind !== "module-sub");
      const moduleName = moduleEntries[0]?.moduleName ?? enabledDynamicModules.find((module) => module.id === node.moduleId)?.name ?? node.moduleId;
      const entryIds = new Set(moduleEntries.map((item) => item.id));
      const rootEntries = moduleEntries.filter((item) => !item.parentId || !entryIds.has(item.parentId));
      const moduleCollapseKey = `module:${node.moduleId}`;
      const moduleIsCollapsed = Boolean(collapsedMenuEditorNodes[`${sectionId}:${moduleCollapseKey}`]);
      const treeRows: ReactNode[] = moduleLinks.map((item, index) => renderMenuEditorItemRow(item, sectionId, 0, index === 0 && rootEntries.length > 0, moduleCollapseKey));
      if (!moduleLinks.length) treeRows.push(<li key={`owner:${sectionId}:${node.moduleId}`} className="menu-editor-tree-owner">{rootEntries.length > 0 && <button className={`menu-editor-tree-toggle ${moduleIsCollapsed ? "is-collapsed" : ""}`} type="button" aria-label={translate(moduleIsCollapsed ? "nav.expand" : "nav.collapse")} aria-expanded={!moduleIsCollapsed} onClick={() => toggleMenuEditorNode(`${sectionId}:${moduleCollapseKey}`)}><ChevronDown size={13} aria-hidden="true" /></button>}{moduleName}</li>);
      const appendChildren = (parentId: string | undefined, depth: number): ReactNode[] => moduleEntries
        .filter((item) => item.parentId === parentId)
        .flatMap((item) => {
          const children = moduleEntries.filter((child) => child.parentId === item.id);
          const collapseKey = `item:${item.id}`;
          const isCollapsed = Boolean(collapsedMenuEditorNodes[`${sectionId}:${collapseKey}`]);
          return [renderMenuEditorItemRow(item, sectionId, depth, children.length > 0, collapseKey), ...(!isCollapsed ? appendChildren(item.id, depth + 1) : [])];
        });
      if (!moduleIsCollapsed) for (const item of rootEntries) {
        const children = moduleEntries.filter((child) => child.parentId === item.id);
        const collapseKey = `item:${item.id}`;
        const isCollapsed = Boolean(collapsedMenuEditorNodes[`${sectionId}:${collapseKey}`]);
        treeRows.push(renderMenuEditorItemRow(item, sectionId, 1, children.length > 0, collapseKey), ...(!isCollapsed ? appendChildren(item.id, 2) : []));
      }
      renderedRows.push(...treeRows);
    }
    return renderedRows;
  };
  const renderMenuEditorGroup = (sectionId: string, title: string, items: MenuItem[], onDelete?: () => void, treeByModule = false) => {
    const section = onDelete ? menuPreferences.sections.find((item) => item.id === sectionId) : undefined;
    const isCollapsed = Boolean(collapsedMenuEditorNodes[`${sectionId}:section`]);
    return <section className="menu-editor-group" aria-label={title}><header><button className={`menu-editor-tree-toggle menu-editor-section-toggle ${isCollapsed ? "is-collapsed" : ""}`} type="button" aria-label={translate(isCollapsed ? "nav.expand" : "nav.collapse")} aria-expanded={!isCollapsed} onClick={() => toggleMenuEditorNode(`${sectionId}:section`)}><ChevronDown size={13} aria-hidden="true" /></button>{section && renamingMenuSectionId === sectionId ? <form className="menu-editor-section-rename" onSubmit={(event) => { event.preventDefault(); saveMenuSectionName(sectionId); }}><input autoFocus aria-label={translate("nav.sectionName")} value={menuSectionNameDraft} onChange={(event) => setMenuSectionNameDraft(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Escape") { setRenamingMenuSectionId(null); setMenuSectionNameDraft(""); } }} maxLength={40} /><button className="menu-editor-section-rename-action" type="submit" aria-label={translate("nav.done")} disabled={!menuSectionNameDraft.trim()}><Check size={13} /></button><button className="menu-editor-section-rename-action" type="button" aria-label={translate("nav.close")} onClick={() => { setRenamingMenuSectionId(null); setMenuSectionNameDraft(""); }}><X size={13} /></button></form> : <h3>{title}</h3>}<label className="menu-editor-section-visibility"><input type="checkbox" checked={!menuPreferences.hiddenSections.includes(sectionId)} onChange={(event) => toggleMenuSection(sectionId, event.currentTarget.checked)} /><span>{translate("nav.showByDefault")}</span></label>{section && renamingMenuSectionId !== sectionId && <button className="menu-editor-section-rename-action" type="button" title={translate("nav.sectionName")} aria-label={`${translate("nav.sectionName")}: ${title}`} onClick={() => beginRenameMenuSection(section)}><Pencil size={13} /></button>}{onDelete && <button className="menu-editor-section-delete" type="button" title={translate("nav.deleteSection")} aria-label={`${translate("nav.deleteSection")}: ${title}`} onClick={onDelete}><Trash2 size={13} /></button>}</header>{!isCollapsed && <ul>{treeByModule ? renderMenuEditorTree(items, sectionId) : items.map((item) => renderMenuEditorItemRow(item, sectionId))}<li className="menu-editor-empty-drop" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); reorderMenuItems(event.dataTransfer.getData("text/plain") || draggedMenuItemId || "", "", sectionId, sectionId); setDraggedMenuItemId(null); setDragOverMenuItemId(null); }}>{translate("nav.dropHere")}</li></ul>}</section>;
  };
  const editingUser = siteUsers.find((user) => user.id === editingUserId) ?? null;
  const visibleSiteUsers = siteUsers.filter(user => matchesMfaUserFilter(user, mfaUserFilter) && `${user.displayName} ${user.firstName ?? ""} ${user.lastName ?? ""} ${user.username ?? ""} ${user.email ?? ""}`.toLocaleLowerCase().includes(userListSearch.trim().toLocaleLowerCase()));
  setUserDateTimeFormat(authUser.dateTimeFormat ?? defaultDateTimeFormat);
  setActiveLanguage(activeLanguage);
  const today = formatUserDate(new Date(), false, authUser.dateTimeFormat);

  return (
    <div className="app-frame">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="brand-header">
          <a className="brand" href="#people" aria-label="Church home">
            {logoUnavailable ? <><span className="brand-mark"><Church size={21} strokeWidth={1.8} /></span><span className="brand-name">smart<span>church</span></span></> : <img className="brand-custom-logo" src={logoSrc} alt="Smart-Church logo" onError={() => setLogoUnavailable(true)} />}
          </a>
          <button className="brand-location" type="button" aria-label={`Switch site. Current site: ${department.location}`} onClick={() => { setServerSettingsTab("switch"); setPage("Settings"); }}><span>{department.location}</span><ChevronDown size={15} aria-hidden="true" /></button>
        </div>

        <nav className="main-nav" aria-label={translate("nav.core")}>
          {(isMenuEditorOpen || !menuPreferences.hiddenSections.includes("core")) && <section className={`nav-category ${isMenuEditorOpen ? "nav-category-editing" : ""}`}>
            {!isMenuEditorOpen && <button className="nav-label nav-section-label nav-category-toggle" type="button" aria-expanded={!collapsedNavSections.core} onClick={() => setCollapsedNavSections((current) => ({ ...current, core: !current.core }))}><span>{translate("nav.core")}</span><ChevronDown size={13} aria-hidden="true" /></button>}
            {isMenuEditorOpen ? renderMenuEditorGroup("core", translate("nav.core"), availableCoreMenuItems) : !collapsedNavSections.core && <div className="nav-category-items">{availableCoreMenuItems.filter((item) => !menuPreferences.hidden.includes(item.id)).map(renderStandardMenuItem)}</div>}
          </section>}
          {(isMenuEditorOpen || (enabledDynamicModules.length > 0 && !menuPreferences.hiddenSections.includes("modules"))) && <section className={`nav-category ${isMenuEditorOpen ? "nav-category-editing" : ""}`}>
            {!isMenuEditorOpen && <button className="nav-label nav-section-label nav-module-label nav-category-toggle" type="button" aria-expanded={!collapsedNavSections.modules} onClick={() => setCollapsedNavSections((current) => ({ ...current, modules: !current.modules }))}><span>{translate("nav.modules")}</span><ChevronDown size={13} aria-hidden="true" /></button>}
            {isMenuEditorOpen ? renderMenuEditorGroup("modules", translate("nav.modules"), orderedMenuItems([...availableModuleMenuItems, ...availableModuleSubMenuItems]), undefined, true) : !collapsedNavSections.modules && <div className="nav-category-items">{defaultModuleNavigationItems.map((item) => item.kind === "module-sub" ? renderModuleSubItem(item) : renderModuleMenuItem(item))}</div>}
          </section>}
          {customMenuSections.map((section) => {
            if (!isMenuEditorOpen && menuPreferences.hiddenSections.includes(section.id)) return null;
            return (
              <section className={`nav-category ${isMenuEditorOpen ? "nav-category-editing" : ""}`} key={section.id}>
                {isMenuEditorOpen
                  ? renderMenuEditorGroup(section.id, section.name, section.items, () => deleteMenuSection(section.id), true)
                  : <>
                      <button className="nav-label nav-section-label nav-category-toggle" type="button" aria-expanded={!collapsedNavSections[section.id]} onClick={() => setCollapsedNavSections((current) => ({ ...current, [section.id]: !current[section.id] }))}><span>{section.name}</span><ChevronDown size={13} aria-hidden="true" /></button>
                      {!collapsedNavSections[section.id] && <div className="nav-category-items">{section.items.filter((item) => !menuPreferences.hidden.includes(item.id)).map(renderCustomMenuItem)}</div>}
                    </>}
              </section>
            );
          })}
        </nav>

        <div className="sidebar-bottom">


          {isMenuEditorOpen && <><p className="menu-editor-help">{translate("nav.customizeHelp")}</p>{isAddingMenuSection ? <form className="menu-section-create" onSubmit={(event) => { event.preventDefault(); addMenuSection(); }}><input autoFocus aria-label={translate("nav.sectionName")} placeholder={translate("nav.sectionName")} value={newMenuSectionName} onChange={(event) => setNewMenuSectionName(event.currentTarget.value)} maxLength={40} /><button className="icon-button" type="submit" aria-label={translate("nav.addSection")} disabled={!newMenuSectionName.trim()}><Plus size={16} /></button></form> : <button className="nav-item menu-editor-reset" type="button" onClick={() => setIsAddingMenuSection(true)}><Plus size={15} />{translate("nav.addSection")}</button>}<button className="nav-item menu-editor-reset" type="button" onClick={() => saveMenuPreferences(defaultMenuPreference)}>{translate("nav.restoreMenu")}</button></>}
          <button className={`nav-item menu-customize-button ${isMenuEditorOpen ? "menu-customize-active" : ""}`} type="button" aria-pressed={isMenuEditorOpen} onClick={() => setIsMenuEditorOpen((editing) => !editing)}><SlidersHorizontal size={18} strokeWidth={1.8} /><span>{translate(isMenuEditorOpen ? "nav.done" : "nav.customize")}</span></button>
        </div>
      </aside>

      {menuOpen && <button className="mobile-scrim" type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}

      <main className="main-content">
        <header className="topbar">
          <button className="icon-button mobile-menu-button" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu size={21} /></button>
          <div className="breadcrumbs"><span>Workspace</span><span className="breadcrumb-slash">/</span><strong>{moduleForPage(page) ? moduleTranslation(moduleForPage(page)!.translations, activeLanguage, "name", moduleForPage(page)!.name) : page}</strong></div>
          <div className="topbar-actions"><GlobalSearch key={`${department.id}:${authUser.id}`} departmentId={department.id} userId={authUser.id} onNavigateEntity={moduleContext.onNavigateEntity} onOpenAppointment={openSearchAppointment} quickCreateActions={[...(canManagePeople ? [{ type: "person" as const, label: "Person", description: "Create a person record" }] : []), ...(canManageGroups ? [{ type: "group" as const, label: "Group", description: "Create a group" }] : []), ...(canQuickCreateWiki ? [{ type: "wiki" as const, label: "Wiki page", description: "Create a Wiki page" }] : [])]} onQuickCreate={startGlobalQuickCreate} navigationActions={globalNavigationActions} fullSearchDestinations={fullSearchDestinations} onFullSearch={openFullSearch} /><span className="date-label">{today}</span><button className="icon-button topbar-bell" aria-label={translate("nav.notifications")} type="button" onClick={() => setNotice("You’re all caught up.")}><Bell size={19} /></button><ThemeControl preference={themePreference} onChange={setThemePreference} language={activeLanguage} /><div className="topbar-language-control"><button className="topbar-language-button" type="button" aria-label={translate("language.menu")} aria-haspopup="menu" aria-expanded={isLanguageMenuOpen} onClick={() => setIsLanguageMenuOpen((open) => !open)}><Languages size={16} /><span>{activeLanguage.toUpperCase()}</span><ChevronDown size={13} /></button>{isLanguageMenuOpen && <div className="topbar-language-menu" role="menu" aria-label={translate("language.menu")}><button type="button" role="menuitemradio" aria-checked={!authUser.languageIsCustom} disabled={isSavingLanguage} onClick={() => void selectHeaderLanguage(null)}>{translate("language.browserDefault")} · {browserDefaultLanguage().toUpperCase()}</button>{(["en", "de", "fr", "it"] as const).map((language) => <button key={language} type="button" role="menuitemradio" aria-checked={authUser.languageIsCustom && authUser.language === language} disabled={isSavingLanguage} onClick={() => void selectHeaderLanguage(language)}>{translate(`language.${({ en: "english", de: "german", fr: "french", it: "italian" } as const)[language]}`)}</button>)}{languageFeedback?.error && <small className="personal-preference-feedback personal-preference-feedback-error" role="alert">{languageFeedback.message}</small>}</div>}</div><div className="topbar-account"><div className="topbar-avatar" aria-hidden="true">{userInitials}</div><div className="topbar-account-copy"><strong title={authUser.displayName}>{authUser.displayName}</strong><small title={authUser.username}>{authUser.username}</small></div></div><button className="icon-button topbar-sign-out" type="button" aria-label={translate("nav.signOut")} title={translate("nav.signOut")} onClick={() => void signOut()}><LogOut size={16} /></button></div>
        </header>

        <div className={`page-wrap${moduleForPage(page)?.pageClassName ? ` ${moduleForPage(page)?.pageClassName}` : ""}${moduleForPage(page)?.id === "video-steffisburg" && ["Routing", "Names & locks"].includes(activeModuleState) ? " page-wrap-video-routing" : ""}`}>
          {department.id && department.role !== "unassigned" && <PrivacyConsentPrompt key={authUser.id + ":" + department.id} accountId={authUser.id} departmentId={department.id} language={activeLanguage} refreshCsrfToken={refreshCsrfToken} />}
          {page === "Settings" ? <ModuleTranslationHost translations={mergeModuleTranslationOverrides("core-admin", translationsForModule("core-admin"))} language={activeLanguage}><div className="settings-page"><div className="settings-page-header"><div><span className="eyebrow">PREFERENCES &amp; ACCESS</span><h1 id="server-settings-title">{translate("settings.title")}</h1><p>{translate("settings.subtitle")}</p></div></div><div className="server-admin-tabs" role="tablist" aria-label="Settings sections"><button type="button" role="tab" id="server-tab-overview" aria-selected={serverSettingsTab === "overview"} aria-controls="server-panel-overview" className={serverSettingsTab === "overview" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={() => setServerSettingsTab("overview")}>{translate("settings.tab.overview")}</button><button type="button" role="tab" id="server-tab-personal" aria-selected={serverSettingsTab === "personal"} aria-controls="server-panel-personal" className={serverSettingsTab === "personal" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={() => setServerSettingsTab("personal")}>{translate("settings.tab.personal")}</button>{department.enabledModules?.includes("calendar-sync") && <button type="button" role="tab" id="server-tab-calendar-sync" aria-selected={serverSettingsTab === "calendar-sync"} aria-controls="server-panel-calendar-sync" className={serverSettingsTab === "calendar-sync" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={() => setServerSettingsTab("calendar-sync")}>Calendar sync</button>}{department.role === "site_admin" && <button type="button" role="tab" id="server-tab-location" aria-selected={serverSettingsTab === "location"} aria-controls="server-panel-location" className={serverSettingsTab === "location" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={() => setServerSettingsTab("location")}>{translate("settings.tab.access")}</button>}<button type="button" role="tab" id="server-tab-switch" aria-selected={serverSettingsTab === "switch"} aria-controls="server-panel-switch" className={serverSettingsTab === "switch" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={() => setServerSettingsTab("switch")}>{translate("settings.tab.switch")}</button>{hasServerPermission("server_manage") && <button type="button" role="tab" id="server-tab-server" aria-selected={serverSettingsTab === "server"} aria-controls="server-panel-server" className={serverSettingsTab === "server" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={() => setServerSettingsTab("server")}>Server</button>}{hasServerPermission("server_manage") && <button type="button" role="tab" id="server-tab-sites" aria-selected={serverSettingsTab === "sites"} aria-controls="server-panel-sites" className={serverSettingsTab === "sites" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={() => { setDepartmentDraft(department); setIsAddingLocation(false); setServerSettingsTab("sites"); }}>{translate("settings.tab.sites")}</button>}{hasServerPermission("server_manage") && <button type="button" role="tab" id="server-tab-users" aria-selected={serverSettingsTab === "users"} aria-controls="server-panel-users" className={serverSettingsTab === "users" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={() => { setServerSettingsTab("users"); void openUserAccess(); }}>{translate("settings.tab.users")}</button>}{(hasServerPermission("server_manage") || department.role === "site_admin") && <button type="button" role="tab" id="server-tab-modules" aria-selected={serverSettingsTab === "modules"} aria-controls="server-panel-modules" className={serverSettingsTab === "modules" ? "server-admin-tab server-admin-tab-active" : "server-admin-tab"} onClick={openModuleManagement}>{translate("settings.tab.modules")}</button>}</div>{serverSettingsTab === "overview" && <div role="tabpanel" id="server-panel-overview" aria-labelledby="server-tab-overview">{authUser.role === "server_admin" && <section className="my-settings-section" aria-labelledby="http-access-mode-title"><div><h3 id="http-access-mode-title">HTTP access behavior</h3><p>Choose how the web app responds when opened over an unencrypted HTTP connection. Redirect requires a configured public HTTPS address.</p>{httpAccessFeedback && <small className="system-notification-feedback" role="status">{httpAccessFeedback}</small>}</div><div className="personal-format-controls"><label className="personal-format-select"><span className="sr-only">HTTP access behavior</span><select value={httpAccessModeDraft} onChange={(event) => { setHttpAccessModeDraft(event.target.value as HttpAccessMode); setHttpAccessFeedback(""); }}><option value="none">Do nothing; HTTPS remains available</option><option value="warning">Show a warning banner at the top</option><option value="redirect" disabled={!httpsOrigin}>Redirect to HTTPS{httpsOrigin ? "" : " (configure HTTPS first)"}</option></select></label><button className="button button-secondary" type="button" onClick={() => void saveHttpAccessMode()} disabled={isHttpAccessSaving || httpAccessModeDraft === httpAccessMode}>{isHttpAccessSaving ? "Saving…" : "Save"}</button></div></section>}<div className="server-admin-panel-heading"><h3>Service status</h3><p>Current connection and database health for this Smart-Church server.</p></div><div className="service-status-grid"><article className="service-status-card"><span className="service-status-indicator service-status-ok" /><div><strong>Web app</strong><small>Running in this browser</small></div><b>Online</b></article><article className="service-status-card"><span className={`service-status-indicator ${serviceStatus?.api === "ok" ? "service-status-ok" : serviceStatus ? "service-status-down" : "service-status-pending"}`} /><div><strong>API</strong><small>Application server</small></div><b>{serviceStatus ? serviceStatus.api === "ok" ? "Online" : "Unavailable" : "Checking…"}</b></article><article className="service-status-card"><span className={`service-status-indicator ${serviceStatus?.database === "ok" ? "service-status-ok" : serviceStatus ? "service-status-down" : "service-status-pending"}`} /><div><strong>Database</strong><small>Account and site data</small></div><b>{serviceStatus ? serviceStatus.database === "ok" ? "Online" : "Unavailable" : "Checking…"}</b></article><article className="service-status-card"><span className="service-status-indicator service-status-pending" /><div><strong>Release / build</strong><small>Release {smartChurchBuildInfo.release}</small>{smartChurchBuildInfo.imageTime && <small>{translate("build.imageBuilt")}: {formatUserDate(new Date(smartChurchBuildInfo.imageTime), true, authUser.dateTimeFormat)}</small>}</div><b>Build {smartChurchBuildInfo.buildNumber}</b></article></div>{(hasServerPermission("server_view") || hasServerPermission("server_troubleshoot")) && <RuntimeDiagnosticsPanel departmentId={department.id} csrfToken={csrfToken} canRestartWorkers={hasServerPermission("server_troubleshoot")} />}</div>}{serverSettingsTab === "personal" && <div role="tabpanel" id="server-panel-personal" aria-labelledby="server-tab-personal">{hasServerPermission("server_api") && <ApiKeySettings key={`personal-api-key:${authUser.id}:${Boolean(authUser.mfaEnabled)}:${Boolean(authUser.mfaRequired)}`} mode="self" refreshCsrfToken={refreshCsrfToken} />}<MfaSettings key={authUser.id} language={activeLanguage} personalApiAccess={hasServerPermission("server_api")} refreshCsrfToken={refreshCsrfToken} onSessionChanged={(token, status) => { setCsrfToken(token); setAuthUser(current => current ? { ...current, mfaEnabled: status.enabled, mfaRequired: status.required, mfaDirectRequired: status.directRequired, mfaGroupRequired: status.groupRequired, mfaPersonRequired: status.personRequired } : current); }} /><OwnedServiceUsers /><section className="my-settings-section" aria-labelledby="appearance-title"><div><h3 id="appearance-title">{translate("settings.personal.appearance")}</h3><p>{translate("settings.personal.appearanceHelp")}</p></div><div className="theme-options" role="group" aria-label="Color theme"><button className={`theme-option ${theme === "light" ? "theme-option-active" : ""}`} type="button" aria-pressed={theme === "light"} onClick={() => setThemePreference("light")}><Sun size={17} />{translate("settings.personal.light")}</button><button className={`theme-option ${theme === "dark" ? "theme-option-active" : ""}`} type="button" aria-pressed={theme === "dark"} onClick={() => setThemePreference("dark")}><Moon size={17} />{translate("settings.personal.dark")}</button></div></section><section className="my-settings-section" aria-labelledby="date-time-format-title"><div><h3 id="date-time-format-title">{translate("settings.personal.dateTime")}</h3><p>{translate("settings.personal.dateTimeHelp")}</p>{dateTimeFormatFeedback && <small className={`personal-preference-feedback${dateTimeFormatFeedback.error ? " personal-preference-feedback-error" : ""}`} role={dateTimeFormatFeedback.error ? "alert" : "status"}>{dateTimeFormatFeedback.message}</small>}</div><div className="personal-format-controls"><label className="personal-format-select"><span className="sr-only">{translate("settings.personal.dateTime")}</span><select value={dateTimeFormatDraft} onChange={(event) => { setDateTimeFormatDraft(event.target.value as AuthenticatedUser["dateTimeFormat"]); setDateTimeFormatFeedback(null); }}><option value="DD.MM.YYYY HH:MM">DD.MM.YYYY HH:MM</option><option value="DD/MM/YYYY HH:MM">DD/MM/YYYY HH:MM</option><option value="MM/DD/YYYY h:mm AM/PM">MM/DD/YYYY h:mm AM/PM</option><option value="YYYY-MM-DD HH:MM">YYYY-MM-DD HH:MM</option></select></label><small className="date-time-format-preview">{translate("settings.personal.preview")}: {formatUserDate(new Date(), true, dateTimeFormatDraft)}</small><button className="button button-secondary" type="button" disabled={isSavingDateTimeFormat || dateTimeFormatDraft === authUser.dateTimeFormat} onClick={() => void saveDateTimeFormat(dateTimeFormatDraft)}>{isSavingDateTimeFormat ? translate("settings.personal.saving") : translate("settings.personal.saveFormat")}</button></div></section><section className="my-settings-section" aria-labelledby="language-preference-title"><div><h3 id="language-preference-title">{translate("settings.personal.language")}</h3><p>{translate("settings.personal.languageHelp")}</p>{languageFeedback && <small className={`personal-preference-feedback${languageFeedback.error ? " personal-preference-feedback-error" : ""}`} role={languageFeedback.error ? "alert" : "status"}>{languageFeedback.message}</small>}</div><div className="personal-format-controls"><label className="personal-format-select"><span className="sr-only">{translate("settings.personal.language")}</span><select value={languageDraft} onChange={(event) => { setLanguageDraft(event.target.value as AuthenticatedUser["language"] | "auto"); setLanguageFeedback(null); }}><option value="auto">{translate("language.browserDefault")} ({browserDefaultLanguage().toUpperCase()})</option><option value="en">{translate("language.english")}</option><option value="de">{translate("language.german")}</option><option value="fr">{translate("language.french")}</option><option value="it">{translate("language.italian")}</option></select></label><button className="button button-secondary" type="button" disabled={isSavingLanguage || (languageDraft === "auto" ? !authUser.languageIsCustom : authUser.languageIsCustom && languageDraft === authUser.language)} onClick={() => void saveLanguage(languageDraft === "auto" ? null : languageDraft)}>{isSavingLanguage ? translate("settings.personal.saving") : translate("settings.personal.saveLanguage")}</button></div></section><section className="my-settings-section" aria-labelledby="start-page-title"><div><h3 id="start-page-title">{translate("settings.personal.startPage")}</h3><p>{translate("settings.personal.startPageHelp")}</p>{startPageFeedback && <small className="system-notification-feedback" role="status">{startPageFeedback}</small>}</div><div className="personal-format-controls"><label className="personal-format-select"><span className="sr-only">{translate("settings.personal.startPage")}</span><select value={startPageDraft} onChange={(event) => { setStartPageDraft(event.currentTarget.value); setStartPageFeedback(""); }}><option value="">{translate("settings.personal.startPageDefault")}</option>{startPageDraft && !startPageOptions.some((option) => option.id === startPageDraft) && <option value={startPageDraft}>{translate("settings.personal.startPageUnavailable")}</option>}{startPageOptions.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label><button className="button button-secondary" type="button" disabled={isSavingStartPage || startPageDraft === (menuPreferences.startPageId ?? "")} onClick={() => void saveStartPage()}>{isSavingStartPage ? translate("settings.personal.saving") : translate("settings.personal.saveStartPage")}</button></div></section><section className="my-settings-section system-notification-settings" aria-labelledby="system-notifications-title"><div><h3 id="system-notifications-title">{translate("settings.personal.notifications")}</h3><p>{translate("settings.personal.notificationsHelp")}</p>{systemNotificationFeedback && <small className="system-notification-feedback" role="status">{systemNotificationFeedback}</small>}</div><label className="system-notification-toggle"><input type="checkbox" checked={systemNotificationsEnabled} onChange={(event) => void updateSystemNotifications(event.target.checked)} /><span>{systemNotificationsEnabled ? translate("settings.personal.on") : translate("settings.personal.off")}</span></label></section><UserSessions onSignedOut={signOut} /><p className="modal-demo-footnote">{translate("settings.personal.localNote")}</p></div>}{serverSettingsTab === "calendar-sync" && calendarSyncSettings && <div role="tabpanel" id="server-panel-calendar-sync" aria-labelledby="server-tab-calendar-sync"><ModuleSettingsHost module={calendarSyncSettings} context={{ language: activeLanguage, departmentId: department.id, csrfToken, departments }} /></div>}{serverSettingsTab === "location" && department.role === "site_admin" && <div role="tabpanel" id="server-panel-location" aria-labelledby="server-tab-location"><LocationAccess department={department} csrfToken={csrfToken} onClose={() => setPage("People")} embedded /></div>}{serverSettingsTab === "switch" && <div role="tabpanel" id="server-panel-switch" aria-labelledby="server-tab-switch"><div className="server-site-list" role="group" aria-label="Sites on this server">{departments.map((site) => <button className={`server-site-choice ${site.id === department.id ? "server-site-choice-active" : ""}`} type="button" disabled={site.role === "unassigned"} aria-current={site.id === department.id ? "true" : undefined} key={site.id} onClick={() => { switchDepartment(site.id); setPage("People"); }}><span className="server-settings-icon"><Server size={18} /></span><span className="server-site-details"><strong>{site.location}</strong><small>{site.timeZone}{site.role === "unassigned" ? " · Assign yourself in Users tab first" : ""}</small></span><span className="server-site-state">{site.id === department.id ? "Current site" : site.role === "unassigned" ? "No access" : "Switch"}</span></button>)}{departments.length === 0 && <p className="server-settings-empty">No sites are configured on this server yet.</p>}</div><p className="modal-demo-footnote">Signed in as {authUser.displayName}</p></div>}{serverSettingsTab === "sites" && hasServerPermission("server_manage") && <div role="tabpanel" id="server-panel-sites" aria-labelledby="server-tab-sites"><div className="server-admin-panel-heading"><h3>Manage locations</h3><p>Update the active location or add another location hosted by this server.</p></div>{isAddingLocation ? <form onSubmit={addLocation}><label>Location<input name="location" autoFocus required maxLength={120} placeholder="Enter the location name" /></label><label>Time zone<input name="timeZone" required maxLength={80} defaultValue="Europe/Zurich" placeholder="Europe/Zurich" /></label><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setIsAddingLocation(false)}>Back</button><button className="button button-primary" type="submit" disabled={isDepartmentSaving}>{isDepartmentSaving ? "Adding…" : "Add location"}</button></div></form>
          : <><form onSubmit={saveDepartmentSettings}><label>Location<input autoFocus required maxLength={120} value={departmentDraft.location} onChange={(event) => setDepartmentDraft((current) => ({ ...current, location: event.target.value }))} placeholder="Enter your location" /></label><label>Time zone<input required maxLength={80} value={departmentDraft.timeZone} onChange={(event) => setDepartmentDraft((current) => ({ ...current, timeZone: event.target.value }))} placeholder="Europe/Zurich" /></label><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setPage("People")}>Cancel</button><button className="button button-primary" type="submit" disabled={isDepartmentSaving}>{isDepartmentSaving ? "Saving…" : "Save location"}</button></div></form><button className="button button-secondary location-add-button" type="button" onClick={() => setIsAddingLocation(true)}><Plus size={16} /> Add another location</button></>}
</div>}{serverSettingsTab === "users" && hasServerPermission("server_manage") && <ModuleTranslationHost translations={mergeModuleTranslationOverrides("core-admin", translationsForModule("core-admin"))} language={activeLanguage}><div role="tabpanel" id="server-panel-users" aria-labelledby="server-tab-users"><div className="user-access-layout"><aside className="user-access-list"><div className="user-access-list-header"><label className="user-access-search"><span className="sr-only">Search accounts</span><Search size={15} /><input type="search" value={userListSearch} onChange={(event) => setUserListSearch(event.target.value)} placeholder="Search accounts" /></label><button className="button button-secondary user-add-button" type="button" onClick={startNewSiteUser}><Plus size={16} /> Add user</button></div><label className="mfa-user-filter">{mfaText(activeLanguage, "adminFilter")}<select value={mfaUserFilter} onChange={event => setMfaUserFilter(event.target.value as MfaUserFilter)}><option value="all">{mfaText(activeLanguage, "adminAll")}</option><option value="enabled">{mfaText(activeLanguage, "enabled")}</option><option value="required">{mfaText(activeLanguage, "adminRequired")}</option><option value="pending">{mfaText(activeLanguage, "adminPending")}</option></select></label>{isUsersLoading ? <p className="user-access-empty">Loading accounts…</p> : visibleSiteUsers.length === 0 ? <p className="user-access-empty">{userListSearch.trim() || mfaUserFilter !== "all" ? "No accounts match your search." : "No local users yet."}</p> : visibleSiteUsers.map((user) => <button className={`user-access-item ${editingUserId === user.id ? "user-access-item-active" : ""}`} type="button" key={user.id} onClick={() => editSiteUser(user)}><strong data-no-translate>{user.displayName}</strong><small>{user.isServiceUser ? "Service account" : <><span data-no-translate>@{user.username}</span> · {user.email ? <span data-no-translate>{user.email}</span> : <span>No email address</span>}</>}</small><small className="user-access-item-last-active">Last active · {user.lastActiveAt ? formatUserDate(user.lastActiveAt, true, authUser.dateTimeFormat) : "Never"}</small>{!user.isServiceUser && <small>{mfaText(activeLanguage, "title")} · {mfaUserStatus(user, activeLanguage)}</small>}<span className="user-access-item-meta"><span>{user.isServiceUser ? "Service account" : user.accountRole === "server_admin" ? "Server administrator" : "Person"} · {user.memberships.length} {user.memberships.length === 1 ? "site" : "sites"}</span><span className={`user-account-state ${user.isEnabled ? "user-account-state-enabled" : "user-account-state-disabled"}`}>{user.isEnabled ? "Enabled" : "Disabled"}</span></span></button>)}</aside><form className="user-access-form" onSubmit={saveSiteUser}><div className="user-access-form-heading"><h3>{editingUser ? `Edit ${editingUser.isServiceUser ? "service account" : "person account"}` : `Create ${isServiceUserDraft ? "service account" : "person account"}`}</h3><p>{isServiceUserDraft ? "Set the service account name, owner, required API access, and site rights." : "Manage the person’s identity, account status, installation permissions, and site memberships."}</p></div><section className="user-access-section"><div className="user-access-section-heading"><h4>Account identity</h4><p>{isServiceUserDraft ? "Service accounts use API keys and do not need personal contact details." : "Personal and sign-in details for this account."}</p></div>{authUser.role === "server_admin" && newAccountRole === "user" && <><div className="account-type-toggle" role="group" aria-label="Account type"><button className={!isServiceUserDraft ? "account-type-option account-type-option-active" : "account-type-option"} type="button" aria-pressed={!isServiceUserDraft} onClick={() => { setIsServiceUserDraft(false); if (Object.keys(userMemberships).length === 0 && department.id) setUserMemberships({ [department.id]: { role: "member", permissions: [], videoPermissions: [], presenterPermissions: [], modulePermissions: {} } }); }}>Person</button><button className={isServiceUserDraft ? "account-type-option account-type-option-active" : "account-type-option"} type="button" aria-pressed={isServiceUserDraft} onClick={() => { setIsServiceUserDraft(true); if (!editingUserId) setUserMemberships({}); if (!serviceUserOwnerIdDraft) setServiceUserOwnerIdDraft(authUser.id); }}>Service account</button></div>{isServiceUserDraft && <p className="user-access-hint">API-only account. It cannot sign in to the web app.</p>}{isServiceUserDraft && <label>Owner<select value={serviceUserOwnerIdDraft} onChange={(event) => setServiceUserOwnerIdDraft(event.target.value)} required><option value="">Choose an owner</option>{siteUsers.filter((user) => !user.isServiceUser).map((user) => <option key={user.id} value={user.id}>{user.displayName} (@{user.username})</option>)}</select><small>The owner can manage this service user API key, but cannot change its rights.</small></label>}</>}{editingUser?.isServiceUser && <ApiKeySettings key={editingUser.id} mode="service" userId={editingUser.id} userName={editingUser.displayName} departmentId={department.id} enabled={Boolean(editingUser.apiKeyEnabled)} onEnabledChange={(enabled) => setSiteUsers((users) => users.map((user) => user.id === editingUser.id ? { ...user, apiKeyEnabled: enabled } : user))} />}{authUser.role === "server_admin" && editingUser && !editingUser.isServiceUser && editingUser.accountRole === "user" && <AccountSetupInvitation key={editingUser.id} userId={editingUser.id} refreshCsrfToken={refreshCsrfToken} />}{editingUser && !editingUser.isServiceUser && <MfaAdminSettings key={`mfa:${editingUser.id}`} user={editingUser} language={activeLanguage} actorMfaEnabled={Boolean(authUser.mfaEnabled)} canManageRequirement={hasServerPermission("server_manage") && (editingUser.accountRole !== "server_admin" || authUser.role === "server_admin")} canReset={authUser.role === "server_admin" && editingUser.id !== authUser.id} refreshCsrfToken={refreshCsrfToken} onChanged={(status, action) => { setSiteUsers(users => users.map(user => user.id === editingUser.id ? { ...user, mfaEnabled: status.enabled, mfaRequired: status.required, mfaDirectRequired: status.directRequired, mfaGroupRequired: status.groupRequired, mfaPersonRequired: status.personRequired, mfaRevision: status.revision, apiKeyEnabled: action === "reset" || status.directRequired ? false : user.apiKeyEnabled } : user)); if (action === "requirement" && editingUser.id === authUser.id) void signOut(); }} />}{editingUser && !editingUser.isServiceUser && editingUser.id !== authUser.id && <section className="password-reset-panel" aria-label="Reset user password"><div className="password-reset-heading"><KeyRound size={15} /><strong>Reset password</strong></div>{!isResettingPassword ? <><p>Set a new password for this user. Their current sessions will be signed out.</p><button className="button button-secondary" type="button" onClick={() => { setResetPassword(generateInitialPassword()); setResetPasswordSaved(false); setIsResettingPassword(true); setUserAccessFeedback(null); }}>Reset password</button></> : <><label>Temporary password<div className="generated-password-row"><input value={resetPassword} readOnly={resetPasswordSaved} onChange={(event) => setResetPassword(event.target.value)} autoComplete="off" minLength={canChangePasswordDraft ? 12 : 1} maxLength={128} aria-label="Temporary password" />{!resetPasswordSaved && <button className="button button-secondary" type="button" onClick={() => setResetPassword(generateInitialPassword())}>Generate</button>}<button className="button button-secondary generated-copy-button" type="button" onClick={() => void copyResetPassword()}><Copy size={15} />Copy</button></div></label>{!resetPasswordSaved && <label className="global-admin-option"><input type="checkbox" checked={canChangePasswordDraft} disabled /><span><strong>Require password change at next sign-in</strong><small>{canChangePasswordDraft ? "The user must choose a new password before using the app." : "The user will sign in with the password set here."}</small></span></label>}<div className="password-reset-actions">{!resetPasswordSaved && <button className="button button-primary" type="button" onClick={() => void resetSiteUserPassword()} disabled={isPasswordResetting || resetPassword.length < (canChangePasswordDraft ? 12 : 1)}><KeyRound size={15} />{isPasswordResetting ? "Resetting…" : "Confirm reset"}</button>}<button className="button button-secondary" type="button" onClick={() => { setIsResettingPassword(false); setResetPassword(""); setResetPasswordSaved(false); }}> {resetPasswordSaved ? "Close" : "Cancel"}</button></div></>}</section>}{isServiceUserDraft ? <label>Name<input key={`name-${editingUserId ?? "new"}`} name="displayName" defaultValue={editingUser?.displayName ?? ""} required maxLength={100} /></label> : <div className="form-row"><label>First name<input key={`first-name-${editingUserId ?? "new"}`} name="firstName" defaultValue={editingUser?.firstName ?? editingUser?.displayName.trim().split(/\s+/)[0] ?? ""} required maxLength={80} autoComplete="given-name" /></label><label>Last name<input key={`last-name-${editingUserId ?? "new"}`} name="lastName" defaultValue={editingUser?.lastName ?? editingUser?.displayName.trim().split(/\s+/).slice(1).join(" ") ?? ""} required maxLength={80} autoComplete="family-name" /></label></div>}{!isServiceUserDraft && <><label>Username<input key={`username-${editingUserId ?? "new"}`} name="username" defaultValue={editingUser?.username ?? ""} required minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,31}" autoComplete="username" /></label><label>Email address <span className="optional-label">Optional</span><input key={`email-${editingUserId ?? "new"}`} name="email" type="email" defaultValue={editingUser?.email ?? ""} maxLength={254} autoComplete="email" /></label></>}<label className="global-admin-option"><input type="checkbox" checked={isAccountEnabledDraft} onChange={(event) => setIsAccountEnabledDraft(event.target.checked)} /><span><strong>Account enabled</strong><small>Disabled users cannot sign in or use API keys.</small></span></label>{!isServiceUserDraft && <label className="global-admin-option"><input type="checkbox" checked={canChangePasswordDraft} onChange={(event) => setCanChangePasswordDraft(event.target.checked)} /><span><strong>Allow password changes</strong><small>The user can change their password themselves.</small></span></label>}<label>Administrator note <span className="optional-label">Only visible to administrators</span><textarea key={`admin-note-${editingUserId ?? "new"}`} name="adminNote" defaultValue={editingUser?.adminNote ?? ""} maxLength={2000} rows={3} /></label>{!isServiceUserDraft && <><label>Birthday <span className="optional-label">Optional · DD:MM:YYYY</span><input key={`birthday-${editingUserId ?? "new"}`} name="birthday" defaultValue={editingUser?.birthday ?? ""} placeholder="DD:MM:YYYY" inputMode="numeric" pattern="\d{2}:\d{2}:\d{4}" maxLength={10} /></label><div className="form-row user-address-row"><label>Street / road <span className="optional-label">Optional</span><input key={`street-${editingUserId ?? "new"}`} name="street" defaultValue={editingUser?.street ?? ""} maxLength={160} autoComplete="street-address" /></label><label>Number<input key={`street-number-${editingUserId ?? "new"}`} name="streetNumber" defaultValue={editingUser?.streetNumber ?? ""} maxLength={24} /></label></div><div className="form-row user-address-row"><label>PLZ / postal code<input key={`postal-code-${editingUserId ?? "new"}`} name="postalCode" defaultValue={editingUser?.postalCode ?? ""} maxLength={20} autoComplete="postal-code" /></label><label>City<input key={`city-${editingUserId ?? "new"}`} name="city" defaultValue={editingUser?.city ?? ""} maxLength={100} autoComplete="address-level2" /></label></div><section className="user-phone-section" aria-labelledby="user-phone-heading"><div className="user-profile-section-heading"><strong id="user-phone-heading">Phone numbers</strong><span className="optional-label">Optional</span></div>{userPhoneNumbers.map((phone, index) => <div className="user-phone-row" key={index}><select aria-label={`Phone number ${index + 1} label`} value={phone.label} onChange={(event) => setUserPhoneNumbers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value as UserPhoneLabel } : item))}><option value="home">Home</option><option value="mobile">Mobile</option><option value="work">Work</option><option value="work_mobile">Work mobile</option></select><input type="tel" aria-label={`Phone number ${index + 1}`} value={phone.number} maxLength={32} placeholder="+41 …" onChange={(event) => setUserPhoneNumbers((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, number: event.target.value } : item))} /><button className="icon-button user-phone-remove" type="button" aria-label={`Remove phone number ${index + 1}`} onClick={() => setUserPhoneNumbers((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={15} /></button></div>)}<button className="button button-secondary user-profile-add-button" type="button" onClick={() => setUserPhoneNumbers((current) => [...current, { label: "mobile", number: "" }])}><Plus size={15} /> Add phone number</button></section><section className="user-phone-section" aria-labelledby="user-relationships-heading"><div className="user-profile-section-heading"><strong id="user-relationships-heading">Relationships</strong><span className="optional-label">Optional</span></div>{userRelationships.map((relationship, index) => <div className="user-relationship-row" key={index}><select aria-label={`Related user ${index + 1}`} value={relationship.relatedUserId} onChange={(event) => setUserRelationships((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, relatedUserId: event.target.value } : item))}><option value="">Choose a user</option>{siteUsers.filter((user) => user.id !== editingUserId && !user.isServiceUser).map((user) => <option data-no-translate key={user.id} value={user.id} disabled={userRelationships.some((item, itemIndex) => itemIndex !== index && item.relatedUserId === user.id)}>{user.displayName} (@{user.username})</option>)}</select><select aria-label={`Relationship type ${index + 1}`} value={relationship.relationship} onChange={(event) => setUserRelationships((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, relationship: event.target.value as UserRelationshipKind } : item))}><option value="spouse">Spouse</option><option value="parent">Parent of</option><option value="child">Child of</option><option value="sibling">Sibling</option><option value="guardian">Guardian of</option><option value="ward">Ward of</option><option value="other">Other</option></select><button className="icon-button user-phone-remove" type="button" aria-label={`Remove relationship ${index + 1}`} onClick={() => setUserRelationships((current) => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={15} /></button></div>)}<button className="button button-secondary user-profile-add-button" type="button" onClick={() => setUserRelationships((current) => [...current, { relatedUserId: "", relationship: "spouse" }])} disabled={siteUsers.filter((user) => user.id !== editingUserId && !user.isServiceUser).length === 0}><Plus size={15} /> Add relationship</button><small className="user-access-hint">Relationships are reciprocal. For example, marking someone as a parent shows them as your child.</small></section></>}{!isServiceUserDraft && (!editingUserId || (isPasswordSaved && generatedPassword)) && <label>{isPasswordSaved ? "Initial password (copy it now)" : "Suggested password"}<div className="generated-password-row"><input value={generatedPassword} readOnly={isPasswordSaved} onChange={(event) => setGeneratedPassword(event.target.value)} autoComplete="off" aria-label="Initial password" minLength={canChangePasswordDraft ? 12 : 1} maxLength={128} />{!isPasswordSaved && <button className="button button-secondary" type="button" onClick={() => setGeneratedPassword(generateInitialPassword())}>Generate</button>}<button className="button button-secondary generated-copy-button" type="button" onClick={() => void copyGeneratedPassword()} aria-label="Copy generated password"><Copy size={15} />Copy</button></div><small className="user-access-hint">{isPasswordSaved ? "It is stored as a hash and cannot be shown again after you close this screen." : canChangePasswordDraft ? "Suggested securely. Edit it or generate another. Use at least 12 characters, then give it to the user directly." : "Suggested securely. Edit it or generate another, then give it to the user directly."}</small></label>}</section>{authUser.role === "server_admin" && newAccountRole === "user" && <section className="user-access-section user-access-installation"><div className="user-access-section-heading"><h4>Installation permissions</h4><p>Server-wide capabilities are separate from access at each site.</p></div><ServerPermissionsFieldset permissions={serverPermissionsDraft} onChange={setServerPermissionsDraft} apiRequired={isServiceUserDraft} /></section>}<section className="user-access-section user-access-sites"><div className="user-access-section-heading"><h4>Site access</h4><p>{isServiceUserDraft ? "Site access is optional for service accounts. Assign sites only when the API key needs access to site data." : "Choose where this account can act and set its local rights."}</p></div><fieldset className="user-membership-fieldset"><legend>Site memberships</legend>{departments.map((site) => <div className="user-membership-row user-membership-row-expanded" key={site.id}><label className="user-membership-check"><input type="checkbox" checked={Boolean(userMemberships[site.id])} onChange={(event) => setUserMemberships((current) => { const next = { ...current }; if (event.target.checked) next[site.id] = { role: "member", permissions: [], videoPermissions: [], presenterPermissions: [] }; else delete next[site.id]; return next; })} /><span><strong>{site.location}</strong><small>{site.timeZone}</small></span></label>{userMemberships[site.id] && <><select aria-label={`${site.location} role`} value={userMemberships[site.id].role} onChange={(event) => setUserMemberships((current) => ({ ...current, [site.id]: { ...current[site.id], role: event.target.value as "site_admin" | "member" } }))}><option value="member">Member</option><option value="site_admin">Site administrator</option></select><label className="user-membership-person-link"><span>Linked person</span><select aria-label={`Person linked to ${site.location}`} value={userMemberships[site.id].contactId ?? ""} onChange={(event) => setUserMemberships((current) => ({ ...current, [site.id]: { ...current[site.id], contactId: event.target.value || undefined } }))}><option value="">No linked person</option>{peopleOptions.filter((person) => person.departmentId === site.id).map((person) => <option data-no-translate key={person.id} value={person.id}>{person.firstName} {person.lastName}{person.importedFrom === "churchtools" ? " · ChurchTools" : ""}{person.email ? ` · ${person.email}` : ""}</option>)}</select></label><fieldset className="module-rights-fieldset"><legend>Location rights</legend>{userMemberships[site.id].role === "site_admin" ? <small>Site administrators inherit all location rights.</small> : locationPermissionOptions.map(({ value, label, description }) => <label className="module-right-option" key={value}><input type="checkbox" checked={userMemberships[site.id].permissions.includes(value)} onChange={(event) => setUserMemberships((current) => { const member = current[site.id]; const permissions = event.target.checked ? [...new Set([...member.permissions, value])] : member.permissions.filter((item) => item !== value); return { ...current, [site.id]: { ...member, permissions } }; })} /><span><strong>{label}</strong><small>{description}</small></span></label>)}</fieldset>{site.enabledModules?.includes("video-steffisburg") && <fieldset className="module-rights-fieldset"><legend>Video rights</legend>{userMemberships[site.id].role === "site_admin" ? <small>Site administrators inherit all Video rights.</small> : videoPermissionOptions.map(({ value, label, description }) => <label className="module-right-option" key={value}><input type="checkbox" checked={userMemberships[site.id].videoPermissions.includes(value)} onChange={(event) => setUserMemberships((current) => { const member = current[site.id]; const permissions = event.target.checked ? [...new Set([...member.videoPermissions, value])] : member.videoPermissions.filter((item) => item !== value); return { ...current, [site.id]: { ...member, videoPermissions: permissions } }; })} /><span><strong>{label}</strong><small>{description}</small></span></label>)}</fieldset>}{site.enabledModules?.includes("presenter") && <PresenterRightsFieldset permissions={userMemberships[site.id].presenterPermissions} isSiteAdmin={userMemberships[site.id].role === "site_admin"} onChange={(presenterPermissions) => setUserMemberships((current) => ({ ...current, [site.id]: { ...current[site.id], presenterPermissions } }))} />}</>}</div>)}</fieldset></section>{authUser.role === "server_admin" && <label className="global-admin-option"><input type="checkbox" checked={newAccountRole === "server_admin"} onChange={(event) => { const role = event.target.checked ? "server_admin" : "user"; setNewAccountRole(role); if (role === "server_admin") setIsServiceUserDraft(false); }} /><span><strong>{newAccountRole === "server_admin" ? "Server Administrator access" : "Grant Server Administrator access"}</strong><small>Only server administrators can change this server-wide role. Site data still needs separate memberships.</small></span></label>}{userAccessFeedback && <p className={`user-access-feedback ${userAccessFeedback.isError ? "user-access-feedback-error" : ""}`} role={userAccessFeedback.isError ? "alert" : "status"} aria-live="polite">{userAccessFeedback.message}</p>}<div className="form-actions">{editingUser && <button className="button button-danger" type="button" onClick={() => void deleteSiteUser()} disabled={isUserSaving || isUserDeleting || editingUser.id === authUser.id} title={editingUser.id === authUser.id ? "You cannot delete your own account." : undefined}><Trash2 size={15} />{isUserDeleting ? "Deleting…" : "Delete user"}</button>}<button className="button button-secondary" type="button" onClick={() => setPage("People")}>Close</button><button className="button button-primary" type="submit" disabled={isUserSaving || isUsersLoading || (departments.length === 0 && newAccountRole !== "server_admin" && !isServiceUserDraft)}><Check size={16} />{isUserSaving ? "Saving…" : editingUserId ? "Save access" : "Create user"}</button></div><p className="modal-demo-footnote">Membership changes take effect on the next request.</p></form></div></div></ModuleTranslationHost>}{serverSettingsTab === "server" && hasServerPermission("server_manage") && <div role="tabpanel" id="server-panel-server" aria-labelledby="server-tab-server"><ServerLegalContactSettings refreshCsrfToken={refreshCsrfToken} /><PrivacyAdministrationSettings language={activeLanguage} refreshCsrfToken={refreshCsrfToken} onPolicyChanged={refreshAuthenticatedStatus} /><SupportAdministrationSettings language={activeLanguage} refreshCsrfToken={refreshCsrfToken} mfaEnabled={authUser.mfaEnabled} /><ServerEmailSettings refreshCsrfToken={refreshCsrfToken} departmentId={department.id} departmentName={department.location} /><SelfSignupAdmin refreshCsrfToken={refreshCsrfToken} modules={registeredModules} departmentId={department.id} departmentName={department.location} /></div>}{serverSettingsTab === "modules" && (hasServerPermission("server_manage") || department.role === "site_admin") && <div role="tabpanel" id="server-panel-modules" aria-labelledby="server-tab-modules"><div className="server-admin-panel-heading"><h3>Modules and settings</h3><p>{hasServerPermission("server_manage") ? "Module activation applies to every location on this installation. Module settings are saved separately for the selected location." : "A Server Administrator controls which modules are active across the installation. You can configure settings for this location."}</p></div>{hasServerPermission("server_manage") && <label className="module-site-picker">Settings for location<select value={moduleManagementSiteId} onChange={(event) => changeModuleManagementSite(event.target.value)}>{departments.map((site) => <option data-no-translate key={site.id} value={site.id}>{site.location}</option>)}</select></label>}{departments.length === 0 ? <p className="server-settings-empty">No sites are configured on this server yet.</p> : <>{moduleRegistrationProblems.length > 0 && <div className="demo-notice demo-notice-error" role="alert"><span className="demo-dot" />{moduleRegistrationProblems.map(problem => `${problem.id}: ${problem.message}`).join(" ")}</div>}<h4>Installation-wide activation</h4><p className="module-management-help">These switches apply to every location. The settings button opens configuration for the selected location.</p><div className="settings-module-list">{moduleManagementModules.map((module) => { const registration = module.registration; const required = module.required; const locked = required; const checked = locked || moduleDraftIds.includes(module.id); return <article className="settings-module-card" key={module.id}><label className="settings-module-option"><input type="checkbox" checked={checked} disabled={!hasServerPermission("server_manage") || locked || !installedModuleIds?.includes(module.id)} onChange={(event) => setModuleDraftIds((current) => event.target.checked ? [...new Set([...current, module.id])] : current.filter((id) => id !== module.id))} /><span><strong>{module.name}</strong><small>{module.id} · {required ? "Required module" : module.accessLabel ?? (module.enabledByDefault ? "Optional · enabled by default" : "Optional module")}</small></span></label>{registration?.settings && <button className="settings-module-settings-button" type="button" aria-label={translate("settings.openModuleSettings").replace("{name}", module.name)} title={translate("settings.openModuleSettings").replace("{name}", module.name)} onClick={() => setSelectedModuleSettingsId(module.id)}><Settings2 size={16} /></button>}</article>; })}</div>{hasServerPermission("server_manage") && <div className="form-actions"><button className="button button-primary" type="button" onClick={() => void saveModuleManagement()} disabled={isModuleSaving || installedModuleIds === null || !installedModuleIds.length || moduleDraftIds.some(id => !installedModuleIds.includes(id))}><Check size={16} />{isModuleSaving ? "Saving…" : "Save modules"}</button></div>}{moduleManagementFeedback && <p className="user-access-feedback" role="status">{moduleManagementFeedback}</p>}{selectedModuleSettings && <div className="module-settings-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedModuleSettingsId(""); }}><section className="module-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="selected-module-settings-title"><header className="module-settings-dialog-header"><div><ModuleIconHost module={selectedModuleSettings} /><span><h3 id="selected-module-settings-title">{moduleTranslation(selectedModuleSettings.translations, activeLanguage, "name", selectedModuleSettings.name)} settings</h3><small>{selectedModuleSettings.id} · {departments.find((site) => site.id === moduleManagementSiteId)?.location ?? "Select a site"}</small></span></div><button className="icon-button" type="button" aria-label="Close module settings" onClick={() => setSelectedModuleSettingsId("")}><X size={17} /></button></header><div className="module-settings-dialog-content"><ModuleSettingsHost module={selectedModuleSettings} context={{ language: activeLanguage, departmentId: moduleManagementSiteId, csrfToken, departments, onOpenEvent: moduleManagementSiteId === department.id && canManageSite ? (id, section) => { setSelectedModuleSettingsId(""); moduleContext.onNavigateEntity("event", id, section); } : undefined }} /></div></section></div>}</>}</div>}</div></ModuleTranslationHost> : moduleForPage(page) ? <ModuleHost key={page === calendarPage || page === modulePage("community-feed") ? department.id + ":" + authUser.id : undefined} module={moduleForPage(page)!} context={moduleContext} /> : page === "Overview" ? <Overview onOpenStaffProfile={canSearchPeople ? id => moduleContext.onNavigateEntity("person", id) : undefined} onOpenWiki={canSearchWiki ? id => moduleContext.onNavigateEntity("wiki", id) : undefined} departments={departmentsLoadedForUser.current === authUser.id ? departments : []} openBirthdayPeople={switchDepartment} key={`${department.id}:${authUser.id}`} departmentId={department.id} departmentLocation={department.location} timeZone={department.timeZone} contacts={contacts} csrfToken={csrfToken} canManageSite={canManageSite} onNavigate={setPage} onOpenBooking={(id) => moduleContext.onNavigateEntity("booking", id)} onOpenGroupCalendar={() => setPage(modulePage("church-calendar"))} onOpenEvent={(id) => moduleContext.onNavigateEntity("event", id)}
      onOpenWebsite={websiteDestination}
      canJoinGroups={!authUser.isServiceUser && department.role !== "unassigned"}
      onOpenAbsences={canManageEventAbsences && !authUser.isServiceUser && enabledDynamicModules.some(module=>module.id==="event-absences")
        ? ()=>setPage(modulePage("event-absences")) : undefined}
      onOpenFollowups={openPersonalFollowups} onOpenFollowupProfile={openPersonalFollowups ? (id) => moduleContext.onNavigateEntity("person",id) : undefined} /> : page === "Groups" ? <Groups key={`${department.id}:${authUser.id}`} departmentId={department.id} accountId={authUser.id} contacts={contacts} canManage={canManageGroups} canManageSite={canManageSite} csrfToken={csrfToken} navigationTarget={pendingGroupNavigation?.departmentId === department.id ? pendingGroupNavigation : null} groupNotesEnabled={groupNotesEnabled} onDismissGroupNoteLink={dismissGroupNoteLink} groupDirectoryNavigation={groupDirectoryNavigation} onDismissGroupDirectoryLink={dismissGroupDirectoryLink} directorySearch={directorySearch?.destination === "groups" ? directorySearch : undefined} createRequestId={pendingGroupCreateRequestId} onNavigationHandled={finishGroupNavigation} onOpenGroupPeople={openPeopleGroup} onOpenGroupPosts={openGroupPosts} onOpenGroupSource={id => moduleContext.onNavigateEntity("group", id)} canAssignCalendarSignup={canManageEvents || (department.modulePermissions?.["church-calendar"] ?? []).includes("manage")} onOpenCalendarAppointment={enabledDynamicModules.some((module) => module.id === "church-calendar" && moduleAvailable(module, department, canManageSite)) ? moduleContext.onOpenCalendarAppointment : undefined} /> : page === "Resources" ? <BookableResources departmentId={department.id} userId={authUser.id} canManage={canManageResources} navigationTarget={pendingResourceNavigation} onNavigationHandled={finishResourceNavigation} /> : page === "Services & events" ? <ServicesEvents onOpenStaffProfile={canSearchPeople ? id => moduleContext.onNavigateEntity("person", id) : undefined} key={department.id + ":" + authUser.id} accountId={authUser.id} csrfToken={csrfToken} departmentId={department.id} departmentLocation={department.location} departmentTimeZone={department.timeZone} contacts={contacts} canManage={canManageEvents} onOpenCcliReport={canManageEvents && enabledDynamicModules.some(item => item.id === "reports") ? () => {
          setModuleState({ moduleId: "reports", departmentId: department.id, value: "worship-ccli-usage" });
          setPage(modulePage("reports"));
        } : undefined} canConfigureDutyReminders={canManageSite} worshipFileAccess={department.enabledModules?.includes("file-storage") ? { canUpload: department.role === "site_admin" || Boolean(department.modulePermissions?.["file-storage"]?.includes("manage")) } : undefined} canViewChurchToolsAttachments={canManageSite && (department.enabledModules ?? []).includes("churchtools-sync")} canLookupSongSelect={(department.enabledModules ?? []).includes("churchtools-sync")} canViewChurchToolsArrangementFiles={(department.enabledModules ?? []).includes("churchtools-sync")} onOpenEventChat={openEventChat} canInviteEventChat={canManageSite && authUser.role === "server_admin"} onOpenAbsenceConflicts={canManageEventAbsences && enabledDynamicModules.some(module => module.id === "event-absences") ? origin => {
          setAbsenceOrigin(origin && { departmentId: department.id, ...origin });
          setPage(modulePage("event-absences"));
        } : undefined} canEmailStaff={department.role === "site_admin" && department.enabledModules?.includes("notifications")} onOpenCalendarAppointment={enabledDynamicModules.some(module => module.id === "church-calendar" && moduleAvailable(module, department, canManageSite)) ? moduleContext.onOpenCalendarAppointment : undefined} onOpenSignupGroup={canManageGroups ? id => moduleContext.onNavigateEntity("group", id) : undefined} onOpenDescriptionReference={reference => moduleContext.onNavigateEntity(reference.kind, reference.id)} onNotice={(message) => setNotice(translateModuleMessage("core-events", activeLanguage, message))} linkedSongNavigation={pendingSongNavigation} songSearchNavigation={directorySearch?.destination === "songs" ? directorySearch : undefined} onLinkedSongHandled={finishSongNavigation} linkedEventNavigation={pendingEventNavigation} onLinkedEventHandled={finishEventNavigation} /> : <ModuleTranslationHost translations={mergeModuleTranslationOverrides("core-people", translationsForModule("core-people"))} language={activeLanguage}><>
          <input ref={contactImportInput} className="sr-only" type="file" accept=".csv,text/csv" onChange={(event) => void importContactsCsv(event.currentTarget.files?.[0])} />
          <div className={`demo-notice ${loadError ? "demo-notice-error" : ""}`}><span className="demo-dot" />{loadError ? `Workspace unavailable · ${loadError}` : `People are saved for ${department.location}`}</div>

          <section className="page-heading">
            <div>
              <div className="eyebrow">YOUR COMMUNITY</div>
              <h1>People</h1>
              <p className="page-subtitle">A thoughtful place to care for the people in your church.</p>
            </div>
            {canManagePeople && <button className="button button-primary" type="button" onClick={() => { setEditingContact(null); setIsAddOpen(true); }}><Plus size={18} /> Add a person</button>}
          </section>

          <section className="stat-grid" aria-label="People summary">
            <article className="stat-card"><div className="stat-icon stat-icon-green"><UsersRound size={19} /></div><div className="stat-content"><span>Total people</span><strong>{activeContacts.length}</strong><small>At this location</small></div></article>
            <article className="stat-card"><div className="stat-icon stat-icon-blue"><Church size={18} /></div><div className="stat-content"><span>Members</span><strong>{memberCount}</strong><small>At this location</small></div></article>
            <article className="stat-card"><div className="stat-icon stat-icon-amber"><ContactRound size={19} /></div><div className="stat-content"><span>Visitors</span><strong>{visitorCount}</strong><small>At this location</small></div></article>
            {canManagePeople && <button className="stat-card stat-card-action" type="button" onClick={() => contactImportInput.current?.click()} disabled={isSaving}><div className="import-icon"><Plus size={19} /></div><span className="stat-content"><span>Growing together</span><strong className="stat-action-title">Import people</strong><small>Upload a CSV file</small></span><span className="card-arrow">↗</span></button>}
          </section>

          <section className="directory-card">
            <div className="directory-heading"><div><h2>People directory</h2><p>Keep your community close and connected.</p></div></div>
            <div className="directory-toolbar"><div className="search-field"><Search size={17} /><input aria-label="Search people" placeholder="Search by name, email, or phone..." value={query} onChange={(event) => setQuery(event.target.value)} /></div><div className="filter-tabs" role="tablist" aria-label="Filter by status"><button className={statusFilter === "all" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={statusFilter === "all"} onClick={() => setStatusFilter("all")}>All <span>{contacts.length}</span></button><button className={statusFilter === "member" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={statusFilter === "member"} onClick={() => setStatusFilter("member")}>Members <span>{contacts.filter((contact) => contact.status === "member").length}</span></button><button className={statusFilter === "visitor" ? "filter-tab filter-tab-active" : "filter-tab"} type="button" role="tab" aria-selected={statusFilter === "visitor"} onClick={() => setStatusFilter("visitor")}>Visitors <span>{contacts.filter((contact) => contact.status === "visitor").length}</span></button></div><button className="icon-button sort-button" type="button" aria-label={`Sort people ${contactSort === "asc" ? "Z to A" : "A to Z"}`} title={`Sort ${contactSort === "asc" ? "Z to A" : "A to Z"}`} onClick={() => setContactSort((current) => current === "asc" ? "desc" : "asc")}><SlidersHorizontal size={17} /></button></div>

            <div className="table-scroll"><table className="people-table"><thead><tr><th>PERSON</th><th>STATUS</th><th>EMAIL ADDRESS</th><th>PHONE</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>
              {visibleContacts.map((contact, index) => <tr key={contact.id} className="people-clickable-row" tabIndex={0} onClick={(event) => { if (!(event.target instanceof Element) || !event.target.closest("button, a, input, select, textarea, summary")) setDetailsContact(contact); }} onKeyDown={(event) => { if ((event.key === "Enter" || event.key === " ") && event.target === event.currentTarget) { event.preventDefault(); setDetailsContact(contact); } }}><td><div className="person-cell"><div className={`person-avatar avatar-${index % 6}`}>{initials(contact)}</div><div><strong data-no-translate>{contact.firstName} {contact.lastName}</strong>{contact.importedFrom === "churchtools" ? <small>ChurchTools · read-only</small> : contact.importedFrom === "elvanto" ? <small>Elvanto · read-only</small> : <small data-no-translate>{department.location}</small>}{(contact.elvantoProfile || contact.churchtoolsProfile) && <details><summary>Imported profile</summary><dl>{Object.entries(contact.churchtoolsProfile ?? contact.elvantoProfile ?? {}).map(([key, value]) => <div key={key}><dt>{importedProfileLabels[key] ?? key}</dt><dd data-no-translate>{key === "customFields" && Array.isArray(value) ? value.map((field) => { const item = field as { name?: string; value?: unknown }; return `${item.name ?? "Custom field"}: ${importedProfileValue(item.value)}`; }).join(" · ") : importedProfileValue(value)}</dd></div>)}</dl></details>}{contact.churchtoolsRelationships?.length ? <details className="person-related-people"><summary>Related people</summary><ul>{contact.churchtoolsRelationships.map((relationship, relationIndex) => <li key={`${relationship.relatedContactId}-${relationship.sourceRelationshipId ?? relationIndex}`}>{relationship.relationshipName ? `${relationship.relationshipName}: ` : ""}<span data-no-translate>{relationship.relatedFirstName} {relationship.relatedLastName}</span>{relationship.degreeOfRelationship ? ` · ${relationship.degreeOfRelationship}` : ""}</li>)}</ul></details> : null}</div></div></td><td><span className={`status-pill ${contact.status === "member" ? "status-member" : "status-visitor"}`}><span />{contact.status === "member" ? "Member" : "Visitor"}</span></td><td className="muted-cell" data-no-translate>{contact.email || "—"}</td><td className="muted-cell" data-no-translate>{contact.phone || "—"}</td><td>{canManagePeople && !contact.importedFrom && <div className="event-actions"><button className="event-action" type="button" aria-label={`Edit ${contact.firstName} ${contact.lastName}`} onClick={() => { setEditingContact(contact); setIsAddOpen(true); }}><Pencil size={14} /></button><button className="event-action event-delete-action" type="button" aria-label={`Delete ${contact.firstName} ${contact.lastName}`} onClick={() => void deleteContact(contact)}><Trash2 size={14} /></button></div>}</td></tr>)}
              {visibleContacts.length === 0 && <tr><td colSpan={5} className="empty-state">{isLoading ? "Loading people…" : loadError ? "People could not be loaded." : "No people yet. Add someone to get started."}</td></tr>}
            </tbody></table></div>
            <footer className="table-footer"><span>Showing <strong>{visibleContacts.length}</strong> of <strong>{activeContacts.length}</strong> people</span></footer>
          </section>

          <footer className="page-footer"><span>Made for the moments that matter.</span><span>© 2026 Smart Church</span></footer>
          </></ModuleTranslationHost>}
        </div>
      </main>

      {notice && <div className="toast" role="status"><Check size={17} />{translateKnownModuleUiOverrideMessage(activeLanguage, translateKnownModuleMessage(activeLanguage, notice))}<button className="toast-close" type="button" aria-label="Dismiss notification" onClick={() => setNotice("")}><X size={15} /></button></div>}

      {!(systemNotificationsEnabled && systemNotificationPermission === "granted") && chatNotifications.length > 0 && <section className="chat-notification-stack" aria-label="New chat messages" aria-live="polite">{chatNotifications.map((notification) => <article className="chat-notification" key={notification.id}>
        <button className="chat-notification-open" type="button" onClick={() => { setRequestedChatConversationId(notification.conversationId); setPage(modulePage("chat")); setChatNotifications((current) => current.filter((item) => item.id !== notification.id)); }}>
          <span className="chat-notification-icon"><MessageCircle size={17} /></span>
          <span className="chat-notification-copy"><strong>{notification.author}</strong><span>{notification.body}</span></span>
        </button>
        <button className="chat-notification-dismiss" type="button" aria-label="Dismiss new message notification" onClick={() => setChatNotifications((current) => current.filter((item) => item.id !== notification.id))}><X size={14} /></button>
      </article>)}</section>}







      {detailsContact && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setDetailsContact(null)}><section className="modal item-details-modal" role="dialog" aria-modal="true" aria-labelledby="person-details-title"><div className="modal-heading"><div><span className="eyebrow">PEOPLE DIRECTORY</span><h2 id="person-details-title">{detailsContact.firstName} {detailsContact.lastName}</h2><p>{detailsContact.importedFrom ? `${detailsContact.importedFrom === "churchtools" ? "ChurchTools" : "Elvanto"} · read-only` : detailsContact.status === "member" ? "Member" : "Visitor"}</p></div><button className="icon-button" type="button" aria-label="Close dialog" onClick={() => setDetailsContact(null)}><X size={19} /></button></div><dl className="event-details-grid"><div><dt>Status</dt><dd>{detailsContact.status === "member" ? "Member" : "Visitor"}</dd></div><div><dt>Location</dt><dd>{department.location}</dd></div><div><dt>Email address</dt><dd>{detailsContact.email || "—"}</dd></div><div><dt>Phone</dt><dd>{detailsContact.phone || "—"}</dd></div></dl>{Boolean(detailsContact.churchtoolsRelationships?.length) && <section className="event-details-section"><h3>Related people</h3><ul>{detailsContact.churchtoolsRelationships!.map((relationship, index) => <li key={`${relationship.relatedContactId}-${index}`}><strong>{relationship.relationshipName || "Related person"}</strong><span>{relationship.relatedFirstName} {relationship.relatedLastName}{relationship.degreeOfRelationship ? ` · ${relationship.degreeOfRelationship}` : ""}</span></li>)}</ul></section>}{authUser.role === "server_admin" && department.role === "site_admin" && !detailsContact.importedFrom && <PersonAccountOnboarding key={`${department.id}:${detailsContact.id}`} personId={detailsContact.id} departmentId={department.id} locationName={department.location} refreshCsrfToken={refreshCsrfToken} />}<div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setDetailsContact(null)}>Close</button>{canManagePeople && !detailsContact.importedFrom && <button className="button button-primary" type="button" onClick={() => { setEditingContact(detailsContact); setDetailsContact(null); setIsAddOpen(true); }}><Pencil size={14} /> Edit person</button>}</div></section></div>}
      {isAddOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && (setIsAddOpen(false), setEditingContact(null))}><ModuleTranslationHost translations={mergeModuleTranslationOverrides("core-people", translationsForModule("core-people"))} language={activeLanguage}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="add-person-title"><div className="modal-heading"><div><span className="eyebrow">PEOPLE DIRECTORY</span><h2 id="add-person-title">{editingContact ? "Edit person" : "Add a person"}</h2><p>{editingContact ? "Update this person’s contact details." : "Start with the details you have. You can add more later."}</p></div><button className="icon-button" type="button" aria-label="Close dialog" onClick={() => { setIsAddOpen(false); setEditingContact(null); }}><X size={19} /></button></div><form key={editingContact?.id ?? "new-contact"} onSubmit={addContact}><div className="form-row"><label>First name<input name="firstName" autoFocus autoComplete="given-name" required maxLength={80} defaultValue={editingContact?.firstName ?? ""} /></label><label>Last name<input name="lastName" autoComplete="family-name" required maxLength={80} defaultValue={editingContact?.lastName ?? ""} /></label></div><label>Email address <span className="optional-label">Optional</span><input type="email" name="email" autoComplete="email" maxLength={254} placeholder="name@example.com" defaultValue={editingContact?.email ?? ""} /></label><label>Phone number <span className="optional-label">Optional</span><input type="tel" name="phone" autoComplete="tel" maxLength={40} placeholder="+41 00 000 00 00" defaultValue={editingContact?.phone ?? ""} /></label>{!editingContact&&<CreationConsentDateField policy={creationConsent.policy} failed={creationConsent.failed} language={activeLanguage}/>}<label>Status<select name="status" defaultValue={editingContact?.status ?? "member"}><option value="member">Member</option><option value="visitor">Visitor</option></select></label><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => { setIsAddOpen(false); setEditingContact(null); }}>Cancel</button><button className="button button-primary" type="submit" disabled={isSaving||(!editingContact&&!creationConsent.policy)}>{editingContact ? <Check size={17} /> : <Plus size={17} />} {isSaving ? "Saving…" : editingContact ? "Save changes" : "Add person"}</button></div></form></section></ModuleTranslationHost></div>}

      {isBrandingOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setIsBrandingOpen(false)}><section className="modal branding-modal" role="dialog" aria-modal="true" aria-labelledby="branding-title"><div className="modal-heading"><div><span className="eyebrow">SITE ADMINISTRATION</span><h2 id="branding-title">Site logo</h2><p>Choose the logo shown at the top of the sidebar.</p></div><button className="icon-button" type="button" aria-label="Close dialog" onClick={() => setIsBrandingOpen(false)}><X size={19} /></button></div><div className="branding-preview"><img src={brandingDraft || defaultLogoUrl} alt="Logo preview" onError={(event) => { event.currentTarget.style.display = "none"; }} /></div><label className="branding-upload">Upload a logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => selectBrandingLogo(event.currentTarget.files?.[0])} /></label><p className="branding-help">PNG, JPEG, or WebP · up to 2 MB. The Smart-Church logo is used by default.</p><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setBrandingDraft(null)}>Use Smart-Church default</button><button className="button button-secondary" type="button" onClick={() => setIsBrandingOpen(false)}>Cancel</button><button className="button button-primary" type="button" disabled={isBrandingSaving} onClick={saveBranding}>{isBrandingSaving ? "Saving…" : "Save logo"}</button></div><p className="modal-demo-footnote">Your signed-in account can update the logo for this installation.</p></section></div>}

      <DemoResetBanner />
    </div>
  );
}

function App() {
  const registrationRoute = window.location.pathname.match(/^\/register\/([0-9a-f-]{36})\/?$/i);
  const groupSignupRoute = window.location.pathname.match(/^\/join-group\/([0-9a-f-]{36})\/?$/i);
  const publicGroupRoute = window.location.pathname.match(/^\/group\/([0-9a-f-]{36})\/?$/i);
  const publicCommunityPostRoute = window.location.pathname.match(/^\/community-post\/([0-9a-f-]{36})\/?$/i);
  if (publicCommunityPostRoute) return <PublicCommunityPost postId={publicCommunityPostRoute[1]} />;
  if (publicGroupRoute) return <PublicGroup groupId={publicGroupRoute[1]} />;
  if (registrationRoute) return <PublicEventRegistration token={registrationRoute[1]} />;
  return groupSignupRoute ? <PublicGroupSignup token={groupSignupRoute[1]} /> : <WorkspaceApp />;
}

export { App };
