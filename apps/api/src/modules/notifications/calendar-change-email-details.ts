import { eventDescriptionReferenceKey, parseEventDescription, safeEventDescriptionLink, type EventDescriptionInline, type UserLanguage } from "@smart-church/contracts";
import { escapeHtml } from "./staff-email-format.js";

type Description = { description?: string | null; descriptionMarkdown?: string | null };
export type CalendarChangeEmailDetails = Description & {
  appointmentTitle?: string;
  tags: readonly (Description & { name: string })[];
  referenceLabels?: ReadonlyMap<string, string>;
};
type Content = { text: string; html: string };

const copy: Record<UserLanguage, { description: string; tags: string }> = {
  en: { description: "Appointment description", tags: "Appointment tags" },
  de: { description: "Terminbeschreibung", tags: "Terminschlagwörter" },
  fr: { description: "Description du rendez-vous", tags: "Étiquettes du rendez-vous" },
  it: { description: "Descrizione dell’appuntamento", tags: "Etichette dell’appuntamento" },
};

const referenceMarker = /\[\[(?:person|group|song|wiki):[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\]\]/gi;
const removeReferences = (text: string) => text.replace(referenceMarker, "");
const inlineTags = { strong: "strong", emphasis: "em", strike: "del" } as const;

function renderInline(nodes: EventDescriptionInline[], referenceLabels?: ReadonlyMap<string, string>, linksAllowed = true): Content {
  const content: Content = { text: "", html: "" };
  for (const node of nodes) {
    if (node.type === "reference") {
      const label = referenceLabels?.get(eventDescriptionReferenceKey(node.reference));
      if (!label) continue;
      const text = removeReferences(label).replace(new RegExp(node.reference.id, "gi"), "").trim();
      if (!text) continue;
      content.text += text;
      content.html += `<span>${escapeHtml(text)}</span>`;
      continue;
    }
    if (node.type === "text") {
      const text = removeReferences(node.value);
      content.text += text;
      content.html += escapeHtml(text);
      continue;
    }
    const children = renderInline(node.children, referenceLabels, linksAllowed && node.type !== "link");
    if (!children.text.trim()) continue;
    if (node.type === "link") {
      const href = linksAllowed && node.href ? safeEventDescriptionLink(node.href) : null;
      // Preserve the text of a denied hyperlink without making its destination clickable.
      content.text += href && safeEventDescriptionLink(children.text.trim()) !== href ? `${children.text} (${href})` : children.text;
      content.html += href ? `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${children.html}</a>` : children.html;
    } else {
      const tag = inlineTags[node.type];
      content.text += children.text;
      content.html += `<${tag}>${children.html}</${tag}>`;
    }
  }
  return content;
}

function descriptionContent({ description, descriptionMarkdown }: Description, referenceLabels?: ReadonlyMap<string, string>): Content {
  const lines = (text: string) => text.replace(/\r\n?/g, "\n").split("\n");
  if (descriptionMarkdown == null) {
    const text = removeReferences(description ?? "").trim();
    return { text, html: text ? `<p>${lines(text).map(escapeHtml).join("<br>")}</p>` : "" };
  }
  const blocks = parseEventDescription(descriptionMarkdown).flatMap((block): Content[] => {
    const rows = (block.type === "paragraph" ? block.lines : block.items)
      .map(row => renderInline(row, referenceLabels)).filter(row => row.text.trim());
    if (!rows.length) return [];
    if (block.type === "paragraph") return [{
      text: rows.map(row => row.text.trim()).join("\n"),
      html: `<p>${rows.map(row => row.html).join("<br>")}</p>`,
    }];
    const tag = block.ordered ? "ol" : "ul";
    const start = block.ordered ? ` start="${block.start}"` : "";
    return [{
      text: rows.map((row, index) => (block.ordered ? `${block.start + index}. ` : "- ") + row.text.trim()).join("\n"),
      html: `<${tag}${start}>${rows.map(row => `<li>${row.html}</li>`).join("")}</${tag}>`,
    }];
  });
  return { text: blocks.map(block => block.text).join("\n\n"), html: blocks.map(block => block.html).join("") };
}

export function renderCalendarChangeEmailDetails(details: CalendarChangeEmailDetails, language: UserLanguage = "en"): Content {
  const { description, tags } = copy[language];
  const title = removeReferences(details.appointmentTitle ?? "").trim();
  const heading = title ? "h3" : "h2";
  const appointment = descriptionContent(details, details.referenceLabels);
  const tagContents = details.tags.flatMap(tag => {
    const name = removeReferences(tag.name).trim();
    if (!name) return [];
    const content = descriptionContent(tag, details.referenceLabels);
    return [{
      text: [name, content.text].filter(Boolean).join("\n"),
      html: `<li><strong>${escapeHtml(name)}</strong>${content.html}</li>`,
    }];
  });
  return {
    text: [
      title,
      appointment.text && `${description}\n${appointment.text}`,
      tagContents.length && `${tags}\n${tagContents.map(tag => tag.text).join("\n\n")}`,
    ].filter(Boolean).join("\n\n"),
    html: (title ? `<h2>${escapeHtml(title)}</h2>` : "")
      + (appointment.html ? `<${heading}>${escapeHtml(description)}</${heading}>${appointment.html}` : "")
      + (tagContents.length ? `<${heading}>${escapeHtml(tags)}</${heading}><ul>${tagContents.map(tag => tag.html).join("")}</ul>` : ""),
  };
}
