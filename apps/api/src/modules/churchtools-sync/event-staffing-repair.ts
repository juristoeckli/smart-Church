import { identifiableAssignment } from "./visible-staffing.js";
import { createHash } from "node:crypto";
import { concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel } from "./event-assignee.js";
import { churchToolsAgendaSourceId } from "./event-agenda.js";

export type StoredChurchToolsStaffingPosition = Record<string, unknown> & {
  name: string;
  category?: string;
  contactId?: string;
  sourceAssigneeName?: string;
  sourcePastorName?: string;
  churchToolsManaged?: boolean;
  churchToolsStaffingRef?: string;
  churchToolsStaffingServiceRef?: string;
  churchToolsStaffingConcealed?: true;
  churchToolsUnresolvedAssignee?: true;
};

export type ChurchToolsStaffingCandidate = {
  ref?: string;
  concealed: boolean;
  unresolvedAssignee?: boolean;
  identityConflict?: boolean;
  position?: StoredChurchToolsStaffingPosition;
};

export function compareStaffingRoles(incoming: readonly ChurchToolsStaffingCandidate[],
  saved: readonly StoredChurchToolsStaffingPosition[], proposed: readonly StoredChurchToolsStaffingPosition[], issues: ReadonlyMap<ChurchToolsStaffingCandidate, string>,
  responseChanges?: ReadonlySet<number>, sourceOwnsRoster = false) {
  const empty = () => ({ assigned: 0, vacant: 0, unverified: 0, pending: 0, accepted: 0 });
  const create = (role: string, category: string) => ({
    role, category, source: 0, saved: 0, proposed: 0, responseChanges: 0,
    reviewReasons: {} as Record<string, number>,
    coverage: { source: empty(), saved: empty(), proposed: empty() },
  });
  const rows = new Map<string, ReturnType<typeof create>>();
  function count(slot: StoredChurchToolsStaffingPosition, side: "source" | "saved" | "proposed", unknown = false) {
    const role = slot.name.trim();
    const category = slot.category?.trim() ?? "";
    const key = JSON.stringify([category, role]);
    const row = rows.get(key) ?? create(role, category);
    row[side]++;
    const coverage = row.coverage[side];
    if (unknown || !identifiableAssignment(slot)) coverage.unverified++;
    else if ([slot.contactId, slot.sourceAssigneeName, slot.sourcePastorName, slot.assigneeName, slot.guestAssigneeName]
      .some(value => typeof value === "string" && value.trim())) {
      coverage.assigned++;
      if (slot.sourceResponseStatus === "accepted") coverage.accepted++;
      if (slot.sourceResponseStatus === "pending") coverage.pending++;
    }
    else coverage.vacant++;
    rows.set(key, row);
    return row;
  }
  for (const item of incoming) {
    if (!item.position) continue;
    const row = count(item.position, "source", Boolean(item.concealed || item.unresolvedAssignee || item.identityConflict));
    const reason = issues.get(item);
    if (reason) row.reviewReasons[reason] = (row.reviewReasons[reason] ?? 0) + 1;
  }
  // Compare imported quantities within each category, excluding locally created duties.
  const managed = new Map<ReturnType<typeof create>, number>();
  for (const slot of saved) {
    const row = count(slot, "saved");
    if (sourceOwnsRoster || slot.churchToolsManaged) managed.set(row, (managed.get(row) ?? 0) + 1);
  }
  for (const [row, quantity] of managed) {
    if (quantity > row.source) row.reviewReasons.fewerSource = quantity - row.source;
  }
  proposed.forEach((slot, index) => {
    const row = count(slot, "proposed");
    if (responseChanges?.has(index) && identifiableAssignment(slot)) row.responseChanges++;
  });
  return [...rows.values()];
}

export function churchToolsStaffingAssignmentId(value: unknown) {
  return typeof value === "string" && /^[1-9][0-9]{0,15}$/.test(value)
    ? churchToolsAgendaSourceId(Number(value)) ?? undefined
    : churchToolsAgendaSourceId(value) ?? undefined;
}

