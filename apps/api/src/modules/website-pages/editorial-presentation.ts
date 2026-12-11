import { normalizeWebsitePublicLink } from "./model.js";

type Language = "en" | "de" | "fr" | "it";
type Action = { label: string; href: string };
type Image = { src: string; alt: string; credit: string | null; focalX: number; focalY: number };

export type PublicWebsiteEditorialCard = { title: string; text: string; image: Image | null; action: Action | null };
export type PublicWebsiteEditorialBlock =
  | ({ type: "button"; style: "filled" | "outline" } & Action)
  | { type: "teaser"; label: string; cards: readonly PublicWebsiteEditorialCard[] }
  | { type: "slider"; label: string; autoplaySeconds: number | null; slides: readonly PublicWebsiteEditorialCard[] };

const copy = {
  en: { slider: "Featured content", carousel: "carousel", slide: "slide", previous: "Previous slide", next: "Next slide",
    pause: "Pause motion", resume: "Resume motion", position: "{current} of {total}" },
  de: { slider: "Ausgewählte Inhalte", carousel: "Karussell", slide: "Folie", previous: "Vorherige Folie", next: "Nächste Folie",
    pause: "Bewegung anhalten", resume: "Bewegung fortsetzen", position: "{current} von {total}" },
  fr: { slider: "Contenu à la une", carousel: "carrousel", slide: "diapositive", previous: "Diapositive précédente", next: "Diapositive suivante",
    pause: "Mettre en pause", resume: "Reprendre l’animation", position: "{current} sur {total}" },
  it: { slider: "Contenuti in evidenza", carousel: "carosello", slide: "diapositiva", previous: "Diapositiva precedente", next: "Diapositiva successiva",
    pause: "Metti in pausa", resume: "Riprendi l’animazione", position: "{current} di {total}" },
} as const;

export const websiteEditorialStyles = `
.website-editorial{grid-column:1/-1;min-width:0}
.website-editorial+.website-editorial{margin-top:1rem}
.portal .website-editorial+.website-editorial{margin-top:0}
.website-editorial h2{margin:0 0 .85rem;line-height:1.2}
.website-editorial .website-editorial-action{display:inline-flex;align-items:center;justify-content:center;min-height:2.75rem;padding:.48rem .95rem;
  border:1px solid var(--accent);border-radius:var(--card-radius);color:var(--accent);background:var(--canvas);
  font-weight:700;line-height:1.3;text-decoration:none;overflow-wrap:anywhere}
.website-editorial .website-editorial-action[data-style=filled]{background:var(--accent);color:var(--canvas)}
main[data-tone=accent] .website-editorial-action[data-style=filled]{outline:1px solid var(--canvas)}
.website-editorial .website-editorial-action:hover{text-decoration:underline}
.website-editorial :is(.website-editorial-action,button):focus-visible{outline:.16rem solid var(--accent);outline-offset:.2rem}
main[data-tone=accent] .website-editorial-actions .website-editorial-action:focus-visible,
main[data-tone=accent] .website-editorial-controls button:focus-visible{outline-color:var(--canvas)}
.website-editorial-teasers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(14rem,100%),1fr));gap:1rem;list-style:none;margin:0;padding:0}
.website-editorial-teasers>li{min-width:0}
.website-editorial-card{display:flex;flex-direction:column;min-width:0;height:100%;margin:0;background:var(--panel);color:var(--ink);
  border:1px solid var(--line);border-radius:var(--card-radius);overflow:hidden}
.website-editorial-photo{min-width:0}
.website-editorial-photo img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover}
.website-editorial-credit{display:block;padding:.35rem .75rem;color:var(--muted);border-top:1px solid var(--line);font-size:.85em;overflow-wrap:anywhere}
.website-editorial-card-copy{display:flex;flex:1;flex-direction:column;align-items:flex-start;min-width:0;gap:.65rem;padding:1rem}
.website-editorial-card-copy :is(h2,h3,p){margin:0;overflow-wrap:anywhere}
.website-editorial-card-copy p{white-space:pre-wrap}
.website-editorial-card-copy .website-editorial-action{margin-top:auto}
.website-editorial-stage{display:grid;gap:1rem}
.website-editorial-slide[hidden],.website-editorial-controls[hidden],.website-editorial-controls [hidden]{display:none}
.website-editorial-controls{display:flex;justify-content:flex-end;align-items:center;flex-wrap:wrap;gap:.35rem .65rem;margin:0 0 .65rem}
.website-editorial-controls button{display:grid;place-items:center;min-width:2.75rem;min-height:2.75rem;
  color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:var(--card-radius);cursor:pointer;font:inherit}
.website-editorial-controls [data-slide-position]{font-variant-numeric:tabular-nums}
.website-editorial-announcement{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden;white-space:nowrap}
@media(min-width:44rem){.website-editorial-slide.has-picture-and-copy{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .website-editorial-slide.has-picture-and-copy[hidden]{display:none}
  .website-editorial-slide.has-picture-and-copy .website-editorial-photo{display:flex;flex-direction:column}
  .website-editorial-slide.has-picture-and-copy .website-editorial-photo img{flex:1;min-height:12rem}
  .website-editorial-slide .website-editorial-card-copy{padding:clamp(1rem,3vw,2rem)}}
@media(max-width:32rem){.website-editorial-controls{justify-content:center}}
`;

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function localHref(value: string) {
  return /^\/(?!\/)/.test(value) && !/[\\\p{Cc}]/u.test(value);
}

