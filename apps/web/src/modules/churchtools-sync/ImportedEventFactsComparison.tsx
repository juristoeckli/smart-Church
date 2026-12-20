import { useEffect, useId, useState } from "react";
import { changeLabels, factChange, previousYearMonth } from "../../event-fact-change";
import { getActiveLanguage } from "../../i18n";
import { translationsForModule } from "../translations";

const translations = translationsForModule("sync");

type ImportedComparison = {
  periods: string[];
  metrics: Array<{ id: string; label: string; kind: "number" | "select"; unit: string | null; option: string | null; values: Record<string, string> }>;
};

export function ImportedEventFactsComparison({ departmentId, period, compact = false, monthAction }: {
  monthAction?: (month: string) => React.ReactNode;
  departmentId: string;
  period: string;
  compact?: boolean;
}) {
  const [summary, setSummary] = useState<ImportedComparison | null>(null);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState(false);
  const tableId = useId();
  const language = getActiveLanguage();
  const t = (message: string) => translations[language]?.[message] ?? message;

  useEffect(() => {
    const controller = new AbortController();
    setSummary(null);
    setError("");
    setExpanded(false);
    const params = new URLSearchParams({ period });
    void fetch("/api/modules/sync/churchtools/recorded-event-facts-summary?" + params, {
      headers: { "x-department-id": departmentId }, signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok && compact) return;
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(payload.error ?? "The ChurchTools comparison is unavailable.");
      }
      const result = await response.json() as ImportedComparison;
      if (!Array.isArray(result?.periods) || !Array.isArray(result?.metrics)) throw new Error("The ChurchTools comparison is unavailable.");
      if (!controller.signal.aborted) setSummary(result);
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [compact, departmentId, period]);

  if (error) return compact ? null : <p role="alert">{t(error)}</p>;
  if (!summary) return compact ? null : <p role="status">{t("Loading the ChurchTools comparison…")}</p>;
  if (!summary.metrics.length) return compact ? null : <p>{t("No imported ChurchTools facts for these months.")}</p>;
  const limit = 5;
  const metrics = compact && !expanded ? summary.metrics.slice(0, limit) : summary.metrics;
  const table = <table className="imported-facts-comparison" id={tableId}>
    <caption>{t("Imported ChurchTools facts compared with the same month last year")}</caption>
    <thead><tr><th scope="col">{t("Fact")}</th>{summary.periods.map((month) => <th key={month} scope="col">{month} {monthAction?.(month)}</th>)}<th scope="col">{changeLabels[language]}</th></tr></thead>
    <tbody>{metrics.map((metric) => <tr key={JSON.stringify([metric.id, metric.kind, metric.unit, metric.option])}>
      <th scope="row">{metric.label}{metric.unit ? ` (${metric.unit})` : ""}{metric.option !== null ? ` · ${metric.option}` : ""}</th>
      {summary.periods.map((month) => <td key={month}>{metric.values[month] ?? "—"}</td>)}
      <td>{factChange(metric.values[period], metric.values[previousYearMonth(period)])}</td>
    </tr>)}</tbody>
  </table>;
  if (!compact) return table;
  return <section className="directory-card community-upcoming-card imported-facts-comparison-card">
    {table}
    {summary.metrics.length > limit && <button className="button button-secondary" type="button" aria-controls={tableId}
      aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>
      {t(expanded ? "Show fewer facts" : "Show all facts")}
    </button>}
  </section>;
}