export function churchToolsStaffingRef(instance: string, eventId: string, assignmentId: unknown) {
  const id = churchToolsStaffingAssignmentId(assignmentId);
  if (id) return createHash("sha256").update(JSON.stringify([instance, eventId, id])).digest("hex");
}

export function uniqueChurchToolsStaffingRefs<T extends { ref?: string }>(candidates: readonly T[]) {
  const counts = new Map<string, number>();
  for (const { ref } of candidates) if (ref) counts.set(ref, (counts.get(ref) ?? 0) + 1);
  return new Set([...counts].filter(([, count]) => count === 1).map(([ref]) => ref));
}

function label(value: unknown) {
  return typeof value === "string" ? value.normalize("NFC").trim().toLowerCase() : "";
}

function sameRole(left: StoredChurchToolsStaffingPosition, right: StoredChurchToolsStaffingPosition) {
  const a = label(left.category), b = label(right.category);
  return label(left.name) === label(right.name) && (!a || !b || a === b);
}

function sameVisibleAssignee(left: StoredChurchToolsStaffingPosition, right: StoredChurchToolsStaffingPosition) {
  const a = label(left.sourceAssigneeName ?? left.sourcePastorName), b = label(right.sourceAssigneeName);
  if (a === label(concealedChurchToolsAssigneeLabel) || b === label(concealedChurchToolsAssigneeLabel)) return false;
  if (left.contactId && right.contactId) return left.contactId === right.contactId;
  if (a && b) return a === b;
  return !left.contactId && !right.contactId && !a && !b;
}

