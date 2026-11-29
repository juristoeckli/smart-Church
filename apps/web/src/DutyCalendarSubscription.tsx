import { useEffect, useState } from "react";

const subscriptionPath = "/api/events/my-duty-calendar/subscription";
type Subscription = { active: boolean; canSubscribe: boolean };

export function DutyCalendarSubscription({ departmentId, csrfToken, t }: {
  departmentId: string;
  csrfToken: string;
  t: (message: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [subscription, setSubscription] = useState<Subscription>();
  const [issuedLink, setIssuedLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(subscriptionPath, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json() as Subscription;
        if (!controller.signal.aborted) setSubscription(data);
      })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load your duty calendar subscription."); });
    return () => controller.abort();
  }, [departmentId, open, revision]);

  async function changeSubscription(method: "POST" | "DELETE") {
    if (busy || !subscription) return;
    if (subscription.active && !window.confirm(t(method === "POST"
      ? "Replace your private calendar link? The previous link will stop working."
      : "Revoke your private calendar link? Your calendar app will stop receiving updates."))) return;

    setBusy(true);
    setError("");
    setNotice("");
    setIssuedLink("");
    try {
      const response = await fetch(subscriptionPath, {
        method, headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken }, cache: "no-store",
      });
      const result = await response.json().catch(() => ({})) as { url?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not update your duty calendar subscription.");
      if (method === "DELETE") {
        setIssuedLink("");
        setNotice("Calendar link revoked.");
      } else {
        const link = result.url && new URL(result.url, window.location.origin);
        if (!link || link.origin !== window.location.origin) throw new Error("The private calendar link was unavailable.");
        setIssuedLink(link.href);
        setNotice(subscription.active ? "Calendar link replaced." : "Calendar link created.");
      }
      setSubscription({ ...subscription, active: method === "POST" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update your duty calendar subscription.");
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(issuedLink);
      setNotice("Calendar link copied.");
      setError("");
    } catch {
      setError("Select the link and copy it manually.");
    }
  }

  return <details className="directory-card" onToggle={(event) => {
    setOpen(event.currentTarget.open);
    if (!event.currentTarget.open) {
      setSubscription(undefined);
      setIssuedLink("");
      setError("");
      setNotice("");
    }
  }}>
    <summary onClick={(event) => { if (busy) event.preventDefault(); }}>{t("My duty calendar")}</summary>
    {open && <div className="stack" aria-busy={busy}>
      <p>{t("Subscribe to your upcoming confirmed and pending duties at this location in another calendar app.")}</p>
      {!subscription && !error && <p role="status">{t("Loading calendar subscription…")}</p>}
      {subscription?.active && !issuedLink && <p>{t("Subscription active. Create a replacement link if you no longer have the original.")}</p>}
      {subscription && !subscription.canSubscribe && <p>{t("Link your account to a People record at this location to create a duty calendar subscription.")}</p>}
      <div className="event-heading-actions">
        {subscription?.canSubscribe && <button className="button button-secondary" type="button" disabled={busy}
          onClick={() => void changeSubscription("POST")}>{t(subscription.active ? "Replace link" : "Create link")}</button>}
        {subscription?.active && <button className="button button-secondary" type="button" disabled={busy}
          onClick={() => void changeSubscription("DELETE")}>{t("Revoke link")}</button>}
        {!subscription && error && <button className="button button-secondary" type="button" onClick={() => {
          setError("");
          setRevision((value) => value + 1);
        }}>{t("Retry")}</button>}
      </div>
      {issuedLink && <div className="stack">
        <label>{t("Private calendar link")}<input value={issuedLink} readOnly onFocus={(event) => event.currentTarget.select()} /></label>
        <small>{t("Anyone with this link can read your duties. Copy it before closing this panel.")}</small>
        <div className="event-heading-actions">
          <a className="button button-secondary" href={issuedLink.replace(/^https?:/, "webcal:")} referrerPolicy="no-referrer">{t("Subscribe in calendar app")}</a>
          <button className="button button-secondary" type="button" onClick={() => void copyLink()}>{t("Copy link")}</button>
        </div>
      </div>}
      {notice && <p role="status">{t(notice)}</p>}
      {error && <p role="alert">{t(error)}</p>}
    </div>}
  </details>;
}
