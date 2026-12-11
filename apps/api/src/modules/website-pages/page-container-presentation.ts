import { createHash } from "node:crypto";
import type { WebsitePageContainer } from "./page-containers.js";

type Language = "en" | "de" | "fr" | "it";
type ChildRenderer<Block> = (block: Block, path: readonly number[]) => string;

const tabLabels = { en: "Page content tabs", de: "Inhaltsregister", fr: "Onglets du contenu", it: "Schede del contenuto" } as const;

export const websitePageContainerStyles = `
.website-content-container{grid-column:1/-1;min-width:0;overflow-wrap:anywhere}
.content.standard>.website-content-container{margin:.9rem 0}
.website-content-container :is(h2,h3,h4,h5,h6){margin-top:0}
.website-container-body{display:grid;min-width:0;gap:.85rem}
.website-container-body>:is(p,details){margin-block:0}
.website-content-disclosure,.website-content-section{padding:clamp(.85rem,2.65vw,1.6rem);
  border:1px solid var(--line);border-radius:var(--card-radius)}
.website-content-disclosure>summary{cursor:pointer;font-weight:700}
.website-content-disclosure[open]>.website-container-body{margin-top:.8rem}
.website-content-disclosure>summary:focus-visible,.website-container-tab:focus-visible,.website-container-tab-panel:focus-visible{
  outline:.16rem solid var(--website-container-link,var(--accent));outline-offset:.18rem}
main[data-tone=accent] :is(.website-content-disclosure>summary,.website-container-tab,.website-container-tab-panel):focus-visible{
  outline-color:var(--website-container-link,var(--canvas))}
.website-content-section{
  --website-container-ink:var(--ink);
  --website-container-link:var(--accent);
  background:var(--canvas);
  color:var(--website-container-ink)}
.website-content-section[data-tone=panel]{background:var(--panel)}
.website-content-section[data-tone=accent]{--website-container-ink:var(--canvas);--website-container-link:var(--canvas);background:var(--accent)}
.website-content-section[data-tone] a:not(.website-editorial-action){color:var(--website-container-link)}
.website-content-section[data-tone] a:focus-visible{
  outline-color:var(--website-container-link)}
.website-content-section .website-editorial .website-editorial-action:focus-visible{
  outline-color:var(--website-container-link)}
.website-content-section :where(.source-items article,.website-editorial-card){
  --website-container-ink:var(--ink);--website-container-link:var(--accent);color:var(--website-container-ink)}
.portal .website-content-section .website-container-body>.block{
  --website-container-ink:var(--ink);--website-container-link:var(--accent);color:var(--website-container-ink)}
.website-container-tab-list{display:flex;flex-wrap:wrap;min-width:0;gap:.26rem;margin:0 0 .85rem;padding:.15rem .15rem .32rem;
  border-bottom:1px solid var(--line)}
.website-container-tab{min-height:2.75rem;padding:.38rem .72rem;border:1px solid transparent;border-bottom-width:.17rem;
  border-radius:var(--card-radius);background:var(--panel);color:var(--ink);font:inherit;overflow-wrap:anywhere;cursor:pointer}
.website-container-tab[aria-selected=true]{font-weight:700;border-bottom-color:var(--accent)}
.website-container-tab-panels{display:grid;gap:1rem}
.website-container-tab-panel{min-width:0}
.website-container-tab-list[hidden],.website-container-tab-panel[hidden],
.website-content-tabs[data-tabs-enhanced]>.website-container-tab-panels>.website-container-tab-panel>.website-container-tab-heading{display:none}
@media(forced-colors:active){.website-container-tab[aria-selected=true]{border-bottom-color:Highlight}}
`;

