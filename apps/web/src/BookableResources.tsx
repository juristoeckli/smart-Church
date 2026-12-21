import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Building2, CalendarDays, Check, Clock3, Plus, Trash2 } from "lucide-react";
import type { BookableResource, ResourceBooking } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { getActiveLanguage } from "./i18n";
import { moduleTranslation } from "./module-registry";
import { translationsForModule } from "./modules/translations";
import { subscribeRealtime } from "./realtime";

type Resource = BookableResource & { calendarRequired?: boolean; canRequestBooking?: boolean };
type Draft = { name: string; category: BookableResource["category"]; description: string; location: string; capacity: string; requiresApproval: boolean; active: boolean };
const emptyDraft: Draft = { name: "", category: "room", description: "", location: "", capacity: "", requiresApproval: true, active: true };
const resourceTranslations = translationsForModule("core-resources");
function localDateTime(value: string) { const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }
function displayDate(value: string) { return formatUserDate(value, true); }

export function BookableResources({ departmentId, userId, canManage, navigationTarget, onNavigationHandled }: { departmentId: string; userId: string; canManage: boolean; navigationTarget?: { id: string; requestId: number } | null; onNavigationHandled?: (requestId: number) => void }) {
  const language = getActiveLanguage();
  const t = (key: string) => moduleTranslation(resourceTranslations, language, key, key);
  const importedBookingLabel = { en: "ChurchTools · read-only", de: "ChurchTools · schreibgeschützt", fr: "ChurchTools · lecture seule", it: "ChurchTools · sola lettura" }[language];
  const [resources, setResources] = useState<Resource[]>([]);
  const [bookings, setBookings] = useState<ResourceBooking[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [focusedBookingId, setFocusedBookingId] = useState("");
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [purpose, setPurpose] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const selected = resources.find((item) => item.id === selectedId) ?? null;
  const visibleResources = useMemo(() => resources.filter((item) => canManage || item.active), [resources, canManage]);
  const otherOwnedBookings = bookings.filter((booking) => booking.requestedBy === userId && !visibleResources.some((resource) => resource.id === booking.resourceId));
  const selectedBookings = useMemo(() => bookings.filter((item) => item.resourceId === selectedId), [bookings, selectedId]);

  async function load(signal?: AbortSignal) {
    setLoading(true); setError("");
    try {
      const headers = { "x-department-id": departmentId };
      const responses = await Promise.all([fetch("/api/resources", { headers, signal }), fetch("/api/resource-bookings", { headers, signal })]);
      const data = await Promise.all(responses.map((response) => response.json()));
      if (!responses[0].ok || !Array.isArray(data[0])) throw new Error(data[0].error ?? t("Could not load resources."));
      if (!responses[1].ok || !Array.isArray(data[1])) throw new Error(data[1].error ?? t("Could not load bookings."));
      if (signal?.aborted) return;
      setResources(data[0] as Resource[]); setBookings(data[1] as ResourceBooking[]);
      setSelectedId((current) => data[0].some((item: BookableResource) => item.id === current) ? current : data[0].find((item: BookableResource) => item.active)?.id ?? data[0][0]?.id ?? "");
    } catch (reason) { if (!signal?.aborted) setError(t(reason instanceof Error ? reason.message : "Could not load resources.")); }
    finally { if (!signal?.aborted) setLoading(false); }
  }
  useEffect(() => {
    let controller = new AbortController();
    void load(controller.signal);
    const unsubscribe = subscribeRealtime("core:resources:changed", () => {
      controller.abort();
      controller = new AbortController();
      void load(controller.signal);
    });
    return () => { controller.abort(); unsubscribe(); };
  }, [departmentId]);
  useEffect(() => {
    setDraft(selected ? { name: selected.name, category: selected.category, description: selected.description, location: selected.location, capacity: selected.capacity ? String(selected.capacity) : "", requiresApproval: selected.requiresApproval, active: selected.active } : emptyDraft);
  }, [selectedId, selected?.name, selected?.category, selected?.description, selected?.location, selected?.capacity, selected?.requiresApproval, selected?.active]);

  useEffect(() => {
    if (!navigationTarget || loading) return;
    const booking = bookings.find((item) => item.id === navigationTarget.id);
    const resource = resources.find((item) => item.id === navigationTarget.id);
    const resourceId = booking?.resourceId ?? resource?.id;
    if (resourceId) {
      setSelectedId(resourceId);
      setFocusedBookingId(booking?.id ?? "");
      if (booking) window.setTimeout(() => document.querySelector<HTMLElement>(`[data-booking-id="${booking.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    }
    onNavigationHandled?.(navigationTarget.requestId);
  }, [navigationTarget?.requestId, bookings, resources, loading, onNavigationHandled]);

  async function saveResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError("");
    try {
      const response = await fetch(selected ? "/api/resources/" + selected.id : "/api/resources", {
        method: selected ? "PUT" : "POST", headers: { "content-type": "application/json", "x-department-id": departmentId },
        body: JSON.stringify({ ...draft, capacity: draft.capacity ? Number(draft.capacity) : undefined }),
      });
      const result = await response.json() as BookableResource | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? t("Could not save resource.") : t("Could not save resource."));
      setResources((current) => selected ? current.map((item) => item.id === result.id ? result : item) : [...current, result].sort((a, b) => a.name.localeCompare(b.name)));
      setSelectedId(result.id);
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not save resource.")); }
    finally { setSaving(false); }
  }

  async function bookResource(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected || selected.calendarRequired || selected.canRequestBooking === false) return;
    setSaving(true); setError("");
    try {
      const response = await fetch("/api/resource-bookings", { method: "POST", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ resourceId: selected.id, purpose, startsAt: new Date(startsAt).toISOString(), endsAt: new Date(endsAt).toISOString() }) });
      const result = await response.json() as ResourceBooking | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? t("Could not request this resource.") : t("Could not request this resource."));
      setBookings((current) => [...current, result].sort((a, b) => a.startsAt.localeCompare(b.startsAt)));
      setPurpose(""); setStartsAt(""); setEndsAt("");
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not request this resource.")); }
    finally { setSaving(false); }
  }

  async function changeBooking(booking: ResourceBooking, status: "approved" | "declined" | "cancelled") {
    if (booking.importedFrom) return;
    setError("");
    try {
      const response = await fetch("/api/resource-bookings/" + booking.id + "/status", { method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId }, body: JSON.stringify({ status }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? t("Could not update booking."));
      if (status !== "approved") setBookings((current) => current.filter((item) => item.id !== booking.id));
      else setBookings((current) => current.map((item) => item.id === booking.id ? { ...item, status } : item));
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not update booking.")); }
  }

  async function archiveResource(resource: BookableResource) {
    if (!window.confirm(t("Remove “{name}” from available resources? Existing bookings will be kept.").replace("{name}", resource.name))) return;
    try {
      const response = await fetch("/api/resources/" + resource.id, { method: "DELETE", headers: { "x-department-id": departmentId } });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? t("Could not archive resource."));
      setResources((current) => current.map((item) => item.id === resource.id ? { ...item, active: false } : item));
      setSelectedId(resources.find((item) => item.id !== resource.id && item.active)?.id ?? "");
    } catch (reason) { setError(t(reason instanceof Error ? reason.message : "Could not archive resource.")); }
  }

  const resourceForm = (creating: boolean) => <form className="community-bookable-form" onSubmit={saveResource}>
    <label>{t("Name")}<input required maxLength={120} autoFocus={creating} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} placeholder={t("e.g. Meeting room A")} /></label>
    <label>{t("Type")}<select value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value as Draft["category"] })}><option value="room">{t("Meeting room")}</option><option value="vehicle">{t("Vehicle")}</option><option value="equipment">{t("Equipment")}</option><option value="other">{t("Other")}</option></select></label>
    <label>{t("Location")}<input maxLength={160} value={draft.location} onChange={(event) => setDraft({ ...draft, location: event.target.value })} /></label>
    <label>{t("Capacity")}<input type="number" min="1" max="10000" value={draft.capacity} onChange={(event) => setDraft({ ...draft, capacity: event.target.value })} /></label>
    <label className="community-resource-description">{t("Description")}<textarea rows={2} maxLength={1000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} /></label>
    <label className="community-resource-check"><input type="checkbox" checked={draft.requiresApproval} onChange={(event) => setDraft({ ...draft, requiresApproval: event.target.checked })} />{t("Booking requests need approval")}</label>
    {!creating && <label className="community-resource-check"><input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />{t("Available to book")}</label>}
    <button className="button button-primary" type="submit" disabled={saving || !draft.name.trim()}>{creating ? <Plus size={15} /> : <Check size={14} />}{t(creating ? "Create resource" : "Save details")}</button>
  </form>;

  return <>
    <div className={"demo-notice " + (error ? "demo-notice-error" : "")}><span className="demo-dot" />{error || t("Manage shared spaces, vehicles, and equipment.")}{error && <button className="event-retry" type="button" onClick={() => void load()}>{t("Try again")}</button>}</div>
    <section className="page-heading"><div><div className="eyebrow">{t("BOOKABLE CHURCH ASSETS")}</div><h1>{t("Resources")}</h1><p className="page-subtitle">{t("Manage meeting rooms, cars, and equipment, then request a time to use them.")}</p></div>{canManage && <button className="button button-primary" type="button" onClick={() => { setSelectedId(""); setDraft(emptyDraft); }}><Plus size={16} /> {t("Add resource")}</button>}</section>
    <section className="community-groups-layout community-resources-layout">
      <section className="directory-card community-group-list"><div className="directory-heading"><div><h2>{t("Available resources")}</h2><p>{t("{count} available").replace("{count}", String(visibleResources.filter((item) => item.active).length))}</p></div></div>{loading ? <p className="community-empty">{t("Loading resources…")}</p> : visibleResources.length ? <div className="community-group-options">{visibleResources.map((item) => <button type="button" key={item.id} className={"community-group-option" + (item.id === selectedId ? " is-active" : "")} onClick={() => setSelectedId(item.id)}><span className="community-group-icon"><Building2 size={17} /></span><span><strong>{item.name}</strong><small>{t(item.category === "room" ? "Meeting room" : item.category === "vehicle" ? "Vehicle" : item.category === "equipment" ? "Equipment" : "Other")}{item.active ? "" : " · " + t("Archived")}{item.importedFrom ? " · ChurchTools" : ""}</small></span></button>)}</div> : <p className="community-empty">{t("No resources are listed yet.")}</p>}</section>
      <div className="community-resource-detail">
        {canManage && !selected?.importedFrom && <section className="directory-card"><div className="directory-heading"><div><h2>{t(selected ? "Resource details" : "Add a resource")}</h2><p>{t(selected ? selected.active ? "Edit availability and booking preferences." : "Archived resource · it can be made available again." : "List a space, vehicle, or other shared item.")}</p></div>{selected?.active && <button className="button button-danger" type="button" onClick={() => void archiveResource(selected)}><Trash2 size={14} />{t("Archive")}</button>}</div>{resourceForm(!selected)}</section>}
        {selected?.active && <section className="directory-card"><div className="directory-heading"><div><h2>{t("Request a booking")}</h2><p>{selected.importedFrom ? t("Imported from ChurchTools · read-only details · ") : ""}{selected.location || t("Church resource")}{selected.capacity ? " · " + t("Capacity ") + selected.capacity : ""}</p></div></div>{selected.canRequestBooking === false ? <p>{t("Only resource managers can make new bookings for this resource.")}</p> : selected.calendarRequired ? <p>{t("Book this resource from a saved appointment in Calendar.")}</p> : <form className="community-booking-form" onSubmit={bookResource}><label>{t("What is it for?")}<input required maxLength={240} value={purpose} onChange={(event) => setPurpose(event.target.value)} placeholder={t("Meeting, event, or purpose")} /></label><label>{t("Starts")}<input required type="datetime-local" min={localDateTime(new Date().toISOString())} value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label><label>{t("Ends")}<input required type="datetime-local" min={startsAt || localDateTime(new Date().toISOString())} value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label><button className="button button-primary" type="submit" disabled={saving || !startsAt || !endsAt}><CalendarDays size={15} />{t("Request")}</button></form>}</section>}
        {otherOwnedBookings.length > 0 && <section className="directory-card">
          <div className="directory-heading"><div><h2>{t("Your other bookings")}</h2></div></div>
          <div className="community-booking-list">{otherOwnedBookings.map((booking) =>
            <article className="community-booking-row" data-booking-id={booking.id} data-focused={focusedBookingId === booking.id || undefined} key={booking.id}>
              <span className="community-resource-icon"><Clock3 size={17} /></span>
              <div className="community-resource-title">
                <strong>{booking.resourceName} · {booking.purpose}</strong>
                <small>{displayDate(booking.startsAt)}–{displayDate(booking.endsAt)}</small>
                <span className={"community-booking-status status-" + booking.status}>
                  {t(booking.status === "requested" ? booking.isIntakeRequest ? "Awaiting assignment" : "Requested" : booking.status === "approved" ? "Approved" : booking.status === "declined" ? "Declined" : "Cancelled")}
                </span>
              </div>
              {(booking.status === "requested" || booking.status === "approved") && <button className="community-row-action" aria-label={t("Cancel booking")} title={t("Cancel")} type="button" onClick={() => void changeBooking(booking, "cancelled")}>×</button>}
            </article>
          )}</div>
        </section>}
        {selected && <section className="directory-card"><div className="directory-heading"><div><h2>{t("Bookings")}</h2><p>{t("Requests and reservations for")} {selected.name}.</p></div></div>{selectedBookings.length ? <div className="community-booking-list">{selectedBookings.map((booking) => <article className="community-booking-row" data-booking-id={booking.id} data-focused={focusedBookingId === booking.id || undefined} key={booking.id}><span className="community-resource-icon"><Clock3 size={17} /></span><div className="community-resource-title"><strong>{booking.purpose}</strong><small>{displayDate(booking.startsAt)}–{displayDate(booking.endsAt)} · {booking.importedFrom ? importedBookingLabel : booking.requesterName}</small><span className={"community-booking-status status-" + booking.status}>{t(booking.status === "requested" ? booking.isIntakeRequest ? "Awaiting assignment" : "Requested" : booking.status === "approved" ? "Approved" : booking.status === "declined" ? "Declined" : "Cancelled")}</span></div>{!booking.importedFrom && canManage && booking.status === "requested" && <>{!booking.isIntakeRequest && <button className="community-row-action" aria-label={t("Approve booking")} title={t("Approve")} type="button" onClick={() => void changeBooking(booking, "approved")}><Check size={16} /></button>}<button className="community-row-action community-row-delete" aria-label={t("Decline booking")} title={t("Decline")} type="button" onClick={() => void changeBooking(booking, "declined")}><Trash2 size={15} /></button></>}{!booking.importedFrom && (canManage || booking.requestedBy === userId) && <button className="community-row-action" aria-label={t("Cancel booking")} title={t("Cancel")} type="button" onClick={() => void changeBooking(booking, "cancelled")}>×</button>}</article>)}</div> : <p className="community-empty">{t("No upcoming bookings.")}</p>}</section>}
      </div>
    </section>
    <footer className="page-footer"><span>{t("Shared spaces and tools, coordinated in one place.")}</span><span>© 2026 Smart Church</span></footer>
  </>;
}
