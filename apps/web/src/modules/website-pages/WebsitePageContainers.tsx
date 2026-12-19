import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { type WebsiteVisibility } from "@smart-church/contracts";
import { WebsiteVisibilityFields, websiteVisibilityReady } from "./WebsiteVisibilityFields";
import "./website-page-containers.css";

export interface WebsitePageDisclosureBlock<T> {
  type: "disclosure"; label: string; open: boolean; blocks: T[];
}

export interface WebsitePageSectionBlock<T> {
  type: "section"; label: string; tone: "canvas" | "panel" | "accent"; blocks: T[];
}

export interface WebsitePageTabsBlock<T> {
  type: "tabs"; label: string; tabs: Array<{ label: string; blocks: T[]; visibility?: WebsiteVisibility }>;
}

export type WebsitePageContainerBlock<T> = WebsitePageDisclosureBlock<T> | WebsitePageSectionBlock<T> | WebsitePageTabsBlock<T>;
export type WebsitePageContainerPath = readonly (string | number)[];

type Translate = (message: string) => string;
type PathProps = { path?: WebsitePageContainerPath; depth?: number };
type RenderFields<T> = (blocks: T[], onChange: (blocks: T[]) => void, path: WebsitePageContainerPath, childContainerDepth: number) => ReactNode;
type RenderPreview<T> = (blocks: T[], path: WebsitePageContainerPath, childContainerDepth: number) => ReactNode;
type BaseProps<T> = PathProps & { block: WebsitePageContainerBlock<T>; t: Translate };
type FieldsProps<T> = BaseProps<T> & {
  onChange: (block: WebsitePageContainerBlock<T>) => void;
  renderBlocks: RenderFields<T>;
};
type PreviewProps<T> = BaseProps<T> & { renderBlocks: RenderPreview<T> };

export const maxWebsiteContainerDepth = 4;
export const maxWebsiteContainerTabs = 8;

export const emptyWebsiteDisclosureBlock: WebsitePageDisclosureBlock<never> = { type: "disclosure", label: "", open: false, blocks: [] };
export const emptyWebsiteSectionBlock: WebsitePageSectionBlock<never> = { type: "section", label: "", tone: "panel", blocks: [] };
export const emptyWebsiteTabsBlock: WebsitePageTabsBlock<never> = { type: "tabs", label: "", tabs: [{ label: "", blocks: [] }] };

const tones = {
  canvas: "Page background", panel: "Card background", accent: "Accent colour",
} as const;

export function websitePageContainerFieldsReady<T>(block: WebsitePageContainerBlock<T>) {
  if (block.type === "disclosure") return Boolean(block.label.trim());
  if (block.type === "tabs") return block.tabs.length > 0 && block.tabs.length <= maxWebsiteContainerTabs
    && block.tabs.every(tab => Boolean(tab.label.trim()) && websiteVisibilityReady(tab.visibility));
  return true;
}

function tabName(label: string, index: number, t: Translate) {
  return label.trim() || t("Tab") + " " + (index + 1);
}

function TabsFields<T>({ block, onChange, renderBlocks, t, depth = 1, path = [] }: FieldsProps<T> & {
  block: WebsitePageTabsBlock<T>;
}) {
  const [active, setActive] = useState(0);
  const editorId = useId();
  const selected = Math.min(active, block.tabs.length - 1);
  const tab = block.tabs[selected];

  function update(tabs: WebsitePageTabsBlock<T>["tabs"]) { onChange({ ...block, tabs }); }
  function replace(index: number, replacement: WebsitePageTabsBlock<T>["tabs"][number]) {
    update(block.tabs.map((entry, position) => index === position ? replacement : entry));
  }

  function add() {
    if (block.tabs.length >= maxWebsiteContainerTabs) return;
    setActive(block.tabs.length);
    update([...block.tabs, { label: "", blocks: [] }]);
  }

  function move(index: number, direction: -1 | 1) {
    const next = index + direction;
    const tabs = [...block.tabs];
    if (!tabs[index] || !tabs[next]) return;
    [tabs[index], tabs[next]] = [tabs[next], tabs[index]];
    setActive(selected === index ? next : selected === next ? index : selected);
    update(tabs);
  }

  function remove(index: number) {
    if (block.tabs.length <= 1) return;
    setActive(index < selected ? selected - 1 : Math.min(selected, block.tabs.length - 2));
    update(block.tabs.filter((_, position) => position !== index));
  }

  return <>
    <label>{t("Section heading")}
      <input maxLength={120} value={block.label} onChange={event => onChange({ ...block, label: event.target.value })} />
    </label>
    <ol className="website-container-tab-order" aria-label={t("Tab order")}>
      {block.tabs.map((entry, index) => <li key={index}>
        <button type="button" aria-pressed={index === selected} aria-controls={editorId} onClick={() => setActive(index)}>
          <span data-no-translate>{tabName(entry.label, index, t)}</span>
        </button>
        <div className="website-page-actions">
          <button type="button" disabled={index === 0} onClick={() => move(index, -1)}
            aria-label={t("Move tab left") + " " + (index + 1)}>{t("Move tab left")}</button>
          <button type="button" disabled={index + 1 === block.tabs.length} onClick={() => move(index, 1)}
            aria-label={t("Move tab right") + " " + (index + 1)}>{t("Move tab right")}</button>
          <button type="button" disabled={block.tabs.length <= 1} onClick={() => remove(index)}
            aria-label={t("Remove tab") + " " + (index + 1)}>{t("Remove tab")}</button>
        </div>
      </li>)}
    </ol>
    <button type="button" disabled={block.tabs.length >= maxWebsiteContainerTabs} onClick={add}>{t("Add tab")}</button>
    {!websitePageContainerFieldsReady(block) && <p role="status">{t("Enter a label for every tab before saving.")}</p>}
    {tab && <section id={editorId} className="website-container-tab-editor" aria-label={t("Edit tab") + " " + (selected + 1)}>
      <label>{t("Tab label")}
        <input maxLength={120} required value={tab.label} onChange={event => replace(selected, { ...tab, label: event.target.value })} />
      </label>
      <WebsiteVisibilityFields value={tab.visibility} t={t} onChange={visibility => replace(selected, { ...tab, visibility })} />
      <div className="website-container-nested-fields" key={selected}>
        {renderBlocks(tab.blocks, blocks => replace(selected, { ...tab, blocks }), [...path, "tabs", selected, "blocks"], depth + 1)}
      </div>
    </section>}
  </>;
}

