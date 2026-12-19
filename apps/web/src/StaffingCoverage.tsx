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
  const rows = coverageRows(matrix);
  if (!rows.length) return null;
  const [title, help, download, print, ...columns] = copy[getActiveLanguage()];
  const table = [columns, ...rows.map(row => row.cells)];
  function exportCsv() {
    const text = "\uFEFF" + table.map(row => row.map(csvCell).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    link.download = "staffing-coverage.csv";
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
    popup.document.write(`<!doctype html><html lang="${getActiveLanguage()}"><meta charset="utf-8"><title>${printHtml(title)}</title>
      <style>@page{size:landscape}body{font:14px system-ui}table{border-collapse:collapse}th,td{border:1px solid #888;padding:6px;overflow-wrap:anywhere}tr{break-inside:avoid}</style>
      <h1>${printHtml(title)}</h1><p>${printHtml(help)}</p><table><thead><tr>${columns.map(c => "<th>" + printHtml(c) + "</th>").join("")}</tr></thead>
      <tbody>${rows.map(row => "<tr>" + row.cells.map(value => "<td>" + printHtml(value) + "</td>").join("") + "</tr>").join("")}</tbody></table></html>`);
    popup.document.close();
    popup.print();
  }
  return <details>
    <summary>{title} · {columns[8]} ({rows.reduce((sum, row) => sum + row.gaps.length, 0)})</summary>
    <p>{help}</p>
    <div className="staffing-roster-tools">
      <button type="button" className="button button-secondary" onClick={exportCsv}>{download}</button>
      <button type="button" className="button button-secondary" onClick={printReport}>{print}</button>
    </div>
    <div className="table-scroll"><table className="people-table">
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
    </table></div>
  </details>;
}
