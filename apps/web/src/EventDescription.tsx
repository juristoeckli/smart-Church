import { Fragment, useRef, useState, type ReactNode } from "react";
import {
  eventDescriptionLimit, eventDescriptionPlainText, eventDescriptionReferenceKey, formatEventDescriptionReference,
  parseEventDescription, safeEventDescriptionLink, type EventDescriptionInline, type EventDescriptionReference,
} from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";

type ReferenceDisplay = {
  referenceLabels?: ReadonlyMap<string, string>;
  onOpenReference?: (reference: EventDescriptionReference) => void;
};

function hasVisibleContent(parts: ReactNode[]) {
  return parts.some(part => typeof part !== "string" || Boolean(part.trim()));
}

function renderInline(nodes: EventDescriptionInline[], { referenceLabels, onOpenReference }: ReferenceDisplay, interactive = true): ReactNode[] {
  return nodes.flatMap<ReactNode>((node, index) => {
    if (node.type === "text") return [node.value];
    if (node.type === "reference") {
      const label = referenceLabels?.get(eventDescriptionReferenceKey(node.reference));
      if (!label) return [];
      return interactive && onOpenReference
        ? [<button className="event-description-reference" type="button" key={index} data-no-translate
          onClick={() => onOpenReference(node.reference)}>{label}</button>]
        : [<span key={index} data-no-translate>{label}</span>];
    }

    const children = renderInline(node.children, { referenceLabels, onOpenReference }, interactive && node.type !== "link");
    if (!hasVisibleContent(children)) return [];
    if (node.type === "strong") return [<strong key={index}>{children}</strong>];
    if (node.type === "emphasis") return [<em key={index}>{children}</em>];
    if (node.type === "strike") return [<del key={index}>{children}</del>];
    if (node.type === "link" && node.href && interactive) {
      return [<a key={index} href={node.href} target="_blank" rel="noopener noreferrer">{children}</a>];
    }
    return [<Fragment key={index}>{children}</Fragment>];
  });
}

export function EventDescription({ source, fallback, referenceLabels, onOpenReference, className }: ReferenceDisplay & {
  source?: string | null;
  fallback?: string | null;
  className?: string;
}) {
  if (source == null) return fallback ? <p className={className}>{fallback}</p> : null;
  const blocks = parseEventDescription(source).flatMap((block, index) => {
    const rows = (block.type === "paragraph" ? block.lines : block.items)
      .map(row => renderInline(row, { referenceLabels, onOpenReference })).filter(hasVisibleContent);
    if (!rows.length) return [];
    if (block.type === "paragraph") {
      return [<p key={index}>{rows.map((line, lineIndex) => <Fragment key={lineIndex}>{lineIndex > 0 && <br />}{line}</Fragment>)}</p>];
    }
    const items = rows.map((item, itemIndex) => <li key={itemIndex}>{item}</li>);
    return [block.ordered ? <ol key={index} start={block.start}>{items}</ol> : <ul key={index}>{items}</ul>];
  });
  return blocks.length ? <div className={className}>{blocks}</div> : null;
}

type EventDescriptionEditorProps = {
  value: string;
  formatted: boolean;
  onChange: (value: string) => void;
  onFormattedChange: (formatted: boolean, value: string) => void;
  renderReferencePicker?: (insert: (reference: EventDescriptionReference) => void) => ReactNode;
  referenceLabels?: ReadonlyMap<string, string>;
  label?: string;
  placeholder?: string;
  name?: string;
  maxLength?: number;
  onOpenReference?: ReferenceDisplay["onOpenReference"];
  disabled?: boolean;
};

