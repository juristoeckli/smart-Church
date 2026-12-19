import { GroupSignupAppointments } from "./GroupSignupAppointments";
import { SignupConsentEvidenceDetails, type SignupConsentEvidence } from "./PublicSignupConsent";
import { GroupFavoriteButton, GroupFavoritesShelf, useGroupFavorites } from "./GroupFavorites";
import { GroupInfoPanel } from "./GroupInfoPanel";
import { WebsiteGroupsSettings } from "./WebsiteGroupsSettings";
import { WebsiteGroupPreviews } from "./WebsiteGroupPreviews";
import { WebsiteManualGroups } from "./WebsiteManualGroups";
import { GroupVisibilitySettings } from "./GroupVisibilitySettings";
import { GroupInfoSettings } from "./GroupInfoSettings";
import { GroupDirectoryLinks } from "./GroupDirectoryLinks";
import { groupSignupStateLabels, isGroupSignupState, type GroupDirectoryFacet } from "./group-directory-link";
import { emptyAudienceValues, GroupAudienceCatalog, GroupAudienceFilters, GroupAudienceInputs, GroupAudienceLabels,
  GroupAudienceOverview, GroupBulkAudiences, useGroupAudiences, type AudienceValues } from "./GroupAudiences";
import { GroupBulkCategory, GroupCategoryCatalog, GroupCategoryOverview, useGroupCategories } from "./GroupCategories";
import { GroupTypeCatalog, GroupTypePicker, GroupTypesDirectory, retainLegacyGroupType, useGroupTypes } from "./GroupTypes";
import { GroupPostPolicySettings } from "./modules/community-feed/GroupPostPolicySettings";
import { GroupMemberRoleOverview, GroupMemberRolePicker, groupTypeDefaultRole } from "./GroupTypeRoles";
import { GroupTagCatalog, GroupTagChips, GroupTagFilter, GroupTagOverview, useGroupTags } from "./GroupTags";
import { GroupNotesPanel, groupNoteUnavailableMessage } from "./modules/group-hierarchy/GroupNotesPanel";
import { GroupMeetingPlaceDetails, GroupMeetingPlaceEditor } from "./GroupMeetingPlace";
import { GroupDirectoryMap, GroupMeetingPinEditor } from "./GroupDirectoryMap";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Check, ContactRound, Download, Link2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import type { ChurchGroup, Contact, GroupLifecycleStatus, GroupPublicSignupState } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { getGroupAttendance, groupAttendanceChanges, groupAttendanceUrl, setGroupAttendanceCompletion, type GroupAttendanceEntry as AttendanceEntry, type GroupAttendanceSnapshot, type CompletionFeedbackDraft } from "./group-attendance";
import { GroupDuplicateForm } from "./GroupDuplicateForm";
import { GroupMeetingCompletion } from "./GroupMeetingCompletion";
import { GroupSignupFormEditor } from "./GroupSignupFormEditor";
import { GroupSignupQr } from "./EventRegistrationQr";
import { GroupWaitlist } from "./GroupWaitlist";
import { GroupAttendanceReport } from "./GroupAttendanceReport";
import type { CalendarAppointmentTarget, DirectorySearchNavigation } from "./module-registry";
import { getActiveLanguage, translate } from "./i18n";
import { subscribeRealtime } from "./realtime";
import { isGroupAccessChange } from "./group-access-realtime";
import { translateModuleMessage } from "./modules/translations";

type GroupMeeting = { id: string; date: string; title: string; attendeeCount: number; presentCount: number; completedAt?: string | null };

type GroupJoinRequest = { linkedApplication?: boolean; id: string; groupId: string; firstName: string; lastName: string; email: string; status: "pending"; createdAt: string; defaultRole?: string; consentEvidence?: SignupConsentEvidence|null; answers?: { questionId: string; label: string; value: string }[] };
type GroupStatusFilter = "all" | GroupLifecycleStatus;
type GroupSignupFilter = "all" | GroupPublicSignupState;
type GroupSourceFilter = "all" | "local" | NonNullable<ChurchGroup["importedFrom"]>;
type GroupSortOrder = "name_asc" | "name_desc" | "members_desc" | "start_desc" | "category_asc";
const groupColumns = [
  { key: "type", label: "Type", value: groupTypeLabel },
  { key: "status", label: "Status", value: (group: ChurchGroup) => group.status },
  { key: "members", label: "Members", value: (group: ChurchGroup) => group.memberCount },
  { key: "start", label: "Start date", value: (group: ChurchGroup) => group.startsOn && formatUserDate(group.startsOn) },
  { key: "end", label: "End date", value: (group: ChurchGroup) => group.endsOn && formatUserDate(group.endsOn) },
] as const;
type GroupColumn = (typeof groupColumns)[number]["key"];
type DirectoryLinkNavigation = { kind: GroupDirectoryFacet; id: string; requestId: number; onHandled: (requestId: number) => void };
type DirectoryLinkResult = Omit<DirectoryLinkNavigation, "onHandled"> & { departmentId: string; available: boolean };

function groupTypeLabel(group: ChurchGroup) {
  return group.groupTypeName || group.groupType;
}

function isActiveGroupLeader(membership?: { role: string; status: string }) {
  return membership?.status === "active" && membership.role.trim().toLowerCase() === "leader";
}

function GroupLifecyclePicker({ value, onChange }: { value: GroupLifecycleStatus; onChange: (status: GroupLifecycleStatus) => void }) {
  return <label>Lifecycle status<select value={value} onChange={event => onChange(event.target.value as GroupLifecycleStatus)}>
    <option value="active">Active</option>
    <option value="draft">Draft</option>
    <option value="ended">Ended</option>
    <option value="archived">Archived</option>
  </select></label>;
}

function publicSignupState(group: ChurchGroup): GroupPublicSignupState {
  return group.status === "active" && !group.importedFrom && group.publicSignupEnabled
    ? group.publicSignupState ?? "disabled" : "disabled";
}

function groupAudienceValues(group: ChurchGroup): AudienceValues {
  return { targetGroupId: group.targetGroupId ?? null, ageGroupIds: group.ageGroupIds ?? [] };
}

const defaultGroupColumns: GroupColumn[] = groupColumns.map(({ key }) => key);

type SavedGroupView = { id: string; name: string; searchText: string; statusFilter: GroupStatusFilter; signupFilter?: GroupSignupFilter; groupTypeFilter?: string; groupTypeIdFilter?: string | null; sourceFilter?: GroupSourceFilter; myGroupsOnly?: boolean; sortOrder?: GroupSortOrder; displayMode?: "list" | "table" | "map"; visibleColumns?: GroupColumn[]; categoryFilter?: string; tagIds?: string[]; targetGroupFilter?: string; ageGroupIds?: string[]; createdAt: string; updatedAt: string };

