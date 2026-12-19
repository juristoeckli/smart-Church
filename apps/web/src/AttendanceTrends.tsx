import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { attendanceTrends } from "./attendance-trends";
import { csvCell } from "./service-exports";

const labels = {
  en: ["Monthly attendance", "Month", "Reports", "Average per gathering", "Prior year average", "Change in average", "Export monthly data", "Select both dates to compare with last year."],
  de: ["Monatliche Teilnahme", "Monat", "Berichte", "Ø pro Veranstaltung", "Ø im Vorjahr", "Änderung des Durchschnitts", "Monatsdaten exportieren", "Für den Vorjahresvergleich beide Daten wählen."],
  fr: ["Fréquentation mensuelle", "Mois", "Rapports", "Moyenne par rencontre", "Moyenne un an avant", "Évolution de la moyenne", "Exporter par mois", "Choisissez les deux dates pour comparer avec l’année précédente."],
  it: ["Presenze mensili", "Mese", "Rapporti", "Media per incontro", "Media anno precedente", "Variazione della media", "Esporta per mese", "Seleziona entrambe le date per confrontare con l’anno precedente."],
};

export function AttendanceTrends({ current, previous, onMonth }: { onMonth?: (month: string) => void; current: ServiceEvent[]; previous: ServiceEvent[] | null }) {
  const lang = getActiveLanguage();
  const t = labels[lang];
  const report = attendanceTrends(current, previous);
  if (!report.months.length) return null;
  const average = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
  const month = new Intl.DateTimeFormat(lang, { month: "long", year: "numeric", timeZone: "UTC" });
  const headers = [t[1], t[2], translate("events.adults"), translate("events.children"), translate("events.total"), t[3],
    ...(previous ? [t[4], t[5]] : [])];
  function cells({ now, prior, change }: typeof report.total, csv = false) {
    const missing = csv ? "" : "—";
    const format = (n: number | null) => n === null ? missing : csv ? Number(n.toFixed(1)) : average.format(n);
    return [now.count, now.count ? now.adults : missing, now.count ? now.children : missing,
      now.count ? now.visits : missing, format(now.average), ...(previous ? [format(prior.average),
        change === null ? missing : csv ? Number((100 * change).toFixed(1)) : percent.format(change)] : [])];
  }
  function download() {
    const columns = headers.map((value, index) => index === 7 ? value + " (%)" : value);
    const rows = [columns, ...report.months.map(row => [row.month, ...cells(row, true)])];
    const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "monthly-attendance.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return <details className="event-details-section attendance-trends">
    <summary>{t[0]} · {t[3]} {cells(report.total)[4]}{report.total.change !== null && <> ({percent.format(report.total.change)})</>}</summary>
    {!previous && <p>{t[7]}</p>}
    <button className="button button-secondary" type="button" onClick={download}>{t[6]}</button>
    <div className="table-scroll"><table className="people-table">
      <thead><tr>{headers.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{report.months.map(row => <tr key={row.month}>
        <th scope="row">{onMonth ? <button type="button" className="event-name-trigger" onClick={() => onMonth(row.month)}>
          {month.format(new Date(row.month + "-01T00:00:00Z"))}
        </button> : month.format(new Date(row.month + "-01T00:00:00Z"))}</th>
        {cells(row).map((cell, i) => <td key={i}>{cell}</td>)}
      </tr>)}</tbody>
      <tfoot><tr><th scope="row">{translate("events.total")}</th>{cells(report.total).map((cell, i) => <td key={i}>{cell}</td>)}</tr></tfoot>
    </table></div>
  </details>;
}
