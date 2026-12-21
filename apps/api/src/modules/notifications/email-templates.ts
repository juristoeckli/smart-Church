import { calendarAppointmentLinkFromHash, type UserLanguage } from "@smart-church/contracts";
import { renderCalendarChangeEmailDetails, type CalendarChangeEmailDetails } from "./calendar-change-email-details.js";
import { escapeHtml, personalizeStaffEmail, renderStaffEmailBody, type StaffEmailRecipient } from "./staff-email-format.js";

export type NotificationEmailContent = { subject: string; text: string; html: string };
export type NotificationEmailTemplate = { subjectTemplate: string | null; bodyTemplate: string | null };
export type NotificationEmailAction = { label: string; url: string };

export const calendarAppointmentActionLabel: Record<UserLanguage, string> = {
  en: "Open Calendar appointment",
  de: "Termin im Kalender öffnen",
  fr: "Ouvrir le rendez-vous dans le calendrier",
  it: "Apri l’appuntamento nel calendario",
};

function applicationUrl(value: string | undefined) {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.username = "";
    url.password = "";
    url.pathname = "/";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch { return null; }
}

const uuidPart = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
const serviceEventActionHash = new RegExp("^#services-events/" + uuidPart + "/" + uuidPart + "(?:/attachments|/duties(?:/([1-9][0-9]?(?:,[1-9][0-9]?){0,39}))?)?$", "i");

function validServiceEventAction(hash: string) {
  const match = serviceEventActionHash.exec(hash);
  if (!match) return false;
  const numbers = match[1]?.split(",").map(Number) ?? [];
  return numbers.every(number => number <= 40) && new Set(numbers).size === numbers.length;
}

function applicationEmailActions(actions: readonly NotificationEmailAction[], appUrl: string | null) {
  if (!appUrl) return [];
  return actions.flatMap(action => {
    const label = action.label.replace(/[\r\n]+/g, " ").trim();
    if (!label) return [];
    try {
      const target = new URL(action.url);
      // The normalized application URL is the origin root, with no query or credentials.
      if (target.href !== appUrl + target.hash) return [];
      if (!validServiceEventAction(target.hash) && !calendarAppointmentLinkFromHash(target.hash)) return [];
      return [{ label, url: target.href }];
    } catch { return []; }
  });
}

const emailCopy: Record<UserLanguage, { open: string; footer: string }> = {
  en: { open: "Open Smart Church", footer: "This notification was sent by Smart Church." },
  de: { open: "Smart Church öffnen", footer: "Diese Benachrichtigung wurde von Smart Church gesendet." },
  fr: { open: "Ouvrir Smart Church", footer: "Cette notification a été envoyée par Smart Church." },
  it: { open: "Apri Smart Church", footer: "Questa notifica è stata inviata da Smart Church." },
};

export function renderNotificationEmail(title: string, body: string, webOrigin?: string, language: UserLanguage = "en", template?: NotificationEmailTemplate, actions: readonly NotificationEmailAction[] = [], supplementalText = "", staffRecipient?: StaffEmailRecipient, calendarDetails?: CalendarChangeEmailDetails): NotificationEmailContent {
  const url = applicationUrl(webOrigin);
  const copy = emailCopy[language];
  const personalizedTitle = staffRecipient ? personalizeStaffEmail(title, staffRecipient) : title;
  const richBody = staffRecipient ? renderStaffEmailBody(body, staffRecipient) : undefined;
  const plainBody = richBody?.text ?? body;
  const pattern = /\{(title|body|open_url)\}/g;
  const valueFor = (key: string) => key === "title" ? personalizedTitle : key === "body" ? plainBody : url ?? "";
  const interpolate = (value: string) => value.replace(pattern, (_match, key: string) => valueFor(key));
  const subjectTemplate = template?.subjectTemplate?.trim();
  const bodyTemplate = template?.bodyTemplate?.trim();
  const configuredSubject = subjectTemplate ? interpolate(subjectTemplate) : personalizedTitle;
  const configuredBody = bodyTemplate ? interpolate(bodyTemplate) : plainBody;
  const safeTitle = escapeHtml(personalizedTitle);
  const renderBody = supplementalText ? [configuredBody.trim(), supplementalText].filter(Boolean).join("\n\n") : configuredBody;
  const escapeLines = (text: string) => escapeHtml(text).replace(/\r?\n/g, "<br>");
  const richContent = richBody && (bodyTemplate
    ? escapeLines(bodyTemplate).replace(pattern, (_match, key: string) => key === "body" ? richBody.html : escapeLines(valueFor(key)))
    : richBody.html);
  const safeBody = richContent !== undefined
    ? [richContent, escapeLines(supplementalText)].filter(Boolean).join("<br><br>")
    : escapeLines(renderBody);
  const bodyTag = richContent === undefined ? "p" : "div";
  const calendarContent = calendarDetails ? renderCalendarChangeEmailDetails(calendarDetails, language) : undefined;
  // Email providers use the subject as a header; strip line breaks even when a
  // template is restored from an older or manually edited database snapshot.
  const subject = configuredSubject.replace(/[\r\n]+/g, " ").trim().slice(0, 160)
    || title.replace(/[\r\n]+/g, " ").trim().slice(0, 160);
  const links = applicationEmailActions(actions, url);
  const actionText = links.map(({ label, url }) => `\n\n${label}: ${url}`).join("");
  const textBody = [renderBody.trim(), calendarContent?.text].filter(Boolean).join("\n\n");
  const text = `${textBody}${actionText}${url ? `\n\n${copy.open}: ${url}` : ""}\n\n${copy.footer}`;
  const actionLinks = links.map(({ label, url }) =>
    `<p style="margin:20px 0 8px"><a href="${escapeHtml(url)}" style="color:#2456a6;font-weight:600">${escapeHtml(label)}</a></p>`).join("");
  const action = url
    ? `<p style="margin:28px 0 8px"><a href="${escapeHtml(url)}" style="display:inline-block;background:#2456a6;color:#fff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:8px">${escapeHtml(copy.open)}</a></p><p style="margin:0;color:#536174;font-size:13px;word-break:break-all">${escapeHtml(url)}</p>`
    : "";
  const html = `<!doctype html><html lang="${language}"><body style="margin:0;background:#f2f5f9;color:#172033;font-family:Arial,Helvetica,sans-serif;line-height:1.6"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f2f5f9;padding:28px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#fff;border:1px solid #dce3ed;border-radius:14px;overflow:hidden"><tr><td style="background:#172b4d;padding:22px 28px;color:#fff;font-size:16px;font-weight:700">Smart Church</td></tr><tr><td style="padding:30px 28px"><h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:#172033">${safeTitle}</h1><${bodyTag} style="margin:0;color:#344256;white-space:normal">${safeBody}</${bodyTag}>${calendarContent?.html ?? ""}${actionLinks}${action}<hr style="border:0;border-top:1px solid #e5eaf1;margin:28px 0 16px"><p style="margin:0;color:#64748b;font-size:12px">${escapeHtml(copy.footer)}</p></td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
