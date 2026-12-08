import { useEffect, useMemo, useState } from "react";
import { eventDescriptionReferenceKey, eventDescriptionReferences, type EventDescriptionReference } from "@smart-church/contracts";
import { getActiveLanguage } from "./i18n";
import { subscribeRealtime } from "./realtime";

type ReferenceKind = EventDescriptionReference["kind"];
type ReferenceResult = EventDescriptionReference & { label: string };
const categoryByKind = { person: "people", group: "groups", song: "songs", wiki: "wiki" } as const;
const kinds = Object.keys(categoryByKind) as ReferenceKind[];
const searchableUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const noLabels: ReadonlyMap<string, string> = new Map();

const pickerText = {
  en: { add: "Link a record", type: "Record type", search: "Search by name", unavailable: "Search is temporarily unavailable.",
    searching: "Searching…", empty: "No matching records.", person: "Person", group: "Group", song: "Song", wiki: "Wiki page" },
  de: { add: "Datensatz verlinken", type: "Datensatztyp", search: "Nach Namen suchen", unavailable: "Die Suche ist vorübergehend nicht verfügbar.",
    searching: "Suche läuft…", empty: "Keine passenden Datensätze.", person: "Person", group: "Gruppe", song: "Lied", wiki: "Wiki-Seite" },
  fr: { add: "Lier une fiche", type: "Type de fiche", search: "Rechercher par nom", unavailable: "La recherche est temporairement indisponible.",
    searching: "Recherche en cours…", empty: "Aucune fiche correspondante.", person: "Personne", group: "Groupe", song: "Chant", wiki: "Page wiki" },
  it: { add: "Collega un elemento", type: "Tipo di elemento", search: "Cerca per nome", unavailable: "La ricerca è temporaneamente indisponibile.",
    searching: "Ricerca in corso…", empty: "Nessun elemento corrispondente.", person: "Persona", group: "Gruppo", song: "Canto", wiki: "Pagina wiki" },
};

type SearchReply = { canSearchPeople?: unknown; categories?: Partial<Record<(typeof categoryByKind)[ReferenceKind], unknown>> };

async function search(departmentId: string, query: string, signal: AbortSignal): Promise<SearchReply> {
  const response = await fetch(`/api/modules/global-search?${new URLSearchParams({ q: query })}`, {
    headers: { "x-department-id": departmentId }, cache: "no-store", signal,
  });
  if (!response.ok) throw new Error("Event description search is unavailable.");
  const body: unknown = await response.json();
  return body && typeof body === "object" ? body as SearchReply : {};
}

function resultsOfKind(data: SearchReply, kind: ReferenceKind, exactId?: string): ReferenceResult[] {
  if (kind === "person" && data.canSearchPeople !== true) return [];
  const rows = data.categories?.[categoryByKind[kind]];
  if (!Array.isArray(rows)) return [];
  const results = new Map<string, ReferenceResult>();
  for (const row of rows) {
    if (!row || row.type !== kind || typeof row.id !== "string" || !searchableUuid.test(row.id)
      || typeof row.title !== "string" || !row.title.trim()) continue;
    const id = row.id.toLowerCase();
    if (!exactId || id === exactId) results.set(id, { kind, id, label: row.title });
  }
  return [...results.values()].slice(0, 6);
}

function useSearchRevision(departmentId: string | undefined, enabled: boolean) {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!departmentId || !enabled) return;
    const refresh = () => setRevision(current => current + 1);
    const unsubscribers = ["core:contacts:changed", "core:groups:changed", "module:people-records:changed", "module:wiki:changed", "core:data:changed"]
      .map(topic => subscribeRealtime(topic, event => { if (event.departmentId === departmentId) refresh(); }));
    window.addEventListener("focus", refresh);
    return () => {
      unsubscribers.forEach(unsubscribe => unsubscribe());
      window.removeEventListener("focus", refresh);
    };
  }, [departmentId, enabled]);
  return revision;
}

