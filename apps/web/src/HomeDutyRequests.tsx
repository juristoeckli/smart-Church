import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { DutyAcceptanceForm, DutyDeclineForm } from "./DutyDeclineForm";
import { UndoDutyResponseButton } from "./ServicePositionResponse";
import { formatUserDate } from "./date-format";
import { translate, translateFor } from "./i18n";
import { serviceDutyLinkUrl } from "./service-plan-link";

type Assignment = { eventId: string; title: string; date: string; time: string; positionIndex: number; positionName: string; category?: string | null; canDecline?: boolean; canCommentOnConfirmation?: boolean };
type Swap = { id: string; eventId: string; title: string; date: string; time: string; requesterName: string; sourceEventId?: string; sourceTime?: string; sourceTitle?: string; sourceDate?: string; fromPositionName: string; toPositionName: string; canAccept?: boolean };
type RecentResponse = Omit<Assignment, "canDecline"> & { undo: { id: string; expiresAt: string } };
type DutyRequests = { assignments: Assignment[]; swaps: Swap[]; recentResponses?: RecentResponse[]; hasMore: boolean };

type HomeDutyProps = {
  departmentId: string;
  csrfToken: string;
  onOpenEvent: (id: string) => void;
  onOpenSchedule: () => void;
  onResponse?: () => void;
};

export function HomeDutyRequests(props: HomeDutyProps) {
  return <DutyInbox key={props.departmentId} {...props} />;
}

