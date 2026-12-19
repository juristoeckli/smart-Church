import { Fragment, useState, type ReactNode } from "react";
import { getActiveLanguage } from "./i18n";
import { csvCell, printHtml } from "./service-exports";
import type { StaffingMatrix } from "./StaffingRosterMatrix";
import type { ServiceEvent } from "@smart-church/contracts";

const copy = {
  en: ["Role coverage", "Visible positions only. Cancelled events are excluded.", "Export coverage", "Print coverage", "Category", "Role", "Total", "Unfilled", "Declined", "Requested", "Confirmed", "Assigned", "Needs cover"],
  de: ["Dienstbesetzung", "Nur sichtbare Dienste ohne abgesagte Anlässe.", "Besetzung exportieren", "Besetzung drucken", "Kategorie", "Dienst", "Gesamt", "Offen", "Abgelehnt", "Angefragt", "Bestätigt", "Eingeteilt", "Ersatz nötig"],
  fr: ["Couverture des services", "Postes visibles uniquement, hors événements annulés.", "Exporter le bilan", "Imprimer le bilan", "Catégorie", "Rôle", "Total", "Vacants", "Refusés", "Demandés", "Confirmés", "Attribués", "À couvrir"],
  it: ["Copertura dei turni", "Solo ruoli visibili, esclusi gli eventi annullati.", "Esporta riepilogo", "Stampa riepilogo", "Categoria", "Ruolo", "Totale", "Vacanti", "Rifiutati", "Richiesti", "Confermati", "Assegnati", "Da coprire"],
};

const followUpLabels = {
  en: ["Positions by event", "Date", "Time", "Event", "Location", "Position", "Status", "No matching positions", "Export positions", "Print positions"],
  de: ["Dienste nach Anlass", "Datum", "Zeit", "Anlass", "Ort", "Position", "Status", "Keine passenden Dienste", "Dienste exportieren", "Dienste drucken"],
  fr: ["Postes par événement", "Date", "Heure", "Événement", "Lieu", "Poste", "Statut", "Aucun poste correspondant", "Exporter les postes", "Imprimer les postes"],
  it: ["Turni per evento", "Data", "Ora", "Evento", "Luogo", "Posizione", "Stato", "Nessun turno corrispondente", "Esporta turni", "Stampa turni"],
};

export function coverageRows(matrix: StaffingMatrix) {
  return matrix.categories.flatMap(category => {
    const roles = new Map<string, {
      name: string; counts: Record<string, number>; total: number;
      gaps: { event: ServiceEvent; index: number; label: string }[];
    }>();
    for (const row of matrix.rows) {
      if (row.event.cancelledAt) continue;
      for (const role of row.roles.get(category.key) ?? []) {
        const name = role.name.trim().normalize("NFC");
        const key = name.toLowerCase();
        if (!roles.has(key)) roles.set(key, { name, counts: {}, total: 0, gaps: [] });
        const item = roles.get(key)!;
        item.total++;
        item.counts[role.status] = (item.counts[role.status] ?? 0) + 1;
        if (role.status === "Unfilled" || role.status === "Declined") item.gaps.push({
          event: row.event, index: role.index, label: [row.date, row.time, row.event.title, "#" + (role.index + 1)].join(" · "),
        });
      }
    }
    return Array.from(roles, ([key, item]) => ({
      key: JSON.stringify([category.key, key]), gaps: item.gaps,
      cells: [category.name, item.name, item.total, ...["Unfilled", "Declined", "Requested", "Confirmed", "Assigned"]
        .map(status => item.counts[status] ?? 0), item.gaps.length],
    }));
  });
}

export type CoveragePlanner = (roleId: string, events: ServiceEvent[]) => ReactNode;

export function coverageGroups(gaps: { event: ServiceEvent; index: number }[]) {
  const groups = new Map<string, Map<string, ServiceEvent>>();
  for (const { event, index } of gaps) {
    const slot = event.positions?.[index];
    if (!slot?.staffingRoleId || event.importedFrom || event.cancelledAt || slot.churchToolsManaged || slot.canEditAssignment === false) continue;
    const id = slot.staffingRoleId.toLowerCase();
    if (!groups.has(id)) groups.set(id, new Map());
    groups.get(id)!.set(event.id, event);
  }
  return [...groups].filter(([, events]) => events.size >= 2);
}

