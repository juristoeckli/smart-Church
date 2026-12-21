const uuid = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const uuidPattern = new RegExp("^" + uuid + "$", "i");
const planHash = new RegExp("^#services-events/(" + uuid + ")/(" + uuid + ")(/cue/" + uuid + "|/positions(?:/[1-9][0-9]?/(?:[0-9]{1,16}(?:[.][0-9]{1,6})?|role-" + uuid + "))?|/attachments|/duties(?:/[1-9][0-9]?(?:,[1-9][0-9]?){0,39})?)?$", "i");

export function servicePlanLinkFromHash(hash: string) {
  const match = planHash.exec(hash);
  if (!match) return null;
  const destination = match[3]?.toLowerCase();
  const position = destination?.startsWith("/positions/") ? destination.split("/") : undefined;
  if (position && Number(position[2]) > 40) return null;
  const dutyNumbers = destination?.startsWith("/duties/") ? destination.slice(8).split(",").map(Number) : undefined;
  if (dutyNumbers && (dutyNumbers.some(number => number > 40) || new Set(dutyNumbers).size !== dutyNumbers.length)) return null;
  return { departmentId: match[1].toLowerCase(), eventId: match[2].toLowerCase(),
    ...(destination?.startsWith("/cue/") ? { linkedCueId: destination.slice(5) } : {}),
    ...(destination === "/positions" || position ? { openPositions: true } : {}),
    ...(position ? { positionLink: { number: Number(position[2]), ...(position[3].startsWith("role-") ? { roleId: position[3].slice(5) } : { revision: position[3] }) } } : {}),
    ...(destination === "/attachments" ? { openAttachments: true } : {}),
    ...(destination === "/duties" || dutyNumbers ? { openDuties: true } : {}),
    ...(dutyNumbers ? { dutyNumbers } : {}),
  };
}

function serviceEventUrl(currentUrl: string, departmentId: string, eventId: string, destination: "" | `/cue/${string}` | "/positions" | `/positions/${string}` | "/attachments" | "/duties" | `/duties/${string}`) {
  const url = new URL(currentUrl);
  url.search = "";
  url.hash = "#services-events/" + departmentId + "/" + eventId + destination;
  return url.href;
}

export function serviceCueLinkUrl(currentUrl: string, departmentId: string, eventId: string, itemId: string) {
  if (!uuidPattern.test(itemId)) return null;
  return serviceEventUrl(currentUrl, departmentId, eventId, `/cue/${itemId}`);
}

export function servicePlanLinkUrl(currentUrl: string, departmentId: string, eventId: string, openAttachments = false): string {
  return serviceEventUrl(currentUrl, departmentId, eventId, openAttachments ? "/attachments" : "");
}

export function visiblePositionRoleId(position?: { name: string; staffingRoleId?: string | null }) {
  return position?.name && position.staffingRoleId && uuidPattern.test(position.staffingRoleId)
    ? position.staffingRoleId.toLowerCase() : undefined;
}

export function servicePositionLinkUrl(currentUrl: string, departmentId: string, eventId: string, number: number, revision?: string, roleId?: string) {
  const reference = roleId && uuidPattern.test(roleId)
    ? "role-" + roleId.toLowerCase()
    : revision && /^[0-9]{1,16}(?:[.][0-9]{1,6})?$/.test(revision) ? revision : undefined;
  const valid = Number.isInteger(number) && number >= 1 && number <= 40 && reference;
  return serviceEventUrl(currentUrl, departmentId, eventId, valid ? `/positions/${number}/${reference}` : "/positions");
}

export function serviceDutyLinkUrl(currentUrl: string, departmentId: string, eventId: string, target?: number | number[]) {
  const numbers = Array.isArray(target) ? target : [target];
  const valid = numbers.length > 0 && numbers.length <= 40 && new Set(numbers).size === numbers.length &&
    numbers.every(n => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= 40);
  return serviceEventUrl(currentUrl, departmentId, eventId, valid ? `/duties/${numbers.join(",")}` : "/duties");
}