function csvCell(value: string | number) {
  const text = String(value);
  const safeText = typeof value === "string" && (/^\s*[=+\-@＝＋－＠]/u.test(text) || /^[\t\r\n]/.test(text)) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

function downloadCsv(rows: (string | number)[][], fileName: string) {
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

type GroupTypeChange = {
  id: string;
  previousType: string | null;
  newType: string;
  createdAt: string;
  actorName: string | null;
};

function GroupTypeHistory({ departmentId, groupId, groupType }: { departmentId: string; groupId: string; groupType?: string }) {
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState<GroupTypeChange[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setChanges(null);
    setFailed(false);
    void (async () => {
      try {
        const response = await fetch(`/api/groups/${groupId}/type-history`, {
          headers: { "x-department-id": departmentId },
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load group type history.");
        const entries: GroupTypeChange[] = await response.json();
        if (!controller.signal.aborted) setChanges(entries);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [departmentId, groupId, groupType, open]);

  return <details onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary>Bulk type change history</summary>
    {failed ? <p role="alert">Could not load group type history.</p>
      : changes === null ? <p role="status">Loading type changes…</p>
      : changes.length === 0 ? <p>No bulk type changes recorded.</p>
      : <ul>{changes.map((change) => <li key={change.id}>
        <time dateTime={change.createdAt}>{formatUserDate(change.createdAt, true)}</time>
        {" · "}{change.actorName || "Unknown actor"}{" · "}
        {change.previousType || "Not set"}{" → "}{change.newType || "Not set"}
      </li>)}</ul>}
  </details>;
}

export function Groups({ departmentId, accountId, contacts, canManage, canManageSite = false, csrfToken, navigationTarget, directorySearch: directorySearchNavigation, createRequestId = 0, onNavigationHandled, onOpenGroupPeople, onOpenGroupPosts, onOpenGroupSource, onOpenCalendarAppointment, canAssignCalendarSignup = false, groupNotesEnabled = false, onDismissGroupNoteLink, groupDirectoryNavigation, onDismissGroupDirectoryLink }: { departmentId: string; accountId?: string; contacts: Contact[]; canManage: boolean; canManageSite?: boolean; csrfToken: string; navigationTarget?: { id: string; requestId: number; noteId?: string } | null; directorySearch?: DirectorySearchNavigation; createRequestId?: number; onNavigationHandled?: (requestId: number) => void; onOpenGroupPeople?: (groupId: string) => void; onOpenGroupPosts?: (groupId: string) => void; onOpenGroupSource?: (groupId: string) => void; onOpenCalendarAppointment?: (target: CalendarAppointmentTarget) => void; canAssignCalendarSignup?: boolean; groupNotesEnabled?: boolean; onDismissGroupNoteLink?: (target: { groupId: string; noteId: string }) => void; groupDirectoryNavigation?: DirectoryLinkNavigation; onDismissGroupDirectoryLink?: () => void }) {
  const [groups, setGroups] = useState<(ChurchGroup & { isMyGroup?: boolean })[]>([]);
  const [loadedDepartmentId, setLoadedDepartmentId] = useState("");
  const groupFavorites = useGroupFavorites(departmentId, accountId, csrfToken);
  const [groupInfoCatalogRevision, setGroupInfoCatalogRevision] = useState(0);
  const [directoryLinkResult, setDirectoryLinkResult] = useState<DirectoryLinkResult | null>(null);
  const resolvedDirectoryLink = directoryLinkResult?.departmentId === departmentId ? directoryLinkResult : null;
  const pendingDirectoryLink = Boolean(groupDirectoryNavigation && groupDirectoryNavigation.requestId !== resolvedDirectoryLink?.requestId);

  const [directorySearch, setDirectorySearch] = useState("");
  const [myGroupsOnly, setMyGroupsOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState<GroupStatusFilter>("all");
  const [signupFilter, setSignupFilter] = useState<GroupSignupFilter>("all");
  const [signupRefreshAt, setSignupRefreshAt] = useState<number | null>(null);
  const [tagFilter, setTagFilter] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [newGroupCategoryId, setNewGroupCategoryId] = useState("");
  const [targetGroupFilter, setTargetGroupFilter] = useState("");
  const [ageGroupFilter, setAgeGroupFilter] = useState<string[]>([]);
  const [newGroupAudience, setNewGroupAudience] = useState(emptyAudienceValues);
  const groupAudiences = useGroupAudiences(departmentId, csrfToken, loadGroups, async (id, signal) => {
    setTargetGroupFilter(current => current === id ? "" : current);
    setAgeGroupFilter(current => current.filter(age => age !== id));
    setNewGroupAudience(current => ({
      targetGroupId: current.targetGroupId === id ? null : current.targetGroupId,
      ageGroupIds: current.ageGroupIds.filter(age => age !== id),
    }));
    await loadSavedViews(signal);
  });
  const audienceNames = useMemo(() => new Map(groupAudiences.audiences.map(audience => [audience.id, audience.name])), [groupAudiences.audiences]);
  const audienceKinds = useMemo(() => new Map(groupAudiences.audiences.map(audience => [audience.id, audience.kind])), [groupAudiences.audiences]);
  const activeTargetFilter = groupAudiences.ready && (targetGroupFilter === "uncategorized" || audienceKinds.get(targetGroupFilter) === "target") ? targetGroupFilter : "";
  const activeAgeFilter = useMemo(() => ageGroupFilter.filter(id => audienceKinds.get(id) === "age"), [ageGroupFilter, audienceKinds]);

  const groupCategories = useGroupCategories(departmentId, csrfToken, loadGroups, async (categoryId, signal) => {
    setCategoryFilter(current => current === categoryId ? "" : current);
    setNewGroupCategoryId(current => current === categoryId ? "" : current);
    await loadSavedViews(signal);
  });
  const categoryNames = useMemo(() => new Map(groupCategories.categories.map(category => [category.id, category.name])), [groupCategories.categories]);
  const availableCategoryFilter = groupCategories.ready && (categoryFilter === "uncategorized" || categoryNames.has(categoryFilter)) ? categoryFilter : "";
  const groupTags = useGroupTags(departmentId, csrfToken, loadGroups, async (tagId, signal) => {
    setTagFilter(current => current.filter(id => id !== tagId));
    await loadSavedViews(signal);
  });
  const availableTagFilter = useMemo(() => tagFilter.filter(id => groupTags.tags.some(tag => tag.id === id)), [groupTags.tags, tagFilter]);
  const managedTypes = useGroupTypes(departmentId, accountId, csrfToken, loadGroups);
  const typeNames = useMemo(() => new Map(managedTypes.types.map(type => [type.id, type.name])), [managedTypes.types]);
  const directoryLinkAvailable = resolvedDirectoryLink?.available && (resolvedDirectoryLink.kind === "category"
    ? categoryNames.has(resolvedDirectoryLink.id)
    : resolvedDirectoryLink.kind === "type" ? typeNames.has(resolvedDirectoryLink.id)
    : resolvedDirectoryLink.kind === "signup" || audienceKinds.get(resolvedDirectoryLink.id) === resolvedDirectoryLink.kind);
  const unavailableDirectoryLink = Boolean(resolvedDirectoryLink && !directoryLinkAvailable);
  const directoryLinkChoices = [
    ...groupCategories.categories.map(category => ({ ...category, kind: "category" as const })),
    ...groupAudiences.audiences,
    ...managedTypes.types.map(({ id, name }) => ({ id, name, kind: "type" as const })),
    ...Object.entries(groupSignupStateLabels).map(([id, name]) => ({ id, name, kind: "signup" as const })),
  ];
  const [groupTypeFilter, setGroupTypeFilter] = useState("");
  const [groupTypeIdFilter, setGroupTypeIdFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState<GroupSourceFilter>("all");
  const [sortOrder, setSortOrder] = useState<GroupSortOrder>("name_asc");
  const [directorySelection, setDirectorySelection] = useState<Set<string>>(() => new Set());
  const [displayMode, setDisplayMode] = useState<"list" | "table" | "map">("list");
  const [visibleColumns, setVisibleColumns] = useState<GroupColumn[]>(defaultGroupColumns);
  const displayedColumns = groupColumns.filter(({ key }) => visibleColumns.includes(key));
  const [savedViews, setSavedViews] = useState<SavedGroupView[]>([]);
  const [selectedSavedViewId, setSelectedSavedViewId] = useState("");
  const [savedViewName, setSavedViewName] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [detailsGroupId, setDetailsGroupId] = useState("");
  const [groupNoteTarget, setGroupNoteTarget] = useState<{ departmentId: string; groupId: string; noteId: string; requestId: number } | null>(null);
  const [unavailableNoteDepartment, setUnavailableNoteDepartment] = useState("");
  const loadingDirectNote = Boolean(navigationTarget?.noteId && navigationTarget.requestId !== groupNoteTarget?.requestId);

  const [memberDraft, setMemberDraft] = useState<string[]>([]);
  const [memberDetailsDraft, setMemberDetailsDraft] = useState<Record<string, {
    role: string; status: "active" | "paused" | "waitlist"; joinedOn?: string;
    groupTypeRoleId?: string | null; groupTypeRoleName?: string;
  }>>({});
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [groupType, setGroupType] = useState("");
  const [editTypeChoice, setEditTypeChoice] = useState("");
  const [newTypeChoice, setNewTypeChoice] = useState("");
  const [initialLeaderId, setInitialLeaderId] = useState("");
  const [groupStatus, setGroupStatus] = useState<GroupLifecycleStatus>("active");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [waitlistPendingScope, setWaitlistPendingScope] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [meetings, setMeetings] = useState<GroupMeeting[]>([]);
  const [meetingDate, setMeetingDate] = useState(() => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10));
  const [meetingTitle, setMeetingTitle] = useState("");
  const [activeMeetingId, setActiveMeetingId] = useState("");
  const [attendance, setAttendance] = useState<AttendanceEntry[]>([]);
  const [attendanceBaseline, setAttendanceBaseline] = useState<GroupAttendanceSnapshot & { meetingId: string; departmentId: string }>();
  const [attendanceReload, setAttendanceReload] = useState(0);
  const [attendanceConflict, setAttendanceConflict] = useState(false);
  const attendanceScope = departmentId + ":" + activeMeetingId;
  const currentAttendanceScope = useRef(attendanceScope);
  currentAttendanceScope.current = attendanceScope;
  const activeAttendance = attendanceBaseline?.meetingId === activeMeetingId && attendanceBaseline?.departmentId === departmentId ? attendanceBaseline : undefined;
  const attendanceChanges = activeAttendance ? groupAttendanceChanges(activeAttendance.attendance, attendance) : [];
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceSaving, setAttendanceSaving] = useState(false);
  const [joinRequests, setJoinRequests] = useState<GroupJoinRequest[]>([]);
  const [requestContactIds, setRequestContactIds] = useState<Record<string, string>>({});
  const [signupSaving, setSignupSaving] = useState(false);
  const visibleGroups = useMemo(() => {
    const normalized = directorySearch.trim().toLocaleLowerCase();
    const categoryName = (group: ChurchGroup) => categoryNames.get(group.categoryId ?? "") ?? "";
    return groups.filter((group) => {
      const matchesCategory = !availableCategoryFilter || (availableCategoryFilter === "uncategorized" ? !group.categoryId : group.categoryId === availableCategoryFilter);
      const matchesTarget = !activeTargetFilter || (activeTargetFilter === "uncategorized" ? !group.targetGroupId : group.targetGroupId === activeTargetFilter);
      return matchesCategory && matchesTarget && (signupFilter === "all" || publicSignupState(group) === signupFilter) &&
        (!activeAgeFilter.length || group.ageGroupIds?.some(id => activeAgeFilter.includes(id))) &&
        (!availableTagFilter.length || group.tagIds?.some(id => availableTagFilter.includes(id))) &&
        (sourceFilter === "all" || (group.importedFrom ?? "local") === sourceFilter) &&
        (!myGroupsOnly || group.isMyGroup) && (statusFilter === "all" || group.status === statusFilter) &&
        (!groupTypeIdFilter || group.groupTypeId === groupTypeIdFilter) &&
        (!groupTypeFilter || group.groupType === groupTypeFilter) &&
        (!normalized || [group.name, groupTypeLabel(group), group.groupType, group.description, categoryName(group),
          audienceNames.get(group.targetGroupId ?? ""), ...(group.ageGroupIds ?? []).map(id => audienceNames.get(id))
        ].join(" ").toLocaleLowerCase().includes(normalized));
    }).sort((left, right) => {
      const compareName = left.name.localeCompare(right.name);
      if (sortOrder === "name_desc") return -compareName;
      if (sortOrder === "members_desc") return right.memberCount - left.memberCount || compareName;
      if (sortOrder === "start_desc") return (right.startsOn ?? "").localeCompare(left.startsOn ?? "") || compareName;
      if (sortOrder === "category_asc") {
        const leftCategory = categoryName(left);
        const rightCategory = categoryName(right);
        if (Boolean(leftCategory) !== Boolean(rightCategory)) return leftCategory ? -1 : 1;
        return leftCategory.localeCompare(rightCategory) || compareName;
      }
      return compareName;
    });
  }, [activeAgeFilter, activeTargetFilter, audienceNames, availableCategoryFilter, availableTagFilter, categoryNames, directorySearch, groupTypeFilter, groupTypeIdFilter, groups, myGroupsOnly, sortOrder, sourceFilter, statusFilter, signupFilter]);
  const availableGroupTypes = useMemo(() => [...new Set([
    ...groups.filter(group => !group.groupTypeId).map(group => group.groupType?.trim()).filter((type): type is string => Boolean(type)),
    ...savedViews.map((view) => view.groupTypeFilter?.trim()).filter((type): type is string => Boolean(type)),
    ...(groupTypeFilter ? [groupTypeFilter] : []),
  ])].sort((a, b) => a.localeCompare(b)), [groupTypeFilter, groups, savedViews]);
  const availableStatuses = useMemo<GroupLifecycleStatus[]>(() => [...new Set<GroupLifecycleStatus>([
    ...groups.map((group) => group.status),
    ...savedViews.map((view) => view.statusFilter).filter((status): status is GroupLifecycleStatus => status !== "all"),
    ...(statusFilter === "all" ? [] : [statusFilter]),
  ])].sort(), [groups, savedViews, statusFilter]);
  const directoryPageSize = 50;
  const directoryPageCount = Math.max(1, Math.ceil(visibleGroups.length / directoryPageSize));
  const directoryFilterKey = JSON.stringify([departmentId, directorySearch, statusFilter, signupFilter, groupTypeFilter, groupTypeIdFilter, myGroupsOnly, sortOrder, sourceFilter, availableTagFilter, availableCategoryFilter, activeTargetFilter, activeAgeFilter]);
  const [directoryPagination, setDirectoryPagination] = useState({ filterKey: "", page: 1 });
  const directoryPage = directoryPagination.filterKey === directoryFilterKey
    ? Math.min(directoryPagination.page, directoryPageCount)
    : 1;
  const directoryOffset = (directoryPage - 1) * directoryPageSize;
  const pageGroups = visibleGroups.slice(directoryOffset, directoryOffset + directoryPageSize);
  const selectedDirectoryGroups = visibleGroups.filter((group) => directorySelection.has(group.id));
  const selectedOnPage = pageGroups.filter((group) => directorySelection.has(group.id)).length;
  function selectDirectoryRows(groups: ChurchGroup[], checked: boolean) {
    if (loading || loadedDepartmentId !== departmentId) return;
    setDirectorySelection((current) => {
      const next = new Set(current);
      for (const { id } of groups) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
  const changeDirectoryPage = (page: number) => setDirectoryPagination({ filterKey: directoryFilterKey, page });

  const selected = visibleGroups.find((group) => group.id === selectedId) ?? null;
  const memberGroupType = managedTypes.types.find(type => type.id === selected?.groupTypeId);
  const roleOptions = memberGroupType && !memberGroupType.archivedAt ? memberGroupType.roles ?? [] : [];
  const chosenType = managedTypes.types.find(type => type.id === (editing ? editTypeChoice : newTypeChoice) && !type.archivedAt);
  const typeNeedsLeader = groupStatus === "active" && Boolean(chosenType?.requiresLeader) && !selected?.importedFrom;
  const initialLeader = !editing && typeNeedsLeader ? contacts.find(contact => contact.id === initialLeaderId && !contact.archivedAt) : undefined;
  const groupSaveNeedsLeader = typeNeedsLeader && (editing ? !selected?.memberDetails?.some(isActiveGroupLeader) : !initialLeader);
  const rosterNeedsLeader = selected?.status === "active" && !selected.importedFrom && memberGroupType?.requiresLeader && !memberGroupType.archivedAt
    && !memberDraft.some(id => isActiveGroupLeader(memberDetailsDraft[id]));
  const rosterRevision = JSON.stringify(selected?.memberDetails ?? []);
  const roleOptionsPending = managedTypes.busy || Boolean(selected?.groupTypeId && !managedTypes.settled);
  const detailsGroup = loadedDepartmentId === departmentId ? groups.find(group => group.id === detailsGroupId) : undefined;
  const groupClassificationsBusy = groupTags.busy || groupCategories.busy || groupAudiences.busy || managedTypes.busy;
  const groupAudienceFeedback = <>
    {groupAudiences.error && <p role="alert">{groupAudiences.error}</p>}
    {groupAudiences.message && <p role="status">{groupAudiences.message}</p>}
  </>;
  const groupCategoryFeedback = <>
    {groupCategories.error && <p role="alert">{groupCategories.error}</p>}
    {groupCategories.message && <p role="status">{groupCategories.message}</p>}
  </>;
  const groupTagFeedback = <>
    {groupTags.error && <p role="alert">{groupTags.error}</p>}
    {groupTags.message && <p role="status">{groupTags.message}</p>}
  </>;
  const waitlistScope = departmentId + ":" + (selected?.id ?? "");
  const waitlistPending = waitlistPendingScope === waitlistScope;
  const memberListChanged = Boolean(selected && (
    memberDraft.length !== selected.memberIds.length || memberDraft.some((id) => !selected.memberIds.includes(id)) ||
    memberDraft.some((id) => {
      const draft = memberDetailsDraft[id];
      const saved = selected.memberDetails?.find((item) => item.contactId === id);
      return !draft || !saved || draft.role !== saved.role || draft.status !== saved.status || draft.joinedOn !== saved.joinedOn
        || (draft.groupTypeRoleId ?? null) !== (saved.groupTypeRoleId ?? null);
    })
  ));

  const [bulkType, setBulkType] = useState("");
  const [bulkSelection, setBulkSelection] = useState<string[]>([]);
  const [bulkSaving, setBulkSaving] = useState(false);
  const classificationControlsDisabled = groupClassificationsBusy || saving || bulkSaving;
  const [bulkLifecycleStatus, setBulkLifecycleStatus] = useState<"" | "active" | "archived">("");
  const [statusNotice, setStatusNotice] = useState("");
  const localVisibleGroups = visibleGroups.filter((group) => !group.importedFrom);
  const bulkSelectedIds = localVisibleGroups.filter((group) => bulkSelection.includes(group.id)).map((group) => group.id);

  useEffect(() => {
    setBulkSelection([]);
    setBulkType("");
    setBulkLifecycleStatus("");
    setStatusNotice("");
  }, [departmentId]);

  async function updateSelectedGroupTypes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManage || !bulkSelectedIds.length || bulkSaving) return;
    const type = managedTypes.ready ? managedTypes.types.find(item => item.id === bulkType && !item.archivedAt) : undefined;
    if (managedTypes.ready && bulkType && !type) return;
    const label = managedTypes.ready ? type?.name : bulkType.trim();
    if (!window.confirm(label ? `Set the group type to "${label}" for ${bulkSelectedIds.length} groups?` : `Clear the group type for ${bulkSelectedIds.length} groups?`)) return;
    setError("");
    setBulkSaving(true);
    try {
      const response = await fetch("/api/groups/bulk-type", {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ groupIds: bulkSelectedIds, ...(managedTypes.ready ? { groupTypeId: type?.id ?? null } : { groupType: bulkType.trim() }) }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update group types.");
      setBulkSelection([]);
      setBulkType("");
      closeGroupDetails();
      await loadGroups();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update group types.");
    } finally {
      setBulkSaving(false);
    }
  }

  async function updateSelectedGroupLifecycle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const status = bulkLifecycleStatus;
    const selected = selectedDirectoryGroups;
    if (!status || !canManage || bulkSaving || loadedDepartmentId !== departmentId
      || !selected.length || selected.length > 100 || selected.some(group => group.importedFrom)) return;
    const verb = status === "archived" ? "Archive" : "Activate";
    if (!window.confirm(verb + " " + selected.length + " selected groups?")) return;
    setError("");
    setStatusNotice("");
    setBulkSaving(true);
    try {
      const response = await fetch("/api/groups/bulk-lifecycle", {
        method: "PATCH",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ groups: selected.map(group => ({ id: group.id, status: group.status })), status }),
      });
      const result = await response.json() as { error?: string; updated?: number; unchanged?: number };
      if (!response.ok) throw new Error(result.error ?? "Could not update the selected groups.");
      if (currentGroupDepartment.current !== departmentId) return;
      setDirectorySelection(new Set());
      setBulkLifecycleStatus("");
      setStatusNotice((result.updated ?? 0) + " groups updated. " + (result.unchanged ?? 0) + " unchanged.");
      await loadGroups();
    } catch (reason) {
      if (currentGroupDepartment.current === departmentId) setError(reason instanceof Error ? reason.message : "Could not update the selected groups.");
    } finally {
      setBulkSaving(false);
    }
  }

  function favoriteGroupControl(group: ChurchGroup) {
    if (!groupFavorites.ready || loadedDepartmentId !== departmentId) return null;
    return <GroupFavoriteButton groupName={group.name} favorite={groupFavorites.groupIds.includes(group.id)}
      disabled={groupFavorites.busy} onChange={favorite => void groupFavorites.change(group.id, favorite)} />;
  }

  function closeGroupDetails(dismissNoteLink = true) {
    if (dismissNoteLink && groupNoteTarget?.departmentId === departmentId) onDismissGroupNoteLink?.(groupNoteTarget);
    setDetailsGroupId("");
    setNewGroupCategoryId("");
    setNewGroupAudience(emptyAudienceValues);
    setGroupNoteTarget(null);
    setUnavailableNoteDepartment("");
  }

  function openGroupDetails(group: ChurchGroup, dismissNoteLink = true) {
    closeGroupDetails(dismissNoteLink);
    setSelectedId(group.id);
    setDetailsGroupId(group.id);
  }

  function dismissDirectoryLink() {
    if (!resolvedDirectoryLink && !groupDirectoryNavigation) return;
    setDirectoryLinkResult(null);
    onDismissGroupDirectoryLink?.();
  }

  function startNewGroup(typeId = "") {
    closeGroupDetails();
    setNewTypeChoice(typeId);
    setInitialLeaderId("");
    setSelectedId("");
    setName("");
    setDescription("");
    setGroupType("");
    setGroupStatus("active");
    setStartsOn("");
    setEndsOn("");
    setEditing(false);
  }

  const currentGroupDepartment = useRef(departmentId);
  currentGroupDepartment.current = departmentId;
  const groupsRequest = useRef(0);
  const savedViewsRequest = useRef(0);
  async function loadGroups(signal?: AbortSignal, clearWhenUnavailable = false) {
    if (!departmentId || signal?.aborted || currentGroupDepartment.current !== departmentId) return;
    const request = ++groupsRequest.current;
    const isCurrent = () => !signal?.aborted && request === groupsRequest.current && currentGroupDepartment.current === departmentId;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/groups", { headers: { "x-department-id": departmentId }, cache: "no-store", signal });
      const result = await response.json() as (ChurchGroup & { isMyGroup?: boolean })[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load groups." : "Could not load groups.");
      if (!isCurrent()) return;
      const refreshDelay = response.headers.get("x-group-signup-refresh-in-ms");
      setSignupRefreshAt(refreshDelay !== null && Number.isFinite(Number(refreshDelay)) ? Date.now() + Math.max(0, Number(refreshDelay)) : null);
      setGroups(result);
      setLoadedDepartmentId(departmentId);
      setSelectedId((current) => result.some((group) => group.id === current) ? current : result[0]?.id ?? "");
    } catch (reason) {
      if (isCurrent()) {
        if (clearWhenUnavailable) {
          setGroups([]);
          setSelectedId("");
        }
        setError(reason instanceof Error ? reason.message : "Could not load groups.");
      }
    } finally { if (isCurrent()) setLoading(false); }
  }

  async function loadSavedViews(signal: AbortSignal) {
    if (!departmentId || signal.aborted || currentGroupDepartment.current !== departmentId) return;
    const request = ++savedViewsRequest.current;
    const isCurrent = () => !signal.aborted && request === savedViewsRequest.current && currentGroupDepartment.current === departmentId;
    try {
      const response = await fetch("/api/groups/views", { headers: { "x-department-id": departmentId }, cache: "no-store", signal });
      const result = await response.json() as SavedGroupView[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load saved group views." : "Could not load saved group views.");
      if (isCurrent()) setSavedViews(result);
    } catch (reason) {
      if (isCurrent()) setError(reason instanceof Error ? reason.message : "Could not load saved group views.");
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadGroups(controller.signal);
    closeGroupDetails(false);
    setDirectorySelection(new Set());
    setTagFilter([]);
    setCategoryFilter("");
    setTargetGroupFilter("");
    setAgeGroupFilter([]);
    setSignupFilter("all");
    setDirectorySearch(""); setStatusFilter("all"); setGroupTypeFilter(""); setGroupTypeIdFilter(""); setNewTypeChoice(""); setInitialLeaderId(""); setSortOrder("name_asc"); setDisplayMode("list"); setVisibleColumns(defaultGroupColumns); setSavedViews([]); setSelectedSavedViewId(""); setSavedViewName("");
    void loadSavedViews(controller.signal);
    return () => controller.abort();
  }, [departmentId]);

  useEffect(() => {
    if (!departmentId) return;
    const controller = new AbortController();
    let refreshTimer: number | undefined;
    let accessChanged = false;
    const unsubscribe = subscribeRealtime("core:groups:changed", event => {
      const action = (event.payload as { action?: string } | undefined)?.action;
      const recheckAccess = isGroupAccessChange(event.payload);
      if (event.departmentId !== departmentId ||
        (!recheckAccess && action !== "group-signup-updated" && action !== "group-signup-form-updated")) return;
      accessChanged ||= recheckAccess;
      if (refreshTimer !== undefined) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        const clearWhenUnavailable = accessChanged;
        accessChanged = false;
        void loadGroups(controller.signal, clearWhenUnavailable);
      }, 50);
    });
    return () => { unsubscribe(); window.clearTimeout(refreshTimer); controller.abort(); };
  }, [departmentId]);

  useEffect(() => {
    if (detailsGroupId && !detailsGroup && loadedDepartmentId === departmentId) closeGroupDetails();
  }, [detailsGroupId, detailsGroup, loadedDepartmentId, departmentId]);

  useEffect(() => {
    if (signupRefreshAt === null || loadedDepartmentId !== departmentId) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void loadGroups(controller.signal);
    }, Math.max(250, Math.min(2_147_483_647, signupRefreshAt - Date.now())));
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [departmentId, loadedDepartmentId, signupRefreshAt]);

  useEffect(() => {
    if (selectedId && !visibleGroups.some((group) => group.id === selectedId)) setSelectedId(visibleGroups[0]?.id ?? "");
  }, [selectedId, visibleGroups]);

  useEffect(() => {
    if (!navigationTarget || loading || loadedDepartmentId !== departmentId) return;
    const group = groups.find((item) => item.id === navigationTarget.id);
    const noteId = navigationTarget.noteId;
    dismissDirectoryLink();
    if (noteId && (!group || !groupNotesEnabled)) {
      setGroupNoteTarget({ departmentId, groupId: navigationTarget.id, noteId, requestId: navigationTarget.requestId });
      setDetailsGroupId("");
      setUnavailableNoteDepartment(departmentId);
    } else if (group) {
      setDirectorySearch("");
      setTagFilter([]);
      setCategoryFilter("");
      setTargetGroupFilter("");
      setAgeGroupFilter([]);
      setStatusFilter("all");
      setSignupFilter("all");
      setGroupTypeFilter("");
      setGroupTypeIdFilter("");
      setSourceFilter("all");
      setMyGroupsOnly(false);
      openGroupDetails(group, false);
      if (noteId) setGroupNoteTarget({ departmentId, groupId: group.id, noteId, requestId: navigationTarget.requestId });
    }
    onNavigationHandled?.(navigationTarget.requestId);
  }, [navigationTarget, groups, loading, loadedDepartmentId, departmentId, groupNotesEnabled, onNavigationHandled]);

  useEffect(() => {
    if (!groupDirectoryNavigation || !pendingDirectoryLink || loading) return;
    const { kind, id, requestId, onHandled } = groupDirectoryNavigation;
    if (kind !== "signup" && !(kind === "category" ? groupCategories.settled : kind === "type" ? managedTypes.settled : groupAudiences.settled)) return;
    const linkedSignup = kind === "signup" && isGroupSignupState(id) ? id : "all";
    const available = Boolean(departmentId && loadedDepartmentId === departmentId && (kind === "signup"
      ? linkedSignup !== "all" : kind === "category" ? categoryNames.has(id) : kind === "type" ? typeNames.has(id) : audienceKinds.get(id) === kind));
    closeGroupDetails(false);
    const firstMatch = available ? groups.find(group => {
      switch (kind) {
        case "signup": return publicSignupState(group) === linkedSignup;
        case "category": return group.categoryId === id;
        case "type": return group.groupTypeId === id;
        case "target": return group.targetGroupId === id;
        case "age": return group.ageGroupIds?.includes(id);
      }
    }) : undefined;
    setSelectedId(firstMatch?.id ?? "");
    setDirectorySearch("");
    setTagFilter([]);
    setStatusFilter("all");
    setSignupFilter(linkedSignup);
    setGroupTypeFilter("");
    setGroupTypeIdFilter(available && kind === "type" ? id : "");
    setSourceFilter("all");
    setMyGroupsOnly(false);
    setSortOrder("name_asc");
    setSelectedSavedViewId("");
    setSavedViewName("");
    setEditing(false);
    setDirectorySelection(new Set());
    setDirectoryPagination({ filterKey: "", page: 1 });
    setCategoryFilter(available && kind === "category" ? id : "");
    setTargetGroupFilter(available && kind === "target" ? id : "");
    setAgeGroupFilter(available && kind === "age" ? [id] : []);
    setDirectoryLinkResult({ departmentId, kind, id, requestId, available });
    onHandled(requestId);
  }, [groupDirectoryNavigation, pendingDirectoryLink, loading, loadedDepartmentId, departmentId, groupCategories.settled,
    groupAudiences.settled, managedTypes.settled, categoryNames, typeNames, audienceKinds, groups]);

  useEffect(() => {
    if (!directorySearchNavigation) return;
    dismissDirectoryLink();
    setDirectorySearch(directorySearchNavigation.query);
    setTagFilter([]);
    setCategoryFilter("");
    setTargetGroupFilter("");
    setAgeGroupFilter([]);
    setStatusFilter("active");
    setSignupFilter("all");
    setGroupTypeFilter("");
    setGroupTypeIdFilter("");
    setSourceFilter("all");
    setMyGroupsOnly(false);
    setSelectedSavedViewId("");
    setSavedViewName("");
    setSelectedId("");
    closeGroupDetails();
    setEditing(false);
    directorySearchNavigation.onHandled(directorySearchNavigation.requestId);
  }, [directorySearchNavigation]);

  useEffect(() => {
    if (!createRequestId || !canManage) return;
    startNewGroup();
  }, [createRequestId, canManage]);

  async function saveDirectoryView(action: "save" | "update" | "rename" = "save") {
    if (groupClassificationsBusy || loadedDepartmentId !== departmentId) return;
    if (!savedViewName.trim()) { setError("Enter a name for this saved view."); return; }
    setSaving(true); setError(""); setFeedback("");
    try {
      const url = action === "save" ? "/api/groups/views" : "/api/groups/views/" + encodeURIComponent(selectedSavedViewId);
      const name = savedViewName.trim();
      const body = action === "rename" ? { name } : { name, searchText: directorySearch, statusFilter, signupFilter, groupTypeFilter, ...(managedTypes.ready ? { groupTypeIdFilter: groupTypeIdFilter || null } : {}), sourceFilter, myGroupsOnly, sortOrder, displayMode, visibleColumns, ...(groupTags.ready ? { tagIds: availableTagFilter } : {}), ...(groupCategories.ready ? { categoryFilter: availableCategoryFilter } : {}), ...(groupAudiences.ready ? { targetGroupFilter: activeTargetFilter, ageGroupIds: activeAgeFilter } : {}) };
      const response = await fetch(url, { method: action === "save" ? "POST" : "PATCH", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken }, body: JSON.stringify(body) });
      const result = await response.json() as SavedGroupView | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not save this view." : "Could not save this view.");
      if (currentGroupDepartment.current !== departmentId) return;
      setSavedViews((current) => [...current.filter((view) => view.id !== result.id), result].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedSavedViewId(result.id); setSavedViewName(result.name); setFeedback(action === "rename" ? "Group view renamed." : "Group view saved.");
    } catch (reason) {
      if (currentGroupDepartment.current === departmentId) setError(reason instanceof Error ? reason.message : "Could not save this view.");
    }
    finally { setSaving(false); }
  }

  async function deleteSavedView() {
    if (groupClassificationsBusy || loadedDepartmentId !== departmentId) return;
    const view = savedViews.find((item) => item.id === selectedSavedViewId);
    if (!view) return;
    setSaving(true); setError(""); setFeedback("");
    try {
      const response = await fetch(`/api/groups/views/${view.id}`, { method: "DELETE", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken } });
      const result = await response.json() as { deleted?: boolean; error?: string };
      if (!response.ok || !result.deleted) throw new Error(result.error ?? "Could not delete this view.");
      if (currentGroupDepartment.current !== departmentId) return;
      setSavedViews((current) => current.filter((item) => item.id !== view.id)); setSelectedSavedViewId(""); setSavedViewName(""); setFeedback("Group view deleted.");
    } catch (reason) {
      if (currentGroupDepartment.current === departmentId) setError(reason instanceof Error ? reason.message : "Could not delete this view.");
    }
    finally { setSaving(false); }
  }

  function applySavedView(id: string) {
    dismissDirectoryLink();
    setNewGroupCategoryId("");
    setNewGroupAudience(emptyAudienceValues);
    const view = savedViews.find((item) => item.id === id);
    setSelectedSavedViewId(id); setMyGroupsOnly(view?.myGroupsOnly ?? false); setSourceFilter(view?.sourceFilter ?? "all"); setSavedViewName(view?.name ?? ""); setDirectorySearch(view?.searchText ?? ""); setStatusFilter(view?.statusFilter ?? "all"); setGroupTypeFilter(view?.groupTypeFilter ?? ""); setSortOrder(view?.sortOrder ?? "name_asc");
    setGroupTypeIdFilter(view?.groupTypeIdFilter ?? "");
    setSignupFilter(view?.signupFilter ?? "all");
    setTagFilter(view?.tagIds ?? []);
    setCategoryFilter(view?.categoryFilter ?? "");
    setTargetGroupFilter(view?.targetGroupFilter ?? "");
    setAgeGroupFilter(view?.ageGroupIds ?? []);
    setDisplayMode(view?.displayMode ?? "list");
    setVisibleColumns(view?.visibleColumns ?? defaultGroupColumns);
  }

  useEffect(() => {
    if (!selected) { setName(""); setDescription(""); setGroupType(""); setGroupStatus("active"); setStartsOn(""); setEndsOn(""); setEditing(false); return; }
    setName(selected.name);
    setDescription(selected.description);
    setGroupType(selected.groupType ?? "");
    setEditTypeChoice(selected.groupTypeId ?? (selected.groupType ? retainLegacyGroupType : ""));
    setGroupStatus(selected.status);
    setStartsOn(selected.startsOn ?? "");
    setEndsOn(selected.endsOn ?? "");
    setEditing(false);
  }, [selectedId, selected?.name, selected?.description, selected?.groupType, selected?.groupTypeId, selected?.status, selected?.startsOn, selected?.endsOn]);

  useEffect(() => {
    setMemberDraft(selected?.memberIds ?? []);
    setMemberDetailsDraft(Object.fromEntries((selected?.memberDetails ?? []).map(({ contactId, ...details }) => [contactId, details])));
  }, [selectedId, selected?.groupTypeId, selected?.memberIds.join(","), rosterRevision]);

  useEffect(() => {
    setMeetings([]);
    setActiveMeetingId("");
    setAttendance([]);
    if (!selected || selected.importedFrom) return;
    const controller = new AbortController();
    void fetch(`/api/groups/${selected.id}/meetings`, { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as GroupMeeting[] | { error?: string };
        if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load meetings." : "Could not load meetings.");
        setMeetings(result);
      }).catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load meetings."); });
    return () => controller.abort();
  }, [departmentId, selectedId, selected?.importedFrom]);

  useEffect(() => {
    setJoinRequests([]);
    setRequestContactIds({});
    if (!selected || !canManage || selected.importedFrom) return;
    const controller = new AbortController();
    void fetch(`/api/groups/${selected.id}/join-requests`, { headers: { "x-department-id": departmentId }, signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as GroupJoinRequest[] | { error?: string };
        if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load join requests." : "Could not load join requests.");
        setJoinRequests(result);
        setRequestContactIds(Object.fromEntries(result.flatMap((request) => {
          const matches = contacts.filter((person) => person.email?.trim().toLocaleLowerCase() === request.email.toLocaleLowerCase());
          return matches.length === 1 ? [[request.id, matches[0].id]] : [];
        })));
      }).catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load join requests."); });
    return () => controller.abort();
  }, [canManage, contacts, departmentId, selectedId, selected?.importedFrom]);

  useEffect(() => {
    setAttendance([]);
    setAttendanceBaseline(undefined);
    setAttendanceConflict(false);
    if (!activeMeetingId) return;
    const controller = new AbortController();
    setAttendanceLoading(true);
    void getGroupAttendance(activeMeetingId, departmentId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setAttendance(result.attendance);
        setAttendanceBaseline({ meetingId: activeMeetingId, departmentId, ...result });
        setMeetings((current) => current.map((meeting) => meeting.id === activeMeetingId ? { ...meeting, completedAt: result.completedAt } : meeting));
      }).catch((reason) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load attendance."); })
      .finally(() => { if (!controller.signal.aborted) setAttendanceLoading(false); });
    return () => controller.abort();
  }, [activeMeetingId, departmentId, attendanceReload]);

  const visibleContacts = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return contacts.filter((contact) => !normalized || `${contact.firstName} ${contact.lastName}`.toLocaleLowerCase().includes(normalized));
  }, [contacts, query]);

  async function saveGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (groupClassificationsBusy || loadedDepartmentId !== departmentId || groupSaveNeedsLeader) return;
    const typeChoice = editing ? editTypeChoice : newTypeChoice;
    const currentTypeId = editing ? selected?.groupTypeId : undefined;
    const sameAssignment = Boolean(editing && (typeChoice === currentTypeId || typeChoice === retainLegacyGroupType));
    if (managedTypes.ready && typeChoice && !sameAssignment && !managedTypes.types.some(type => type.id === typeChoice && !type.archivedAt)) {
      setError("Choose an active group type.");
      return;
    }
    const typeFields = managedTypes.ready
      ? sameAssignment ? {} : { groupTypeId: typeChoice || null }
      : currentTypeId ? {} : { groupType: groupType.trim() };
    setSaving(true);
    setError("");
    try {
      const response = await fetch(editing && selected ? `/api/groups/${selected.id}` : "/api/groups", {
        method: editing ? "PUT" : "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ name, description, ...typeFields, status: groupStatus, startsOn: startsOn || null, endsOn: endsOn || null,
          ...(initialLeader ? { initialLeaderContactId: initialLeader.id } : {}),
          ...(!editing && groupCategories.ready ? { categoryId: categoryNames.has(newGroupCategoryId) ? newGroupCategoryId : null } : {}),
          ...(!editing && groupAudiences.ready ? {
            targetGroupId: audienceKinds.get(newGroupAudience.targetGroupId ?? "") === "target" ? newGroupAudience.targetGroupId : null,
            ageGroupIds: newGroupAudience.ageGroupIds.filter(id => audienceKinds.get(id) === "age"),
          } : {}),
        }),
      });
      const result = await response.json() as ChurchGroup | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not save the group." : "Could not save the group.");
      if (currentGroupDepartment.current !== departmentId) return;
      if (editing) setGroups((current) => current.map((group) => group.id === result.id ? { ...group, ...result, groupType: result.groupType, groupTypeId: result.groupTypeId, groupTypeName: result.groupTypeName } : group));
      else { setGroups((current) => [...current, result].sort((a, b) => a.name.localeCompare(b.name))); setSelectedId(result.id); }
      setEditing(false);
      setNewTypeChoice("");
      setInitialLeaderId("");
      setNewGroupCategoryId("");
      setNewGroupAudience(emptyAudienceValues);
    } catch (reason) {
      if (currentGroupDepartment.current === departmentId) setError(reason instanceof Error ? reason.message : "Could not save the group.");
    }
    finally { setSaving(false); }
  }

  async function setPublicSignupEnabled(enabled: boolean) {
    if (!selected) return;
    setSignupSaving(true); setError("");
    try {
      const response = await fetch(`/api/groups/${selected.id}/public-signup`, { method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken }, body: JSON.stringify({ enabled }) });
      const result = await response.json() as { enabled?: boolean; token?: string; error?: string };
      if (!response.ok || result.enabled === undefined) throw new Error(result.error ?? "Could not update group sign-up settings.");
      await loadGroups();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update group sign-up settings."); }
    finally { setSignupSaving(false); }
  }

  async function reviewJoinRequest(joinRequest: GroupJoinRequest, decision: "approved" | "declined" | "waitlisted") {
    if (!selected || waitlistPending || memberListChanged) return;
    const matches = joinRequest.linkedApplication ? [] : contacts.filter((person) => person.email?.trim().toLocaleLowerCase() === joinRequest.email.toLocaleLowerCase());
    const contactId = joinRequest.linkedApplication ? undefined : requestContactIds[joinRequest.id] || (matches.length === 1 ? matches[0].id : undefined);
    if (decision !== "declined" && matches.length > 1 && !contactId) { setError("Choose which existing person matches this request."); return; }
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/groups/${selected.id}/join-requests/${joinRequest.id}`, {
        method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ decision, ...(decision !== "declined" && contactId ? { contactId } : {}) }),
      });
      const result = await response.json() as { status?: string; error?: string };
      if (!response.ok || result.status !== decision) throw new Error(result.error ?? "Could not update the join request.");
      setJoinRequests((current) => current.filter((item) => item.id !== joinRequest.id));
      if (decision !== "declined") {
        await loadGroups();
        setFeedback(decision === "waitlisted" ? "Application added to the membership waitlist." : translate("groups.approvedFeedback"));
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update the join request."); }
    finally { setSaving(false); }
  }

  async function copyGroupSignupLink(group: ChurchGroup) {
    if (!group.publicSignupToken) return;
    try { await navigator.clipboard.writeText(`${window.location.origin}/join-group/${group.publicSignupToken}`); setFeedback(translate("groups.linkCopied")); }
    catch { setError("Could not copy the sign-up link."); }
  }

  async function saveMembers() {
    if (!selected || waitlistPending || roleOptionsPending || rosterNeedsLeader) return;
    setSaving(true);
    setError("");
    try {
      const members = memberDraft.map(contactId => {
        const draft = memberDetailsDraft[contactId];
        return { contactId, role: draft?.role.trim() || "Member", status: draft?.status ?? "active",
          ...(draft?.joinedOn ? { joinedOn: draft.joinedOn } : {}),
          ...(draft?.groupTypeRoleId !== undefined ? { groupTypeRoleId: draft.groupTypeRoleId } : {}) };
      });
      const expectedMembers = selected.memberDetails?.map(({ contactId, role, status, joinedOn, groupTypeRoleId }) => ({
        contactId, role, status, joinedOn,
        ...(selected.groupTypeId || groupTypeRoleId ? { groupTypeRoleId: groupTypeRoleId ?? null } : {}),
      })) ?? [];
      const response = await fetch(`/api/groups/${selected.id}/members`, {
        method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ members, expectedMembers }),
      });
      const result = await response.json() as { memberIds?: string[]; memberDetails?: ChurchGroup["memberDetails"]; error?: string };
      if (!response.ok || !result.memberIds || !result.memberDetails) throw new Error(result.error ?? "Could not save group members.");
      await loadGroups();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save group members."); }
    finally { setSaving(false); }
  }

  async function createMeeting(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/groups/${selected.id}/meetings`, { method: "POST", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ date: meetingDate, title: meetingTitle.trim() }) });
      const result = await response.json() as GroupMeeting | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not create the meeting." : "Could not create the meeting.");
      setActiveMeetingId(result.id);
      setMeetingTitle("");
      const listResponse = await fetch(`/api/groups/${selected.id}/meetings`, { headers: { "x-department-id": departmentId } });
      const list = await listResponse.json() as GroupMeeting[];
      if (listResponse.ok && Array.isArray(list)) setMeetings(list);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create the meeting."); }
    finally { setSaving(false); }
  }

  async function saveAttendance() {
    if (!activeAttendance || activeAttendance.completedAt || attendanceLoading || attendanceSaving || !attendanceChanges.length) return;
    setAttendanceSaving(true);
    setAttendanceConflict(false);
    setError("");
    try {
      const response = await fetch(groupAttendanceUrl(activeMeetingId), {
        method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ attendance: attendanceChanges }),
      });
      const result = await response.json() as { saved?: boolean; error?: string };
      if (currentAttendanceScope.current !== attendanceScope) return;
      if (response.status === 409) setAttendanceConflict(true);
      if (!response.ok || !result.saved) throw new Error(result.error ?? "Could not save attendance.");
      let resultAfterSave: GroupAttendanceSnapshot;
      try { resultAfterSave = await getGroupAttendance(activeMeetingId, departmentId); }
      catch {
        if (currentAttendanceScope.current !== attendanceScope) return;
        setAttendanceConflict(true);
        throw new Error("Attendance was saved. Reload to see the latest roster.");
      }
      if (currentAttendanceScope.current !== attendanceScope) return;
      setAttendance(resultAfterSave.attendance);
      setAttendanceBaseline({ meetingId: activeMeetingId, departmentId, ...resultAfterSave });
      setMeetings((current) => current.map((meeting) => meeting.id === activeMeetingId ? {
        ...meeting,
        completedAt: resultAfterSave.completedAt,
        presentCount: resultAfterSave.attendance.filter((entry) => entry.status === "present").length,
      } : meeting));
    } catch (reason) {
      if (currentAttendanceScope.current === attendanceScope) setError(reason instanceof Error ? reason.message : "Could not save attendance.");
    } finally { setAttendanceSaving(false); }
  }

  async function changeMeetingCompletion(feedback?: CompletionFeedbackDraft) {
    if (!activeAttendance || attendanceLoading || attendanceSaving || attendanceChanges.length) return false;
    setAttendanceSaving(true);
    setError("");
    try {
      const completedAt = await setGroupAttendanceCompletion(activeMeetingId, departmentId, csrfToken, activeAttendance.completedAt, feedback);
      if (currentAttendanceScope.current !== attendanceScope) return false;
      setAttendanceBaseline({ ...activeAttendance, completedAt });
      setMeetings((current) => current.map((meeting) => meeting.id === activeMeetingId ? { ...meeting, completedAt } : meeting));
      setAttendanceReload((current) => current + 1);
      return true;
    } catch (reason) {
      if (currentAttendanceScope.current !== attendanceScope) return false;
      setError(reason instanceof Error ? reason.message : "Could not change group meeting completion.");
      if (!feedback) setAttendanceConflict(true);
      return false;
    } finally {
      setAttendanceSaving(false);
    }
  }

  function downloadGroupAttendance() {
    const meeting = meetings.find((item) => item.id === activeMeetingId);
    if (!selected || !meeting || attendance.length === 0) return;
    const rows = [
      [translate("groups.name"), translate("groups.meeting"), translate("groups.meetingDate"), translate("events.firstName"), translate("events.lastName"), translate("groups.attendance")],
      ...attendance.map((entry) => [selected.name, meeting.title, formatUserDate(meeting.date), entry.firstName, entry.lastName, translate(`groups.${entry.status}` as "groups.present" | "groups.absent" | "groups.excused")]),
    ];
    downloadCsv(rows, `group-attendance-${meeting.date}.csv`);
  }

  function downloadGroupDirectory(selectedOnly = false) {
    const rows = selectedOnly ? selectedDirectoryGroups : visibleGroups;
    if (loading || loadedDepartmentId !== departmentId || rows.length === 0) return;
    downloadCsv([
      [translate("groups.name"), ...displayedColumns.map(({ label }) => label)],
      ...rows.map((group) => [group.name, ...displayedColumns.map(({ value }) => value(group) ?? "")]),
    ], selectedOnly ? "groups-selected.csv" : "groups-directory.csv");
  }

  async function deleteGroup(group: ChurchGroup) {
    if (!window.confirm(translate("groups.deleteConfirm").replace("{name}", group.name))) return;
    try {
      const response = await fetch(`/api/groups/${group.id}`, { method: "DELETE", headers: { "x-department-id": departmentId } });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not delete the group.");
      setGroups((current) => current.filter((item) => item.id !== group.id));
      if (selectedId === group.id) setSelectedId(groups.find((item) => item.id !== group.id)?.id ?? "");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete the group."); }
  }

  return <>
    <div className={`demo-notice ${error ? "demo-notice-error" : ""}`}><span className="demo-dot" />{error ? translateModuleMessage("core-groups", getActiveLanguage(), error) : feedback || translate("groups.notice").replace("{place}", translate(departmentId ? "groups.yourChurch" : "groups.thisSite"))}{error && <button className="event-retry" type="button" onClick={() => void loadGroups()}>{translate("groups.tryAgain")}</button>}</div>
    <section className="page-heading"><div><div className="eyebrow">{translate("groups.eyebrow")}</div><h1>{translate("groups.title")}</h1><p className="page-subtitle">{translate("groups.subtitle")}</p></div>{canManage && !pendingDirectoryLink && !unavailableDirectoryLink && <button className="button button-primary" type="button" onClick={() => startNewGroup(groupTypeIdFilter && managedTypes.types.some(type => type.id === groupTypeIdFilter && !type.archivedAt) ? groupTypeIdFilter : "")}><Plus size={17} />{" "}{translate("groups.new")}</button>}</section>
    {canManageSite && !pendingDirectoryLink && !unavailableDirectoryLink && <>
      <WebsiteGroupsSettings departmentId={departmentId} csrfToken={csrfToken} language={getActiveLanguage()} />
      {onOpenGroupSource && <WebsiteGroupPreviews departmentId={departmentId} csrfToken={csrfToken}
        language={getActiveLanguage()} onOpenSource={onOpenGroupSource} />}
      <WebsiteManualGroups departmentId={departmentId} csrfToken={csrfToken} language={getActiveLanguage()} />
    </>}
    {pendingDirectoryLink || unavailableDirectoryLink ? <section className="directory-card">
      <p role="status">{pendingDirectoryLink ? "Loading the group directory filter…" : "This group directory filter is unavailable."}</p>
      <button type="button" className="button button-secondary" onClick={dismissDirectoryLink}>Show group directory</button>
    </section> : <section className="community-groups-layout">
      <section className="directory-card community-group-list"><div className="directory-heading"><div><h2>{translate("groups.listTitle")}</h2><p>{(visibleGroups.length === 1 ? translate("groups.countOne") : translate("groups.count")).replace("{count}", String(visibleGroups.length))}</p></div></div>
        {groupFavorites.ready && loadedDepartmentId === departmentId && <GroupFavoritesShelf key={departmentId + ":" + accountId}
          groups={groups} {...groupFavorites} onOpen={openGroupDetails} onChange={groupFavorites.change} />}
        {!detailsGroup && groupFavorites.error && <p role="alert">{groupFavorites.error}</p>}
        {managedTypes.ready && !groupTypeIdFilter && <GroupTypesDirectory departmentId={departmentId} types={managedTypes.types}
          groups={groups} onOpenGroup={openGroupDetails} onCreateGroup={canManage ? startNewGroup : undefined} />}
        {managedTypes.ready && canManage && <GroupTypeCatalog key={departmentId + ":" + accountId} {...managedTypes}
          postPolicyCsrfToken={onOpenGroupPosts ? csrfToken : undefined}
          departmentId={departmentId} busy={classificationControlsDisabled || memberListChanged} />}
        {!managedTypes.ready && managedTypes.error && <p role="alert">{managedTypes.error}</p>}
        <div className="community-group-directory-tools" onChange={dismissDirectoryLink}><label className="search-field"><Search size={15} /><input type="search" value={directorySearch} onChange={(event) => { setDirectorySearch(event.target.value); }} placeholder={groupAudiences.ready ? "Search groups by name or details" : groupCategories.ready ? "Search groups by name, type, category or description" : "Search groups by name, type or description"}
          aria-label={groupAudiences.ready ? "Search groups by name or details" : groupCategories.ready ? "Search groups by name, type, category or description" : "Search groups by name, type or description"} /></label><label><input type="checkbox" checked={myGroupsOnly} onChange={(event) => setMyGroupsOnly(event.target.checked)} /> My groups only</label><label className="community-group-status-filter">Group status<select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value as GroupStatusFilter); }}><option value="all">All statuses</option>{availableStatuses.map((status) => <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>)}</select></label><label className="community-group-status-filter">Group type<select value={groupTypeIdFilter ? "type:" + groupTypeIdFilter : groupTypeFilter ? "legacy:" + groupTypeFilter : ""} onChange={(event) => {
          const value = event.target.value;
          setGroupTypeIdFilter(value.startsWith("type:") ? value.slice(5) : "");
          setGroupTypeFilter(value.startsWith("legacy:") ? value.slice(7) : "");
        }}>
          <option value="">All types</option>
          {managedTypes.types.map(type => <option key={type.id} value={"type:" + type.id}>{type.name}{type.archivedAt ? " (archived)" : ""}</option>)}
          {groupTypeIdFilter && !typeNames.has(groupTypeIdFilter) && <option value={"type:" + groupTypeIdFilter}>Unavailable group type</option>}
          {availableGroupTypes.map(type => <option key={type} value={"legacy:" + type}>{type}{managedTypes.types.some(item => item.legacyLabel === type) ? " (existing label)" : ""}</option>)}
        </select></label><label className="community-group-status-filter">Group source<select value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value as GroupSourceFilter)}><option value="all">All sources</option><option value="local">Local</option><option value="churchtools">ChurchTools</option><option value="elvanto">Elvanto</option></select></label><label className="community-group-status-filter">Sort groups<select value={sortOrder} onChange={(event) => { setSortOrder(event.target.value as GroupSortOrder); }}><option value="name_asc">Name A–Z</option><option value="name_desc">Name Z–A</option><option value="members_desc">Most members</option><option value="start_desc">Newest start date</option>{groupCategories.ready && <option value="category_asc">Category A–Z</option>}</select></label>
          {groupCategories.ready && <label className="community-group-status-filter">Group category<select value={availableCategoryFilter} onChange={event => setCategoryFilter(event.target.value)}>
            <option value="">All categories</option><option value="uncategorized">Uncategorized</option>
            {groupCategories.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select></label>}
        </div>
        <label className="community-group-status-filter">Public signup<select value={signupFilter} onChange={event => {
          dismissDirectoryLink();
          const value = event.target.value;
          setSignupFilter(isGroupSignupState(value) ? value : "all");
        }}>
          <option value="all">All signup states</option>
          {Object.entries(groupSignupStateLabels).map(([state, label]) => <option key={state} value={state}>{label}</option>)}
        </select></label>
        {groupAudiences.ready && <GroupAudienceFilters audiences={groupAudiences.audiences} target={activeTargetFilter} ages={activeAgeFilter}
          onTargetChange={id => { dismissDirectoryLink(); setTargetGroupFilter(id); }}
          onAgesChange={ids => { dismissDirectoryLink(); setAgeGroupFilter(ids); }} />}
        <GroupTagFilter tags={groupTags.tags} selectedIds={availableTagFilter} onChange={ids => { dismissDirectoryLink(); setTagFilter(ids); }} />
        {directoryLinkChoices.length > 0 && <GroupDirectoryLinks key={departmentId} departmentId={departmentId} choices={directoryLinkChoices} />}
        {canManage && groupTags.ready && <GroupTagCatalog key={departmentId} {...groupTags} busy={classificationControlsDisabled} />}
        {canManage && groupCategories.ready && <GroupCategoryCatalog key={`category-catalog:${departmentId}`} {...groupCategories} busy={classificationControlsDisabled} />}
        {canManage && groupAudiences.ready && <>
          <GroupAudienceCatalog key={departmentId + ":target"} {...groupAudiences} audienceKind="target" busy={classificationControlsDisabled} />
          <GroupAudienceCatalog key={departmentId + ":age"} {...groupAudiences} audienceKind="age" busy={classificationControlsDisabled} />
        </>}
        {canManage && <GroupInfoSettings departmentId={departmentId} accountId={accountId} csrfToken={csrfToken}
          onChange={() => setGroupInfoCatalogRevision(revision => revision + 1)} />}
        {!detailsGroup && <>{groupTagFeedback}{groupCategoryFeedback}{groupAudienceFeedback}</>}
        <div className="community-saved-group-views"><select aria-label="Load a saved group view" value={selectedSavedViewId} onChange={(event) => applySavedView(event.target.value)}><option value="">Saved views</option>{savedViews.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}</select><input value={savedViewName} maxLength={80} onChange={(event) => setSavedViewName(event.target.value)} placeholder="View name" aria-label="Saved view name" /><button className="button button-secondary" type="button" disabled={saving || groupClassificationsBusy || !savedViewName.trim()} onClick={() => void saveDirectoryView()}>{saving ? "Saving..." : "Save view"}</button>{selectedSavedViewId && <><button className="button button-secondary" type="button" disabled={saving || groupClassificationsBusy || !savedViewName.trim()} onClick={() => void saveDirectoryView("update")}>Update view</button><button className="button button-secondary" type="button" disabled={saving || groupClassificationsBusy || !savedViewName.trim()} onClick={() => void saveDirectoryView("rename")}>Rename</button><button className="button button-secondary" type="button" disabled={saving || groupClassificationsBusy} onClick={() => void deleteSavedView()}>Delete</button></>}</div>
        <div className="community-group-directory-tools">
          <button className="button button-secondary" type="button" disabled={loading || loadedDepartmentId !== departmentId || visibleGroups.length === 0} onClick={() => downloadGroupDirectory()}><Download size={14} />Export directory CSV</button>
          {canManage && groupAudiences.ready && displayMode === "table" && loadedDepartmentId === departmentId && selectedDirectoryGroups.length > 0 && <GroupBulkAudiences
            key={departmentId + ":audiences"} {...groupAudiences} busy={classificationControlsDisabled || loading} groups={selectedDirectoryGroups.map(group => ({
              groupId: group.id, expectedTargetGroupId: group.targetGroupId ?? null, expectedAgeGroupIds: group.ageGroupIds ?? [],
            }))} />}
          {canManage && groupCategories.ready && displayMode === "table" && loadedDepartmentId === departmentId && selectedDirectoryGroups.length > 0 && <GroupBulkCategory
            key={departmentId} {...groupCategories} busy={classificationControlsDisabled || loading}
            groups={selectedDirectoryGroups.map(group => ({ groupId: group.id, expectedCategoryId: group.categoryId ?? null }))} />}
          {displayMode === "table" && loadedDepartmentId === departmentId && selectedDirectoryGroups.length > 0 && <>
            <button className="button button-secondary" type="button" disabled={loading} onClick={() => downloadGroupDirectory(true)}>
              <Download size={14} />Export selected ({selectedDirectoryGroups.length})
            </button>
            <button className="button button-secondary" type="button" onClick={() => setDirectorySelection(new Set())}>Clear selection</button>
          </>}
            {canManage && displayMode === "table" && loadedDepartmentId === departmentId && selectedDirectoryGroups.length > 0 && <form className="community-inline-actions" onSubmit={updateSelectedGroupLifecycle}>
              <label>Change group status<select value={bulkLifecycleStatus} disabled={bulkSaving} onChange={event => setBulkLifecycleStatus(event.target.value as typeof bulkLifecycleStatus)}>
                <option value="">Choose status</option><option value="active">Active</option><option value="archived">Archived</option>
              </select></label>
              <button type="submit" className="button button-secondary" disabled={!bulkLifecycleStatus || bulkSaving || selectedDirectoryGroups.length > 100 || selectedDirectoryGroups.some(group => group.importedFrom)}>
                Update selected group status
              </button>
              {selectedDirectoryGroups.some(group => group.importedFrom) && <p>Select local groups only.</p>}
              {selectedDirectoryGroups.length > 100 && <p>Select up to 100 groups.</p>}
            </form>}
            {statusNotice && <p role="status">{statusNotice}</p>}
          <label className="community-group-status-filter">Layout
            <select value={displayMode} onChange={(event) => { setDisplayMode(event.target.value === "map" ? "map" : event.target.value === "table" ? "table" : "list"); }}>
              <option value="list">List</option><option value="table">Table</option><option value="map">Map</option>
            </select>
          </label>
          {displayMode === "table" && <details>
            <summary>Columns</summary>
            {groupColumns.map(({ key, label }) => <label className="community-group-status-filter" key={key}>
              <input type="checkbox" checked={visibleColumns.includes(key)} onChange={(event) => {
                const isChecked = event.target.checked;
                setVisibleColumns((current) => isChecked ? [...current, key] : current.filter((column) => column !== key));
              }} />{label}
            </label>)}
          </details>}
        </div>
        {canManage && !loading && localVisibleGroups.length > 0 && <details>
          <summary>Change group types in bulk</summary>
          <form className="community-group-form" onSubmit={(event) => void updateSelectedGroupTypes(event)}>
            <label>Groups to update <span className="optional-label">Select up to 100</span>
              <select multiple size={Math.min(6, Math.max(2, localVisibleGroups.length))} value={bulkSelectedIds} disabled={bulkSaving}
                onChange={(event) => setBulkSelection(Array.from(event.target.selectedOptions, (option) => option.value))}>
                {localVisibleGroups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </select>
            </label>
            {managedTypes.ready ? <GroupTypePicker types={managedTypes.types} label="New type" value={bulkType} onChange={setBulkType} disabled={classificationControlsDisabled} />
              : <label>New type <span className="optional-label">Leave blank to clear</span>
                <input value={bulkType} maxLength={80} disabled={bulkSaving} onChange={(event) => setBulkType(event.target.value)} />
              </label>}
            <button className="button button-secondary" type="submit" disabled={bulkSaving || !bulkSelectedIds.length || bulkSelectedIds.length > 100}>
              Update type for {bulkSelectedIds.length} groups
            </button>
          </form>
        </details>}
        {displayMode === "map" && !loading && loadedDepartmentId === departmentId && <GroupDirectoryMap key={departmentId}
          groups={visibleGroups} onGroup={(group) => { openGroupDetails(group); }} />}
        {loading ? <p className="community-empty">{translate("groups.loading")}</p> : visibleGroups.length ? displayMode === "table" ? (
          <div className="table-scroll">
            <table className="people-table" aria-label="Groups directory">
              <thead><tr><th scope="col"><input type="checkbox" aria-label="Select all groups on this page"
                disabled={loading || loadedDepartmentId !== departmentId} checked={selectedOnPage === pageGroups.length}
                ref={(input) => { if (input) input.indeterminate = selectedOnPage > 0 && selectedOnPage < pageGroups.length; }}
                onChange={(event) => selectDirectoryRows(pageGroups, event.target.checked)} />
              </th><th scope="col">Group</th>{displayedColumns.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
              <tbody>{pageGroups.map((group) => <tr key={group.id}>
                <td><input type="checkbox" aria-label={"Select " + group.name}
                  disabled={loading || loadedDepartmentId !== departmentId} checked={directorySelection.has(group.id)}
                  onChange={(event) => selectDirectoryRows([group], event.target.checked)} /></td>
                <td><div className="group-favorite-card">
                    <button type="button" className="button button-secondary" onClick={() => openGroupDetails(group)}>{group.name}</button>
                    {favoriteGroupControl(group)}
                  </div>
                  {categoryNames.has(group.categoryId ?? "") && <div data-no-translate>{categoryNames.get(group.categoryId ?? "")}</div>}
                  <GroupTagChips tags={groupTags.tags} tagIds={group.tagIds} />
                  <GroupAudienceLabels labels={audienceNames} {...groupAudienceValues(group)} />
                  {publicSignupState(group) !== "disabled" && <small>{groupSignupStateLabels[publicSignupState(group)]}</small>}
                </td>
                {displayedColumns.map(({ key, value }) => <td key={key}>{value(group) ?? "—"}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        ) : <div className="community-group-options">{pageGroups.map((group) => <div className="group-favorite-card" key={group.id}><button type="button" className={`community-group-option${selectedId === group.id ? " is-active" : ""}`} onClick={() => { openGroupDetails(group); }}><span className="community-group-icon"><ContactRound size={17} /></span><span><strong>{group.name}</strong><small>{groupTypeLabel(group) ? `${groupTypeLabel(group)} · ` : ""}{group.memberCount} {group.memberCount === 1 ? translate("groups.person") : translate("groups.people")} · {group.status}</small>{categoryNames.has(group.categoryId ?? "") && <small data-no-translate>{categoryNames.get(group.categoryId ?? "")}</small>}{publicSignupState(group) !== "disabled" && <small>{groupSignupStateLabels[publicSignupState(group)]}</small>}<GroupTagChips tags={groupTags.tags} tagIds={group.tagIds} /><GroupAudienceLabels labels={audienceNames} {...groupAudienceValues(group)} /></span></button>{favoriteGroupControl(group)}</div>)}</div> : <p className="community-empty">{((directorySearch || statusFilter !== "all" || signupFilter !== "all" || groupTypeFilter || groupTypeIdFilter || sourceFilter !== "all" || myGroupsOnly || availableTagFilter.length || availableCategoryFilter || activeAgeFilter.length || activeTargetFilter) ? "No groups match these filters." : translate("groups.none"))}</p>}
        {!loading && loadedDepartmentId === departmentId && directoryPageCount > 1 && <nav className="table-footer" aria-label="Groups directory pages">
          <span aria-live="polite">Showing {directoryOffset + 1}–{directoryOffset + pageGroups.length} of {visibleGroups.length} groups</span>
          <div className="form-actions">
            <button className="button button-secondary" type="button" disabled={directoryPage <= 1} onClick={() => changeDirectoryPage(directoryPage - 1)}>Previous</button>
            <span>Page {directoryPage} of {directoryPageCount}</span>
            <button className="button button-secondary" type="button" disabled={directoryPage >= directoryPageCount} onClick={() => changeDirectoryPage(directoryPage + 1)}>Next</button>
          </div>
        </nav>}
      </section>
      <section className="directory-card community-group-detail">
        {selected ? <>
          <div className="directory-heading"><div><h2>{selected.name}</h2><p>{selected.importedFrom ? translate("groups.importedReadOnly") : selected.description || translate("groups.descriptionFallback")}</p><small className="community-group-lifecycle">{groupTypeLabel(selected) ? `${groupTypeLabel(selected)} · ` : ""}{selected.status}{selected.startsOn ? ` · starts ${formatUserDate(selected.startsOn)}` : ""}{selected.endsOn ? ` · ends ${formatUserDate(selected.endsOn)}` : ""}</small></div>{canManage && !selected.importedFrom && <div className="community-inline-actions"><button className="button button-secondary" type="button" onClick={() => setEditing((current) => !current)}><Pencil size={14} />{editing ? translate("groups.cancelEdit") : translate("groups.edit")}</button><button className="button button-danger" type="button" onClick={() => void deleteGroup(selected)}><Trash2 size={14} />{translate("groups.delete")}</button></div>}</div>
          {!detailsGroup && favoriteGroupControl(selected)}
          {!detailsGroup && loadedDepartmentId === departmentId && onOpenGroupPosts &&
            <div className="community-inline-actions">
              <button className="button button-secondary" type="button" onClick={() => onOpenGroupPosts(selected.id)}>Posts</button>
            </div>}
          {!detailsGroup && loadedDepartmentId === departmentId && onOpenGroupPosts &&
            <GroupPostPolicySettings key={`posts:${selected.id}`} departmentId={departmentId}
              scope="group" targetId={selected.id} csrfToken={csrfToken} />}
          {!detailsGroup && <p>{groupSignupStateLabels[publicSignupState(selected)]}</p>}
          {groupAudiences.ready && loadedDepartmentId === departmentId && !detailsGroup && <>
            <GroupAudienceLabels labels={audienceNames} {...groupAudienceValues(selected)} details />
            {canManage && <GroupAudienceOverview key={selected.id + ":audiences"} {...groupAudiences}
              value={groupAudienceValues(selected)} groupId={selected.id} busy={classificationControlsDisabled} />}
          </>}
          {groupCategories.ready && loadedDepartmentId === departmentId && !detailsGroup && <GroupCategoryOverview
            key={`category:${selected.id}`} {...groupCategories} busy={classificationControlsDisabled} groupId={selected.id} categoryId={selected.categoryId ?? null} canManage={canManage} />}
          {groupTags.ready && loadedDepartmentId === departmentId && !detailsGroup && <GroupTagOverview
            key={selected.id} {...groupTags} busy={classificationControlsDisabled} groupId={selected.id} tagIds={selected.tagIds} canManage={canManage} />}
          {loadedDepartmentId === departmentId && !detailsGroup && !loadingDirectNote && !groupNoteTarget && <GroupInfoPanel
            departmentId={departmentId} accountId={accountId} groupId={selected.id} csrfToken={csrfToken} catalogRevision={groupInfoCatalogRevision} />}
          {groupNotesEnabled && loadedDepartmentId === departmentId && !detailsGroup && !loadingDirectNote && !groupNoteTarget && <GroupNotesPanel
            departmentId={departmentId} groupId={selected.id} csrfToken={csrfToken} language={getActiveLanguage()} />}
          {loadedDepartmentId === departmentId && !detailsGroup && onOpenCalendarAppointment && <GroupSignupAppointments
            key={departmentId + ":" + selected.id} departmentId={departmentId} groupId={selected.id} onOpen={onOpenCalendarAppointment}
            assignmentCsrfToken={canManage && canAssignCalendarSignup && !selected.importedFrom && ["active", "draft"].includes(selected.status ?? "active") ? csrfToken : undefined} />}
          {loadedDepartmentId === departmentId && selected.meetingPlace && <GroupMeetingPlaceDetails place={selected.meetingPlace} />}
          {canManage && !selected.importedFrom && selected.status !== "archived" && loadedDepartmentId === departmentId && <GroupMeetingPlaceEditor
            key={departmentId + ":" + selected.id} groupId={selected.id} initial={selected.meetingPlace}
            departmentId={departmentId} csrfToken={csrfToken} onSaved={loadGroups}
            signupToken={selected.publicSignupEnabled ? selected.publicSignupToken : undefined}
            isPublic={selected.publicMeetingPlace === true} />}
          {canManage && !selected.importedFrom && selected.status !== "archived" && loadedDepartmentId === departmentId && <GroupMeetingPinEditor
            key={departmentId + ":" + selected.id} group={selected} departmentId={departmentId} csrfToken={csrfToken} onSaved={loadGroups} />}
          {canManage && !selected.importedFrom && loadedDepartmentId === departmentId && <GroupDuplicateForm
            key={departmentId + ":" + selected.id} groupId={selected.id} groupName={selected.name} departmentId={departmentId} csrfToken={csrfToken}
            onCreated={async id => {
              if (currentGroupDepartment.current !== departmentId) return;
              setDirectorySearch("");
              setStatusFilter("all");
              setSignupFilter("all");
              setSourceFilter("all");
              setGroupTypeFilter("");
              setGroupTypeIdFilter("");
              setMyGroupsOnly(false);
              setSelectedSavedViewId("");
              closeGroupDetails();
              setEditing(false);
              await loadGroups();
              if (currentGroupDepartment.current === departmentId) setSelectedId(id);
            }}/>}
          {onOpenGroupPeople && loadedDepartmentId === departmentId && selected.status === "active" && <button className="button button-secondary"
            type="button" onClick={() => onOpenGroupPeople(selected.id)}>Open active members in People</button>}
          {canManage && editing && <form className="community-group-form" onSubmit={saveGroup}>
            <label>{translate("groups.name")}<input required maxLength={120} value={name} onChange={event => setName(event.target.value)} /></label>
            <label>{translate("groups.description")}<textarea rows={2} maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} /></label>
            {managedTypes.ready ? <GroupTypePicker types={managedTypes.types} value={editTypeChoice} onChange={setEditTypeChoice}
              legacyLabel={!selected.groupTypeId ? selected.groupType : undefined} disabled={classificationControlsDisabled} />
              : <label>Group type <span className="optional-label">optional</span>
                <input maxLength={80} value={groupType} onChange={event => setGroupType(event.target.value)} placeholder="Youth, small group, ministry" />
              </label>}
            <GroupLifecyclePicker value={groupStatus} onChange={setGroupStatus} />
            <label>Start date <span className="optional-label">optional</span><input type="date" value={startsOn} onChange={event => setStartsOn(event.target.value)} /></label>
            <label>End date <span className="optional-label">optional</span><input type="date" value={endsOn} onChange={event => setEndsOn(event.target.value)} min={startsOn || undefined} /></label>
            {groupSaveNeedsLeader && <p className="community-group-form-note" role="status">
              Save an active leader in the group roster before activating this group or assigning this type to an active group.
            </p>}
            <button className="button button-primary" type="submit" disabled={saving || groupSaveNeedsLeader}><Check size={15} />{translate("groups.save")}</button>
          </form>}
          {canManage && !selected.importedFrom && <section className="group-public-signup"><div className="community-members-heading"><div><h3>{translate("groups.publicSignup")}</h3><p>{translate("groups.publicSignupHelp")}</p></div><label className="group-public-signup-toggle"><input type="checkbox" checked={Boolean(selected.publicSignupEnabled)} disabled={signupSaving || selected.status !== "active"} onChange={(event) => void setPublicSignupEnabled(event.target.checked)} /><span>{selected.publicSignupEnabled ? translate("groups.enabled") : translate("groups.off")}</span></label></div>{selected.status !== "active" && <p className="community-empty">Public signup is available for active groups only.</p>}{selected.publicSignupEnabled && selected.publicSignupToken && <div className="group-public-signup-link"><code>{window.location.origin}/join-group/{selected.publicSignupToken}</code><button className="button button-secondary" type="button" onClick={() => void copyGroupSignupLink(selected)}><Link2 size={14} />{translate("groups.copyLink")}</button></div>}
          {selected.status === "active" && selected.publicSignupEnabled && selected.publicSignupToken && !selected.importedFrom &&
            <GroupSignupQr key={selected.id + ":" + selected.publicSignupToken} departmentId={departmentId} groupId={selected.id} />}</section>}
          {canManage && !selected.importedFrom && loadedDepartmentId === departmentId && <GroupSignupFormEditor
            key={departmentId + ":" + selected.id} departmentId={departmentId} groupId={selected.id} csrfToken={csrfToken} onSaved={() => void loadGroups()}
          />}
          {canManage && !selected.importedFrom && loadedDepartmentId === departmentId && <GroupTypeHistory key={departmentId + ":" + selected.id} departmentId={departmentId} groupId={selected.id} groupType={selected.groupType} />}
          {canManage && !selected.importedFrom && <section className="group-join-requests"><div className="community-members-heading"><div><h3>{translate("groups.joinRequests")}</h3><p>{translate("groups.waitingReview").replace("{count}", String(joinRequests.length))}</p></div></div>{joinRequests.length ? <div className="group-join-request-list">{joinRequests.map((joinRequest) => {
            const matches = joinRequest.linkedApplication ? [] : contacts.filter((person) => person.email?.trim().toLocaleLowerCase() === joinRequest.email.toLocaleLowerCase());
            return <article className="group-join-request" key={joinRequest.id}><div><strong>{joinRequest.firstName} {joinRequest.lastName}</strong><small>{joinRequest.email} · {formatUserDate(joinRequest.createdAt, true)}</small><small>New membership role: {joinRequest.defaultRole ?? "Member"}</small></div><SignupConsentEvidenceDetails evidence={joinRequest.consentEvidence} language={getActiveLanguage()} existingMatch={joinRequest.linkedApplication || matches.length>0} />{joinRequest.answers && joinRequest.answers.length > 0 && <dl>
              {joinRequest.answers.map((answer) => <div key={answer.questionId}><dt>{answer.label}</dt><dd>{answer.value}</dd></div>)}
            </dl>}{matches.length > 1 && <label>{translate("groups.matchPerson")}<select value={requestContactIds[joinRequest.id] ?? ""} onChange={(event) => setRequestContactIds((current) => ({ ...current, [joinRequest.id]: event.target.value }))}><option value="">{translate("groups.choosePerson")}</option>{matches.map((person) => <option key={person.id} value={person.id}>{person.firstName} {person.lastName}</option>)}</select></label>}{joinRequest.linkedApplication ? <small>{translate("groups.linkedApplicant")}</small> : matches.length === 0 && <small>Approving or waitlisting creates a visitor record if no existing person matches.</small>}<div className="group-join-request-actions"><button className="button button-secondary" type="button" disabled={saving || waitlistPending || memberListChanged} onClick={() => void reviewJoinRequest(joinRequest, "declined")}>{translate("groups.decline")}</button><button className="button button-secondary" type="button"
              disabled={saving || waitlistPending || memberListChanged || (matches.length > 1 && !requestContactIds[joinRequest.id])}
              onClick={() => void reviewJoinRequest(joinRequest, "waitlisted")}>Add to waitlist</button><button className="button button-primary" type="button" disabled={saving || waitlistPending || memberListChanged || (matches.length > 1 && !requestContactIds[joinRequest.id])} onClick={() => void reviewJoinRequest(joinRequest, "approved")}><Check size={14} />{translate("groups.approve")}</button></div></article>;
          })}</div> : <p className="community-empty">{translate("groups.noJoinRequests")}</p>}</section>}
          <div className="community-members-heading"><div><h3>{translate("groups.members")}</h3><p>{translate("groups.personCount").replace("{count}", String(selected.memberCount))}{selected.importedFrom ? translate("groups.managedInChurchTools") : ""}</p></div>{canManage && !selected.importedFrom && <button className="button button-primary" type="button" disabled={saving || waitlistPending || roleOptionsPending || !memberListChanged || rosterNeedsLeader} onClick={() => void saveMembers()}><Check size={15} />{translate("groups.saveMembers")}</button>}</div>
          {canManage && rosterNeedsLeader && <p role="status">Keep at least one active leader in this group.</p>}
          {canManage && !selected.importedFrom && <label className="search-field community-member-search"><Search size={15} /><input aria-label={translate("groups.searchPeople")} placeholder={translate("groups.searchPeople")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>}
          {selected.importedFrom ? <p className="community-empty">{translate("groups.importedMemberships")}</p> : contacts.length ? <div className="community-member-list">{visibleContacts.map((person) => {
            const isMember = memberDraft.includes(person.id);
            const original = selected.memberDetails?.find(member => member.contactId === person.id);
            const details = memberDetailsDraft[person.id] ?? original ?? { ...groupTypeDefaultRole(roleOptions), status: "active" as const };
            const personName = `${person.firstName} ${person.lastName}`;
            const controlsDisabled = saving || waitlistPending || roleOptionsPending;
            const changeDetails = (change: Partial<typeof details>) =>
              setMemberDetailsDraft(current => ({ ...current, [person.id]: { ...details, ...change } }));
            return <div className="community-member-row group-member-details-row" key={person.id}>
              <input type="checkbox" aria-label={translate(isMember ? "groups.removePerson" : "groups.addPerson").replace("{name}", personName)}
                checked={isMember} disabled={!canManage || controlsDisabled} onChange={event => {
                  if (event.target.checked) {
                    setMemberDraft(current => [...current, person.id]);
                    setMemberDetailsDraft(current => ({ ...current, [person.id]: current[person.id] ?? original
                      ?? { ...groupTypeDefaultRole(roleOptions), status: "active" } }));
                  } else setMemberDraft(current => current.filter(id => id !== person.id));
                }} />
              <span className="community-member-avatar">{person.firstName[0]}{person.lastName[0]}</span>
              <span className="group-member-person"><strong>{personName}</strong>
                <small>{person.status === "member" ? translate("groups.member") : translate("groups.visitor")}</small>
              </span>
              {isMember && <div className="group-membership-controls">
                {canManage ? <>
                  <GroupMemberRolePicker label={translate("groups.roleFor").replace("{name}", personName)} roles={roleOptions}
                    value={details} disabled={controlsDisabled}
                    onChange={role => changeDetails({ ...role, groupTypeRoleName: role.groupTypeRoleName })} />
                  <select aria-label={translate("groups.statusFor").replace("{name}", personName)} value={details.status}
                    disabled={controlsDisabled} onChange={event => changeDetails({ status: event.target.value as typeof details.status })}>
                    <option value="active">{translate("groups.active")}</option>
                    <option value="paused">{translate("groups.paused")}</option>
                    <option value="waitlist">{translate("groups.waitlist")}</option>
                  </select>
                  <input type="date" aria-label={translate("groups.joinDateFor").replace("{name}", personName)}
                    value={details.joinedOn ?? ""} disabled={controlsDisabled}
                    onChange={event => changeDetails({ joinedOn: event.target.value || undefined })} />
                </> : <small data-no-translate>{details.groupTypeRoleName ?? details.role} · {details.status}</small>}
              </div>}
            </div>;
          })}</div> : <p className="community-empty">{translate("groups.addPeopleFirst")}</p>}
          {canManage && loadedDepartmentId === departmentId && !selected.importedFrom && <GroupWaitlist
            key={departmentId + ":" + selected.id} departmentId={departmentId} groupId={selected.id} csrfToken={csrfToken}
            rosterRevision={rosterRevision} disabled={saving || memberListChanged}
            onPending={(pending) => setWaitlistPendingScope((scope) => pending ? waitlistScope : scope === waitlistScope ? "" : scope)} onChanged={loadGroups}
          />}
          {!selected.importedFrom && <section className="group-attendance-section" aria-labelledby="group-attendance-title">
            <div className="community-members-heading"><div><h3 id="group-attendance-title">{translate("groups.attendance")}</h3><p>{translate("groups.attendanceHelp")}</p></div></div>
            {canManage && <form className="group-meeting-form" onSubmit={(event) => void createMeeting(event)}><label>{translate("groups.meetingDate")}<input type="date" required value={meetingDate} onChange={(event) => setMeetingDate(event.target.value)} /></label><label>{translate("groups.meetingName")} <span className="optional-label">{translate("groups.optional")}</span><input maxLength={160} value={meetingTitle} onChange={(event) => setMeetingTitle(event.target.value)} placeholder={translate("groups.meetingNameExample")} /></label><button className="button button-primary" type="submit" disabled={saving || memberListChanged}><Plus size={15} />{translate("groups.createMeeting")}</button>{memberListChanged && <small className="group-meeting-help">{translate("groups.saveRosterFirst")}</small>}</form>}
            {meetings.length > 0 && <label className="group-meeting-picker">{translate("groups.meeting")}<select value={activeMeetingId} onChange={(event) => setActiveMeetingId(event.target.value)}><option value="">{translate("groups.chooseMeeting")}</option>{meetings.map((meeting) => <option key={meeting.id} value={meeting.id}>{formatUserDate(meeting.date)} {meeting.title ? `· ${meeting.title}` : ""}{meeting.completedAt ? " · completed" : ""} · {translate("groups.meetingAttendanceSummary").replace("{present}", String(meeting.presentCount)).replace("{total}", String(meeting.attendeeCount))}</option>)}</select></label>}
            {activeMeetingId && <><div className="group-attendance-heading"><strong>{translate("groups.presentCount").replace("{count}", String(attendance.filter((entry) => entry.status === "present").length))}</strong><div className="community-inline-actions">{canManage && attendance.length > 0 && <button className="button button-secondary" type="button" onClick={downloadGroupAttendance}><Download size={14} />{translate("events.exportAttendance")}</button>}{canManage && <button className="button button-primary" type="button" onClick={() => void saveAttendance()} disabled={attendanceSaving || attendanceLoading || attendanceConflict || Boolean(activeAttendance?.completedAt) || !attendanceChanges.length}><Check size={14} />{attendanceSaving ? translate("settings.personal.saving") : translate("groups.saveAttendance")}</button>}{canManage && activeAttendance && <GroupMeetingCompletion key={attendanceScope} meetingId={activeMeetingId} departmentId={departmentId} completedAt={activeAttendance.completedAt} disabled={attendanceLoading || attendanceSaving || attendanceConflict || Boolean(attendanceChanges.length)} buttonClass="button button-secondary" onComplete={changeMeetingCompletion} />}{attendanceConflict && <button className="button button-secondary" type="button" onClick={() => { setError(""); setAttendanceReload((current) => current + 1); }}>Discard changes and reload</button>}</div></div>{activeAttendance?.completedAt && <p role="status">Attendance completed.</p>}{attendanceLoading ? <p className="community-empty">{translate("groups.loading")}</p> : attendance.length ? <div className="group-attendance-list">{attendance.map((entry) => <label className="community-member-row" key={entry.contactId}><span className="community-member-avatar">{entry.firstName[0]}{entry.lastName[0]}</span><span><strong>{entry.firstName} {entry.lastName}</strong></span><select aria-label={translate("groups.attendanceFor").replace("{name}", `${entry.firstName} ${entry.lastName}`)} disabled={!canManage || attendanceSaving || attendanceConflict || !activeAttendance || Boolean(activeAttendance.completedAt)} value={entry.status} onChange={(event) => setAttendance((current) => current.map((person) => person.contactId === entry.contactId ? { ...person, status: event.target.value as AttendanceEntry["status"] } : person))}><option value="present">{translate("groups.present")}</option><option value="absent">{translate("groups.absent")}</option><option value="excused">{translate("groups.excused")}</option></select></label>)}</div> : <p className="community-empty">{translate("groups.noRoster")}</p>}</>}
            {canManage && <GroupAttendanceReport key={departmentId + ":" + selected.id} departmentId={departmentId} groupId={selected.id} />}
            {!meetings.length && !canManage && <p className="community-empty">{translate("groups.noMeetings")}</p>}
          </section>}
        </> : canManage ? <form className="community-new-group" onSubmit={saveGroup}>
          <span className="community-group-icon"><ContactRound size={20} /></span>
          <h2>{translate("groups.createStart")}</h2><p>{translate("groups.createStartHelp")}</p>
          <label>{translate("groups.name")}<input autoFocus required maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder={translate("groups.groupNameExample")} /></label>
          <label>{translate("groups.description")} <span className="optional-label">{translate("groups.optional")}</span>
            <textarea rows={3} maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} placeholder={translate("groups.whoBelongs")} />
          </label>
          {managedTypes.ready ? <GroupTypePicker types={managedTypes.types} value={newTypeChoice} onChange={setNewTypeChoice} disabled={classificationControlsDisabled} />
            : <label>Group type <span className="optional-label">optional</span>
              <input maxLength={80} value={groupType} onChange={event => setGroupType(event.target.value)} placeholder="Youth, small group, ministry" />
            </label>}
          {groupCategories.ready && <label>New group category<select value={categoryNames.has(newGroupCategoryId) ? newGroupCategoryId : ""}
            onChange={event => setNewGroupCategoryId(event.target.value)} disabled={classificationControlsDisabled}>
            <option value="">Uncategorized</option>
            {groupCategories.categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select></label>}
          {groupAudiences.ready && <GroupAudienceInputs audiences={groupAudiences.audiences} value={newGroupAudience}
            onChange={setNewGroupAudience} busy={classificationControlsDisabled} />}
          <GroupLifecyclePicker value={groupStatus} onChange={setGroupStatus} />
          {typeNeedsLeader && <>
            <label>Initial leader<select required value={initialLeader?.id ?? ""} disabled={saving} onChange={event => setInitialLeaderId(event.target.value)}>
              <option value="">Choose a person</option>
              {contacts.filter(contact => !contact.archivedAt).map(contact =>
                <option key={contact.id} value={contact.id}>{contact.firstName} {contact.lastName}</option>)}
            </select></label>
            <p>Choose a leader to create an active group. Select Draft to assign a leader later.</p>
          </>}
          <label>Start date <span className="optional-label">optional</span><input type="date" value={startsOn} onChange={event => setStartsOn(event.target.value)} /></label>
          <label>End date <span className="optional-label">optional</span><input type="date" value={endsOn} onChange={event => setEndsOn(event.target.value)} min={startsOn || undefined} /></label>
          <div className="community-inline-actions">
            <button className="button button-primary" type="submit" disabled={classificationControlsDisabled || loadedDepartmentId !== departmentId || !name.trim() || groupSaveNeedsLeader}><Plus size={16} />{translate("groups.create")}</button>
            {visibleGroups.length > 0 && <button className="button button-secondary" type="button" disabled={saving}
              onClick={() => { setNewGroupCategoryId(""); setNewGroupAudience(emptyAudienceValues); setSelectedId(visibleGroups[0].id); }}>{translate("events.cancel")}</button>}
          </div>
        </form> : <p className="community-empty">{translate("groups.selectHint")}</p>}
      </section>
    </section>}
    {!pendingDirectoryLink && !unavailableDirectoryLink && !loadingDirectNote && unavailableNoteDepartment === departmentId && <div className="community-empty">
      <p role="status">{groupNoteUnavailableMessage(getActiveLanguage())}</p>
      <button className="button button-secondary" type="button" onClick={() => closeGroupDetails()}>{translate("events.close")}</button>
    </div>}
    {!pendingDirectoryLink && !unavailableDirectoryLink && !loadingDirectNote && loadedDepartmentId === departmentId && detailsGroup && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && closeGroupDetails()}><section className="modal item-details-modal" role="dialog" aria-modal="true" aria-labelledby="group-details-title"><div className="modal-heading"><div><span className="eyebrow">{translate("groups.eyebrow")}</span><h2 id="group-details-title">{detailsGroup.name}</h2><p>{groupTypeLabel(detailsGroup) ? `${groupTypeLabel(detailsGroup)} · ` : ""}{detailsGroup.importedFrom ? translate("groups.importedReadOnly") : translate("groups.personCount").replace("{count}", String(detailsGroup.memberCount))}</p></div><div className="community-inline-actions">{favoriteGroupControl(detailsGroup)}
        {onOpenGroupPosts && <button className="button button-secondary" type="button"
          onClick={() => { closeGroupDetails(); onOpenGroupPosts(detailsGroup.id); }}>Posts</button>}
        <button className="icon-button" type="button" aria-label={translate("events.closeDialog")} onClick={() => closeGroupDetails()}>×</button>
      </div></div><dl className="event-details-grid"><div><dt>Group type</dt><dd>{groupTypeLabel(detailsGroup) || "Not set"}</dd></div><div><dt>{translate("groups.members")}</dt><dd>{detailsGroup.memberCount}</dd></div><div><dt>{translate("groups.description")}</dt><dd>{detailsGroup.description || translate("groups.descriptionFallback")}</dd></div></dl>{loadedDepartmentId === departmentId && selected?.id === detailsGroup.id && selected.meetingPlace
      && <GroupMeetingPlaceDetails place={selected.meetingPlace} />}{loadedDepartmentId === departmentId && selected?.id === detailsGroup.id && onOpenCalendarAppointment &&
      <GroupSignupAppointments key={departmentId + ":" + detailsGroup.id} departmentId={departmentId} groupId={detailsGroup.id}
        onOpen={(target) => { closeGroupDetails(); onOpenCalendarAppointment(target); }} />}
      {groupFavorites.error && <p role="alert">{groupFavorites.error}</p>}
      {onOpenGroupPosts &&
        <GroupPostPolicySettings key={`posts:${detailsGroup.id}`} departmentId={departmentId}
          scope="group" targetId={detailsGroup.id} csrfToken={csrfToken} />}
      {groupAudiences.ready && <>
        <GroupAudienceLabels labels={audienceNames} {...groupAudienceValues(detailsGroup)} details />
        {canManage && <GroupAudienceOverview key={detailsGroup.id + ":audiences"} {...groupAudiences}
          value={groupAudienceValues(detailsGroup)} groupId={detailsGroup.id} busy={classificationControlsDisabled} />}
      </>}
      {groupCategories.ready && <GroupCategoryOverview key={`category:${detailsGroup.id}`} {...groupCategories} busy={classificationControlsDisabled}
        groupId={detailsGroup.id} categoryId={detailsGroup.categoryId ?? null} canManage={canManage} />}
      {groupTags.ready && <GroupTagOverview key={detailsGroup.id} {...groupTags} busy={classificationControlsDisabled} groupId={detailsGroup.id}
        tagIds={detailsGroup.tagIds} canManage={canManage} />}
      {groupTagFeedback}{groupCategoryFeedback}{groupAudienceFeedback}
      {canManage && <GroupVisibilitySettings key={departmentId + ":" + detailsGroup.id}
        departmentId={departmentId} groupId={detailsGroup.id} csrfToken={csrfToken} status={detailsGroup.status ?? "active"} />}
      <p>{groupSignupStateLabels[publicSignupState(detailsGroup)]}</p>
      <GroupInfoPanel departmentId={departmentId} accountId={accountId} groupId={detailsGroup.id}
        csrfToken={csrfToken} catalogRevision={groupInfoCatalogRevision} />
      {groupNotesEnabled && <GroupNotesPanel key={groupNoteTarget?.requestId ?? 0} departmentId={departmentId}
        groupId={detailsGroup.id} csrfToken={csrfToken} language={getActiveLanguage()}
        targetNoteId={groupNoteTarget?.departmentId === departmentId && groupNoteTarget.groupId === detailsGroup.id ? groupNoteTarget.noteId : undefined} />}
      <GroupMemberRoleOverview group={detailsGroup} contacts={contacts} label={translate("groups.members")}
        memberLabel={translate("groups.member")} visitorLabel={translate("groups.visitor")} /><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => closeGroupDetails()}>{translate("events.close")}</button><button className="button button-primary" type="button" onClick={() => { setSelectedId(detailsGroup.id); closeGroupDetails(); }}>{translate("groups.edit")}</button></div></section></div>}
    <footer className="page-footer"><span>{translate("groups.footer")}</span><span>© 2026 Smart Church</span></footer>
  </>;
}
