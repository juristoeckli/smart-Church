import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import "./website-domain-settings.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Mutation = { method: "PUT" | "POST" | "DELETE"; body: object };
type Request = <Result>(scope: Scope, path: string, signal: AbortSignal, mutation?: Mutation) => Promise<Result>;
type DnsRecord = { name: string; type: string; value: string };
type DomainSettings = {
  revision: number;
  hostname: string | null;
  canonicalHostname: string | null;
  verifiedAt: string | null;
  verificationResult?: "verified" | "failed";
  challengeRecords: { name: string; type: "TXT"; value: string }[];
  target: { cname: string | null; ipv4: string[]; ipv6: string[] };
};
const domainPath = "/custom-domain";
const invalidHost = "Enter a valid public website domain.";

function targetRecords(settings: DomainSettings): DnsRecord[] {
  if (!settings.hostname) return [];
  const base = settings.hostname;
  const alias = "www." + base;
  const { cname, ipv4, ipv6 } = settings.target;
  const records: DnsRecord[] = [];
  const direct = (name: string) => {
    for (const value of ipv4) records.push({ name, type: "A", value });
    for (const value of ipv6) records.push({ name, type: "AAAA", value });
  };
  direct(base);
  if (!ipv4.length && !ipv6.length && cname) records.push({ name: base, type: "CNAME / ALIAS", value: cname });
  if (cname) records.push({ name: alias, type: "CNAME", value: cname });
  else direct(alias);
  return records;
}

function DnsRecords({ records, t }: { records: DnsRecord[]; t: Translate }) {
  const [notice, setNotice] = useState("");
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("DNS record copied.");
    } catch {
      setNotice("Select and copy the DNS record value manually.");
    }
  }
  return <div className="website-domain-records">
    <div className="website-domain-table-wrap"><table>
      <thead><tr><th scope="col">{t("DNS record name")}</th><th scope="col">{t("Type")}</th><th scope="col">{t("Value")}</th><th scope="col">{t("Copy")}</th></tr></thead>
      <tbody>{records.map(record => <tr key={record.name + ":" + record.type + ":" + record.value}>
        <td><code data-no-translate>{record.name}</code></td>
        <td data-no-translate>{record.type}</td>
        <td><code data-no-translate>{record.value}</code></td>
        <td><button type="button" aria-label={t("Copy DNS record value") + " " + record.name + " " + record.type} onClick={() => void copy(record.value)}>{t("Copy")}</button></td>
      </tr>)}</tbody>
    </table></div>
    {notice && <p role="status">{t(notice)}</p>}
  </div>;
}