export function WebsitePageContainerFields<T>({ block, onChange, renderBlocks, t, depth = 1, path = [] }: FieldsProps<T>) {
  return <div className="website-container-fields">
    {block.type === "tabs"
      ? <TabsFields block={block} t={t} onChange={onChange} renderBlocks={renderBlocks} depth={depth} path={path} />
      : <>
        <label>{t(block.type === "disclosure" ? "Expandable section label" : "Section heading")}
          <input maxLength={120} required={block.type === "disclosure"} value={block.label}
            onChange={event => onChange({ ...block, label: event.target.value })} />
        </label>
        {block.type === "disclosure"
          ? <label className="website-container-toggle">
            <input type="checkbox" checked={block.open} onChange={event => onChange({ ...block, open: event.target.checked })} />
            {t("Open section by default")}
          </label>
          : <label>{t("Section colour")}
            <select value={block.tone} onChange={event => {
              const tone = event.target.value;
              if (tone === "canvas" || tone === "panel" || tone === "accent") onChange({ ...block, tone });
            }}>
              {Object.entries(tones).map(([tone, title]) => <option key={tone} value={tone}>{t(title)}</option>)}
            </select>
          </label>}
        <div className="website-container-nested-fields">
          {renderBlocks(block.blocks, blocks => onChange({ ...block, blocks }), [...path, "blocks"], depth + 1)}
        </div>
      </>}
  </div>;
}

function DisclosurePreview({ label, initiallyOpen, t, content }: {
  label: string; initiallyOpen: boolean; t: Translate; content: () => ReactNode;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return <details className="block website-container-disclosure-preview" open={open}
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label ? <span data-no-translate>{label}</span> : t("Expandable section")}</summary>
    {open && <div className="website-container-preview-content">{content()}</div>}
  </details>;
}

function TabsPreview<T>({ block, renderBlocks, t, depth = 1, path = [] }: PreviewProps<T> & { block: WebsitePageTabsBlock<T> }) {
  const [active, setActive] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId();
  const selected = Math.min(active, block.tabs.length - 1);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = block.tabs.length;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    let next: number;
    switch (event.key) {
      case "ArrowLeft": next = (index + (rtl ? 1 : count - 1)) % count; break;
      case "ArrowRight": next = (index + (rtl ? count - 1 : 1)) % count; break;
      case "Home": next = 0; break;
      case "End": next = count - 1; break;
      default: return;
    }
    event.preventDefault();
    setActive(next);
    tabs.current[next]?.focus();
  }

  return <section className="block website-container-tabs-preview">
    {block.label && <h3 data-no-translate>{block.label}</h3>}
    <div className="website-container-tab-list" role="tablist" aria-label={block.label || t("Tabbed content")}>
      {block.tabs.map((tab, index) => <button type="button" key={index} role="tab"
        id={id + "-label-" + index} aria-controls={id + "-panel-" + index}
        aria-selected={index === selected} tabIndex={index === selected ? 0 : -1}
        ref={node => { tabs.current[index] = node; }}
        onKeyDown={event => navigate(event, index)} onClick={() => setActive(index)}>
        <span data-no-translate>{tabName(tab.label, index, t)}</span>
      </button>)}
    </div>
    {block.tabs.map((tab, index) => <div className="website-container-preview-content" key={index} role="tabpanel"
      id={id + "-panel-" + index} aria-labelledby={id + "-label-" + index}
      tabIndex={index === selected ? 0 : -1} hidden={index !== selected}>
      {index === selected && renderBlocks(tab.blocks, [...path, "tabs", index, "blocks"], depth + 1)}
    </div>)}
  </section>;
}

export function WebsitePageContainerPreview<T>({ block, renderBlocks, t, depth = 1, path = [] }: PreviewProps<T>) {
  if (block.type === "tabs") return <TabsPreview block={block} t={t} renderBlocks={renderBlocks} depth={depth} path={path} />;
  if (block.type === "disclosure") return <DisclosurePreview key={String(block.open)} label={block.label} initiallyOpen={block.open} t={t}
    content={() => renderBlocks(block.blocks, [...path, "blocks"], depth + 1)} />;
  return <section className="block website-container-section-preview" data-tone={block.tone}>
    {block.label && <h3 data-no-translate>{block.label}</h3>}
    <div className="website-container-preview-content">
      {renderBlocks(block.blocks, [...path, "blocks"], depth + 1)}
    </div>
  </section>;
}