export const websitePageTabsScript = `document.querySelectorAll("[data-website-tabs]").forEach(root => {
  const list = root.querySelector(":scope > [data-website-tab-list]");
  const tabs = Array.from(list?.querySelectorAll(":scope > [data-website-tab]") ?? []);
  const panels = Array.from(root.querySelectorAll(":scope > .website-container-tab-panels > [data-website-tab-panel]"));
  if (tabs.length < 2 || tabs.length !== panels.length
    || tabs.some((tab, index) => tab.getAttribute("aria-controls") !== panels[index].id)) return;
  let selected = 0;

  function setRovingFocus(index) {
    tabs.forEach((tab, offset) => { tab.tabIndex = offset === index ? 0 : -1; });
  }

  function select(index) {
    if (index !== selected && panels[selected].contains(document.activeElement)) tabs[index].focus();
    selected = index;
    tabs.forEach((tab, offset) => {
      const current = index === offset;
      tab.setAttribute("aria-selected", String(current));
      panels[offset].hidden = !current;
    });
    setRovingFocus(index);
  }

  tabs.forEach((tab, index) => {
    panels[index].setAttribute("role", "tabpanel");
    panels[index].setAttribute("aria-labelledby", tab.id);
    panels[index].removeAttribute("aria-label");
    panels[index].tabIndex = 0;
    tab.addEventListener("click", () => select(index));
  });
  list.addEventListener("keydown", event => {
    const focused = tabs.indexOf(event.target);
    if (focused < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    let index;
    switch (event.key) {
      case "ArrowLeft": index = (focused + tabs.length - 1) % tabs.length; break;
      case "ArrowRight": index = (focused + 1) % tabs.length; break;
      case "Home": index = 0; break;
      case "End": index = tabs.length - 1; break;
      case "Enter":
      case " ":
        event.preventDefault();
        select(focused);
        return;
      default: return;
    }
    event.preventDefault();
    setRovingFocus(index);
    tabs[index].focus();
  });
  list.addEventListener("focusout", event => {
    if (!(event.relatedTarget instanceof Node) || !list.contains(event.relatedTarget)) setRovingFocus(selected);
  });
  select(0);
  root.setAttribute("data-tabs-enhanced", "");
  list.hidden = false;
});`;

export const websitePageTabsScriptHash = "'sha256-" + createHash("sha256").update(websitePageTabsScript, "utf8").digest("base64") + "'";

/** Apply this predicate to each container in the projected tree to decide if the page needs the tabs script. */
export function websitePageContainerNeedsScript<Block>(container: WebsitePageContainer<Block>) {
  return container.type === "tabs" && container.tabs.filter(panel => panel.blocks.length).length > 1;
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function renderHeading(label: string, depth: number, className = "") {
  if (!label) return "";
  const level = Math.min(6, Math.max(2, depth + 1));
  return `<h${level}${className ? ` class="${className}"` : ""}>${escapeHtml(label)}</h${level}>`;
}

function renderChildren<Block>(blocks: readonly Block[], path: readonly number[], renderChild: ChildRenderer<Block>) {
  return blocks.map((block, index) => renderChild(block, [...path, index])).join("");
}

function renderTabs<Block>(
  language: Language, container: Extract<WebsitePageContainer<Block>, { type: "tabs" }>,
  path: readonly number[], renderChild: ChildRenderer<Block>,
) {
  const base = "website-content-tabs-" + path.join("-");
  const panels = container.tabs.flatMap((panel, index) => {
    const content = renderChildren(panel.blocks, [...path, index], renderChild);
    return content ? [{ label: panel.label, content, id: base + "-panel-" + index, tabId: base + "-tab-" + index }] : [];
  });
  if (!panels.length) return "";
  const label = escapeHtml(container.label || tabLabels[language]);
  const controls = panels.length > 1 ? `<div class="website-container-tab-list" data-website-tab-list role="tablist" aria-label="${label}" hidden>
    ${panels.map(({ label: title, id, tabId }) => `<button type="button" class="website-container-tab" id="${tabId}" data-website-tab
      role="tab" aria-controls="${id}">${escapeHtml(title)}</button>`).join("")}</div>` : "";
  const content = panels.map(({ label: title, content: children, id }) => `<section class="website-container-tab-panel"
    id="${id}" data-website-tab-panel aria-label="${escapeHtml(title)}">${renderHeading(title, path.length + 1, "website-container-tab-heading")}
    <div class="website-container-body">${children}</div></section>`).join("");
  return `<section class="website-content-container website-content-tabs" aria-label="${label}"${controls ? " data-website-tabs" : ""}>
    ${renderHeading(container.label, path.length)}${controls}<div class="website-container-tab-panels">${content}</div></section>`;
}

export function renderWebsitePageContainer<Block>(
  language: Language, container: WebsitePageContainer<Block>, path: readonly number[], renderChild: ChildRenderer<Block>,
): string {
  if (container.type === "tabs") return renderTabs(language, container, path, renderChild);
  const children = renderChildren(container.blocks, path, renderChild);
  if (!children) return "";
  const body = `<div class="website-container-body">${children}</div>`;
  if (container.type === "disclosure") {
    return `<details class="website-content-container website-content-disclosure"${container.open ? " open" : ""}>
      <summary>${escapeHtml(container.label)}</summary>${body}</details>`;
  }
  const label = container.label ? ` aria-label="${escapeHtml(container.label)}"` : "";
  return `<section class="website-content-container website-content-section" data-tone="${container.tone}"${label}>
    ${renderHeading(container.label, path.length)}${body}</section>`;
}