function safeHref(value: string) {
  return localHref(value) ? value : normalizeWebsitePublicLink(value);
}

function hasContent(card: PublicWebsiteEditorialCard) {
  return Boolean(card.title || card.text || (card.image && localHref(card.image.src)) || (card.action?.label && safeHref(card.action.href)));
}

function positionLabel(language: Language, current: number, total: number) {
  return copy[language].position.replace("{current}", String(current)).replace("{total}", String(total));
}

export function websiteEditorialNeedsScript(block: PublicWebsiteEditorialBlock) {
  return block.type === "slider" && block.slides.filter(hasContent).length > 1;
}

function actionHtml(action: Action | null, style: "filled" | "outline") {
  if (!action?.label) return "";
  const href = safeHref(action.href);
  return href ? `<a class="website-editorial-action" data-style="${style}" href="${escapeHtml(href)}" rel="noopener noreferrer">${escapeHtml(action.label)}</a>` : "";
}

function percent(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 50;
}

function imageHtml(image: Image | null) {
  if (!image || !localHref(image.src)) return "";
  const credit = image.credit ? `<span class="website-editorial-credit">${escapeHtml(image.credit)}</span>` : "";
  return `<div class="website-editorial-photo"><img src="${escapeHtml(image.src)}" alt="${escapeHtml(image.alt)}"
    loading="lazy" decoding="async" style="object-position:${percent(image.focalX)}% ${percent(image.focalY)}%">${credit}</div>`;
}

function renderCard(card: PublicWebsiteEditorialCard, heading: "h2" | "h3", slide?: { position: string; description: string }) {
  const picture = imageHtml(card.image);
  const action = actionHtml(card.action, "outline");
  const hasCopy = Boolean(card.title || card.text || action);
  const title = card.title ? `<${heading}>${escapeHtml(card.title)}</${heading}>` : "";
  const text = card.text ? `<p>${escapeHtml(card.text)}</p>` : "";
  const content = hasCopy ? `<div class="website-editorial-card-copy">${title}${text}${action}</div>` : "";
  const className = "website-editorial-card" + (slide ? " website-editorial-slide" : "") + (slide && picture && hasCopy ? " has-picture-and-copy" : "");
  const semantics = slide ? ` data-header-slide role="group" aria-roledescription="${slide.description}" aria-label="${slide.position}"` : "";
  return `<article class="${className}"${semantics}>${picture}${content}</article>`;
}

function controls(language: Language, count: number, automatic: boolean) {
  const labels = copy[language];
  const motion = automatic ? `<button type="button" data-slide-motion aria-label="${labels.pause}" data-pause-label="${labels.pause}"
    data-resume-label="${labels.resume}"><span aria-hidden="true">Ⅱ</span></button>` : "";
  return `<div class="website-editorial-controls" data-slide-controls hidden>${motion}
    <button type="button" data-slide-prev aria-label="${labels.previous}"><span aria-hidden="true">‹</span></button>
    <span data-slide-position aria-hidden="true">${positionLabel(language, 1, count)}</span>
    <button type="button" data-slide-next aria-label="${labels.next}"><span aria-hidden="true">›</span></button>
  </div>`;
}

function renderSlider(language: Language, block: Extract<PublicWebsiteEditorialBlock, { type: "slider" }>) {
  const cards = block.slides.filter(hasContent);
  if (!cards.length) return "";
  const labels = copy[language];
  const multiple = cards.length > 1;
  const label = escapeHtml(block.label || labels.slider);
  const heading = block.label ? `<h2>${escapeHtml(block.label)}</h2>` : "";
  const seconds = block.autoplaySeconds;
  const interval = multiple && seconds !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  const carousel = multiple ? ` aria-roledescription="${labels.carousel}" data-page-header-slides${interval ? ` data-interval="${interval}"` : ""}` : "";
  const content = cards.map((card, index) => renderCard(card, block.label ? "h3" : "h2", multiple
    ? { position: positionLabel(language, index + 1, cards.length), description: labels.slide } : undefined)).join("");
  return `<section class="website-editorial website-editorial-slider" aria-label="${label}"${carousel}>${heading}
    ${multiple ? controls(language, cards.length, interval !== null) : ""}<div class="website-editorial-stage">${content}</div>
    ${multiple ? '<span class="website-editorial-announcement" data-slide-live role="status" aria-atomic="true"></span>' : ""}</section>`;
}

export function renderWebsiteEditorialBlock(language: Language, block: PublicWebsiteEditorialBlock) {
  if (block.type === "button") {
    const action = actionHtml(block, block.style);
    return action ? `<div class="website-editorial website-editorial-actions">${action}</div>` : "";
  }
  if (block.type === "slider") return renderSlider(language, block);
  const cards = block.cards.filter(hasContent);
  if (!cards.length) return "";
  const heading = block.label ? `<h2>${escapeHtml(block.label)}</h2>` : "";
  return `<section class="website-editorial"${block.label ? ` aria-label="${escapeHtml(block.label)}"` : ""}>${heading}
    <ul class="website-editorial-teasers" role="list">${cards.map(card => `<li>${renderCard(card, block.label ? "h3" : "h2")}</li>`).join("")}</ul></section>`;
}
