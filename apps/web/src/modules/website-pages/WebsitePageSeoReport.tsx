import { useEffect, useState } from "react";

const issueCopy = {
  "missing-description": "Add a search description or page subtitle.",
  "missing-social-image": "Choose a social preview image.",
  "unavailable-social-image": "The selected social preview image is unavailable.",
  "stale-page-link": "Replace or remove links to unavailable pages.",
  "duplicate-search-title": "Give this page a distinct search title.",
} as const;
type Issue = keyof typeof issueCopy;
type Page = {
  id: string; path: string; title: string; searchTitle: string; description: string;
  socialImage: boolean; staleLinkCount: number; issues: Issue[];
};
type Report = { totalPages: number; totalWithIssues: number; issueTotals: Record<Issue, number>;
  offset: number; limit: number; nextOffset: number | null; pages: Page[] };
type Request = { offset: number; issuesOnly: boolean };
type Props = { departmentId: string; publicEnabled?: boolean; t: (message: string) => string };

export function WebsitePageSeoReport({ departmentId, publicEnabled, t }: Props) {
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [request, setRequest] = useState<Request | null>(null);
  const [result, setResult] = useState<{ request: Request; departmentId: string; report: Report | null } | null>(null);

  useEffect(() => {
    if (!request || !publicEnabled) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ offset: String(request.offset), issuesOnly: String(request.issuesOnly) });
    void fetch("/api/modules/website-pages/seo-report?" + query, {
      signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
    }).then(async response => {
      if (!response.ok) throw new Error();
      const report = await response.json() as Report;
      if (!controller.signal.aborted) setResult({ request, departmentId, report });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ request, departmentId, report: null });
    });
    return () => controller.abort();
  }, [departmentId, publicEnabled, request]);

  const current = publicEnabled && result?.request === request && result.departmentId === departmentId ? result : null;
  const report = current?.report;
  return <details className="module-card">
    <summary>{t("Website SEO report")}</summary>
    <div className="website-page-actions">
      <button type="button" disabled={!publicEnabled} onClick={() => setRequest({ offset: 0, issuesOnly })}>
        {t("Run SEO report")}
      </button>
      <label><input type="checkbox" checked={issuesOnly} onChange={event => {
        const checked = event.target.checked;
        setIssuesOnly(checked);
        if (request) setRequest({ offset: 0, issuesOnly: checked });
      }} /> {t("Only pages with issues")}</label>
    </div>
    {!publicEnabled && <p>{t("Enable the public website to run a report.")}</p>}
    {publicEnabled && request && !current && <p role="status">{t("Loading SEO report…")}</p>}
    {current && !report && <p role="alert">{t("Could not load the website SEO report.")}</p>}
    {report && <>
      <dl>
        <dt>{t("Published pages checked")}</dt><dd>{report.totalPages}</dd>
        <dt>{t("Pages with issues")}</dt><dd>{report.totalWithIssues}</dd>
      </dl>
      {report.totalWithIssues > 0 && <ul aria-label={t("Issue totals")}>
        {(Object.keys(issueCopy) as Issue[]).filter(issue => report.issueTotals[issue] > 0).map(issue => <li key={issue}>
          {t(issueCopy[issue])} <strong>{report.issueTotals[issue]}</strong>
        </li>)}
      </ul>}
      {report.pages.length === 0 ? <p>{t("No published pages match this report.")}</p> :
        <ul>
          {report.pages.map(page => <li key={page.id}>
            <a href={page.path} target="_blank" rel="noopener noreferrer" data-no-translate>{page.title}</a>
            <dl>
              <dt>{t("Search title")}</dt><dd data-no-translate>{page.searchTitle}</dd>
              {page.description && <><dt>{t("Search description")}</dt><dd data-no-translate>{page.description}</dd></>}
            </dl>
            {page.issues.length ? <ul>{page.issues.map(issue => <li key={issue}>
              {t(issueCopy[issue])}{issue === "stale-page-link" ? " (" + page.staleLinkCount + ")" : ""}
            </li>)}</ul> : <p>{t("No issues found.")}</p>}
          </li>)}
        </ul>}
      {(report.offset > 0 || report.nextOffset !== null) && <div className="website-page-actions">
        <button type="button" disabled={report.offset === 0}
          onClick={() => setRequest({ offset: Math.max(0, report.offset - report.limit), issuesOnly })}>{t("Previous page")}</button>
        <button type="button" disabled={report.nextOffset === null}
          onClick={() => { if (report.nextOffset !== null) setRequest({ offset: report.nextOffset, issuesOnly }); }}>{t("Next page")}</button>
      </div>}
    </>}
  </details>;
}
