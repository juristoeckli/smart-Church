import { BookingDetailsDialog } from "./BookingDetailsDialog";
import { ResourceBookingBeneficiary, type BookingBeneficiary } from "./ResourceBookingBeneficiary";
import { BookingCalendarLinks } from "./BookingCalendarLinks";
import type { CalendarAppointmentTarget } from "../../module-registry";
import { ResourceAvailabilityCheck } from "./ResourceAvailabilityCheck";
import { MyResourceBookings } from "./MyResourceBookings";
import { ResourceBookedDays } from "./ResourceBookedDays";
import { fullDayBookingWindow, localInput, localInputInZone, zonedInputToUtc } from "./zoned-input";
import { AuditList, BookingAuditDialog, type BookingAuditEntry } from "./BookingAuditDialog";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, History, Pencil, Plus, Printer, Settings2, Star, X } from "lucide-react";
import "./resource-scheduler.css";

type Resource = { id: string; name: string; category: string; location: string; active: boolean; marked: boolean; matchesSearch: boolean; requires_approval: boolean; calendarRequired?: boolean; intakeOnly?: boolean; managerBookingOnly?: boolean; visibilityGroupId?: string | null; visibilityGroupRestricted?: boolean; responsibleUserId?: string | null; totalUnits: number; defaultLeadInMinutes: number; defaultCleanupMinutes: number };
type Booking = { id: string; canEditDetails?: boolean; resourceId: string; resourceName: string; location: string; requestedBy: string | null; requesterName: string; purpose: string; subtitle?: string; description?: string; beneficiaryName?: string | null; startsAt: string; endsAt: string; occurrenceDate: string | null; allDayDate?: string | null; seriesAllDay?: boolean; timeZone: string | null; status: "requested" | "approved" | "declined" | "cancelled"; quantity: number; leadInMinutes: number; cleanupMinutes: number; seriesId: string | null; recurrence: { frequency: string; interval?: number; endsOn?: string; count?: number; weekdays?: number[] } | null; isExtraDate: boolean; hasOccurrenceOverride: boolean; hasLinkedAppointment: boolean; canOpenCalendar?: boolean; canCopy?: boolean; canReassign?: boolean; isIntakeRequest?: boolean; importedFrom?: "churchtools" | null; canCancel: boolean; canEditSeries: boolean };
type BookingCopyDraft = Pick<Booking, "resourceId" | "purpose" | "subtitle" | "description" | "quantity" | "startsAt" | "endsAt" | "leadInMinutes" | "cleanupMinutes"> & { allDay: boolean };
type Appointment = { appointmentId: string; title: string; occurrenceStartAt: string; calendarName: string };
const keepVisibilityGroup = "keep-existing";
type Bootstrap = { resources: Resource[]; bookings: Booking[]; canManage: boolean; canBookForOthers?: boolean; canRequestIntake?: boolean; responsiblePeople?: { id: string; displayName: string }[]; visibilityGroups?: { id: string; name: string }[]; timeZone: string; from: string; to: string };
type FutureEditForm = { departmentId: string; remainingLimit?: number; count: string; clearCount: boolean; originalEndsOn: string; originalStartsAt: string; originalEndsAt: string; weekdays?: number[]; allDay: boolean; seriesId: string; timeZone: string | null; fromDate: string; purpose: string; subtitle: string; description: string; startsAt: string; endsAt: string; quantity: number; leadInMinutes: number; cleanupMinutes: number; frequency: string; interval: number; endsOn: string };
type FutureEditPreview = { fromDate: string; occurrenceCount: number; remainingRegularCount?: number | null; addedCount: number; updatedCount: number; cancelledCount: number; approvedCount: number; preservedApprovedCount: number; blockedApprovedCount: number; blockedStartedCount: number; blocked: boolean; calendarRequired?: boolean; managerRequired?: boolean; visibilityRequired?: boolean };
type OccurrenceEdit = { seriesAllDay: boolean; allDay: boolean; seriesId: string; timeZone: string | null; date: string; startsAt: string; endsAt: string; quantity: number; hasOverride: boolean };
type ExtraDate = { date: string; bookingId: string | null; status: Booking["status"] | null; startsAt: string | null; endsAt: string | null };

function addDays(value: string, count: number) { const date = new Date(`${value}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + count); return date.toISOString().slice(0, 10); }
function monday(value: string) { const day = new Date(`${value}T12:00:00Z`).getUTCDay(); return addDays(value, -((day + 6) % 7)); }
function formatTime(value: string, timeZone?: string | null) { return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", ...(timeZone ? { timeZone } : {}) }).format(new Date(value)); }
function formatDay(value: string) { return new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`)); }
const resourceCategoryLabels = { room: "Rooms", vehicle: "Vehicles", equipment: "Equipment", other: "Other" } as const;
type ResourceCategory = keyof typeof resourceCategoryLabels;
const statusLabels: Record<Booking["status"], string> = { requested: "Pending", approved: "Confirmed", declined: "Rejected", cancelled: "Cancelled" };

