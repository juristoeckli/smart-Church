import musicFont from "@fontsource/noto-music/files/noto-music-music-400-normal.woff?inline";
import pdfMake from "pdfmake/build/pdfmake";
import fonts from "pdfmake/build/vfs_fonts";
import type { Content, Table, TableCell, TDocumentDefinitions } from "pdfmake/interfaces";

type ServiceTablePdfCell = string | { main: string; detail?: string[] };

interface ServiceTablePdfOptions {
  keepRows?: boolean;
  repeatService?: boolean;
  title: string;
  context?: string[];
  notice?: string;
  headings: string[];
  widths?: Table["widths"];
  rows: ({ section: string } | { cells: ServiceTablePdfCell[] })[];
}

const musicFace = "NotoMusic.woff";
const musicSymbols = /([♩-♯\u{1d000}-\u{1d0f5}\u{1d100}-\u{1d126}\u{1d129}-\u{1d1ea}\u{1d200}-\u{1d245}])/u;
pdfMake.addVirtualFileSystem({ ...fonts, [musicFace]: musicFont.slice(musicFont.indexOf(",") + 1) });
pdfMake.addFonts({ NotoMusic: { normal: musicFace, bold: musicFace, italics: musicFace, bolditalics: musicFace } });

function pdfText(text: string) {
  if (!musicSymbols.test(text)) return text;
  return text.split(musicSymbols).map((part, index) => index % 2 ? { text: part, font: "NotoMusic" } : part);
}

function serviceTableContent({ title, context, notice, headings, widths, rows, keepRows, repeatService }: ServiceTablePdfOptions, index: number): Content[] {
  const body: TableCell[][] = [
    headings.map(text => ({ text: pdfText(text), bold: true, fillColor: "#EAF0EB" })),
    ...rows.map((row): TableCell[] => {
      if ("section" in row) {
        return [{ text: pdfText(row.section), colSpan: headings.length, bold: true, fillColor: "#F2F5F2" },
          ...Array.from({ length: headings.length - 1 }, () => ({}))];
      }
      return row.cells.map(cell => typeof cell === "string" ? { text: pdfText(cell) } : {
        stack: [{ text: pdfText(cell.main), bold: true }, ...(cell.detail ?? []).map((text): Content => ({ text: pdfText(text), margin: [0, 3, 0, 0] }))],
      });
    }),
  ];
  const heading: Content[] = [
    { text: pdfText(title), fontSize: 22, bold: true, margin: [0, 0, 0, 7] },
    ...(context ?? []).filter(Boolean).map((text): Content => ({ text: pdfText(text), color: "#48574E", margin: [0, 0, 0, 5] })),
    ...(notice ? [{ text: pdfText(notice), bold: true, color: "#A32E2E" }] : []),
  ];
  const repeat = repeatService && [title, ...(context ?? [])].join(" ").length <= 500;
  if (repeat) body.unshift([{ stack: heading, colSpan: headings.length },
    ...Array.from({ length: headings.length - 1 }, () => ({}))]);
  return [
    ...(!repeat ? [{ stack: heading, pageBreak: index ? "before" as const : undefined }] : []),
    {
      pageBreak: repeat && index ? "before" : undefined,
      margin: [0, 9, 0, 0],
      table: { headerRows: repeat ? 2 : 1, dontBreakRows: keepRows, widths: widths ?? headings.map(() => `${100 / headings.length}%`), body },
      layout: {
        hLineWidth: () => 0.5,
        vLineWidth: () => 0.5,
        hLineColor: () => "#B9C6BD",
        vLineColor: () => "#B9C6BD",
        paddingLeft: () => 7,
        paddingRight: () => 7,
        paddingTop: () => 5,
        paddingBottom: () => 5,
      },
    },
  ];
}

async function serviceTablePdf(options: ServiceTablePdfOptions | ServiceTablePdfOptions[]) {
  const tables = Array.isArray(options) ? options : [options];
  const ink = "#17251D";
  const document: TDocumentDefinitions = {
    info: { title: tables.length === 1 ? tables[0].title : "Service run sheets" },
    pageSize: "A4",
    pageOrientation: "landscape",
    pageMargins: [38, 36, 38, 42],
    defaultStyle: { fontSize: 10, color: ink, lineHeight: 1.12 },
    footer: (page, pages) => ({ text: `${page} / ${pages}`, alignment: "right", fontSize: 9, color: "#48574E", margin: [38, 12, 38, 0] }),
    content: tables.flatMap(serviceTableContent),
  };
  return pdfMake.createPdf(document).getBlob();
}

export async function downloadServiceTablePdf(options: ServiceTablePdfOptions | ServiceTablePdfOptions[], filename: string, signal?: AbortSignal) {
  const blob = await serviceTablePdf(options);
  if (signal?.aborted) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-").trim().replace(/[. ]+$/, "").slice(0, 120) + ".pdf";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
