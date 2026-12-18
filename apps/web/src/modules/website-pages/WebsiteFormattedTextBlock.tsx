import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  normalizeWebsiteFormattedText, normalizeWebsitePublicLink, parseWebsiteFormattedText, formatWebsiteFormattedTextDestination,
  type WebsiteFormattedTextBlock, type WebsiteFormattedTextInline, type WebsiteNativeContentTarget,
} from "@smart-church/contracts";
import { NativeDestination } from "./NativeDestination";
import { PageDestination } from "./WebsiteEditorialBlocks";
import "./website-formatted-text.css";

type Translate = (message: string) => string;
type Selection = { start: number; end: number };
type LinkKind = "external" | "page" | "native";

function renderInline(nodes: WebsiteFormattedTextInline[], insideLink = false): ReactNode {
  return nodes.map((node, index) => {
    if (node.type === "text") return <Fragment key={index}>{node.value}</Fragment>;
    const content = renderInline(node.children, insideLink || node.type === "link" || node.type === "managed-link");
    if (node.type === "strong") return <strong key={index}>{content}</strong>;
    if (node.type === "emphasis") return <em key={index}>{content}</em>;
    if (node.type === "strike") return <s key={index}>{content}</s>;
    if (node.type === "managed-link" && !insideLink) return <span key={index} className="website-formatted-managed-link">{content}</span>;
    return node.type === "link" && node.href && !insideLink
      ? <a key={index} href={node.href} target="_blank" rel="noopener noreferrer">{content}</a>
      : <Fragment key={index}>{content}</Fragment>;
  });
}

function renderLines(lines: WebsiteFormattedTextInline[][]) {
  return lines.map((nodes, index) => <Fragment key={index}>{index > 0 && <br />}{renderInline(nodes)}</Fragment>);
}

export function WebsiteFormattedTextPreview({ block }: { block: WebsiteFormattedTextBlock }) {
  const source = normalizeWebsiteFormattedText(block.text);
  if (source === null) return null;
  return <div className="website-formatted-text block" data-no-translate>
    {parseWebsiteFormattedText(source).map((entry, index) => {
      if (entry.type === "list") {
        const items = entry.items.map((item, position) => <li key={position}>{renderInline(item)}</li>);
        return entry.ordered ? <ol key={index} start={entry.start}>{items}</ol> : <ul key={index}>{items}</ul>;
      }
      const content = renderLines(entry.lines);
      if (entry.type === "quote") return <blockquote key={index}>{content}</blockquote>;
      if (entry.type === "heading") {
        const Heading = entry.level === 2 ? "h2" : entry.level === 3 ? "h3" : "h4";
        return <Heading key={index}>{content}</Heading>;
      }
      return <p key={index}>{content}</p>;
    })}
  </div>;
}

