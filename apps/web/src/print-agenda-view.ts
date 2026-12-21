import { csvCell } from "./service-exports";

// Chromium includes every option label in innerText, even for closed menus.
function agendaCellText(cell: HTMLTableCellElement) {
  const menus = Array.from(cell.querySelectorAll("select"));
  if (!menus.length) return cell.innerText;
  const displays = menus.map(menu => menu.style.display);
  try {
    menus.forEach(menu => { menu.style.display = "none"; });
    return cell.innerText;
  } finally {
    menus.forEach((menu, index) => { menu.style.display = displays[index]; });
  }
}

export function agendaViewCsv(table: HTMLTableElement) {
  return Array.from(table.rows, row => Array.from(row.cells, cell => {
    const text = agendaCellText(cell).trim();
    return [text, ...Array<string>(cell.colSpan - 1).fill("")];
  }).flat().map(csvCell).join(",")).join("\r\n");
}

export function downloadAgendaView(table: HTMLTableElement, title: string) {
  const data = new Blob(["\uFEFF", agendaViewCsv(table)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = "run-sheet-" + title.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 90) + ".csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// Group long cues without truncating words or splitting a surrogate pair.
function cueParts(note: string) {
  const parts: string[] = [];
  let part = "";
  const sentences = note.split(/(?<=[.!?。！？])(?=\s)|(?<=\n)/u);
  const tokens = sentences.flatMap(sentence => sentence.length <= 420
    ? [sentence] : sentence.match(/\S+|[^\S\n]+|\n/gu) ?? []);
  for (const token of tokens) {
    if (part && (part.length + token.length > 420 || part.split("\n").length > 10)) {
      if (part.trim()) parts.push(part.trim());
      part = "";
    }
    part += token;
  }
  if (part.trim()) parts.push(part.trim());
  return parts;
}

export function agendaPdfRows(table: HTMLTableElement, notesHeading: string) {
  const [header, ...body] = Array.from(table.rows);
  const text = (row: HTMLTableRowElement) => Array.from(row.cells, cell => agendaCellText(cell).trim());
  const labels = text(header);
  const combine = labels.length > 6 || body.some(row => Array.from(row.cells).slice(4)
    .some(cell => {
      const value = agendaCellText(cell);
      return value.length > 420 || value.split("\n").length > 10;
    }));
  const headings = combine ? [...labels.slice(0, 4), notesHeading] : labels;
  const widths = headings.length === 6 ? ["9%", "10%", "25%", "16%", "20%", "20%"]
    : headings.length === 5 ? ["9%", "10%", "30%", "18%", "33%"] : ["10%", "12%", "48%", "30%"];
  const rows: ({ section: string } | { cells: (string | {main: string; detail: string[]})[] })[] = [];
  for (const row of body) {
    if (row.cells.length === 1 && row.cells[0].colSpan > 1) {
      const heading = row.cells[0];
      rows.push({ section: heading.children.length > 1
        ? Array.from(heading.children, child => (child as HTMLElement).innerText.trim()).filter(Boolean).join(" · ")
        : heading.innerText.trim() });
      continue;
    }
    const cells = text(row);
    if (!combine) {
      rows.push({ cells });
      continue;
    }
    const notes = cells.slice(4).flatMap((note, i) => {
      const parts = cueParts(note);
      return parts.map((part, index) => ({
        main: labels[i + 4] + (parts.length > 1 ? " (" + (index + 1) + "/" + parts.length + ")" : ""),
        detail: [part],
      }));
    });
    if (!notes.length) rows.push({ cells: [...cells.slice(0, 4), ""] });
    notes.forEach((note, index) => rows.push({
      cells: [cells[0], index ? "" : cells[1], index ? cells[2].split("\n")[0] : cells[2], cells[3], note],
    }));
  }
  // pdfmake cannot paginate an oversized unbreakable row.
  const keepRows = combine && rows.every(row => ("section" in row ? [row.section] : row.cells)
    .every(cell => typeof cell === "string" ? cell.length < 240 && cell.split("\n").length < 8
      : cell.main.length < 160 && cell.detail[0].length <= 420));
  return { headings, widths, rows, keepRows };
}

export async function downloadAgendaViewPdf(table: HTMLTableElement, title: string, context: string, notesHeading: string) {
  // Capture the active columns and rows before loading the PDF renderer.
  const snapshot = agendaPdfRows(table, notesHeading);
  const { downloadServiceTablePdf } = await import("./service-table-pdf");
  await downloadServiceTablePdf({ title, context: [context], ...snapshot }, ["run-sheet", title, context].join("-"));
}

export function printAgendaView(table: HTMLTableElement, title: string, context: string) {
  const popup = window.open("", "_blank", "width=1100,height=760");
  if (!popup) return false;
  popup.opener = null;
  const doc = popup.document;
  doc.title = title;
  doc.documentElement.lang = document.documentElement.lang;
  const style = doc.createElement("style");
  style.textContent = `
    @page { size: landscape; margin: 12mm; }
    body { font: 10pt/1.4 system-ui, sans-serif; color: #171717; }
    h1 { margin: 0; font-size: 16pt; }
    table { width: 100%; border-collapse: collapse; }
    th,td { padding: 5px; border: 1px solid #999; text-align: left; vertical-align: top;
      white-space: pre-wrap; overflow-wrap: anywhere; }
    thead th, th[colspan] { border-bottom: 2px solid #333; }
    tbody tr { break-inside: avoid; }
    th[colspan] { break-after: avoid; }
  `;
  doc.head.append(style);
  const heading = doc.createElement("h1");
  heading.textContent = title;
  const subtitle = doc.createElement("p");
  subtitle.textContent = context;
  const output = doc.createElement("table");
  // Copy only the visible text, never editor controls, links or hidden data.
  for (const section of [table.tHead, ...table.tBodies]) {
    if (!section) continue;
    const target = section === table.tHead ? output.createTHead() : output.createTBody();
    for (const row of section.rows) {
      const line = target.insertRow();
      for (const cell of row.cells) {
        const copy = doc.createElement(cell.tagName === "TH" ? "th" : "td");
        copy.colSpan = cell.colSpan;
        if (cell.dataset.printNoWrap === "true") copy.style.whiteSpace = "nowrap";
        copy.textContent = agendaCellText(cell).trim();
        line.append(copy);
      }
    }
  }
  doc.body.append(heading, subtitle, output);
  popup.focus();
  popup.print();
  return true;
}
