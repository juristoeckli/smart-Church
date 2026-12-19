const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const route = new RegExp(`^#group-note/(${uuid})/(${uuid})/(${uuid})$`, "i");

export function groupNoteLinkFromHash(hash: string) {
  const match = route.exec(hash);
  if (!match || match[0] !== hash) return null;
  return { departmentId: match[1].toLowerCase(), groupId: match[2].toLowerCase(), noteId: match[3].toLowerCase() };
}

export function groupNoteLinkPath(departmentId: string, groupId: string, noteId: string) {
  const note = groupNoteLinkFromHash(`#group-note/${departmentId}/${groupId}/${noteId}`);
  return note ? `/#group-note/${note.departmentId}/${note.groupId}/${note.noteId}` : null;
}
