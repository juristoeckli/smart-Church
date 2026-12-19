import type { PoolClient } from "pg";

export type LegalDocumentKind = "privacy" | "imprint";
export type LegalDocumentMode = "default" | "custom" | "external" | "hidden";
export type LegalDocument = {
  kind: LegalDocumentKind;
  revision: number;
  mode: LegalDocumentMode;
  text: string;
  externalUrl: string;
  updatedAt: string | null;
};
export type LegalDocumentInput = { expectedRevision: number; mode: LegalDocumentMode; text: string; externalUrl: string };
export const legalDocumentKinds = ["privacy", "imprint"] as const;
export const maxLegalDocumentRevision = 2147483647;
export const legalDocumentTextLimit = 20000;
export const legalDocumentUrlLimit = 2048;

type Db = Pick<PoolClient, "query">;
type DocumentRow = {
  kind: LegalDocumentKind;
  revision: number;
  mode: LegalDocumentMode;
  text: string;
  external_url: string;
  created_at: Date;
};

export const defaultLegalDocuments = (): LegalDocument[] => legalDocumentKinds.map(kind => ({
  kind, revision: 0, mode: "default", text: "", externalUrl: "", updatedAt: null,
}));

export async function readInstallationLegalDocuments(db: Db, installationId: string, publicOnly = false): Promise<LegalDocument[]> {
  const result = await db.query<DocumentRow>(
    `SELECT DISTINCT ON (kind) kind,revision,mode,text,external_url,created_at
     FROM installation_legal_document_versions WHERE installation_id=$1 ORDER BY kind,revision DESC`, [installationId],
  );
  return defaultLegalDocuments().map(fallback => {
    const row = result.rows.find(item => item.kind === fallback.kind);
    if (!row) return fallback;
    return {
      kind: row.kind, revision: row.revision, mode: row.mode,
      text: !publicOnly || row.mode === "custom" ? row.text : "",
      externalUrl: !publicOnly || row.mode === "external" ? row.external_url : "",
      updatedAt: row.created_at.toISOString(),
    };
  });
}

/** Publish only validated text or an explicitly configured HTTPS destination. */
export function normalizeLegalDocument(kind: LegalDocumentKind, input: LegalDocumentInput) {
  if (kind === "privacy" && input.mode === "hidden") return { error: "The privacy notice must remain visible." } as const;
  const text = input.text.replace(/\r\n?/g, "\n");
  if (text.length > legalDocumentTextLimit || Buffer.byteLength(text, "utf8") > 80000
    || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\p{Cs}]/u.test(text)) {
    return { error: "The document exceeds the text limit or contains invalid characters." } as const;
  }
  if (input.mode === "custom" && !text.trim()) return { error: "Enter the document text." } as const;
  let externalUrl = input.externalUrl.trim();
  if (externalUrl) {
    if (externalUrl.length > legalDocumentUrlLimit || !/^https:\/\//i.test(externalUrl) || /[\x00-\x20\x7f\\]/.test(externalUrl)) {
      return { error: "Enter a complete HTTPS link without credentials." } as const;
    }
    try {
      const parsed = new URL(externalUrl);
      if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) throw new Error("Invalid URL");
      externalUrl = parsed.href;
      if (externalUrl.length > legalDocumentUrlLimit) throw new Error("URL too long");
    } catch {
      return { error: "Enter a complete HTTPS link without credentials." } as const;
    }
  }
  if (input.mode === "external" && !externalUrl) return { error: "Enter the external document link." } as const;
  return { mode: input.mode, text, externalUrl } as const;
}