export function StaffingCoverage({ matrix, onOpenSlot, onNotice, renderPlanner }: {
  renderPlanner?: CoveragePlanner;
  matrix: StaffingMatrix; onOpenSlot: (event: ServiceEvent, index: number) => void; onNotice: (message: string) => void;
}) {
  const [expanded, setExpanded] = useState(new Set<string>());
  const [byEvent, setByEvent] = useState(false);
  const [filter, setFilter] = useState("gaps");
  const rows = coverageRows(matrix);
  if (!rows.length) return null;
  const [title, help, download, print, ...columns] = copy[getActiveLanguage()];
  const [detailTitle, date, time, eventTitle, location, slot, status, empty, exportDetails, printDetails] = followUpLabels[getActiveLanguage()];
  const statuses = new Map([["Unfilled", columns[3]], ["Declined", columns[4]], ["Requested", columns[5]]]);
  const details = byEvent ? matrix.rows.flatMap(row => row.event.cancelledAt ? [] : matrix.categories.flatMap(category =>
    (row.roles.get(category.key) ?? []).flatMap(role => {
      const label = statuses.get(role.status);
      if (!label || (filter === "gaps" ? role.status === "Requested" : role.status !== filter)) return [];
      return [{
        event: row.event, index: role.index,
        cells: [row.date, row.time, row.event.title, row.location, category.name, role.name, role.index + 1, label],
      }];
    }))) : [];
  const headings = byEvent ? [date, time, eventTitle, location, columns[0], columns[1], slot, status] : columns;
  const reportTitle = byEvent ? detailTitle + " · " + (statuses.get(filter) ?? columns[8]) : title;
  const report = byEvent ? details : rows;
  const table = [headings, ...report.map(row => row.cells)];
  function exportCsv() {
    const text = "\uFEFF" + table.map(row => row.map(csvCell).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    link.download = byEvent ? "staffing-positions.csv" : "staffing-coverage.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 0);
  }
  function printReport() {
    const popup = window.open("", "_blank", "width=1100,height=760");
    if (!popup) return onNotice("Allow pop-ups to print the staffing roster matrix.");
    popup.opener = null;
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="${getActiveLanguage()}"><meta charset="utf-8"><title>${printHtml(reportTitle)}</title>
      <style>@page{size:landscape}body{font:14px system-ui}table{border-collapse:collapse}th,td{border:1px solid #888;padding:6px;overflow-wrap:anywhere}tr{break-inside:avoid}</style>
      <h1>${printHtml(reportTitle)}</h1><p>${printHtml(help)}</p><table><thead><tr>${headings.map(c => "<th>" + printHtml(c) + "</th>").join("")}</tr></thead>
      <tbody>${report.map(row => "<tr>" + row.cells.map(value => "<td>" + printHtml(value) + "</td>").join("") + "</tr>").join("")}</tbody></table></html>`);
    popup.document.close();
    popup.print();
  }
  return <details>
    <summary>{title} · {columns[8]} ({rows.reduce((sum, row) => sum + row.gaps.length, 0)})</summary>
    <p>{help}</p>
    <div className="staffing-roster-tools">
      <label><input type="checkbox" checked={byEvent} onChange={e => { setByEvent(e.target.checked); setExpanded(new Set()); }} /> {detailTitle}</label>
      {byEvent && <label>{status}<select value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="gaps">{columns[8]}</option>
        {[...statuses].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>}
      <button type="button" className="button button-secondary" disabled={!report.length} onClick={exportCsv}>{byEvent ? exportDetails : download}</button>
      <button type="button" className="button button-secondary" disabled={!report.length} onClick={printReport}>{byEvent ? printDetails : print}</button>
    </div>
    {byEvent ? !details.length ? <p role="status">{empty}</p> : <div className="table-scroll">
      <table className="people-table">
        <caption>{reportTitle} ({details.length})</caption>
        <thead><tr>{headings.map((column, i) => <th key={i} scope="col">{column}</th>)}</tr></thead>
        <tbody>{details.map(row => <tr key={row.event.id + ":" + row.index}>
          {row.cells.map((value, i) => <td key={i} data-no-translate>{i === 2
            ? <button type="button" className="staffing-person-link" aria-label={[value, row.cells[0], row.cells[5], "#" + (row.index + 1)].join(" · ")}
                onClick={() => onOpenSlot(row.event, row.index)}>{value}</button>
            : value}</td>)}
        </tr>)}</tbody>
      </table>
    </div> : <div className="table-scroll"><table className="people-table">
      <thead><tr>{columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{rows.map(row => <Fragment key={row.key}><tr>
        {row.cells.slice(0,-1).map((value, i) => <td key={i} data-no-translate>{value}</td>)}
        <td>{row.gaps.length ? <details onToggle={event => {
          const open = event.currentTarget.open;
          setExpanded(current => {
            const next = new Set(current);
            if (open) next.add(row.key);
            else next.delete(row.key);
            return next;
          });
        }}><summary>{row.gaps.length}</summary>
          {row.gaps.map(gap => <button type="button" className="staffing-person-link" data-no-translate
            key={gap.event.id + ":" + gap.index} onClick={() => onOpenSlot(gap.event, gap.index)}>{gap.label}</button>)}
        </details> : 0}</td>
      </tr>
        {expanded.has(row.key) && renderPlanner && coverageGroups(row.gaps).map(([roleId, events]) => {
          const planner = renderPlanner(roleId, [...events.values()]);
          return planner && <tr key={roleId}><td colSpan={columns.length}>{planner}</td></tr>;
        })}
      </Fragment>)}</tbody>
    </table></div>}
  </details>;
}
