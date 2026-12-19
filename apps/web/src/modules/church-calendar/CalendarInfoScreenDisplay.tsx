import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Maximize2, Minimize2, RotateCw } from "lucide-react";
import type { UserLanguage } from "@smart-church/contracts";
import "./calendar-info-screens.css";

type Screen = { id: string; name: string; days: number; zoom: number; locationTimeZone: string };
type Appointment = {
  id: string; startsAt: string; endsAt: string; allDay: boolean; title: string;
  subtitle?: string | null; description?: string | null; calendarName: string; staffing?: string[]; resources?: string[];
};
const endpoint = "/api/modules/church-calendar";

export default function CalendarInfoScreenDisplay({ departmentId, screenId, language }: {
  departmentId: string; screenId: string; language: UserLanguage;
}) {
  const frame = useRef<HTMLElement>(null);
  const reload = useRef<() => void>(() => {});
  const [view, setView] = useState<{ screen: Screen; appointments: Appointment[]; updatedAt: Date }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenError, setFullscreenError] = useState("");

  useEffect(() => {
    const signal = new AbortController();
    let inFlight = false;
    const options: RequestInit = { signal: signal.signal, cache: "no-store", headers: { "x-department-id": departmentId } };
    async function refresh() {
      if (inFlight) return;
      inFlight = true;
      setLoading(true);
      try {
        const [settings, appointments] = await Promise.all([
          fetch(`${endpoint}/info-screens/${screenId}`, options),
          fetch(`${endpoint}/appointments?${new URLSearchParams({ infoScreenId: screenId })}`, options),
        ]);
        if (settings.status === 401 || appointments.status === 401) throw new Error("Sign in to view this Calendar Info Screen.");
        if (!settings.ok || !appointments.ok) throw new Error("This Calendar Info Screen is unavailable.");
        const screen: Screen = await settings.json();
        const rows: Appointment[] = await appointments.json();
        if (!signal.signal.aborted) {
          setView({ screen, appointments: rows, updatedAt: new Date() });
          setError("");
        }
      } catch (reason) {
        if (!signal.signal.aborted) {
          setView(undefined);
          setError(reason instanceof Error ? reason.message : "Could not refresh the Calendar Info Screen.");
        }
      } finally {
        inFlight = false;
        if (!signal.signal.aborted) setLoading(false);
      }
    }
    reload.current = () => void refresh();
    void refresh();
    const interval = window.setInterval(reload.current, 60_000);
    return () => { signal.abort(); window.clearInterval(interval); };
  }, [departmentId, screenId]);

  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === frame.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  async function toggleFullscreen() {
    setFullscreenError("");
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await frame.current?.requestFullscreen();
    } catch { setFullscreenError("Fullscreen is unavailable in this browser."); }
  }

  const dayFormatter = new Intl.DateTimeFormat(language, { dateStyle: "full", timeZone: "UTC" });
  const timeFormatter = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  const grouped = new Map<string, Appointment[]>();
  for (const appointment of view?.appointments ?? []) {
    const day = appointment.startsAt.slice(0, 10);
    const sameDay = grouped.get(day) ?? [];
    sameDay.push(appointment);
    grouped.set(day, sameDay);
  }
  function wallTime(value: string) {
    return timeFormatter.format(new Date(value.slice(0, 19) + "Z"));
  }
  function endLabel(value: string, startDay: string) {
    return value.slice(0, 10) === startDay ? wallTime(value)
      : `${dayFormatter.format(new Date(value.slice(0, 10) + "T00:00:00Z"))} ${wallTime(value)}`;
  }
  const scale = view ? Math.min(200, Math.max(50, view.screen.zoom)) / 100 : 1;
  return <main className="calendar-info-screen" ref={frame} style={{ "--calendar-screen-scale": scale } as CSSProperties}>
    <header className="calendar-info-screen-header">
      <div><h1>{view?.screen.name ?? "Calendar Info Screen"}</h1>
        {view && <p>{view.screen.locationTimeZone} · Updated {view.updatedAt.toLocaleTimeString(language,
          { hour: "2-digit", minute: "2-digit", timeZone: view.screen.locationTimeZone })}</p>}
      </div>
      <nav aria-label="Info Screen controls">
        <a className="button button-secondary" href="/#module-church-calendar">Back to Calendar</a>
        <button type="button" className="button button-secondary" onClick={() => reload.current()} disabled={loading}><RotateCw size={16} /> Refresh</button>
        {document.fullscreenEnabled && <button type="button" className="button button-secondary" onClick={() => void toggleFullscreen()}>
          {fullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}{fullscreen ? "Exit fullscreen" : "Fullscreen"}
        </button>}
      </nav>
    </header>
    {fullscreenError && <p role="alert">{fullscreenError}</p>}
    {error && <p role="alert">{error}</p>}
    {!view && !error && <p role="status">Loading the Info Screen…</p>}
    {view && grouped.size === 0 && <p>No appointments in this Info Screen.</p>}
    {Array.from(grouped, ([day, appointments]) => <section key={day} className="calendar-info-screen-day">
      <h2><time dateTime={day}>{dayFormatter.format(new Date(day + "T00:00:00Z"))}</time></h2>
      <ul>{appointments.map((appointment) => <li key={`${appointment.id}:${appointment.startsAt}`}>
        <div className="calendar-info-screen-time">{appointment.allDay ? "All day" : <>
          <time dateTime={appointment.startsAt}>{wallTime(appointment.startsAt)}</time>
          {" – "}<time dateTime={appointment.endsAt}>{endLabel(appointment.endsAt, day)}</time>
        </>}</div>
        <div><h3>{appointment.title}</h3>
          {!!appointment.staffing?.length && <p className="calendar-info-screen-staffing"><strong>Staffing</strong> {appointment.staffing.join(" · ")}</p>}
          <p className="calendar-info-screen-calendar">{appointment.calendarName}</p>
          {appointment.subtitle && <p className="calendar-info-screen-subtitle">{appointment.subtitle}</p>}
          {appointment.description && <p className="calendar-info-screen-description">{appointment.description}</p>}
          {!!appointment.resources?.length && <dl><dt>Resources</dt><dd>{appointment.resources.join(" · ")}</dd></dl>}
        </div>
      </li>)}</ul>
    </section>)}
  </main>;
}
