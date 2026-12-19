export function churchToolsArrangementFilesPath(arrangementId: string) {
  return "/api/modules/sync/churchtools/worship/arrangements/" + encodeURIComponent(arrangementId) + "/files";
}

export function churchToolsSongBeamerPath(arrangementId: string) {
  return churchToolsArrangementFilesPath(arrangementId) + "/songbeamer";
}

export function churchToolsProPresenter6Path(arrangementId: string) {
  return churchToolsArrangementFilesPath(arrangementId) + "/propresenter6";
}

export function churchToolsProPresenter7Path(arrangementId: string) {
  return churchToolsArrangementFilesPath(arrangementId) + "/propresenter7";
}

function downloadProjectionFile(path: string, departmentId: string) {
  return fetch(path + "/download", { headers: { "x-department-id": departmentId }, cache: "no-store" });
}

export function downloadChurchToolsSongBeamer(arrangementId: string, departmentId: string) {
  return downloadProjectionFile(churchToolsSongBeamerPath(arrangementId), departmentId);
}

export function downloadChurchToolsProPresenter6(arrangementId: string, departmentId: string) {
  return downloadProjectionFile(churchToolsProPresenter6Path(arrangementId), departmentId);
}

export function downloadChurchToolsProPresenter7(arrangementId: string, departmentId: string) {
  return downloadProjectionFile(churchToolsProPresenter7Path(arrangementId), departmentId);
}