export function EventDescriptionEditor({ value, formatted, onChange, onFormattedChange, renderReferencePicker, referenceLabels,
  label = translate("events.descriptionField"), placeholder, name, maxLength = eventDescriptionLimit, onOpenReference, disabled }: EventDescriptionEditorProps) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [feedback, setFeedback] = useState("");
  const [linkAddress, setLinkAddress] = useState<string>();
  const selection = () => [textarea.current?.selectionStart ?? value.length, textarea.current?.selectionEnd ?? value.length] as const;

  function insert(text: string, selectionStart = text.length, selectionEnd = selectionStart) {
    const input = textarea.current;
    if (!input || disabled) return false;
    const [start, end] = selection();
    const next = value.slice(0, start) + text + value.slice(end);
    if (next.length > maxLength) {
      const limit = new Intl.NumberFormat(getActiveLanguage()).format(maxLength);
      setFeedback(translate("events.descriptionLimit").replace("{count}", limit));
      return false;
    }
    setFeedback("");
    onChange(next);
    requestAnimationFrame(() => {
      if (textarea.current !== input) return;
      input.focus();
      input.setSelectionRange(start + selectionStart, start + selectionEnd);
    });
    return true;
  }

  function wrap(marker: string, example: string) {
    const [start, end] = selection();
    const selected = value.slice(start, end) || example;
    const lines = selected.split(/\r?\n/);
    const text = lines.map(line => line.trim() ? marker + line + marker : line).join("\n");
    if (lines.length > 1) insert(text, 0, text.length);
    else insert(text, marker.length, marker.length + selected.length);
  }

  function insertList(ordered: boolean) {
    const [start, end] = selection();
    const lines = (value.slice(start, end).trim() || translate("events.descriptionListItem")).split(/\r?\n/).filter(line => line.trim());
    const body = lines.map((line, index) => (ordered ? index + 1 + ". " : "- ") + line.trim()).join("\n");
    const before = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
    const after = end < value.length && value[end] !== "\n" ? "\n" : "";
    insert(before + body + after);
  }

  function insertLink() {
    const href = safeEventDescriptionLink(linkAddress?.trim() ?? "");
    if (!href) {
      setFeedback(translate("events.descriptionLinkInvalid"));
      return;
    }
    const [start, end] = selection();
    const label = eventDescriptionPlainText(value.slice(start, end)).replace(/[\[\]\r\n]/g, " ").trim() || translate("events.descriptionLinkText");
    const markdown = "[" + label + "](" + href.replaceAll("(", "%28").replaceAll(")", "%29") + ")";
    if (insert(markdown, 1, 1 + label.length)) {
      setLinkAddress(undefined);
    }
  }

  function insertReference(reference: EventDescriptionReference) {
    const [start, end] = selection();
    const before = start > 0 && /[\p{L}\p{N}\]]/u.test(value[start - 1]) ? " " : "";
    const after = /[\p{L}\p{N}\[]/u.test(value[end] ?? "") ? " " : "";
    insert(before + formatEventDescriptionReference(reference) + after);
  }

  const toolbarButton = (text: string, action: () => void) => <button className="button button-secondary" type="button" disabled={disabled} onClick={action}>{text}</button>;

  return <div className="event-description-editor">
    <label className="event-registration-toggle">
      <input type="checkbox" checked={formatted} disabled={disabled} onChange={event => {
        const enabled = event.currentTarget.checked;
        setFeedback("");
        setLinkAddress(undefined);
        onFormattedChange(enabled, enabled ? value : eventDescriptionPlainText(value));
      }} />
      <span>{translate("events.descriptionFormatting")}</span>
    </label>
    {formatted && <>
      <div className="form-actions event-description-actions" role="group" aria-label={translate("events.descriptionToolbar")}>
        {toolbarButton(translate("events.descriptionBold"), () => wrap("**", translate("events.descriptionBold")))}
        {toolbarButton(translate("events.descriptionItalic"), () => wrap("*", translate("events.descriptionItalic")))}
        {toolbarButton(translate("events.descriptionStrike"), () => wrap("~~", translate("events.descriptionStrike")))}
        {toolbarButton(translate("events.descriptionUnorderedList"), () => insertList(false))}
        {toolbarButton(translate("events.descriptionOrderedList"), () => insertList(true))}
        {toolbarButton(translate("events.descriptionLink"), () => { setFeedback(""); setLinkAddress(address => address === undefined ? "" : undefined); })}
      </div>
      {linkAddress !== undefined && <div className="event-description-link">
        <label>{translate("events.descriptionLinkAddress")}
          <input autoFocus type="text" inputMode="url" placeholder="https://" value={linkAddress} disabled={disabled}
            onChange={event => { setLinkAddress(event.currentTarget.value); setFeedback(""); }}
            onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); insertLink(); } }} />
        </label>
        {toolbarButton(translate("events.descriptionInsertLink"), insertLink)}
        {toolbarButton(translate("events.cancel"), () => { setLinkAddress(undefined); setFeedback(""); })}
      </div>}
      {!disabled && renderReferencePicker?.(insertReference)}
    </>}
    <label>{label}<textarea ref={textarea} name={name} maxLength={maxLength} rows={4} disabled={disabled}
      placeholder={placeholder} value={value} onChange={event => { setFeedback(""); onChange(event.currentTarget.value); }} /></label>
    {feedback && <small role="status">{feedback}</small>}
    {formatted && value.trim() && <div className="event-description-preview" role="region" aria-label={translate("events.descriptionPreview")}>
      <small>{translate("events.descriptionPreview")}</small>
      <EventDescription source={value} referenceLabels={referenceLabels} onOpenReference={onOpenReference} />
    </div>}
  </div>;
}