export function ResourceSchedulerModule({ departmentId, csrfToken, canManage, onOpenCalendarAppointment }: { departmentId: string; csrfToken: string; canManage: boolean; onOpenCalendarAppointment?: (target: CalendarAppointmentTarget) => void }) {
  const [week, setWeek] = useState(() => monday(new Date().toISOString().slice(0, 10)));
  const [showMyBookings, setShowMyBookings] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [resourceFilter, setResourceFilter] = useState("all");
  const [categorySelection, setCategorySelection] = useState<{ departmentId: string; category: ResourceCategory | "" }>();
  const category = categorySelection?.departmentId === departmentId ? categorySelection.category : "";
  const [markedOnly, setMarkedOnly] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const search = searchInput.trim();
  const [marking, setMarking] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [data, setData] = useState<Bootstrap>({ resources: [], bookings: [], canManage: false, timeZone: "UTC", from: "", to: "" });
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [calendarLinks, setCalendarLinks] = useState<{ departmentId: string; bookingId: string } | null>(null);
  const copyController = useRef<AbortController | null>(null);
  const [copyLoading, setCopyLoading] = useState<string | null>(null);
  const [copyTiming, setCopyTiming] = useState<{ clock: string; durationMs: number } | null>(null);
  const [assignmentError, setAssignmentError] = useState("");
  const [reassignment, setReassignment] = useState<{ departmentId: string; booking: Booking; resourceId: string } | null>(null);
  const [requestDepartmentId, setRequestDepartmentId] = useState<string | null>(null);
  const [beneficiary, setBeneficiary] = useState<BookingBeneficiary | null>(null);
  const [showBookedDays, setShowBookedDays] = useState(false);
  const [bookedDaysRevision, setBookedDaysRevision] = useState(0);
  const [loadedDepartment, setLoadedDepartment] = useState("");
  const [editingResource, setEditingResource] = useState<Resource | null>(null);
  const [dateAction, setDateAction] = useState<{ seriesId: string; action: "extra" | "exclude" } | null>(null);
  const [dateValue, setDateValue] = useState("");
  const [auditDialog, setAuditDialog] = useState<{ departmentId: string; entries: BookingAuditEntry[] } | null>(null);
  const [detailsEditor, setDetailsEditor] = useState<{ departmentId: string; bookingId: string } | null>(null);
  const [bookingHistory, setBookingHistory] = useState<{ departmentId: string; bookingId: string; title: string } | null>(null);
  const [futureEdit, setFutureEdit] = useState<FutureEditForm | null>(null);
  const [previewResponse, setFuturePreview] = useState<(FutureEditPreview & { draft: FutureEditForm }) | null>(null);
  const futurePreview = previewResponse?.draft === futureEdit && futureEdit?.departmentId === departmentId ? previewResponse : null;
  const [extraDatesDialog, setExtraDatesDialog] = useState<{ seriesId: string; rows: ExtraDate[] } | null>(null);
  const [occurrenceEdit, setOccurrenceEdit] = useState<OccurrenceEdit | null>(null);
  const timeZoneInitialized = useRef(false);
  const matrixRef = useRef<HTMLElement>(null);
  const [loadedScope, setLoadedScope] = useState("");
  const [form, setForm] = useState({ resourceId: "", purpose: "", subtitle: "", description: "", startsAt: localInput(new Date(Date.now() + 86_400_000)), endsAt: localInput(new Date(Date.now() + 86_400_000 + 3_600_000)), quantity: 1, recurrence: "once", interval: 1, endsOn: "", leadInMinutes: 0, cleanupMinutes: 0, extraDates: "", excludedDates: "", linkedAppointmentId: "" });

  const scope = JSON.stringify([departmentId, week, resourceFilter, category, statusFilter, markedOnly, search, refreshVersion]);
  const from = week;
  const to = addDays(week, 6);
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(week, index)), [week]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError("");
    try {
      const query = new URLSearchParams({ from, to, status: statusFilter, markedOnly: String(markedOnly), search, ...(resourceFilter !== "all" ? { resourceId: resourceFilter } : {}), ...(category ? { category } : {}) });
      const response = await fetch(`/api/modules/resource-scheduler/bootstrap?${query}`, { headers: { "x-department-id": departmentId }, signal });
      const result = await response.json() as Bootstrap | { error?: string };
      if (!response.ok || !("resources" in result)) throw new Error("error" in result ? result.error ?? "Could not load resource schedule." : "Could not load resource schedule.");
      if (signal?.aborted) return;
      setData(result);
      setLoadedDepartment(departmentId);
      setLoadedScope(scope);
      if (!timeZoneInitialized.current) {
        timeZoneInitialized.current = true;
        const startsAt = new Date(Date.now() + 86_400_000);
        setWeek(monday(localInputInZone(new Date(), result.timeZone).slice(0, 10)));
        setForm((current) => ({ ...current, startsAt: localInputInZone(startsAt, result.timeZone), endsAt: localInputInZone(new Date(startsAt.getTime() + 3_600_000), result.timeZone) }));
      }
    } catch (reason) { if (!signal?.aborted) setError(reason instanceof Error ? reason.message : "Could not load resource schedule."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, [category, departmentId, from, markedOnly, resourceFilter, scope, search, statusFilter, to]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => void load(controller.signal), search ? 180 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [load, search]);

  useEffect(() => {
    const request = async () => {
      try {
        const range = new URLSearchParams({ from: `${from}T00:00`, to: `${to}T23:59` });
        const response = await fetch(`/api/modules/church-calendar/appointments?${range}`, { headers: { "x-department-id": departmentId } });
        if (!response.ok) return;
        const records = await response.json() as Appointment[];
        setAppointments(records);
      } catch { setAppointments([]); }
    };
    void request();
  }, [departmentId, from, to]);

  async function mutate(path: string, method: string, body?: unknown) {
    const response = await fetch(path, { method, headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error ?? "The request could not be completed.");
    setBookedDaysRevision((version) => version + 1);
  }

  async function toggleResourceMark(resource: Resource) {
    setMarking(true);
    setError("");
    try {
      await mutate(`/api/modules/resource-scheduler/resources/${resource.id}/mark`, "PUT", { marked: !resource.marked });
      setRefreshVersion((version) => version + 1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update the resource mark.");
    } finally {
      setMarking(false);
    }
  }

  const canRequestResource = (resource: Resource) =>
    resource.active && !resource.calendarRequired && (!resource.intakeOnly || data.canRequestIntake)
      && (!resource.managerBookingOnly || (canManage && data.canManage));

  useEffect(() => () => copyController.current?.abort(), [departmentId]);

  function startRequest(selection?: { resourceId: string; date: string }) {
    if (loadedDepartment !== departmentId || (selection && loadedScope !== scope)) return;
    setAdditionalResources([]);
    const bookable = data.resources.filter(canRequestResource);
    const resource = selection
      ? bookable.find((item) => item.id === selection.resourceId)
      : bookable.find((item) => item.id === form.resourceId) ?? bookable[0];
    if (!resource) { setError("Select an active resource that accepts direct requests. Calendar-required resources can be booked from a saved Calendar appointment."); return; }

    let slot: { startsAt: string; endsAt: string } | null = null;
    if (selection) {
      const soon = new Date(Date.now() + 15 * 60_000);
      const earliestStart = localInputInZone(soon, data.timeZone);
      if (selection.date < earliestStart.slice(0, 10)) return;
      if (selection.date === earliestStart.slice(0, 10) && earliestStart.slice(11) > "09:00") {
        slot = { startsAt: earliestStart, endsAt: localInputInZone(new Date(soon.getTime() + 60 * 60_000), data.timeZone) };
      } else {
        slot = { startsAt: `${selection.date}T09:00`, endsAt: `${selection.date}T10:00` };
      }
    } else if (copyTiming) {
      const tomorrow = new Date(Date.now() + 86_400_000);
      slot = { startsAt: localInputInZone(tomorrow, data.timeZone),
        endsAt: localInputInZone(new Date(tomorrow.getTime() + 3_600_000), data.timeZone) };
    }
    setForm((current) => ({
      ...current, resourceId: resource.id, leadInMinutes: resource.defaultLeadInMinutes, cleanupMinutes: resource.defaultCleanupMinutes,
      ...(slot ? { ...slot, purpose: "", subtitle: "", description: "", quantity: 1, recurrence: "once", interval: 1, endsOn: "", extraDates: "", excludedDates: "", linkedAppointmentId: "" } : {}),
    }));
    copyController.current?.abort();
    setCopyTiming(null);
    setFullDayDate(null);
    setBeneficiary(null);
    setRequestDepartmentId(departmentId);
    setNotice(""); setError("");
  }

  async function copyBooking(booking: Booking) {
    if (!booking.canCopy || loadedDepartment !== departmentId || loadedScope !== scope || copyLoading) return;
    const controller = new AbortController();
    copyController.current = controller;
    setCopyLoading(booking.id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/modules/resource-scheduler/bookings/${booking.id}/copy-draft`, {
        headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
      });
      const draft = await response.json() as BookingCopyDraft & { error?: string };
      if (!response.ok) throw new Error(draft.error ?? "Could not copy this booking.");
      if (controller.signal.aborted) return;
      const start = new Date(draft.startsAt);
      const end = new Date(draft.endsAt);
      setAdditionalResources([]);
      setCopyTiming({ clock: localInputInZone(start, data.timeZone).slice(11), durationMs: end.getTime() - start.getTime() });
      setForm({
        resourceId: draft.resourceId, purpose: draft.purpose, subtitle: draft.subtitle ?? "", description: draft.description ?? "",
        startsAt: "", endsAt: "", quantity: draft.quantity, leadInMinutes: draft.leadInMinutes, cleanupMinutes: draft.cleanupMinutes,
        recurrence: "once", interval: 1, endsOn: "", extraDates: "", excludedDates: "", linkedAppointmentId: "",
      });
      setBeneficiary(null);
      setFullDayDate(draft.allDay ? "" : null);
      setRequestDepartmentId(departmentId);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not copy this booking.");
    } finally {
      if (copyController.current === controller) {
        copyController.current = null;
        setCopyLoading(null);
      }
    }
  }

  function setCopiedBookingDate(date: string) {
    if (!copyTiming) return;
    if (!date) {
      setForm((current) => ({ ...current, startsAt: "", endsAt: "" }));
      return;
    }
    try {
      const startsAt = `${date}T${copyTiming.clock}`;
      const from = Date.parse(zonedInputToUtc(startsAt, data.timeZone));
      setForm((current) => ({ ...current, startsAt, endsAt: localInputInZone(new Date(from + copyTiming.durationMs), data.timeZone) }));
      setError("");
    } catch {
      setError("Choose a date with a valid booking time.");
    }
  }

  const [additionalResources, setAdditionalResources] = useState<Array<{ resourceId: string; quantity: number; leadInMinutes: number; cleanupMinutes: number }>>([]);
  const [fullDayDate, setFullDayDate] = useState<string | null>(null);
  const getRequestWindow = () => fullDayDate !== null
    ? fullDayBookingWindow(fullDayDate, data.timeZone)
    : { startsAt: zonedInputToUtc(form.startsAt, data.timeZone), endsAt: zonedInputToUtc(form.endsAt, data.timeZone) };

  const previewResource = data.resources.find((resource) => resource.id === form.resourceId);

  const canAddResources = Boolean(previewResource && !previewResource.intakeOnly && form.recurrence === "once" &&
    !form.extraDates.trim() && !form.excludedDates.trim() && !form.linkedAppointmentId);
  const additionalOptions = data.resources.filter((resource) =>
    canRequestResource(resource) && !resource.intakeOnly && resource.id !== form.resourceId &&
    !additionalResources.some((selection) => selection.resourceId === resource.id),
  );

  async function createSeries(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestDepartmentId !== departmentId || loadedDepartment !== departmentId) return;
    if (beneficiary && !data.canBookForOthers) {
      setError("You no longer have permission to book for someone else. Reopen the request to continue.");
      return;
    }
    if (!previewResource || !canRequestResource(previewResource)) {
      setError("Choose an active resource that accepts direct requests.");
      return;
    }
    if (additionalResources.length && (!canAddResources || additionalResources.some((selection) => {
      const resource = data.resources.find((item) => item.id === selection.resourceId);
      return !resource || resource.intakeOnly || !canRequestResource(resource);
    }))) {
      setError("Review the selected resources and choose one date without a Calendar appointment.");
      return;
    }
    setSaving(true); setError(""); setNotice("");
    const parseDates = (value: string) => value.split(",").map((item) => item.trim()).filter(Boolean);
    try {
      const frequency = previewResource.intakeOnly ? "once" : form.recurrence;
      const repeat: Record<string, unknown> = { frequency, interval: frequency === "once" ? 1 : Number(form.interval) || 1 };
      if (form.endsOn && frequency !== "once") repeat.endsOn = form.endsOn;
      await mutate("/api/modules/resource-scheduler/series", "POST", {
        resourceId: form.resourceId, ...(additionalResources.length ? { additionalResources } : {}), purpose: form.purpose.trim(), subtitle: form.subtitle.trim(), description: form.description.trim(), ...getRequestWindow(),
        ...(data.canBookForOthers && beneficiary ? { beneficiaryContactId: beneficiary.id } : {}),
        ...(fullDayDate !== null ? { allDayDate: fullDayDate } : {}),
        quantity: Number(form.quantity), leadInMinutes: Number(form.leadInMinutes), cleanupMinutes: Number(form.cleanupMinutes), recurrence: repeat,
        extraDates: !previewResource.intakeOnly && (fullDayDate === null || frequency !== "once") ? parseDates(form.extraDates) : [],
        excludedDates: !previewResource.intakeOnly && (fullDayDate === null || frequency !== "once") ? parseDates(form.excludedDates) : [],
        linkedAppointmentId: previewResource.intakeOnly ? null : form.linkedAppointmentId || null,
      });
      setRequestDepartmentId(null); setNotice(additionalResources.length ? "Booking requests saved. Check each status in the schedule." : "Booking request saved. Check the status in the schedule."); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save the booking."); }
    finally { setSaving(false); }
  }

  async function assignResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reassignment || reassignment.departmentId !== departmentId || !reassignment.resourceId || saving) return;
    setSaving(true); setAssignmentError(""); setNotice("");
    try {
      await mutate(`/api/modules/resource-scheduler/bookings/${reassignment.booking.id}/resource`, "PUT", { resourceId: reassignment.resourceId, expectedResourceId: reassignment.booking.resourceId });
      setReassignment(null);
      setNotice("Resource assigned. The booking is awaiting a decision.");
      await load();
    } catch (reason) {
      setAssignmentError(reason instanceof Error ? reason.message : "Could not assign this resource.");
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(booking: Booking, status: "approved" | "declined" | "cancelled") {
    try { await mutate(`/api/modules/resource-scheduler/bookings/${booking.id}/status`, "PUT", { status }); setNotice(`Booking ${statusLabels[status].toLocaleLowerCase()}.`); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update booking status."); }
  }

  async function saveResourceSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!editingResource) return;
    const formData = new FormData(event.currentTarget);
    const visibilityGroup = formData.get("visibilityGroupId");
    try {
      await mutate(`/api/modules/resource-scheduler/resources/${editingResource.id}/settings`, "PUT", {
        totalUnits: Number(formData.get("totalUnits")),
        defaultLeadInMinutes: Number(formData.get("defaultLeadInMinutes")),
        defaultCleanupMinutes: Number(formData.get("defaultCleanupMinutes")),
        calendarRequired: formData.get("calendarRequired") === "on",
        managerBookingOnly: formData.get("managerBookingOnly") === "on",
        intakeOnly: formData.get("intakeOnly") === "on",
        responsibleUserId: formData.get("responsibleUserId") || null,
        ...(visibilityGroup === keepVisibilityGroup ? {} : { visibilityGroupId: visibilityGroup || null }),
      });
      setEditingResource(null); setNotice("Resource availability settings saved."); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update resource availability."); }
  }

  async function submitDateAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!dateAction || !dateValue) return;
    const path = `/api/modules/resource-scheduler/series/${dateAction.seriesId}/${dateAction.action === "extra" ? "extra-dates" : "exceptions"}`;
    try { await mutate(path, "POST", { date: dateValue }); setDateAction(null); setDateValue(""); setNotice(dateAction.action === "extra" ? "Extra booking date added." : "Occurrence cancelled."); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update the recurring booking."); }
  }

  async function archiveSeries(seriesId: string) {
    if (!window.confirm("Cancel all future occurrences in this series? Existing history will remain.")) return;
    try { await mutate(`/api/modules/resource-scheduler/series/${seriesId}/archive`, "POST", {}); setNotice("Booking series cancelled."); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not cancel the series."); }
  }

  async function openSeriesHistory(seriesId: string) {
    try {
      const response = await fetch(`/api/modules/resource-scheduler/series/${seriesId}/audit`, { headers: { "x-department-id": departmentId } });
      const result = await response.json() as BookingAuditEntry[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error("error" in result ? result.error ?? "Could not load booking history." : "Could not load booking history.");
      setAuditDialog({ departmentId, entries: result });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load booking history."); }
  }

  async function openExtraDates(seriesId: string) {
    try {
      const response = await fetch(`/api/modules/resource-scheduler/series/${seriesId}/extra-dates`, { headers: { "x-department-id": departmentId } });
      const result = await response.json() as ExtraDate[] | { error?: string };
      if (!response.ok || !Array.isArray(result)) throw new Error(!Array.isArray(result) ? result.error ?? "Could not load extra booking dates." : "Could not load extra booking dates.");
      setExtraDatesDialog({ seriesId, rows: result });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load extra booking dates."); }
  }

  async function removeExtraDate(date: ExtraDate) {
    if (!extraDatesDialog) return;
    if (!window.confirm(`Remove the extra booking date ${date.date}?`)) return;
    try {
      await mutate(`/api/modules/resource-scheduler/series/${extraDatesDialog.seriesId}/extra-dates/${date.date}`, "DELETE");
      setNotice("Extra booking date removed.");
      await load();
      await openExtraDates(extraDatesDialog.seriesId);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not remove this extra booking date."); }
  }

  function openOccurrenceEdit(booking: Booking) {
    if (!booking.seriesId) return;
    const date = scheduledBookingDate(booking);
    const allDay = Boolean(booking.allDayDate);
    setOccurrenceEdit({
      seriesAllDay: Boolean(booking.seriesAllDay), allDay, date, seriesId: booking.seriesId, timeZone: booking.timeZone,
      startsAt: allDay ? `${date}T09:00` : localInputInZone(new Date(booking.startsAt), booking.timeZone),
      endsAt: allDay ? `${date}T10:00` : localInputInZone(new Date(booking.endsAt), booking.timeZone),
      quantity: booking.quantity, hasOverride: booking.hasOccurrenceOverride,
    });
    setError(""); setNotice("");
  }

  async function saveOccurrenceEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!occurrenceEdit) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const window = occurrenceEdit.allDay && occurrenceEdit.timeZone
        ? fullDayBookingWindow(occurrenceEdit.date, occurrenceEdit.timeZone)
        : { startsAt: occurrenceEdit.timeZone ? zonedInputToUtc(occurrenceEdit.startsAt, occurrenceEdit.timeZone) : new Date(occurrenceEdit.startsAt).toISOString(),
            endsAt: occurrenceEdit.timeZone ? zonedInputToUtc(occurrenceEdit.endsAt, occurrenceEdit.timeZone) : new Date(occurrenceEdit.endsAt).toISOString() };
      await mutate(`/api/modules/resource-scheduler/series/${occurrenceEdit.seriesId}/occurrences/${occurrenceEdit.date}`, "PUT", {
        ...window, quantity: Number(occurrenceEdit.quantity), ...(occurrenceEdit.seriesAllDay ? { allDay: occurrenceEdit.allDay } : {}),
      });
      setOccurrenceEdit(null); setNotice("Occurrence override saved."); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save this occurrence override."); }
    finally { setSaving(false); }
  }

  async function resetOccurrenceOverride() {
    if (!occurrenceEdit?.hasOverride) return;
    setSaving(true); setError(""); setNotice("");
    try {
      await mutate(`/api/modules/resource-scheduler/series/${occurrenceEdit.seriesId}/occurrences/${occurrenceEdit.date}/override`, "DELETE");
      setOccurrenceEdit(null); setNotice("Occurrence restored to the series defaults."); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not reset this occurrence override."); }
    finally { setSaving(false); }
  }

  function openFutureEdit(booking: Booking) {
    if (!booking.seriesId) return;
    const recurrence = booking.recurrence ?? { frequency: "once" };
    setFutureEdit({ departmentId, remainingLimit: recurrence.count, count: "", clearCount: false, originalEndsOn: recurrence.endsOn ?? "", originalStartsAt: booking.startsAt, originalEndsAt: booking.endsAt, weekdays: recurrence.weekdays, allDay: Boolean(booking.seriesAllDay), seriesId: booking.seriesId, timeZone: booking.timeZone, fromDate: scheduledBookingDate(booking), purpose: booking.purpose, subtitle: booking.subtitle ?? "", description: booking.description ?? "", startsAt: localInputInZone(new Date(booking.startsAt), booking.timeZone), endsAt: localInputInZone(new Date(booking.endsAt), booking.timeZone), quantity: booking.quantity, leadInMinutes: booking.leadInMinutes, cleanupMinutes: booking.cleanupMinutes, frequency: recurrence.frequency, interval: recurrence.interval ?? 1, endsOn: recurrence.endsOn ?? "" });
    setFuturePreview(null); setError(""); setNotice("");
  }

  function futureEditPayload(value: FutureEditForm) {
    const recurrence: Record<string, unknown> = { frequency: value.frequency, interval: Number(value.interval) || 1 };
    if (value.frequency === "weekly" && value.weekdays?.length) recurrence.weekdays = value.weekdays;
    if (value.frequency !== "once") {
      if (value.endsOn || value.originalEndsOn) recurrence.endsOn = value.endsOn || null;
      if (value.clearCount) recurrence.count = null;
      else if (value.count) recurrence.count = Number(value.count);
    }
    const window = value.allDay && value.timeZone
      ? fullDayBookingWindow(value.fromDate, value.timeZone)
      : { startsAt: value.startsAt === localInputInZone(new Date(value.originalStartsAt), value.timeZone) ? value.originalStartsAt
          : value.timeZone ? zonedInputToUtc(value.startsAt, value.timeZone) : new Date(value.startsAt).toISOString(),
          endsAt: value.endsAt === localInputInZone(new Date(value.originalEndsAt), value.timeZone) ? value.originalEndsAt
            : value.timeZone ? zonedInputToUtc(value.endsAt, value.timeZone) : new Date(value.endsAt).toISOString() };
    return { fromDate: value.fromDate, purpose: value.purpose.trim(), subtitle: value.subtitle.trim(), description: value.description.trim(), ...window, quantity: Number(value.quantity), leadInMinutes: Number(value.leadInMinutes), cleanupMinutes: Number(value.cleanupMinutes), recurrence };
  }

  async function previewFutureEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!futureEdit || futureEdit.departmentId !== departmentId) return;
    setSaving(true); setError(""); setFuturePreview(null);
    try {
      const response = await fetch(`/api/modules/resource-scheduler/series/${futureEdit.seriesId}/edit-preview`, { method: "POST", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify(futureEditPayload(futureEdit)) });
      const result = await response.json() as FutureEditPreview | { error?: string };
      if (!response.ok || !("occurrenceCount" in result)) throw new Error("error" in result ? result.error ?? "Could not preview the series edit." : "Could not preview the series edit.");
      setFuturePreview({ ...result, draft: futureEdit });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not preview the series edit."); }
    finally { setSaving(false); }
  }

  async function applyFutureEdit() {
    if (!futureEdit || futureEdit.departmentId !== departmentId || !futurePreview || futurePreview.blocked) return;
    setSaving(true); setError("");
    try {
      await mutate(`/api/modules/resource-scheduler/series/${futureEdit.seriesId}/edit-future`, "PUT", futureEditPayload(futureEdit));
      setFutureEdit(null); setFuturePreview(null); setNotice("Future booking occurrences updated."); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update future occurrences."); setFuturePreview(null); }
    finally { setSaving(false); }
  }

  const scheduledBookingDate = (booking: Booking) => booking.allDayDate ?? booking.occurrenceDate
    ?? localInputInZone(new Date(booking.startsAt), booking.timeZone ?? data.timeZone).slice(0, 10);
  const matchingResourceIds = new Set(data.bookings.filter((booking) => days.includes(scheduledBookingDate(booking))).map((booking) => booking.resourceId));
  const locationResources = loadedDepartment === departmentId ? data.resources : [];
  const resourceOptions = locationResources.filter((resource) => !category || resource.category === category);
  const filteredResources = resourceOptions.filter((resource) =>
    (resourceFilter === "all" || resource.id === resourceFilter) && (!markedOnly || resource.marked)
    && (!search || resource.matchesSearch || matchingResourceIds.has(resource.id)));
  const earliestBookingDay = loadedDepartment === departmentId ? localInputInZone(new Date(Date.now() + 15 * 60_000), data.timeZone).slice(0, 10) : "";
  const bookingsFor = (resourceId: string, day: string) => data.bookings.filter((booking) => booking.resourceId === resourceId && (scheduledBookingDate(booking)) === day);

  function printSchedule() {
    const table = matrixRef.current?.querySelector("table");
    if (!table || loading || loadedScope !== scope) return;

    const popup = window.open("", "_blank", "width=1100,height=760");
    if (!popup) {
      setError("Allow pop-ups to print the resource schedule.");
      return;
    }
    popup.opener = null;

    const doc = popup.document;
    doc.title = "Weekly resource schedule";
    const style = doc.createElement("style");
    style.textContent = `
      @page { size: landscape; margin: 12mm; }
      body { font: 12px/1.4 system-ui, sans-serif; color: #111; margin: 16px; }
      h1 { margin: 0; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      thead { display: table-header-group; }
      th, td { border: 1px solid #777; padding: 5px; vertical-align: top; text-align: left; overflow-wrap: anywhere; }
      article { break-inside: avoid; border-bottom: 1px solid #bbb; padding: 3px 0; }
      article:last-child { border-bottom: 0; }
      strong, span, small { display: block; }
      svg { display: none; }
      @media print { body { margin: 0; } }
    `;
    doc.head.append(style);
    const heading = doc.createElement("h1");
    heading.textContent = "Weekly resource schedule";
    const summary = doc.createElement("p");
    const resource = data.resources.find((item) => item.id === resourceFilter)?.name ?? "All resources";
    const status = statusFilter === "all" ? "All statuses" : statusLabels[statusFilter as Booking["status"]];
    summary.textContent = `${from} to ${to} · ${resource}${category ? ` · ${resourceCategoryLabels[category]}` : ""} · ${status} · ${data.timeZone}${markedOnly ? " · Marked only" : ""}${search ? ` · Search: ${search}` : ""}`;
    const printedTable = doc.importNode(table, true);
    printedTable.querySelectorAll("button, .resource-booking-actions, .resource-booking-description, .resource-booking-beneficiary").forEach((item) => item.remove());
    doc.body.replaceChildren(heading, summary, printedTable);
    popup.focus();
    popup.print();
  }

  return <main className="resource-scheduler-page">
    <header className="page-heading resource-scheduler-heading"><div><div className="eyebrow">BOOKINGS</div><h1>Resource Scheduler</h1><p className="page-subtitle">Check availability, request recurring bookings, and manage setup and cleanup buffers.</p></div><button className="button button-primary" type="button" disabled={loadedDepartment !== departmentId} onClick={() => startRequest()}><Plus size={16} /> Request booking</button></header>
    {error && <p className="resource-scheduler-message is-error" role="alert">{error}</p>}{notice && <p className="resource-scheduler-message is-success" role="status">{notice}</p>}
    <nav className="resource-scheduler-week" aria-label="Resource scheduler views">
      <button className="button button-secondary" type="button" aria-pressed={!showMyBookings} onClick={() => setShowMyBookings(false)}>Schedule</button>
      <button className="button button-secondary" type="button" aria-pressed={showMyBookings} onClick={() => setShowMyBookings(true)}>My bookings</button>
    </nav>
    {showMyBookings ? <MyResourceBookings key={departmentId} departmentId={departmentId} csrfToken={csrfToken} refreshVersion={bookedDaysRevision}
      statusLabels={statusLabels} onHistory={(bookingId, title) => setBookingHistory({ departmentId, bookingId, title })} /> : <>
    <section className="resource-scheduler-toolbar"><div className="resource-scheduler-week"><button className="icon-button" type="button" aria-label="Previous week" onClick={() => setWeek(addDays(week, -7))}><ChevronLeft size={18} /></button><strong>{formatDay(from)} — {formatDay(to)}</strong><button className="icon-button" type="button" aria-label="Next week" onClick={() => setWeek(addDays(week, 7))}><ChevronRight size={18} /></button><button className="button button-secondary" type="button" onClick={() => setWeek(monday(localInputInZone(new Date(), loadedDepartment === departmentId ? data.timeZone : "UTC").slice(0, 10)))}>This week</button>
      <label>Week of<input type="date" value={week} min="0001-01-07" max="9999-12-25" onChange={(event) => {
        if (event.currentTarget.value && event.currentTarget.validity.valid) setWeek(monday(event.currentTarget.value));
      }} /></label></div><div className="resource-scheduler-filters"><label>Search<input type="search" maxLength={100} value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Resources or bookings" /></label><label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All</option><option value="requested">Pending</option><option value="approved">Confirmed</option><option value="declined">Rejected</option><option value="cancelled">Cancelled</option></select></label><label>Resource type<select value={category} onChange={(event) => {
      setCategorySelection({ departmentId, category: event.target.value as ResourceCategory | "" });
      setResourceFilter("all");
    }}><option value="">All resource types</option>{Object.entries(resourceCategoryLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Resource<select value={resourceFilter} onChange={(event) => setResourceFilter(event.target.value)}><option value="all">All resources</option>{resourceOptions.map((resource) => <option key={resource.id} value={resource.id}>{resource.name}</option>)}</select></label><label className="resource-scheduler-marked-filter"><input type="checkbox" checked={markedOnly} onChange={(event) => setMarkedOnly(event.target.checked)} /> Marked only</label><button className="button button-secondary" type="button" disabled={loading || loadedScope !== scope} onClick={printSchedule}><Printer size={16} /> Print schedule</button><button className="button button-secondary" type="button" aria-expanded={showBookedDays} disabled={loadedDepartment !== departmentId} onClick={() => setShowBookedDays((visible) => !visible)}>{showBookedDays ? "Hide booked days" : "Booked days report"}</button></div></section>
    {showBookedDays && loadedDepartment === departmentId && <ResourceBookedDays key={`${departmentId}|${data.timeZone}`}
      departmentId={departmentId} timeZone={data.timeZone} resourceId={resourceFilter !== "all" ? resourceFilter : undefined}
      category={category || undefined} markedOnly={markedOnly} refreshVersion={bookedDaysRevision} />}
    <section className="resource-scheduler-matrix-wrap" ref={matrixRef}><table className="resource-scheduler-matrix"><thead><tr><th>Resource</th>{days.map((day) => <th key={day}>{formatDay(day)}</th>)}</tr></thead><tbody>{loading || loadedScope !== scope ? <tr><td colSpan={8} className="resource-scheduler-empty">{error ? "Schedule unavailable" : "Loading schedule…"}</td></tr> : filteredResources.map((resource) => <tr key={resource.id}><th scope="row"><strong>{resource.name}</strong><button className="resource-settings-button" type="button" disabled={marking || loadedScope !== scope} aria-pressed={resource.marked} aria-label={`Mark ${resource.name}`} onClick={() => void toggleResourceMark(resource)}><Star size={13} fill={resource.marked ? "currentColor" : "none"} /> {resource.marked ? "Marked" : "Mark"}</button><small>{resource.location || resource.category} · {resource.intakeOnly ? "Intake" : `${resource.totalUnits} ${resource.totalUnits === 1 ? "unit" : "units"}`}</small>{canManage && <button className="resource-settings-button" type="button" onClick={() => setEditingResource(resource)}><Settings2 size={13} /> Availability</button>}</th>{days.map((day) => <td key={day}>{bookingsFor(resource.id, day).map((booking) => <article key={booking.id} className={`resource-scheduler-booking status-${booking.status}`}><strong>{booking.allDayDate ? "All day" : `${formatTime(booking.startsAt, booking.timeZone)}–${formatTime(booking.endsAt, booking.timeZone)}`}</strong><span>{booking.purpose}</span>{booking.beneficiaryName && <small className="resource-booking-beneficiary">On behalf of {booking.beneficiaryName}</small>}{booking.subtitle && <small>{booking.subtitle}</small>}{booking.description && <details className="resource-booking-description"><summary>Description</summary><p>{booking.description}</p></details>}<small>{booking.isIntakeRequest && booking.status === "requested" ? "Awaiting assignment" : statusLabels[booking.status]} · {booking.quantity} {booking.quantity === 1 ? "unit" : "units"} · {booking.requesterName}{booking.hasOccurrenceOverride ? " · Date override" : ""}</small>{booking.leadInMinutes + booking.cleanupMinutes > 0 && <small><Clock3 size={12} /> {booking.leadInMinutes}m setup · {booking.cleanupMinutes}m cleanup</small>}{booking.hasLinkedAppointment && !booking.canOpenCalendar && <small>Linked to calendar appointment</small>}
      {booking.canEditDetails && <div className="resource-booking-actions"><button type="button"
        onClick={() => setDetailsEditor({ departmentId, bookingId: booking.id })}><Pencil size={13} /> Edit details</button></div>}
      {booking.canOpenCalendar && onOpenCalendarAppointment && <div className="resource-booking-actions"><button type="button" onClick={() => setCalendarLinks({ departmentId, bookingId: booking.id })}>Linked appointments</button></div>}{(canManage || booking.canCancel) && <div className="resource-booking-actions"><button type="button" onClick={() => setBookingHistory({ departmentId, bookingId: booking.id, title: booking.resourceName })}><History size={13} /> Booking history</button>
      {booking.canCopy && <button type="button" disabled={Boolean(copyLoading)} onClick={() => void copyBooking(booking)}>
        {copyLoading === booking.id ? "Copying…" : "Copy booking"}</button>}</div>}{!booking.importedFrom && canManage && booking.status === "requested" && <div className="resource-booking-actions">{!booking.isIntakeRequest && <button type="button" onClick={() => void changeStatus(booking,"approved")}>Approve</button>}<button type="button" onClick={() => void changeStatus(booking,"declined")}>Reject</button>
      {booking.canReassign && data.resources.some((candidate) => candidate.active && !candidate.calendarRequired && !candidate.intakeOnly && candidate.id !== booking.resourceId)
        && <button type="button" onClick={() => {
          setError(""); setAssignmentError(""); setNotice(""); setReassignment({ departmentId, booking, resourceId: "" });
        }}>Assign resource</button>}</div>}{booking.status !== "cancelled" && booking.status !== "declined" && booking.canCancel && <div className="resource-booking-actions"><button type="button" onClick={() => void changeStatus(booking,"cancelled")}>Cancel</button>{booking.seriesId && booking.canEditSeries && <>{booking.status === "requested" && <button type="button" onClick={() => openOccurrenceEdit(booking)}><Pencil size={13} /> Edit date</button>}<button type="button" onClick={() => openFutureEdit(booking)}><Pencil size={13} /> Edit future</button><button type="button" onClick={() => void openSeriesHistory(booking.seriesId!)}><History size={13} /> Series history</button><button type="button" onClick={() => { setDateAction({ seriesId: booking.seriesId!, action: "extra" }); setDateValue(""); }}>Add date</button><button type="button" onClick={() => void openExtraDates(booking.seriesId!)}>Extra dates</button><button type="button" onClick={() => { setDateAction({ seriesId: booking.seriesId!, action: "exclude" }); setDateValue(day); }}>Skip date</button><button type="button" onClick={() => void archiveSeries(booking.seriesId!)}>Cancel series</button></>}</div>}</article>)}{canRequestResource(resource) && day >= earliestBookingDay && <button className="resource-settings-button resource-scheduler-cell-request" type="button"
      aria-label={`Request ${resource.name} on ${formatDay(day)}`} onClick={() => startRequest({ resourceId: resource.id, date: day })}><Plus size={13} /> Request</button>}</td>)}</tr>)}{!filteredResources.length && <tr><td colSpan={8} className="resource-scheduler-empty">{search ? "No resources or bookings match the search." : markedOnly ? "No marked resources match the current filter." : category ? "No bookable resources match this type." : "No bookable resources are available for this location."}</td></tr>}</tbody></table></section>

    </>}
    {calendarLinks?.departmentId === departmentId && onOpenCalendarAppointment &&
      <BookingCalendarLinks key={`${departmentId}:${calendarLinks.bookingId}`} departmentId={departmentId} bookingId={calendarLinks.bookingId}
        onClose={() => setCalendarLinks(null)} onOpen={(target) => { setCalendarLinks(null); onOpenCalendarAppointment(target); }} />}
    {reassignment?.departmentId === departmentId && <div className="modal-backdrop" role="presentation">
      <section className="modal resource-scheduler-modal" role="dialog" aria-modal="true" aria-labelledby="reassign-resource">
        <div className="modal-heading"><div><h2 id="reassign-resource">Assign a resource</h2>
          <p>{reassignment.booking.purpose} · {reassignment.booking.resourceName}</p></div>
          <button type="button" className="icon-button" aria-label="Close" onClick={() => setReassignment(null)}><X size={18} /></button></div>
        <form onSubmit={(event) => void assignResource(event)}>
          <label>New resource<select required value={reassignment.resourceId} onChange={(event) => setReassignment({ ...reassignment, resourceId: event.target.value })}>
            <option value="">Choose a resource</option>
            {data.resources.filter((candidate) => candidate.active && !candidate.calendarRequired && !candidate.intakeOnly && candidate.id !== reassignment.booking.resourceId)
              .map((candidate) => <option value={candidate.id} key={candidate.id}>{candidate.name} · {candidate.location || candidate.category}</option>)}
          </select></label>
          {assignmentError && <p role="alert" className="resource-scheduler-message is-error">{assignmentError}</p>}
          <small>The booking stays pending. Availability is checked for the new resource.</small>
          <div className="form-actions"><button type="button" className="button button-secondary" onClick={() => setReassignment(null)}>Cancel</button>
            <button type="submit" className="button button-primary" disabled={saving || !reassignment.resourceId}>Assign resource</button></div>
        </form>
      </section></div>}
    {requestDepartmentId === departmentId && loadedDepartment === departmentId && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setRequestDepartmentId(null)}><section className="modal resource-scheduler-modal" role="dialog" aria-modal="true" aria-labelledby="resource-request-title"><div className="modal-heading"><div><span className="eyebrow">RESOURCE REQUEST</span><h2 id="resource-request-title">{copyTiming ? "Copy booking to a new request" : "Request a booking"}</h2><p>Times use the location time zone ({data.timeZone}). Conflicts and unit availability are checked before saving. Book Calendar-required resources from a saved Calendar appointment.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setRequestDepartmentId(null)}><X size={18} /></button></div><form onSubmit={(event) => void createSeries(event)}><label>Resource<select required disabled={additionalResources.length > 0} value={form.resourceId} onChange={(event) => { const resource = data.resources.find((item) => item.id === event.target.value); setForm((current) => ({ ...current, resourceId: event.target.value, leadInMinutes: resource?.defaultLeadInMinutes ?? 0, cleanupMinutes: resource?.defaultCleanupMinutes ?? 0 })); }}><option value="">Choose a resource</option>{data.resources.filter((item) => item.active).map((resource) => <option key={resource.id} value={resource.id} disabled={!canRequestResource(resource)}>{resource.name} · {resource.location || resource.category}{resource.calendarRequired ? " · Calendar required" : ""}{resource.managerBookingOnly ? " · Managers only" : ""}{resource.intakeOnly ? " · Intake" : ""}</option>)}</select></label><label>Purpose<input required maxLength={240} value={form.purpose} onChange={(event) => setForm((current) => ({ ...current, purpose: event.target.value }))} /></label>
      <label>Subtitle <input maxLength={240} value={form.subtitle} onChange={(event) => setForm((current) => ({ ...current, subtitle: event.target.value }))} /></label>
      <label>Description<textarea rows={3} maxLength={2000} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} /></label>
      {data.canBookForOthers && <ResourceBookingBeneficiary key={departmentId} departmentId={departmentId} selected={beneficiary} onChange={setBeneficiary} />}<label><input type="checkbox" checked={fullDayDate !== null} onChange={(event) => setFullDayDate(event.target.checked ? form.startsAt.slice(0, 10) : null)} /> Reserve full day</label>{fullDayDate !== null
      ? <label>Booking date<input type="date" required value={fullDayDate} onChange={(event) => setFullDayDate(event.target.value)} /><small>Reserves this date from local midnight until the next local midnight.</small></label>
      : <>{copyTiming && <label>Copy to date<input type="date" value={form.startsAt.slice(0, 10)} onChange={(event) => setCopiedBookingDate(event.target.value)} /></label>}
      <div className="resource-scheduler-field-grid"><label>Start<input type="datetime-local" required value={form.startsAt} onChange={(event) => setForm((current) => ({ ...current, startsAt: event.target.value }))} /></label><label>End<input type="datetime-local" required value={form.endsAt} onChange={(event) => setForm((current) => ({ ...current, endsAt: event.target.value }))} /></label></div></>}
      {!previewResource?.intakeOnly && <><label>Repeat<select disabled={additionalResources.length > 0} value={form.recurrence} onChange={(event) => setForm((current) => ({ ...current, recurrence: event.target.value }))}><option value="once">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>{form.recurrence !== "once" && <div className="resource-scheduler-field-grid"><label>Every<input type="number" min={1} max={366} value={form.interval} onChange={(event) => setForm((current) => ({ ...current, interval: Number(event.target.value) }))} /></label><label>Repeat through<input type="date" value={form.endsOn} onChange={(event) => setForm((current) => ({ ...current, endsOn: event.target.value }))} /></label></div>}</>}
      <div className="resource-scheduler-field-grid"><label>Quantity<input type="number" min={1} max={10000} value={form.quantity} onChange={(event) => setForm((current) => ({ ...current, quantity: Number(event.target.value) }))} /></label><label>Setup / lead-in (minutes)<input type="number" min={0} max={10080} value={form.leadInMinutes} onChange={(event) => setForm((current) => ({ ...current, leadInMinutes: Number(event.target.value) }))} /></label><label>Cleanup (minutes)<input type="number" min={0} max={10080} value={form.cleanupMinutes} onChange={(event) => setForm((current) => ({ ...current, cleanupMinutes: Number(event.target.value) }))} /></label></div>{!previewResource?.intakeOnly && (fullDayDate === null || form.recurrence !== "once") && <><label>Extra dates (comma-separated, YYYY-MM-DD)<input disabled={additionalResources.length > 0} placeholder="2026-12-24, 2026-12-31" value={form.extraDates} onChange={(event) => setForm((current) => ({ ...current, extraDates: event.target.value }))} /></label><label>Skip dates (comma-separated, YYYY-MM-DD)<input disabled={additionalResources.length > 0} placeholder="2026-12-25" value={form.excludedDates} onChange={(event) => setForm((current) => ({ ...current, excludedDates: event.target.value }))} /></label></>}{canManage && !previewResource?.intakeOnly && <label>Link to calendar appointment<select disabled={additionalResources.length > 0} value={form.linkedAppointmentId} onChange={(event) => setForm((current) => ({ ...current, linkedAppointmentId: event.target.value }))}><option value="">No appointment link</option>{appointments.map((appointment) => <option key={`${appointment.appointmentId}-${appointment.occurrenceStartAt}`} value={appointment.appointmentId}>{appointment.title} · {formatTime(appointment.occurrenceStartAt)} · {appointment.calendarName}</option>)}</select></label>}{previewResource?.intakeOnly && <p>This request waits for a reviewer to assign a specific resource.</p>}
      {additionalResources.map((selection) => {
        const resource = data.resources.find((item) => item.id === selection.resourceId);
        return <fieldset key={selection.resourceId}>
          <legend>{resource?.name ?? "Unavailable resource"}</legend>
          <div className="resource-scheduler-field-grid">
            {([
              ["quantity", "Quantity", 1, resource?.totalUnits ?? 10000],
              ["leadInMinutes", "Setup / lead-in (minutes)", 0, 10080],
              ["cleanupMinutes", "Cleanup (minutes)", 0, 10080],
            ] as const).map(([field, label, minimum, maximum]) => <label key={field}>{label}<input required type="number" min={minimum} max={maximum} value={selection[field]} onChange={(event) => {
              const value = Number(event.target.value);
              setAdditionalResources((current) => current.map((item) => item.resourceId === selection.resourceId ? { ...item, [field]: value } : item));
            }} /></label>)}
          </div>
          <button type="button" className="button button-secondary" onClick={() => setAdditionalResources((current) => current.filter((item) => item.resourceId !== selection.resourceId))}>Remove {resource?.name ?? "resource"}</button>
        </fieldset>;
      })}
      {canAddResources && additionalOptions.length > 0 && additionalResources.length < 19 && <label>Add a resource<select value="" onChange={(event) => {
        const resource = additionalOptions.find((item) => item.id === event.target.value);
        if (resource) setAdditionalResources((current) => [...current, { resourceId: resource.id, quantity: 1,
          leadInMinutes: resource.defaultLeadInMinutes, cleanupMinutes: resource.defaultCleanupMinutes }]);
      }}><option value="">Choose another resource</option>{additionalOptions.map((resource) => <option key={resource.id} value={resource.id}>{resource.name} · {resource.location || resource.category}</option>)}</select></label>}
      {previewResource && !previewResource.intakeOnly && <>
      {form.recurrence !== "once" && <small>The availability check covers the selected time. The full series is checked when you save.</small>}
      <ResourceAvailabilityCheck
        key={JSON.stringify([departmentId, form.resourceId, form.startsAt, form.endsAt, fullDayDate, form.quantity, form.leadInMinutes, form.cleanupMinutes, additionalResources])}
        getWindow={getRequestWindow}
        headers={{ "x-department-id": departmentId, "x-csrf-token": csrfToken }}
        selections={[{ resourceId: previewResource.id, name: previewResource.name, quantity: Number(form.quantity),
          leadInMinutes: Number(form.leadInMinutes), cleanupMinutes: Number(form.cleanupMinutes) }, ...additionalResources.map((selection) => ({
            ...selection, name: data.resources.find((item) => item.id === selection.resourceId)?.name ?? "Unavailable resource",
          }))]}
        disabled={saving || (fullDayDate !== null ? !fullDayDate : !form.startsAt || !form.endsAt)}
      />
    </>}<div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setRequestDepartmentId(null)}>Cancel</button><button className="button button-primary" type="submit" disabled={saving || !previewResource || !canRequestResource(previewResource)}>{saving ? "Checking availability…" : "Save booking request"}</button></div></form></section></div>}

    {editingResource && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setEditingResource(null)}><section className="modal resource-scheduler-modal" role="dialog" aria-modal="true" aria-labelledby="resource-settings-title"><div className="modal-heading"><div><span className="eyebrow">AVAILABILITY</span><h2 id="resource-settings-title">{editingResource.name}</h2><p>Set the number of units and default setup buffers.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setEditingResource(null)}><X size={18} /></button></div><form onSubmit={(event) => void saveResourceSettings(event)}><label>Units available<input type="number" name="totalUnits" required min={1} max={10000} defaultValue={editingResource.totalUnits} /></label><div className="resource-scheduler-field-grid"><label>Default lead-in minutes<input type="number" name="defaultLeadInMinutes" min={0} max={10080} defaultValue={editingResource.defaultLeadInMinutes} /></label><label>Default cleanup minutes<input type="number" name="defaultCleanupMinutes" min={0} max={10080} defaultValue={editingResource.defaultCleanupMinutes} /></label></div><label><span><input type="checkbox" name="calendarRequired" defaultChecked={editingResource.calendarRequired} /> Require a saved Calendar occurrence for new bookings</span></label>
      <label><span><input type="checkbox" name="intakeOnly" defaultChecked={editingResource.intakeOnly} /> Accept overlapping intake requests</span>
        <small>Requests stay pending until a manager assigns a specific resource.</small></label>
      <label><span><input type="checkbox" name="managerBookingOnly" defaultChecked={editingResource.managerBookingOnly} /> Only resource managers can make new bookings</span></label>
      <label>Who can see and request this resource
        <select name="visibilityGroupId" defaultValue={editingResource.visibilityGroupRestricted ? keepVisibilityGroup : editingResource.visibilityGroupId ?? ""}>
          {editingResource.visibilityGroupRestricted && <option value={keepVisibilityGroup}>Keep current group restriction</option>}
          <option value="">Everyone at this location</option>
          {editingResource.visibilityGroupId && !data.visibilityGroups?.some((group) => group.id === editingResource.visibilityGroupId)
            && <option value={editingResource.visibilityGroupId}>Current group (inactive or unavailable)</option>}
          {data.visibilityGroups?.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select>
        <small>Resource managers retain access. People can still manage bookings they already own.</small>
      </label>
      <label>Responsible person
        <select name="responsibleUserId" defaultValue={editingResource.responsibleUserId ?? ""}>
          <option value="">Notify all eligible managers</option>
          {editingResource.responsibleUserId && !data.responsiblePeople?.some((person) => person.id === editingResource.responsibleUserId)
            && <option value={editingResource.responsibleUserId}>Current assignment (no longer eligible)</option>}
          {data.responsiblePeople?.map((person) => <option key={person.id} value={person.id}>{person.displayName}</option>)}
        </select>
        <small>Pending requests go to this person while they can manage bookings. Otherwise they go to the eligible managers.</small>
      </label><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setEditingResource(null)}>Cancel</button><button className="button button-primary" type="submit">Save availability</button></div></form></section></div>}

    {occurrenceEdit && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setOccurrenceEdit(null)}><section className="modal resource-scheduler-modal" role="dialog" aria-modal="true" aria-labelledby="occurrence-edit-title"><div className="modal-heading"><div><span className="eyebrow">RECURRING BOOKING</span><h2 id="occurrence-edit-title">Edit this date</h2><p>Changes apply only to {occurrenceEdit.date}. Times use the series time zone ({occurrenceEdit.timeZone ?? "UTC"}).</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setOccurrenceEdit(null)}><X size={18} /></button></div><form onSubmit={(event) => void saveOccurrenceEdit(event)}><label>Date<input type="date" value={occurrenceEdit.date} disabled /></label>{occurrenceEdit.seriesAllDay && <label><input type="checkbox" checked={occurrenceEdit.allDay} onChange={(event) => setOccurrenceEdit({ ...occurrenceEdit, allDay: event.target.checked })} /> Reserve full day</label>}{!occurrenceEdit.allDay && <div className="resource-scheduler-field-grid"><label>Start<input type="datetime-local" required value={occurrenceEdit.startsAt} onChange={(event) => setOccurrenceEdit({ ...occurrenceEdit, startsAt: event.target.value })} /></label><label>End<input type="datetime-local" required value={occurrenceEdit.endsAt} onChange={(event) => setOccurrenceEdit({ ...occurrenceEdit, endsAt: event.target.value })} /></label></div>}<label>Quantity<input type="number" required min={1} max={10000} value={occurrenceEdit.quantity} onChange={(event) => setOccurrenceEdit({ ...occurrenceEdit, quantity: Number(event.target.value) })} /></label><p className="resource-scheduler-empty">Only pending bookings can be edited. Availability and conflicts are checked when you save.</p><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setOccurrenceEdit(null)}>Cancel</button>{occurrenceEdit.hasOverride && <button className="button button-secondary" type="button" onClick={() => void resetOccurrenceOverride()} disabled={saving}>{saving ? "Saving…" : "Reset to series defaults"}</button>}<button className="button button-primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save date override"}</button></div></form></section></div>}
{futureEdit?.departmentId === departmentId && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setFutureEdit(null)}><section className="modal resource-scheduler-modal" role="dialog" aria-modal="true" aria-labelledby="series-edit-title"><div className="modal-heading"><div><span className="eyebrow">RECURRING BOOKING</span><h2 id="series-edit-title">Edit future occurrences</h2><p>Approved and started bookings keep their existing schedule and details.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => { setFutureEdit(null); setFuturePreview(null); }}><X size={18} /></button></div><form onSubmit={(event) => void previewFutureEdit(event)}><label>Apply from date<input type="date" required value={futureEdit.fromDate} onChange={(event) => { setFutureEdit((current) => { if (!current) return current; if (current.allDay) return { ...current, fromDate: event.target.value }; const start = new Date(`${event.target.value}T${current.startsAt.slice(11, 16)}`); const duration = new Date(current.endsAt).getTime() - new Date(current.startsAt).getTime(); return { ...current, fromDate: event.target.value, startsAt: localInput(start), endsAt: localInput(new Date(start.getTime() + duration)) }; }); setFuturePreview(null); }} /></label><label>Purpose<input required maxLength={240} value={futureEdit.purpose} onChange={(event) => { setFutureEdit({ ...futureEdit, purpose: event.target.value }); setFuturePreview(null); }} /></label>
      <label>Subtitle <input maxLength={240} value={futureEdit.subtitle} onChange={(event) => { setFutureEdit({ ...futureEdit, subtitle: event.target.value }); setFuturePreview(null); }} /></label>
      <label>Description<textarea rows={3} maxLength={2000} value={futureEdit.description} onChange={(event) => { setFutureEdit({ ...futureEdit, description: event.target.value }); setFuturePreview(null); }} /></label>{futureEdit.allDay ? <p>Each occurrence reserves a full day in {futureEdit.timeZone}.</p> : <div className="resource-scheduler-field-grid"><label>Start<input type="datetime-local" required value={futureEdit.startsAt} onChange={(event) => { setFutureEdit({ ...futureEdit, startsAt: event.target.value }); setFuturePreview(null); }} /></label><label>End<input type="datetime-local" required value={futureEdit.endsAt} onChange={(event) => { setFutureEdit({ ...futureEdit, endsAt: event.target.value }); setFuturePreview(null); }} /></label></div>}<label>Repeat<select value={futureEdit.frequency} onChange={(event) => { setFutureEdit({ ...futureEdit, frequency: event.target.value, weekdays: undefined }); setFuturePreview(null); }}><option value="once">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="yearly">Yearly</option></select></label>{futureEdit.frequency !== "once" && <div className="resource-scheduler-field-grid"><label>Every<input type="number" min={1} max={366} value={futureEdit.interval} onChange={(event) => { setFutureEdit({ ...futureEdit, interval: Number(event.target.value) }); setFuturePreview(null); }} /></label><label>Repeat through<input type="date" value={futureEdit.endsOn} onChange={(event) => { setFutureEdit({ ...futureEdit, endsOn: event.target.value }); setFuturePreview(null); }} /></label><label>Future regular repeat limit<input type="number" min={1} max={500} placeholder="Keep existing limit" disabled={futureEdit.clearCount}
        value={futureEdit.count} onChange={(event) => { setFutureEdit({ ...futureEdit, count: event.target.value }); setFuturePreview(null); }} /><small>Set a count to use it with a changed end date.</small></label>
      {futureEdit.remainingLimit !== undefined && <label><input type="checkbox" checked={futureEdit.clearCount}
        onChange={(event) => { setFutureEdit({ ...futureEdit, clearCount: event.target.checked }); setFuturePreview(null); }} /> Remove regular repeat limit</label>}</div>}<div className="resource-scheduler-field-grid"><label>Quantity<input type="number" min={1} max={10000} value={futureEdit.quantity} onChange={(event) => { setFutureEdit({ ...futureEdit, quantity: Number(event.target.value) }); setFuturePreview(null); }} /></label><label>Setup / lead-in (minutes)<input type="number" min={0} max={10080} value={futureEdit.leadInMinutes} onChange={(event) => { setFutureEdit({ ...futureEdit, leadInMinutes: Number(event.target.value) }); setFuturePreview(null); }} /></label><label>Cleanup (minutes)<input type="number" min={0} max={10080} value={futureEdit.cleanupMinutes} onChange={(event) => { setFutureEdit({ ...futureEdit, cleanupMinutes: Number(event.target.value) }); setFuturePreview(null); }} /></label></div>{futurePreview && <aside className={`resource-series-edit-preview${futurePreview.blocked ? " is-blocked" : ""}`} aria-live="polite"><strong>{futurePreview.blocked ? "Changes blocked" : "Review these changes"}</strong><p>{futurePreview.occurrenceCount} future occurrences · {futurePreview.addedCount} added · {futurePreview.updatedCount} updated · {futurePreview.cancelledCount} cancelled</p>{futurePreview.visibilityRequired && <p>Access to this resource is required to add new bookings.</p>}{futurePreview.managerRequired && <p>A resource manager must add any new bookings for this resource.</p>}{futurePreview.calendarRequired && <p>Add each new booking from a saved Calendar appointment.</p>}{futurePreview.preservedApprovedCount > 0 && <p>{futurePreview.preservedApprovedCount} approved occurrence(s) will stay unchanged.</p>}
      {futurePreview.remainingRegularCount !== undefined && futurePreview.remainingRegularCount !== null && <p>Regular repeat limit: {futurePreview.remainingRegularCount}. Skipped dates count toward this limit. Extra dates are separate.</p>}
      {futurePreview.blockedApprovedCount > 0 && <p>{futurePreview.blockedApprovedCount} approved occurrence(s) would change or be removed. Keep their timing, quantity and buffers to apply the edit.</p>}
      {futurePreview.blockedStartedCount > 0 && <p>{futurePreview.blockedStartedCount} booking(s) have already started and would change or be removed.</p>}</aside>}<div className="form-actions"><button className="button button-secondary" type="button" onClick={() => { setFutureEdit(null); setFuturePreview(null); }}>Cancel</button>{!futurePreview ? <button className="button button-primary" type="submit" disabled={saving}>{saving ? "Preparing preview…" : "Preview changes"}</button> : <button className="button button-primary" type="button" disabled={saving || futurePreview.blocked} onClick={() => void applyFutureEdit()}>{saving ? "Applying…" : "Confirm and apply changes"}</button>}</div></form></section></div>}
    {detailsEditor?.departmentId === departmentId && <BookingDetailsDialog key={detailsEditor.bookingId}
      {...detailsEditor} csrfToken={csrfToken} onClose={() => setDetailsEditor(null)} onSaved={(changed, needsApproval) => {
        setDetailsEditor(null);
        if (changed) { setNotice(needsApproval ? "Booking updated and awaiting approval." : "Booking details updated."); void load(); }
      }} />}
    {bookingHistory?.departmentId === departmentId && <BookingAuditDialog key={bookingHistory.bookingId} {...bookingHistory} onClose={() => setBookingHistory(null)} />}
    {auditDialog?.departmentId === departmentId && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setAuditDialog(null)}><section className="modal resource-scheduler-modal" role="dialog" aria-modal="true" aria-labelledby="series-audit-title"><div className="modal-heading"><div><span className="eyebrow">RECURRING BOOKING</span><h2 id="series-audit-title">Series history</h2></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setAuditDialog(null)}><X size={18} /></button></div><AuditList entries={auditDialog.entries} empty="No changes have been recorded for this booking series." /></section></div>}
    {extraDatesDialog && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setExtraDatesDialog(null)}><section className="modal resource-scheduler-modal" role="dialog" aria-modal="true" aria-labelledby="extra-dates-title"><div className="modal-heading"><div><span className="eyebrow">RECURRING BOOKING</span><h2 id="extra-dates-title">Extra booking dates</h2><p>Remove an added date to cancel its pending booking and take it out of the series.</p></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setExtraDatesDialog(null)}><X size={18} /></button></div>{extraDatesDialog.rows.length ? <ul className="resource-scheduler-extra-dates">{extraDatesDialog.rows.map((row) => <li key={row.date}><span><strong>{row.date}</strong><small>{row.startsAt ? `${formatTime(row.startsAt)}–${formatTime(row.endsAt ?? row.startsAt)} · ${row.status ? statusLabels[row.status] : "No active booking"}` : "No active booking"}</small></span><button type="button" disabled={row.status === "approved"} title={row.status === "approved" ? "Cancel the approved booking individually first." : undefined} onClick={() => void removeExtraDate(row)}>Remove</button></li>)}</ul> : <p className="resource-scheduler-empty">There are no extra dates in this series.</p>}</section></div>}
    {dateAction && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && setDateAction(null)}><section className="modal resource-scheduler-modal" role="dialog" aria-modal="true" aria-labelledby="series-date-title"><div className="modal-heading"><div><span className="eyebrow">RECURRING BOOKING</span><h2 id="series-date-title">{dateAction.action === "extra" ? "Add an extra date" : "Skip this occurrence"}</h2></div><button className="icon-button" type="button" aria-label="Close" onClick={() => setDateAction(null)}><X size={18} /></button></div><form onSubmit={(event) => void submitDateAction(event)}><label>Date<input required type="date" min={new Date().toISOString().slice(0,10)} value={dateValue} onChange={(event) => setDateValue(event.target.value)} /></label><div className="form-actions"><button className="button button-secondary" type="button" onClick={() => setDateAction(null)}>Cancel</button><button className="button button-primary" type="submit">{dateAction.action === "extra" ? "Add date" : "Skip date"}</button></div></form></section></div>}
  </main>;
}