export function useEventDescriptionReferenceLabels(departmentId: string | undefined, references: readonly EventDescriptionReference[]): ReadonlyMap<string, string> {
  const keys = [...new Set(references.filter(ref => searchableUuid.test(ref.id)).map(eventDescriptionReferenceKey))].sort().join("\n");
  const revision = useSearchRevision(departmentId, Boolean(keys));
  const scope = useMemo(() => departmentId && keys ? { departmentId, keys, revision } : null, [departmentId, keys, revision]);
  const [result, setResult] = useState<{ scope: typeof scope; labels: ReadonlyMap<string, string> }>();
  useEffect(() => {
    if (!scope) return;
    const { departmentId, keys } = scope;
    const controller = new AbortController();
    const byId = new Map<string, ReferenceKind[]>();
    for (const key of keys.split("\n")) {
      const [kind, id] = key.split(":") as [ReferenceKind, string];
      byId.set(id, [...(byId.get(id) ?? []), kind]);
    }
    const entries = [...byId];
    async function resolve() {
      const labels = new Map<string, string>();
      for (let offset = 0; offset < entries.length && !controller.signal.aborted; offset += 4) {
        const batch = await Promise.all(entries.slice(offset, offset + 4).map(async ([id, requestedKinds]) => {
          const data = await search(departmentId, `#${id}`, controller.signal).catch(() => null);
          return data ? requestedKinds.flatMap(kind => resultsOfKind(data, kind, id)) : [];
        }));
        for (const reference of batch.flat()) labels.set(eventDescriptionReferenceKey(reference), reference.label);
        if (!controller.signal.aborted) setResult({ scope, labels: new Map(labels) });
      }
    }
    void resolve();
    return () => controller.abort();
  }, [scope]);
  return result?.scope === scope ? result.labels : noLabels;
}

export function useEventDescriptionReferences(departmentId: string | undefined, source: string | null | undefined) {
  const references = useMemo(() => departmentId && source ? eventDescriptionReferences(source) : [], [departmentId, source]);
  return useEventDescriptionReferenceLabels(departmentId, references);
}

export function EventDescriptionReferencePicker({ departmentId, onInsert }: {
  departmentId: string; onInsert: (reference: EventDescriptionReference) => void;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ReferenceKind>("group");
  const [query, setQuery] = useState("");
  const text = pickerText[getActiveLanguage()];
  const searchText = query.trim();
  const ready = open && Boolean(departmentId) && searchText.length >= 2;
  const revision = useSearchRevision(departmentId, ready);
  const scope = useMemo(() => ready ? { departmentId, kind, searchText, revision } : null, [ready, departmentId, kind, searchText, revision]);
  const [result, setResult] = useState<{ scope: typeof scope; items: ReferenceResult[]; error?: true }>();
  useEffect(() => {
    if (!scope) return;
    const { departmentId, kind, searchText } = scope;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void search(departmentId, searchText, controller.signal)
        .then(data => { if (!controller.signal.aborted) setResult({ scope, items: resultsOfKind(data, kind) }); })
        .catch(() => { if (!controller.signal.aborted) setResult({ scope, items: [], error: true }); });
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [scope]);
  const matching = result?.scope === scope ? result : undefined;
  return <div className="event-description-reference-picker">
    <button className="button button-secondary" type="button" aria-expanded={open} onClick={() => { setOpen(!open); setQuery(""); setResult(undefined); }}>{text.add}</button>
    {open && <>
      <label>{text.type}<select value={kind} onChange={event => setKind(event.target.value as ReferenceKind)}>
        {kinds.map(value => <option key={value} value={value}>{text[value]}</option>)}
      </select></label>
      <label>{text.search}<input type="search" value={query} maxLength={100}
        onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} /></label>
      {ready && (!matching || matching.error || !matching.items.length) && <p role="status">
        {!matching ? text.searching : matching.error ? text.unavailable : text.empty}
      </p>}
      {matching && matching.items.length > 0 && <ul className="event-description-reference-results">
        {matching.items.map(({ kind: itemKind, id, label }) => <li key={id}><button type="button" className="button button-secondary" onClick={() => {
          onInsert({ kind: itemKind, id });
          setQuery(""); setResult(undefined);
        }} data-no-translate>{label}</button></li>)}
      </ul>}
    </>}
  </div>;
}