function DutyInbox({ departmentId, csrfToken, onOpenEvent, onOpenSchedule, onResponse }: HomeDutyProps) {
  const [page, setPage] = useState(1);
  const [loadedPage, setLoadedPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [requests, setRequests] = useState<DutyRequests>();
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ item: Assignment; decision: "accepted" | "declined" }>();
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetch("/api/modules/notifications/home-duty-requests?page=" + page, {
      headers: { "x-department-id": departmentId }, signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error(translate("overview.dutyRequestsUnavailable"));
      const result = await response.json() as DutyRequests;
      if (controller.signal.aborted) return;
      if (page > 1 && !result.assignments.length && !result.swaps.length) {
        setPage(page - 1);
        return;
      }
      setRequests(result);
      setLoadedPage(page);
    }).catch(() => {
      if (!controller.signal.aborted) setFeedback({ text: translate("overview.dutyRequestsUnavailable"), error: true });
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [departmentId, refresh, page]);

  function navigate(next: number) {
    setFeedback(undefined);
    setPage(next);
    setRefresh(value => value + 1);
  }

  async function respond(request: Assignment | Swap, decision: "accepted" | "declined", note?: string) {
    const swap = "id" in request;
    const url = swap ? `/api/event-position-swaps/${encodeURIComponent(request.id)}`
      : `/api/events/${encodeURIComponent(request.eventId)}/positions/${request.positionIndex}/response`;
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch(url, {
        method: "PUT",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(swap ? { decision } : { status: decision, expectedPositionName: request.positionName,
          ...(note ? { [decision === "accepted" ? "confirmationComment" : "declineReason"]: note } : {}) }),
      });
      if (!response.ok) {
        const problem = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(!swap && problem?.error === translateFor("en", "events.contactManagerToDecline")
          ? translate("events.contactManagerToDecline")
          : problem?.error ?? translate("overview.dutyResponseFailed"));
      }
      if (swap && (await response.json().catch(() => null))?.status !== decision)
        throw new Error(translate("overview.dutyResponseFailed"));
      setRequests((current) => current && (swap
        ? { ...current, swaps: current.swaps.filter((item) => item.id !== request.id) }
        : { ...current, assignments: current.assignments.filter((item) => item.eventId !== request.eventId || item.positionIndex !== request.positionIndex) }));
      setFeedback({ text: translate(decision === "accepted" ? "overview.dutyAccepted" : "overview.dutyDeclined") });
      onResponse?.();
      return true;
    } catch (reason) {
      setFeedback({ text: reason instanceof Error ? reason.message : translate("overview.dutyResponseFailed"), error: true });
      return false;
    } finally {
      setRefresh((value) => value + 1);
      setBusy(false);
    }
  }

  const recent = (requests?.recentResponses ?? []).filter(item => Date.parse(item.undo.expiresAt) > Date.now());
  const nextExpiry = recent.length ? Math.min(...recent.map(item => Date.parse(item.undo.expiresAt))) : null;
  useEffect(() => {
    if (nextExpiry === null) return;
    const timeout = window.setTimeout(() => {
      setRequests(current => current && { ...current,
        recentResponses: current.recentResponses?.filter(item => Date.parse(item.undo.expiresAt) > Date.now()),
      });
    }, Math.max(0, nextExpiry - Date.now()) + 1);
    return () => window.clearTimeout(timeout);
  }, [nextExpiry]);

  async function undoResponse(item: RecentResponse, responseId: string) {
    setFeedback(undefined);
    try {
      const url = "/api/events/" + encodeURIComponent(item.eventId) + "/positions/" + item.positionIndex + "/response/undo";
      const response = await fetch(url, {
        method: "POST",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ responseId }),
      });
      if (response.ok) {
        setFeedback({ text: translate("events.undoDutyResponseDone") });
        onResponse?.();
      } else {
        setFeedback({ text: translate(response.status === 409 ? "events.undoDutyResponseExpired" : "events.undoDutyResponseFailed"), error: true });
      }
    } catch {
      setFeedback({ text: translate("events.undoDutyResponseFailed"), error: true });
    } finally {
      setRefresh(value => value + 1);
    }
  }

  const items = [...(requests?.assignments ?? []), ...(requests?.swaps ?? [])]
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  if (!items.length && !recent.length && !feedback) return null;

  return <section className="directory-card community-upcoming-card" aria-label={translate("overview.dutyRequests")}>
    <div className="directory-heading">
      <div><h2>{translate("overview.dutyRequests")}</h2><p>{translate("overview.dutyRequestsHelp")}</p></div>
      <button className="button button-secondary" type="button" onClick={onOpenSchedule}>{translate("overview.openCalendar")} <ArrowRight size={14} /></button>
    </div>
    {items.length > 0 && <ul className="community-upcoming-list home-duty-list" aria-busy={busy}>
      {items.map((item) => {
        const swap = "id" in item;
        const commentMode = !swap && draft?.item.eventId === item.eventId && draft.item.positionIndex === item.positionIndex
          && draft.item.positionName === item.positionName ? draft.decision : undefined;
        return <li className="community-upcoming-item home-duty-item" key={swap ? `swap:${item.id}` : `assignment:${item.eventId}:${item.positionIndex}`}>
          <span className="community-upcoming-date">{formatUserDate(item.date)} · {item.time}</span>
          <div>
            {swap ? <button className="button button-secondary" type="button" onClick={() => onOpenEvent(item.eventId)}>{item.title}</button>
              : <a className="button button-secondary" href={serviceDutyLinkUrl(window.location.href, departmentId, item.eventId, item.positionIndex + 1)}>{item.title}</a>}
            <small data-no-translate>{swap ? translate("overview.dutySwapDescription")
              .replace(/\{(person|from|to)\}/g, (_, key) => key === "person" ? item.requesterName
                : key === "from" ? item.fromPositionName : item.toPositionName)
              : [item.category, item.positionName, "#" + (item.positionIndex + 1)].filter(Boolean).join(" · ")}</small>
            {swap && item.sourceDate && item.sourceTitle && (item.sourceEventId
              ? item.sourceEventId !== item.eventId && <button type="button" className="button button-secondary"
                  onClick={() => onOpenEvent(item.sourceEventId!)} data-no-translate>
                  {[formatUserDate(item.sourceDate), item.sourceTime, item.sourceTitle].filter(Boolean).join(" · ")}
                </button>
              : (item.sourceDate !== item.date || item.sourceTitle !== item.title) &&
                <small data-no-translate>{formatUserDate(item.sourceDate)} · {item.sourceTitle}</small>)}
          </div>
          <div className="home-duty-actions">
            <button className="button button-primary" type="button" disabled={loading || busy || Boolean(commentMode) || (swap && item.canAccept === false)}
              title={swap && item.canAccept === false ? translate("events.swapDisabledForRole") : undefined}
              onClick={() => {
                if (!swap && item.canCommentOnConfirmation) setDraft({ item, decision: "accepted" });
                else void respond(item, "accepted");
              }}>{translate(swap ? "overview.acceptSwap" : "overview.acceptDuty")}</button>
            {commentMode === "accepted" ? <DutyAcceptanceForm disabled={busy} onCancel={() => setDraft(undefined)}
              onConfirm={comment => respond(item, "accepted", comment)} />
              : commentMode === "declined" ? <DutyDeclineForm disabled={busy} onCancel={() => setDraft(undefined)}
                onConfirm={reason => respond(item, "declined", reason)} />
              : !swap && item.canDecline === false ? <small>{translate("events.contactManagerToDecline")}</small>
              : <button className="button button-secondary" type="button" disabled={loading || busy} onClick={() => {
                if (swap) void respond(item, "declined");
                else setDraft({ item, decision: "declined" });
              }}>{translate(swap ? "overview.declineSwap" : "overview.declineDuty")}</button>}
          </div>
        </li>;
      })}
    </ul>}
    {recent.length > 0 && <ul className="community-upcoming-list home-duty-list">
      {recent.map(item => <li className="community-upcoming-item home-duty-item" key={item.undo.id}>
        <span className="community-upcoming-date">{formatUserDate(item.date)} · {item.time}</span>
        <div><button className="button button-secondary" type="button" onClick={() => onOpenEvent(item.eventId)}>{item.title}</button>
          <small>{item.positionName}</small></div>
        <UndoDutyResponseButton undo={item.undo} onUndo={id => undoResponse(item, id)} />
      </li>)}
    </ul>}
    {(loadedPage > 1 || requests?.hasMore) && <div className="home-duty-actions">
      <button type="button" className="button button-secondary" disabled={loading || busy || !!draft || loadedPage === 1}
        onClick={() => navigate(loadedPage - 1)}>{translate("overview.previousDutyRequests")}</button>
      <span aria-live="polite">{loadedPage}</span>
      <button type="button" className="button button-secondary" disabled={loading || busy || !!draft || !requests?.hasMore}
        onClick={() => navigate(loadedPage + 1)}>{translate("overview.nextDutyRequests")}</button>
    </div>}
    {feedback && <p className="community-empty" role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
  </section>;
}
