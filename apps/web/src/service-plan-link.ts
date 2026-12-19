const uuid = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const planHash = new RegExp("^#services-events/(" + uuid + ")/(" + uuid + ")(/attachments|/duties)?$", "i");

export function servicePlanLinkFromHash(hash: string) {
  const match = planHash.exec(hash);
  if (!match) return null;
  const destination = match[3]?.toLowerCase();
  return { departmentId: match[1].toLowerCase(), eventId: match[2].toLowerCase(),
    ...(destination === "/attachments" ? { openAttachments: true } : {}),
    ...(destination === "/duties" ? { openDuties: true } : {}),
  };
}

function serviceEventUrl(currentUrl: string, departmentId: string, eventId: string, destination: "" | "/attachments" | "/duties") {
  const url = new URL(currentUrl);
  url.search = "";
  url.hash = "#services-events/" + departmentId + "/" + eventId + destination;
  return url.href;
}

export function servicePlanLinkUrl(currentUrl: string, departmentId: string, eventId: string, openAttachments = false): string {
  return serviceEventUrl(currentUrl, departmentId, eventId, openAttachments ? "/attachments" : "");
}

export function serviceDutyLinkUrl(currentUrl: string, departmentId: string, eventId: string) {
  return serviceEventUrl(currentUrl, departmentId, eventId, "/duties");
}
