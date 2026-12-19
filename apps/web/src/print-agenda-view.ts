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
        copy.textContent = cell.innerText.trim();
        line.append(copy);
      }
    }
  }
  doc.body.append(heading, subtitle, output);
  popup.focus();
  popup.print();
  return true;
}
