import { useEffect, useState, type FormEvent } from "react";
import { getActiveLanguage } from "./i18n";
import { publicText } from "./public-translations";
import type { SignupQuestion } from "./GroupSignupFormEditor";
import { PublicSignupConsentFields, signupConsentPayload, type PublicSignupConsentTerms } from "./PublicSignupConsent";
import { openGroupLabels } from "./home-open-groups-labels";

type Group = {
  id: string; name: string; description: string; status: "available" | "pending" | "active" | "waitlist" | "paused";
  canLeave: boolean; revision: string; connectedAdmission: boolean; full: boolean;
};
type Listing = { linked: boolean; groups: Group[]; nextOffset: number | null };
type Signup = {
  name: string; heading?: string; revision: string | null; questions: SignupQuestion[];
  consent?: PublicSignupConsentTerms; connectedAdmission: boolean; full: boolean; actionRevision: string;
};
type Props = { departmentId: string; csrfToken: string; revision?: number; onChanged?: () => void };
type Feedback = { error: boolean; message: string };

export function HomeOpenGroups(props: Props) {
  return <OpenGroups key={props.departmentId} {...props} />;
}

function OpenGroups({departmentId, csrfToken, revision, onChanged}: Props) {
  const t = openGroupLabels();
  const language = getActiveLanguage();
  const [search, setSearch] = useState("");
  const [mine, setMine] = useState(false);
  const [offset, setOffset] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [listing, setListing] = useState<Listing>();
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<Group>();
  const [signup, setSignup] = useState<Signup>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>();

  useEffect(() => {
    if (!departmentId || editing) return;
    const controller = new AbortController();
    setListing(undefined);
    setFailed(false);
    const query = new URLSearchParams({q: search.trim(), offset: String(offset), ...(mine && {mine: "true"})});
    const timeout = setTimeout(() => {
      void fetch("/api/groups/open?" + query, {
        headers: {"x-department-id": departmentId}, cache: "no-store", signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error();
        const result = await response.json() as Listing;
        if (!Array.isArray(result.groups)) throw new Error();
        if (controller.signal.aborted) return;
        if (!result.groups.length && offset > 0) setOffset(0);
        else setListing(result);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    }, search ? 250 : 0);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [departmentId, revision, refresh, offset, search, mine, editing]);

  useEffect(() => {
    setSignup(undefined);
    if (editing?.status !== "available") return;
    const controller = new AbortController();
    void fetch("/api/groups/" + encodeURIComponent(editing.id) + "/open-signup", {
      headers: {"x-department-id": departmentId}, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok) throw new Error();
      const data = await response.json() as Signup;
      if (!data.actionRevision || !Array.isArray(data.questions)) throw new Error();
      if (!controller.signal.aborted) setSignup(data);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setEditing(undefined);
      setFeedback({error:true, message:t.stale});
      setRefresh(value => value + 1);
    });
    return () => controller.abort();
  }, [editing, departmentId, t.stale]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || busy || !listing?.linked) return;
    const joining = editing.status === "available";
    const data = new FormData(event.currentTarget);
    if (joining ? !signup : !editing.canLeave || data.get("confirmed") !== "yes") return;
    const body = joining && signup ? {
      actionRevision: signup.actionRevision,
      ...(signup.revision && {
        formRevision: signup.revision,
        answers: Object.fromEntries(signup.questions.map(q => [q.id, String(data.get("question-" + q.id) ?? "").trim()])),
      }),
      ...signupConsentPayload(signup.consent, data, true),
    } : {revision: editing.revision, confirm: true};
    setBusy(true);
    setFeedback(undefined);
    try {
      const response = await fetch("/api/groups/" + encodeURIComponent(editing.id) + (joining ? "/open-signup" : "/open-leave"), {
        method: "POST", cache: "no-store", body: JSON.stringify(body),
        headers: {"x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json"},
      });
      if (response.status === 409) {
        setFeedback({error:true, message:t.stale});
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json();
      const message = joining
        ? result.status === "pending" ? t.sent : result.status === "approved" ? t.added : null
        : result.status === "withdrawn" ? t.withdrawn : result.status === "left" ? t.left : null;
      if (!message) throw new Error();
      setFeedback({error:false, message});
      onChanged?.();
    } catch {
      setFeedback({error:true, message:t.failed});
    } finally {
      setBusy(false);
      setEditing(undefined);
      setRefresh(value => value + 1);
    }
  }

  const current = listing?.groups.find(group => group.id === editing?.id);
  const allowEdit = listing?.linked && current && editing && current.status === editing.status
    && current.revision === editing.revision && (current.status === "available" || current.canLeave);
  const direct = (group: Group | Signup) => group.connectedAdmission && !group.full;
  const admission = (group: Group | Signup) => direct(group) ? t.immediate : (group.full ? t.full + " · " : "") + t.review;
  const leaving = (group: Group) => group.status === "pending" ? t.withdraw : t.leave;
  const close = () => { setEditing(undefined); setFeedback(undefined); };
  return <section className="directory-card community-upcoming-card" aria-label={t.title}>
    <div className="directory-heading"><div><h2>{t.title}</h2></div></div>
    <div className="community-upcoming-list">
      <div className="module-toolbar">
        <input type="search" aria-label={t.search} placeholder={t.search} value={search} maxLength={100} disabled={busy}
          onChange={event => {close(); setSearch(event.target.value); setOffset(0);}} />
        <select aria-label={t.title} disabled={busy} value={mine ? "mine" : "all"}
          onChange={event => {close(); setMine(event.target.value === "mine"); setOffset(0);}}>
          <option value="all">{t.all}</option><option value="mine">{t.mine}</option>
        </select>
      </div>
      {feedback && <p role={feedback.error ? "alert" : "status"}>{feedback.message}</p>}
      {failed ? <div role="alert">{t.unavailable} <button type="button" className="button button-secondary" onClick={() => setRefresh(value => value+1)}>{t.retry}</button></div>
        : !listing ? <p role="status">{t.loading}</p>
        : <>
          {!listing.linked && <p>{t.unlinked}</p>}
          {!listing.groups.length && <p>{t.empty}</p>}
          {editing && !allowEdit && <p role="alert">{t.stale} <button type="button" className="button button-secondary" onClick={close}>{t.cancel}</button></p>}
          {listing.groups.map(group => <div key={group.id}>
            <div className="community-upcoming-item home-duty-item">
              <span className="community-upcoming-date">{group.status === "available" ? admission(group) : group.status === "active" ? t.joined : t[group.status]}</span>
              <div><strong>{group.name}</strong>{group.description && <small>{group.description}</small>}</div>
              {listing.linked && (group.status === "available" || group.canLeave) &&
                <button className="button button-secondary" type="button" disabled={busy || !!editing}
                  onClick={() => {setFeedback(undefined); setEditing(group);}}>
                  {group.status === "available" ? direct(group) ? t.join : t.apply : leaving(group)}
                </button>}
            </div>
            {allowEdit && editing.id === group.id && <form className="public-registration-form" onSubmit={submit}>
              {group.status !== "available" ? <>
                <p>{group.status === "pending" ? t.withdrawHint : t.leaveHint}</p>
                <label><input name="confirmed" type="checkbox" value="yes" required disabled={busy} /> {leaving(group)} · {group.name}</label>
              </> : !signup ? <p role="status">{t.loading}</p> : <>
                <strong>{signup.name} · {admission(signup)}</strong>
                {signup.heading && <p>{signup.heading}</p>}
                {signup.questions.map(question => <label key={question.id}>{question.label}
                  {question.type === "choice" ? <select name={"question-"+question.id} disabled={busy} required={question.required} defaultValue="">
                    <option value="">—</option>{question.options?.map(option => <option key={option}>{option}</option>)}
                  </select> : <input name={"question-"+question.id} disabled={busy} required={question.required} maxLength={160} />}
                </label>)}
                {signup.consent?.required && <PublicSignupConsentFields terms={signup.consent} linked language={language} />}
                <small>{publicText(language, "groupPrivacyWithAnswers")}</small>
              </>}
              <div className="form-actions">
                <button className="button button-secondary" type="button" disabled={busy} onClick={close}>{t.cancel}</button>
                <button className="button button-primary" type="submit" disabled={busy || (group.status === "available" && !signup)}>
                  {busy ? publicText(language, "sending") : signup ? direct(signup) ? t.join : t.apply : t.confirm}
                </button>
              </div>
            </form>}
          </div>)}
          {(offset > 0 || listing.nextOffset !== null) && <div className="form-actions">
            {offset > 0 && <button className="button button-secondary" type="button" disabled={busy} onClick={() => {close(); setOffset(Math.max(0,offset-20));}}>{t.back}</button>}
            {listing.nextOffset !== null && <button className="button button-secondary" type="button" disabled={busy} onClick={() => {close(); setOffset(listing.nextOffset!);}}>{t.more}</button>}
          </div>}
        </>}
    </div>
  </section>;
}