export function reconcileChurchToolsStaffing(
  current: readonly StoredChurchToolsStaffingPosition[],
  candidates: readonly ChurchToolsStaffingCandidate[],
  sourceOwnsRoster: boolean,
  legacyScope?: { instanceUrl: string; sourceEventId: string },
  issues?: Map<ChurchToolsStaffingCandidate, string>,
  responseChanges?: Set<number>,
) {
  const positions = [...current];
  const refs = uniqueChurchToolsStaffingRefs(candidates);
  const storedRefs = new Map<string, number[]>();
  for (const [index, row] of current.entries()) {
    if (!sourceOwnsRoster && !row.churchToolsManaged) continue;
    const ref = row.churchToolsStaffingRef ?? (legacyScope && row.churchToolsManaged
      ? churchToolsStaffingRef(legacyScope.instanceUrl, legacyScope.sourceEventId, row.sourceAssignmentId) : undefined);
    if (!ref) continue;
    const matches = storedRefs.get(ref) ?? [];
    matches.push(index);
    storedRefs.set(ref, matches);
  }

  const matched = new Set<number>();
  const unmatched: ChurchToolsStaffingCandidate[] = [];
  const concealedIndexes: number[] = [];
  let redacted = 0;
  let filled = 0;
  let adopted = 0;
  let contactsLinked = 0;
  let responsesUpdated = 0;
  let reopened = 0;
  // Only the connector resolves a person ID to a contact. A matching visible
  // label guards against replacement and never serves as a directory lookup.
  function linkResolvedContact(index: number, incoming: StoredChurchToolsStaffingPosition) {
    const saved = positions[index];
    const name = label(incoming.sourceAssigneeName);
    if (!incoming.contactId || saved.contactId || !name || !sameVisibleAssignee(saved, incoming)
      || name === label(unresolvedChurchToolsAssigneeLabel) || incoming.churchToolsStaffingConcealed
      || incoming.churchToolsUnresolvedAssignee || saved.guestAssigneeName || saved.assigneeName
      || saved.churchToolsStaffingConcealed || saved.churchToolsUnresolvedAssignee) return;
    positions[index] = { ...saved, contactId: incoming.contactId };
    contactsLinked++;
  }
  function syncResponse(index: number, incoming: StoredChurchToolsStaffingPosition) {
    const saved = positions[index];
    const status = incoming.sourceResponseStatus;
    if ((status !== "pending" && status !== "accepted") || status === saved.sourceResponseStatus) return;
    if (!incoming.contactId && !label(incoming.sourceAssigneeName)) return;
    if ((saved.contactId || incoming.contactId) && saved.contactId !== incoming.contactId) return;
    positions[index] = { ...saved, sourceResponseStatus: status };
    responseChanges?.add(index);
    responsesUpdated++;
  }
  const reviewReasons = { capacity: 0, conflicts: 0, ambiguous: 0, roleChanged: 0, assigneeChanged: 0, missingRole: 0, unresolved: 0, overlap: 0 };
  function flag(candidate: ChurchToolsStaffingCandidate, reason: keyof typeof reviewReasons) {
    reviewReasons[reason]++;
    issues?.set(candidate, reason);
  }
  let identityChanged = false;
  for (const candidate of candidates) {
    const { ref, concealed, position } = candidate;
    const indexes = ref ? storedRefs.get(ref) ?? [] : [];
    if ((ref && !refs.has(ref)) || indexes.length > 1) {
      for (const index of indexes) {
        if (!positions[index].churchToolsStaffingServiceRef) continue;
        const { churchToolsStaffingServiceRef: _ambiguous, ...role } = positions[index];
        positions[index] = role;
        identityChanged = true;
      }
      flag(candidate, "ambiguous");
      continue;
    }
    if (!indexes.length) {
      unmatched.push(candidate);
      continue;
    }
    const [index] = indexes;
    matched.add(index);
    const currentPosition = current[index];
    if (concealed) {
      const { contactId, sourceAssigneeName, sourcePastorName, sourceResponseStatus, churchToolsAgendaGroup,
        assigneeName, guestAssigneeName, responseStatus, churchToolsStaffingServiceRef, churchToolsStaffingConcealed, churchToolsUnresolvedAssignee: _unresolved, ...role } = currentPosition;
      const currentSourceStatus = position?.sourceResponseStatus;
      concealedIndexes.push(index);
      if (contactId || sourceAssigneeName !== concealedChurchToolsAssigneeLabel || sourcePastorName || sourceResponseStatus !== currentSourceStatus
        || churchToolsAgendaGroup || assigneeName || guestAssigneeName || responseStatus) {
        positions[index] = { ...role, churchToolsStaffingConcealed: true, sourceAssigneeName: concealedChurchToolsAssigneeLabel,
          ...(currentSourceStatus ? { sourceResponseStatus: currentSourceStatus } : {}) };
        redacted++;
      } else if (churchToolsStaffingServiceRef || !churchToolsStaffingConcealed) {
        positions[index] = { ...role, churchToolsStaffingConcealed: true, sourceAssigneeName: concealedChurchToolsAssigneeLabel,
          ...(currentSourceStatus ? { sourceResponseStatus: currentSourceStatus } : {}) };
        identityChanged = true;
      }
    } else {
      if (currentPosition.churchToolsStaffingServiceRef && position?.churchToolsStaffingServiceRef
        && currentPosition.churchToolsStaffingServiceRef !== position.churchToolsStaffingServiceRef) {
        flag(candidate, "roleChanged");
        continue;
      }
      const sameSlot = position && sameRole(currentPosition, position)
        && label(currentPosition.category) === label(position.category);
      const matchingRole = sameSlot && !candidate.unresolvedAssignee;
      // A stable source assignment can acquire a volunteer after the initial import.
      // Only fill a genuinely empty slot. Never infer identity from the role name.
      const visibleName = label(position?.sourceAssigneeName);
      const hasVolunteer = position && (position.contactId || visibleName)
        && !position.churchToolsStaffingConcealed && visibleName !== label(concealedChurchToolsAssigneeLabel);
      const vacant = !currentPosition.contactId && !currentPosition.sourceAssigneeName && !currentPosition.sourcePastorName
        && !currentPosition.guestAssigneeName && !currentPosition.assigneeName && !currentPosition.churchToolsStaffingConcealed;
      if (sameSlot && vacant && Boolean(candidate.unresolvedAssignee) !== Boolean(currentPosition.churchToolsUnresolvedAssignee)) {
        const { churchToolsUnresolvedAssignee: _previous, sourceResponseStatus: _stale, ...slot } = currentPosition;
        if (!candidate.unresolvedAssignee && !hasVolunteer) reopened++;
        positions[index] = candidate.unresolvedAssignee ? {
          ...slot, churchToolsUnresolvedAssignee: true,
          ...(position?.sourceResponseStatus ? { sourceResponseStatus: position.sourceResponseStatus } : {}),
        } : slot;
        identityChanged = true;
      }
      // A previous privacy marker has no identity to reuse. Only accept the current
      // source assignment after a unique reference match and an explicit visible name.
      const newlyVisible = currentPosition.churchToolsStaffingConcealed === true
        && currentPosition.sourceAssigneeName === concealedChurchToolsAssigneeLabel
        && !currentPosition.contactId && !currentPosition.guestAssigneeName && !currentPosition.assigneeName
        && !currentPosition.sourcePastorName && !candidate.identityConflict && !position?.churchToolsUnresolvedAssignee
        && visibleName && visibleName !== label(unresolvedChurchToolsAssigneeLabel);
      if (matchingRole && position && hasVolunteer && (vacant || newlyVisible)) {
        const { sourceResponseStatus: _oldStatus, responseStatus: _oldResponse, ...slot } = positions[index];
        positions[index] = {
          ...slot,
          ...(position.contactId ? { contactId: position.contactId } : {}),
          ...(visibleName ? { sourceAssigneeName: position.sourceAssigneeName } : {}),
          ...(position.sourceResponseStatus ? { sourceResponseStatus: position.sourceResponseStatus } : {}),
          ...(position.churchToolsStaffingServiceRef ? { churchToolsStaffingServiceRef: position.churchToolsStaffingServiceRef } : {}),
        };
        filled++;
      }
      const confirmed = matchingRole && position && sameVisibleAssignee(positions[index], position);
      if (confirmed && position && !vacant) linkResolvedContact(index, position);
      if (!position) flag(candidate, "missingRole");
      else if (candidate.unresolvedAssignee) flag(candidate, candidate.identityConflict ? "conflicts" : "unresolved");
      else if (!matchingRole) flag(candidate, "roleChanged");
      else if (!confirmed) flag(candidate, "assigneeChanged");
      if (confirmed && position && !vacant) syncResponse(index,position);
      const nextServiceRef = confirmed ? position.churchToolsStaffingServiceRef : undefined;
      if (currentPosition.churchToolsStaffingServiceRef !== nextServiceRef
        || (confirmed && currentPosition.churchToolsStaffingConcealed)) {
        const { churchToolsStaffingServiceRef: _serviceRef, churchToolsStaffingConcealed, ...role } = positions[index];
        positions[index] = {
          ...role,
          ...(!confirmed && churchToolsStaffingConcealed ? { churchToolsStaffingConcealed } : {}),
          ...(nextServiceRef ? { churchToolsStaffingServiceRef: nextServiceRef } : {}),
        };
        identityChanged = true;
      }
    }
    if (ref && !currentPosition.churchToolsStaffingRef) {
      const { sourceAssignmentId: _legacyId, ...role } = positions[index];
      positions[index] = { ...role, churchToolsStaffingRef: ref };
      adopted++;
    }
  }

  // Older imports omit assignment IDs. Match only isolated one-to-one candidates and never
  // claim a local slot. Any remaining overlapping role could be a prior source assignment.
  const legacy = current.flatMap((row, index) => !matched.has(index) ? [{ row, index }] : []);
  const exact = unmatched.map(({ concealed, position, unresolvedAssignee }) => concealed || !position || unresolvedAssignee ? [] : legacy.filter(({ row }) =>
    !row.churchToolsStaffingRef && (sourceOwnsRoster || row.churchToolsManaged)
    // A stored occurrence ID belongs to the reference pass above. Never replace it
    // by matching display names, even if the same person serves twice.
    && row.sourceAssignmentId == null
    && (!row.churchToolsStaffingServiceRef || !position.churchToolsStaffingServiceRef
      || row.churchToolsStaffingServiceRef === position.churchToolsStaffingServiceRef)
    && sameRole(row, position) && sameVisibleAssignee(row, position)));
  const exactUses = new Map<number, number>();
  for (const rows of exact) for (const { index } of rows) exactUses.set(index, (exactUses.get(index) ?? 0) + 1);
  const represented = new Set<number>();
  for (const [i, rows] of exact.entries()) {
    if (rows.length === 1 && exactUses.get(rows[0].index) === 1
      && !unmatched.some((other, j) => j !== i && other.concealed
        && (!other.position || label(rows[0].row.name) === label(other.position.name)))) {
      const [{ row, index }] = rows;
      represented.add(i);
      matched.add(index);
      const { ref, position } = unmatched[i];
      if (ref && position && label(row.category) === label(position.category)) {
        const { sourceAssignmentId: _legacyId, ...role } = row;
        positions[index] = { ...role, churchToolsManaged: true, churchToolsStaffingRef: ref,
          ...(position.churchToolsStaffingServiceRef ? { churchToolsStaffingServiceRef: position.churchToolsStaffingServiceRef } : {}) };
        linkResolvedContact(index, position);
        syncResponse(index,position);
        adopted++;
      }
    }
  }

  let imported = 0;
  for (const [i, candidate] of unmatched.entries()) {
    if (represented.has(i)) continue;
    const { ref, concealed, position } = candidate;
    if (!position || legacy.some(({ row, index }) => !matched.has(index)
      && (concealed ? label(row.name) === label(position.name) : sameRole(row, position)))) {
      if (!position) flag(candidate, "missingRole");
      else flag(candidate, "overlap");
      continue;
    }
    if (!sourceOwnsRoster && positions.length >= 40) {
      flag(candidate, "capacity");
      continue;
    }
    if (candidate.unresolvedAssignee) flag(candidate, candidate.identityConflict ? "conflicts" : "unresolved");
    positions.push({ ...position, churchToolsManaged: true, ...(ref ? { churchToolsStaffingRef: ref } : {}) });
    imported++;
  }
  const reviewRequired = Object.values(reviewReasons).reduce((total, count) => total + count, 0);
  return { positions, imported, filled, redacted, adopted, contactsLinked, responsesUpdated, reopened, reviewRequired, reviewReasons, concealedIndexes, identityChanged };
}

