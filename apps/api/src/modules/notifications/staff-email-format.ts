export type StaffEmailRecipient = { firstName: string; lastName: string };

const escapeReplacements: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, character => escapeReplacements[character]);
}

export function personalizeStaffEmail(value: string, person: StaffEmailRecipient) {
  return value.replace(/\{\{person\.(firstName|lastName)\}\}/g, (_token, field: keyof StaffEmailRecipient) =>
    person[field].replace(/[\u0000-\u001f\u007f]/g, " ").trim());
}

type RenderedContent = { text: string; html: string };

function safeWebLink(value: string) {
  if (!/^https?:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

function renderInline(source: string, person: StaffEmailRecipient): RenderedContent {
  const pattern = /\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|\[([^\[\]\n]+)\]\(([^)\s]+)\)/g;
  let text = "";
  let html = "";
  let end = 0;

  for (const match of source.matchAll(pattern)) {
    const plain = personalizeStaffEmail(source.slice(end, match.index), person);
    text += plain;
    html += escapeHtml(plain);
    const [, bold, italic, label, href] = match;
    const link = href ? safeWebLink(href) : null;
    const content = personalizeStaffEmail(bold ?? italic ?? (link ? label : match[0]), person);
    const escaped = escapeHtml(content);
    text += link ? content + " (" + link + ")" : content;
    html += link ? '<a href="' + escapeHtml(link) + '">' + escaped + "</a>"
      : bold ? "<strong>" + escaped + "</strong>" : italic ? "<em>" + escaped + "</em>" : escaped;
    end = match.index + match[0].length;
  }
  const remainder = personalizeStaffEmail(source.slice(end), person);
  return { text: text + remainder, html: html + escapeHtml(remainder) };
}

export function renderStaffEmailBody(source: string, recipient: StaffEmailRecipient): RenderedContent {
  const text: string[] = [];
  const html: string[] = [];
  let listOpen = false;

  for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
    const bullet = line.startsWith("- ");
    const content = renderInline(bullet ? line.slice(2) : line, recipient);
    if (bullet && !listOpen) html.push("<ul>");
    if (!bullet && listOpen) html.push("</ul>");
    html.push(bullet ? "<li>" + content.html + "</li>" : content.html + "<br>");
    text.push(bullet ? "• " + content.text : content.text);
    listOpen = bullet;
  }
  if (listOpen) html.push("</ul>");
  return { text: text.join("\n"), html: html.join("").replace(/<br>$/, "") };
}