export function WebsiteFormattedTextFields({ block, departmentId, onChange, t }: {
  block: WebsiteFormattedTextBlock; departmentId: string; onChange: (value: WebsiteFormattedTextBlock) => void; t: Translate;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const selection = useRef<Selection>({ start: 0, end: 0 });
  const pendingSelection = useRef<Selection | null>(null);
  const [linkOpen, setLinkOpen] = useState<Selection | null>(null);
  const [linkText, setLinkText] = useState("");
  const [linkAddress, setLinkAddress] = useState("");
  const [linkKind, setLinkKind] = useState<LinkKind>("external");
  const [pageId, setPageId] = useState("");
  const [nativeTarget, setNativeTarget] = useState<WebsiteNativeContentTarget | null>(null);
  const [toolbarError, setToolbarError] = useState("");
  useLayoutEffect(() => {
    if (!pendingSelection.current || !field.current) return;
    const { start, end } = pendingSelection.current;
    pendingSelection.current = null;
    field.current.focus();
    field.current.setSelectionRange(start, end);
    selection.current = { start, end };
  }, [block.text]);

  function recordSelection() {
    if (field.current) selection.current = { start: field.current.selectionStart, end: field.current.selectionEnd };
  }
  function replace(start: number, end: number, value: string, nextSelection: Selection) {
    const text = block.text.slice(0, start) + value + block.text.slice(end);
    if (text.length > 4000) { setToolbarError("Formatted text cannot exceed 4000 characters."); return false; }
    setToolbarError("");
    if (text === block.text) {
      field.current?.focus();
      field.current?.setSelectionRange(nextSelection.start, nextSelection.end);
      selection.current = nextSelection;
    } else {
      pendingSelection.current = nextSelection;
      onChange({ ...block, text });
    }
    return true;
  }
  function wrap(marker: string) {
    setLinkOpen(null);
    recordSelection();
    const { start, end } = selection.current;
    const selected = block.text.slice(start, end);
    const before = block.text.slice(0, start), after = block.text.slice(end);
    const precedingStars = before.match(/\*+$/)?.[0].length ?? 0;
    const followingStars = after.match(/^\*+/)?.[0].length ?? 0;
    const adjacent = before.endsWith(marker) && after.startsWith(marker)
      && (marker !== "*" || (precedingStars % 2 === 1 && followingStars % 2 === 1));
    if (adjacent) {
      replace(start - marker.length, end + marker.length, selected, { start: start - marker.length, end: end - marker.length });
      return;
    }
    if (selected.startsWith(marker) && selected.endsWith(marker) && selected.length >= marker.length * 2) {
      const value = selected.slice(marker.length, -marker.length);
      replace(start, end, value, { start, end: start + value.length });
      return;
    }
    replace(start, end, marker + selected + marker, { start: start + marker.length, end: end + marker.length });
  }
  function prefixLines(prefix: string, numbered = false) {
    setLinkOpen(null);
    recordSelection();
    const { start, end } = selection.current;
    const from = start === 0 ? 0 : block.text.lastIndexOf("\n", start - 1) + 1;
    const last = end > start && block.text[end - 1] === "\n" ? end - 1 : end;
    const following = block.text.indexOf("\n", last);
    const to = following < 0 ? block.text.length : following;
    const lines = block.text.slice(from, to).split("\n");
    const alreadyPrefixed = lines.every((line, index) => line.startsWith(numbered ? (index + 1) + ". " : prefix));
    const value = lines.map((line, index) => {
      const marker = numbered ? (index + 1) + ". " : prefix;
      const plain = line.replace(/^(?:#{2,4} |> |[-*+] |[0-9]{1,9}[.)] )/, "");
      return alreadyPrefixed ? plain : marker + plain;
    }).join("\n");
    const cursor = start === end ? from + value.length : from;
    replace(from, to, value, { start: cursor, end: from + value.length });
  }
  function openLink() {
    recordSelection();
    const { start, end } = selection.current;
    setLinkText(block.text.slice(start, end).replace(/\r?\n/g, " "));
    setLinkAddress("");
    setLinkKind("external");
    setPageId("");
    setNativeTarget(null);
    setLinkOpen({ start, end });
  }
  const href = linkKind === "page" ? formatWebsiteFormattedTextDestination({ type: "page", pageId })
    : linkKind === "native" ? nativeTarget && formatWebsiteFormattedTextDestination({ type: "native", target: nativeTarget })
      : normalizeWebsitePublicLink(linkAddress);
  const readyLink = Boolean(href && linkText.trim() && !/[\[\]\r\n]/.test(linkText));
  function insertLink() {
    if (!readyLink || !href || !linkOpen) return;
    const { start, end } = linkOpen;
    const markup = "[" + linkText.trim() + "](" + href.replaceAll("(", "%28").replaceAll(")", "%29") + ")";
    if (replace(start, end, markup, { start, end: start + markup.length })) setLinkOpen(null);
  }
  const toolbar = [
    ["Bold", () => wrap("**")], ["Italic", () => wrap("*")], ["Strikethrough", () => wrap("~~")],
    ["Heading 2", () => prefixLines("## ")], ["Heading 3", () => prefixLines("### ")], ["Heading 4", () => prefixLines("#### ")],
    ["Quotation", () => prefixLines("> ")], ["Bulleted list", () => prefixLines("- ")],
    ["Numbered list", () => prefixLines("", true)], ["Insert link", openLink],
  ] as const;
  return <div className="website-formatted-editor">
    <div className="website-formatted-toolbar" role="group" aria-label={t("Text formatting")}>
      {toolbar.map(([label, apply]) => <button key={label} type="button" onMouseDown={event => event.preventDefault()} onClick={apply}>{t(label)}</button>)}
    </div>
    {linkOpen && <div className="website-formatted-link">
      <label>{t("Link text")}<input value={linkText} maxLength={4000} onChange={event => setLinkText(event.target.value)} /></label>
      <label>{t("Link type")}<select value={linkKind} onChange={event => setLinkKind(event.target.value as LinkKind)}>
        <option value="external">{t("HTTPS link address")}</option>
        <option value="page">{t("Destination page")}</option>
        <option value="native">{t("Native website content")}</option>
      </select></label>
      {linkKind === "external" && <>
        <label>{t("HTTPS link address")}<input value={linkAddress} maxLength={2000} onChange={event => setLinkAddress(event.target.value)} /></label>
        {linkAddress && !href && <p role="status">{t("Enter a public HTTPS URL.")}</p>}
      </>}
      {linkKind === "page" && <div className="website-formatted-destination">
        <PageDestination departmentId={departmentId} pageId={pageId} select={setPageId} t={t} />
      </div>}
      {linkKind === "native" && <div className="website-formatted-destination">
        <NativeDestination departmentId={departmentId} target={nativeTarget} select={setNativeTarget} t={t} />
      </div>}
      <button type="button" disabled={!readyLink} onClick={insertLink}>{t("Apply link")}</button>
      <button type="button" onClick={() => { setLinkOpen(null); field.current?.focus(); }}>{t("Cancel")}</button>
    </div>}
    <label>{t("Formatted text")}
      <textarea ref={field} rows={7} maxLength={4000} value={block.text} onSelect={recordSelection}
        onChange={event => { recordSelection(); setLinkOpen(null); setToolbarError(""); onChange({ ...block, text: event.target.value }); }} />
    </label>
    <p className="website-formatted-help">{t("Select text and use the formatting buttons, or enter Markdown directly. The live preview shows the published formatting.")}</p>
    {toolbarError && <p role="status">{t(toolbarError)}</p>}
    {block.text.length > 0 && !normalizeWebsiteFormattedText(block.text) && <p role="status">{t("Complete or remove invalid formatted text before saving.")}</p>}
  </div>;
}
