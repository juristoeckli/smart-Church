export function churchToolsArrangementFilesPath(arrangementId: string) {
  return "/api/modules/sync/churchtools/worship/arrangements/" + encodeURIComponent(arrangementId) + "/files";
}

export function churchToolsSongBeamerPath(arrangementId: string) {
  return churchToolsArrangementFilesPath(arrangementId) + "/songbeamer";
}

export function downloadChurchToolsSongBeamer(arrangementId: string, departmentId: string) {
  return fetch(churchToolsSongBeamerPath(arrangementId) + "/download", {
    headers: { "x-department-id": departmentId }, cache: "no-store",
  });
}