function canonicalUrl(value: string | null) {
  if (!value || /[\\/\s:@?#]/.test(value)) return null;
  try {
    const url = new URL("https://" + value);
    return url.hostname === value ? url.href : null;
  } catch {
    return null;
  }
}

export function WebsiteDomainSettings({ scope, request, publicEnabled, t }: {
  scope: Scope; request: Request; publicEnabled?: boolean; t: Translate;
}) {
  const { departmentId, csrfToken, language } = scope;
  const [started, setStarted] = useState(false);
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<{ departmentId: string; reload: number; settings: DomainSettings } | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"save" | "verify" | "revoke" | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const current = data?.departmentId === departmentId && data.reload === reload ? data.settings : null;
  const dirty = Boolean(current && draft.trim() !== (current.hostname ?? ""));
  const hostname = draft.trim();
  const valid = hostname.length > 0 && hostname.length <= 253 && hostname.includes(".") && !/[\\/\s:@?#]/.test(hostname);
  const alias = current?.hostname;
  const liveUrl = current?.verifiedAt && publicEnabled ? canonicalUrl(current.canonicalHostname) : null;

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    setLoadError("");
    void request<DomainSettings>({ departmentId, csrfToken, language }, domainPath, controller.signal)
      .then(settings => {
        if (!controller.signal.aborted) {
          setData({ departmentId, reload, settings });
          setDraft(settings.hostname ?? "");
        }
      })
      .catch(reason => { if (!controller.signal.aborted) setLoadError(reason instanceof Error ? reason.message : "Could not load website domain settings."); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, started, reload, request]);
  useEffect(() => () => pending.current?.abort(), [departmentId]);

  function reloadSettings() {
    if (dirty && !window.confirm(t("Discard unsaved domain changes?"))) return;
    setNotice("");
    setError("");
    setReload(value => value + 1);
  }

  async function run(action: "save" | "verify" | "revoke", path: string, mutation: Mutation, success: string, fallback: string) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(action);
    setNotice("");
    setError("");
    try {
      const settings = await request<DomainSettings>(scope, path, controller.signal, mutation);
      if (!controller.signal.aborted) {
        setData({ departmentId, reload, settings });
        setDraft(settings.hostname ?? "");
        if (settings.verificationResult === "failed") setError("The ownership TXT records could not be verified.");
        else setNotice(success);
      }
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : fallback);
        if (action === "verify") setReload(value => value + 1);
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    if (!current || !dirty || busy) return;
    if (!valid) { setError(invalidHost); return; }
    if (current.hostname && current.verifiedAt && !window.confirm(t("Changing the domain may disconnect the current verified website address. Continue?"))) return;
    void run("save", domainPath, { method: "PUT", body: { hostname, expectedRevision: current.revision } },
      "Website domain settings saved.", "Could not save website domain settings.");
  }

  function verify() {
    if (!current?.hostname || dirty || busy) return;
    void run("verify", domainPath + "/verify", { method: "POST", body: { expectedRevision: current.revision } },
      "Website domain ownership verified.", "Could not verify website domain ownership.");
  }

  function revoke() {
    if (!current?.hostname || dirty || busy || !window.confirm(t("Remove this custom website domain and release both addresses?"))) return;
    void run("revoke", domainPath, { method: "DELETE", body: { expectedRevision: current.revision } },
      "Custom website domain removed.", "Could not remove the custom website domain.");
  }

  return <details className="module-card website-domain-settings" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>{t("Custom website domain")}</summary>
    {started && <section aria-label={t("Custom website domain")}>
      <p>{t("Use a domain that you own for this website. The www address is canonical, and the base name redirects to it. Both addresses are reserved together.")}</p>
      {loadError && <p role="alert">{t(loadError)}</p>}
      {!current && !loadError && <p role="status">{t("Loading…")}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      {error && <p role="alert">{t(error)}</p>}
      {busy === "verify" && <p role="status">{t("Checking DNS ownership records…")}</p>}
      <button type="button" disabled={Boolean(busy)} onClick={reloadSettings}>{t("Reload domain settings")}</button>
      {current && <>
        <form onSubmit={save}>
          <fieldset disabled={Boolean(busy)} className="website-domain-form">
            <label>{t("Website domain name")}<input type="text" value={draft} maxLength={253} placeholder="example.org"
              autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={event => { setDraft(event.target.value); setNotice(""); setError(""); }} /></label>
            <button type="submit" disabled={!dirty || !valid}>{t("Save website domain")}</button>
          </fieldset>
        </form>
        {current.hostname && <>
          <dl className="website-domain-status">
            <div><dt>{t("Canonical hostname")}</dt><dd data-no-translate>{current.canonicalHostname}</dd></div>
            <div><dt>{t("Redirecting alias")}</dt><dd data-no-translate>{alias}</dd></div>
            <div><dt>{t("Ownership status")}</dt><dd>{t(current.verifiedAt ? "Ownership verified" : "Waiting for DNS verification")}</dd></div>
            {current.verifiedAt && <div><dt>{t("Verified at")}</dt><dd>{new Intl.DateTimeFormat(language ?? "en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(current.verifiedAt))}</dd></div>}
          </dl>
          <section>
            <h3>{t("1. Verify your ownership")}</h3>
            <p>{t("Create both TXT records in your domain's DNS settings. Then verify ownership here. Keep the records so that ownership can be checked again.")}</p>
            <DnsRecords records={current.challengeRecords} t={t} />
            <button type="button" disabled={dirty || Boolean(busy)} onClick={verify}>{t(current.verifiedAt ? "Verify ownership again" : "Verify domain ownership")}</button>
          </section>
          <section>
            <h3>{t("2. Configure domain routing")}</h3>
            {targetRecords(current).length ? <>
              <p>{t("Use the target supplied by the hosting administrator for the base hostname and alias. At a DNS zone apex, choose the supported A/AAAA records or your provider's ALIAS/ANAME equivalent instead of a CNAME.")}</p>
              <DnsRecords records={targetRecords(current)} t={t} />
            </> : <p>{t("The server operator has not configured a DNS routing target. Ask the hosting administrator for the required CNAME or A/AAAA targets.")}</p>}
            <p>{t("DNS ownership verification confirms control of the domain. The hosting administrator must also configure domain routing and a valid HTTPS certificate. HTTPS availability is not checked here.")}</p>
            {publicEnabled === false && <p>{t("Public website is disabled.")}</p>}
            {liveUrl && <a href={liveUrl} target="_blank" rel="noopener noreferrer">{t("Open custom website domain")}</a>}
          </section>
          <div className="website-page-actions">
            <button type="button" disabled={dirty || Boolean(busy)} onClick={revoke}>{t("Remove custom domain")}</button>
          </div>
        </>}
      </>}
    </section>}
  </details>;
}