// Refresh only source-owned slots proven equivalent by their occurrence assignment ID.
// Locally edited and ambiguous slots stay in their original order.
export function refreshManagedChurchToolsStaffing(
  current: readonly StoredChurchToolsStaffingPosition[],
  source: readonly StoredChurchToolsStaffingPosition[],
) {
  return reviewManagedChurchToolsStaffing(current, source).positions;
}

export function reviewManagedChurchToolsStaffing(
  current: readonly StoredChurchToolsStaffingPosition[],
  source: readonly StoredChurchToolsStaffingPosition[],
  appendNewRoles = false,
  verifiedScope?: { instanceUrl: string; sourceEventId: string },
) {
  const unique = (positions: readonly StoredChurchToolsStaffingPosition[]) =>
    uniqueChurchToolsStaffingRefs(positions.map(position => ({ ref: position.churchToolsStaffingRef })));
  // Migrations stored numeric assignment IDs before instance-scoped references.
  // Count both formats together so an old/new duplicate cannot be claimed twice.
  const savedRefs = current.map(row => row.churchToolsStaffingRef ??
    (verifiedScope && row.churchToolsManaged
      ? churchToolsStaffingRef(verifiedScope.instanceUrl, verifiedScope.sourceEventId, row.sourceAssignmentId)
      : undefined));
  const currentRefs = uniqueChurchToolsStaffingRefs(savedRefs.map(ref => ({ ref })));
  const sourceRefs = unique(source);
  const replacements = new Map(source.flatMap(position => {
    const ref = position.churchToolsStaffingRef;
    return ref && sourceRefs.has(ref) ? [[ref, position] as const] : [];
  }));
  let unmatched = source.length;
  const positions = current.map((position, index) => {
    if (!position.churchToolsManaged) return position;
    const ref = savedRefs[index];
    const replacement = ref && currentRefs.has(ref) ? replacements.get(ref) : undefined;
    if (replacement) {
      unmatched--;
      return replacement;
    }
    if (!position.churchToolsStaffingServiceRef) return position;
    const { churchToolsStaffingServiceRef: _unverified, ...role } = position;
    return role;
  });
  // Retain the original slot indexes used by responses, swaps and run sheets.
  // A distinct assignment alone is insufficient if the role already exists locally.
  if (appendNewRoles && unmatched) {
    const existing = [...current, ...positions];
    const refs = new Set([...savedRefs, ...existing.map(row => row.churchToolsStaffingRef)]);
    // A repeated role name is safe only when every colliding
    // slot has a distinct source assignment that was refreshed in place.
    function canAppend(candidate: StoredChurchToolsStaffingPosition) {
      const name = label(candidate.name);
      const service = candidate.churchToolsStaffingServiceRef;
      const collides = (slot: StoredChurchToolsStaffingPosition) =>
        slot.churchToolsStaffingServiceRef === service || label(slot.name) === name;
      const category = label(candidate.category);
      const compatible = (slot: StoredChurchToolsStaffingPosition) =>
        slot.churchToolsManaged && !slot.churchToolsStaffingConcealed && !slot.churchToolsUnresolvedAssignee
        && slot.churchToolsStaffingServiceRef && label(slot.name) === name
        && (slot.churchToolsStaffingServiceRef === service
          ? label(slot.category) === category
          : category && label(slot.category) && label(slot.category) !== category);
      // New rows arrive as a batch. Check their metadata against each other
      // before any of them can become the precedent for the next sync.
      if (source.some(other => other !== candidate && collides(other) &&
        (!compatible(other) || !other.churchToolsStaffingRef || !sourceRefs.has(other.churchToolsStaffingRef)))) return false;
      return current.every((before, index) => {
        const after = positions[index];
        if (!collides(before) && !collides(after)) return true;
        const ref = savedRefs[index];
        return ref && currentRefs.has(ref) && replacements.get(ref) === after
          && before.churchToolsStaffingServiceRef === after.churchToolsStaffingServiceRef
          && label(before.category) === label(after.category) && compatible(before) && compatible(after);
      });
    }

    const additions = source.filter(row => row.churchToolsManaged && !row.churchToolsStaffingConcealed
      && !row.churchToolsUnresolvedAssignee && row.churchToolsStaffingRef && sourceRefs.has(row.churchToolsStaffingRef)
      && !refs.has(row.churchToolsStaffingRef) && row.churchToolsStaffingServiceRef
      && label(row.name) && canAppend(row));
    if (positions.length + additions.length <= 40) {
      positions.push(...additions);
      unmatched -= additions.length;
    }
  }
  return { positions, unmatched };
}

type EditableStaffingPosition = {
  name: string;
  category?: string;
  contactId?: string;
  staffingRoleId?: string;
  qualificationIds?: string[];
  swapAllowed?: boolean;
  churchToolsManaged?: boolean;
};

function editableStaffingFingerprint(position: EditableStaffingPosition) {
  return JSON.stringify([position.name, position.category?.trim() || null, position.contactId?.toLowerCase() ?? null,
    position.staffingRoleId?.toLowerCase() ?? null, [...(position.qualificationIds ?? [])].sort(), position.swapAllowed !== false]);
}

export function preserveUnchangedChurchToolsStaffing<T extends EditableStaffingPosition>(
  previous: readonly T[],
  next: readonly T[],
) {
  const before = previous.map(editableStaffingFingerprint);
  const after = next.map(editableStaffingFingerprint);
  const sameRoster = before.length === after.length && before.every((value, index) => value === after[index]);
  return next.map((position, index) => {
    const saved = previous[index];
    const key = after[index];
    if (saved?.churchToolsManaged && key === before[index] && (sameRoster
      || (before.indexOf(key) === before.lastIndexOf(key) && after.indexOf(key) === after.lastIndexOf(key)))) return saved;
    return position;
  });
}
