const songIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function wikiSongLinkId(url: string) {
  const id = url.match(/^#entity:song:([0-9a-f-]+)$/i)?.[1];
  return id && songIdPattern.test(id) ? id.toLowerCase() : undefined;
}

export type WikiSongReference = { id: string; start: number; end: number };

export function wikiSongReferences(html: string): WikiSongReference[] {
  const open: { a: { index: number; id?: string }[]; span: { index: number; id?: string }[] } = { a: [], span: [] };
  const references: WikiSongReference[] = [];
  for (const match of html.matchAll(/<(\/?)(a|span)\b([^>]*)>/gi)) {
    const tag = match[2].toLowerCase() as keyof typeof open;
    if (match[1]) {
      const start = open[tag].pop();
      if (start?.id !== undefined) references.push({ id: start.id, start: start.index, end: match.index + match[0].length });
      continue;
    }
    const attributes = match[3];
    const typedSong = /\sdata-entity-type\s*=\s*(["'])song\1/i.test(attributes);
    const id = attributes.match(/\sdata-entity-id\s*=\s*(["'])([^"']*)\1/i)?.[2] ?? "";
    const href = attributes.match(/\shref\s*=\s*(["'])([^"']*)\1/i)?.[2] ?? "";
    open[tag].push({ index: match.index, id: typedSong ? (songIdPattern.test(id) ? id.toLowerCase() : "") : wikiSongLinkId(href) });
  }
  for (const entry of [...open.a, ...open.span]) {
    if (entry.id !== undefined) references.push({ id: entry.id, start: entry.index, end: html.length });
  }
  return references.sort((left, right) => left.start-right.start);
}

export function redactWikiSongReferences(
  html: string, references: WikiSongReference[], allowedIds: ReadonlySet<string>, editor?: { pageId: string; revision: string },
) {
  let cursor = 0;
  let result = "";
  for (const [index, reference] of references.entries()) {
    if (reference.start < cursor || allowedIds.has(reference.id)) continue;
    const marker = editor ? " data-restricted-song=\"" + editor.pageId + ":" + editor.revision + ":" + index + "\" contenteditable=\"false\"" : "";
    result += html.slice(cursor, reference.start) + "<span" + marker + ">Restricted song</span>";
    cursor = reference.end;
  }
  return result + html.slice(cursor);
}

export function restoreWikiSongReferencePlaceholders(draft: string, previous: string, pageId: string, revision: string | undefined) {
  if (!draft.includes("data-restricted-song=")) return draft;
  const originals = wikiSongReferences(previous);
  const prefix = pageId + ":" + revision + ":";
  const used = new Set<number>();
  return draft.replace(/<span data-restricted-song="([^"]+)">(?:(?!<\/?span\b)[\s\S])*<\/span>/g, (_tag, key: string) => {
    const index = Number(key.slice(prefix.length));
    const original = originals[index];
    if (!revision || !key.startsWith(prefix) || used.has(index) || !original) return "<span>Restricted song</span>";
    used.add(index);
    return previous.slice(original.start, original.end);
  });
}
