import { createHash } from "node:crypto";

type Language = "en" | "de" | "fr" | "it";
export type PublicWebsitePageHeaderImage = { src: string; focalX: number; focalY: number; credit?: string | null };
type SlideText = { alt: string; label: string; href: string | null };
export type PublicWebsitePageHeaderSlide = SlideText & (
  | { type: "image"; image: PublicWebsitePageHeaderImage; mobileImage: PublicWebsitePageHeaderImage | null }
  | { type: "video"; src: string; mobileSrc: string | null; poster: PublicWebsitePageHeaderImage | null; mobilePoster: PublicWebsitePageHeaderImage | null }
);
export type PublicWebsitePageHeader = {
  width: "full" | "content";
  height: "compact" | "standard" | "tall";
  autoplaySeconds: number | null;
  slides: readonly PublicWebsitePageHeaderSlide[];
};

const copy = {
  en: { label: "Page header", carousel: "carousel", slide: "slide", previous: "Previous slide", next: "Next slide", pause: "Pause motion", play: "Resume motion", position: "{current} of {total}" },
  de: { label: "Seitenkopf", carousel: "Karussell", slide: "Folie", previous: "Vorherige Folie", next: "Nächste Folie", pause: "Bewegung anhalten", play: "Bewegung fortsetzen", position: "{current} von {total}" },
  fr: { label: "En-tête de page", carousel: "carrousel", slide: "diapositive", previous: "Diapositive précédente", next: "Diapositive suivante", pause: "Mettre en pause", play: "Reprendre l’animation", position: "{current} sur {total}" },
  it: { label: "Intestazione della pagina", carousel: "carosello", slide: "diapositiva", previous: "Diapositiva precedente", next: "Diapositiva successiva", pause: "Metti in pausa", play: "Riprendi l’animazione", position: "{current} di {total}" },
} as const;

const mobileViewport = "(max-width: 600px)";

export const websitePageHeaderStyles = `
.page-header-slides{position:relative;isolation:isolate;background:var(--panel);color:var(--ink)}
.page-header-slides[data-width=content]{width:min(100% - 2rem,76rem);margin-inline:auto;border-radius:var(--card-radius);overflow:hidden}
.page-header-slides[data-height=compact]{--header-slide-height:clamp(11rem,28vw,20rem)}
.page-header-slides[data-height=standard]{--header-slide-height:clamp(14rem,40vw,31rem)}
.page-header-slides[data-height=tall]{--header-slide-height:clamp(17rem,54vw,46rem)}
.page-header-slide{position:relative;min-width:0;margin:0}
.page-header-slide[hidden],.page-header-slide-controls[hidden],.page-header-slide-controls [hidden]{display:none}
.page-header-visual{position:relative;height:var(--header-slide-height);background:var(--panel)}
.page-header-visual :is(picture,img,video){display:block;width:100%;height:100%}
.page-header-visual img,.page-header-visual video{object-fit:cover}
.page-header-visual img{object-position:var(--slide-focal-x,50%) var(--slide-focal-y,50%)}
.page-header-visual video{position:absolute;inset:0;visibility:hidden}
.page-header-visual video[data-visible]{visibility:visible}
.page-header-slide-caption{padding:.65rem 1rem;background:var(--panel);border-top:1px solid var(--line);overflow-wrap:anywhere}
.page-header-slide-caption a{font-weight:700}.page-header-slide-credit{display:block;font-size:.85em}.page-header-slide-credit.mobile{display:none}
.page-header-slide-controls{display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:.3rem .6rem;padding:.48rem .7rem;background:var(--panel);border-top:1px solid var(--line)}
.page-header-slide-controls button{display:grid;place-items:center;min-width:2.75rem;min-height:2.75rem;font:inherit;color:var(--ink);background:var(--canvas);border:1px solid var(--line);border-radius:var(--card-radius);cursor:pointer}
.page-header-slide-controls button:focus-visible,.page-header-slide-caption a:focus-visible{outline:.16rem solid var(--accent);outline-offset:.2rem}
.page-header-slide-controls [data-slide-position]{font-variant-numeric:tabular-nums}
.page-header-slide-visually-hidden{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden;white-space:nowrap}
@media${mobileViewport}{.page-header-visual img{object-position:var(--slide-mobile-focal-x,var(--slide-focal-x,50%)) var(--slide-mobile-focal-y,var(--slide-focal-y,50%))}.page-header-slide-credit.desktop{display:none}.page-header-slide-credit.mobile{display:block}}
@media(prefers-reduced-motion:reduce){.page-header-visual video[data-visible]{visibility:hidden}}
`;

export const websitePageHeaderScript = `document.querySelectorAll("[data-page-header-slides]").forEach(root => {
  const slides = Array.from(root.querySelectorAll("[data-header-slide]"));
  const controls = root.querySelector("[data-slide-controls]");
  if (!slides.length || !controls) return;
  const motion = controls.querySelector("[data-slide-motion]");
  const position = controls.querySelector("[data-slide-position]");
  const live = root.querySelector("[data-slide-live]");
  const small = matchMedia("${mobileViewport}");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const seconds = Number(root.dataset.interval);
  let current = 0;
  let rotationTimer;
  let paused = false;
  let pointerInside = false;
  let focusInside = false;
  let resumeOverride = false;

  function activeVideo() {
    return slides[current].querySelector("video");
  }

  function canAnimate() {
    return !paused && !reduced.matches && !document.hidden && !root.closest("[hidden], details:not([open])");
  }

  function release(video) {
    if (!video) return;
    video.pause();
    video.removeAttribute("data-visible");
    if (video.hasAttribute("src")) {
      video.removeAttribute("src");
      video.load();
    }
  }

  function syncVideo() {
    const video = activeVideo();
    if (!video) return;
    if (reduced.matches) {
      release(video);
      return;
    }
    if (!canAnimate()) {
      video.pause();
      return;
    }
    const source = small.matches && video.dataset.mobileSrc ? video.dataset.mobileSrc : video.dataset.src;
    if (!source) return;
    if (video.getAttribute("src") !== source) {
      video.removeAttribute("data-visible");
      video.src = source;
    }
    if (video.paused) video.play().catch(() => {});
  }

  function syncRotation() {
    clearTimeout(rotationTimer);
    if (slides.length > 1 && seconds > 0 && canAnimate() && (resumeOverride || (!pointerInside && !focusInside))) {
      rotationTimer = setTimeout(() => show(current + 1, false), seconds * 1000);
    }
  }

  function syncMotion() {
    if (motion) {
      motion.hidden = reduced.matches;
      motion.setAttribute("aria-label", paused ? motion.dataset.resumeLabel : motion.dataset.pauseLabel);
      motion.firstElementChild.textContent = paused ? "▶" : "Ⅱ";
    }
    controls.hidden = slides.length < 2 && (!motion || motion.hidden);
    syncVideo();
    syncRotation();
  }

  function show(index, manual) {
    const next = (index + slides.length) % slides.length;
    if (current !== next) {
      if (manual && slides[current].contains(document.activeElement)) {
        controls.querySelector(index < current ? "[data-slide-prev]" : "[data-slide-next]")?.focus();
      }
      release(activeVideo());
    }
    current = next;
    slides.forEach((slide, slideIndex) => { slide.hidden = slideIndex !== current; });
    if (position) position.textContent = slides[current].getAttribute("aria-label");
    if (manual) {
      const caption = slides[current].querySelector("figcaption")?.textContent.trim();
      live.textContent = slides[current].getAttribute("aria-label") + (caption ? ". " + caption : "");
    }
    syncMotion();
  }

  slides.forEach(slide => {
    const video = slide.querySelector("video");
    if (!video) return;
    video.muted = true;
    video.addEventListener("playing", () => {
      if (video === activeVideo() && canAnimate()) video.setAttribute("data-visible", "");
      else video.pause();
    });
    video.addEventListener("error", () => video.removeAttribute("data-visible"));
  });

  controls.querySelector("[data-slide-prev]")?.addEventListener("click", () => show(current - 1, true));
  controls.querySelector("[data-slide-next]")?.addEventListener("click", () => show(current + 1, true));
  motion?.addEventListener("click", () => {
    paused = !paused;
    resumeOverride = !paused;
    syncMotion();
  });
  root.addEventListener("keydown", event => {
    if (slides.length < 2 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key === "ArrowLeft") show(current - 1, true);
    else if (event.key === "ArrowRight") show(current + 1, true);
    else return;
    event.preventDefault();
  });
  root.addEventListener("focusin", () => {
    if (!focusInside) resumeOverride = false;
    focusInside = true;
    syncRotation();
  });
  root.addEventListener("focusout", event => {
    if (event.relatedTarget && root.contains(event.relatedTarget)) return;
    focusInside = false;
    syncRotation();
  });
  root.addEventListener("pointerenter", event => {
    if (event.pointerType !== "mouse") return;
    pointerInside = true;
    resumeOverride = false;
    syncRotation();
  });
  root.addEventListener("pointerleave", event => {
    if (event.pointerType !== "mouse") return;
    pointerInside = false;
    syncRotation();
  });
  small.addEventListener("change", () => {
    release(activeVideo());
    syncVideo();
  });
  reduced.addEventListener("change", syncMotion);
  document.addEventListener("visibilitychange", syncMotion);
  const containerVisibility = new MutationObserver(syncMotion);
  for (let parent = root.parentElement; parent; parent = parent.parentElement) {
    if (parent.matches("details, [data-website-tab-panel]")) {
      containerVisibility.observe(parent, { attributes: true, attributeFilter: ["hidden", "open"] });
    }
  }
  show(0, false);
});`;

export const websitePageHeaderScriptHash = "'sha256-" + createHash("sha256").update(websitePageHeaderScript, "utf8").digest("base64") + "'";

export function websitePageHeaderNeedsScript(header: PublicWebsitePageHeader) {
  return header.slides.length > 1 || header.slides.some(slide => slide.type === "video");
}

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function safeHref(href: string | null) {
  return href && !/[\\\p{Cc}]/u.test(href) && (/^\/(?!\/)/.test(href) || href.startsWith("https://")) ? escapeHtml(href) : null;
}

function focal(value: number) {
  return Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 50;
}

function picture(desktop: PublicWebsitePageHeaderImage | null, mobile: PublicWebsitePageHeaderImage | null, alt: string, index: number) {
  const first = desktop ?? mobile;
  if (!first) return "";
  return `<picture>${desktop && mobile ? '<source media="' + mobileViewport + '" srcset="' + escapeHtml(mobile.src) + '">' : ""}
    <img src="${escapeHtml(first.src)}" alt="${escapeHtml(alt)}" ${index === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"
      style="--slide-focal-x:${focal(first.focalX)}%;--slide-focal-y:${focal(first.focalY)}%${mobile ? `;--slide-mobile-focal-x:${focal(mobile.focalX)}%;--slide-mobile-focal-y:${focal(mobile.focalY)}%` : ""}"></picture>`;
}

function slideMarkup(slide: PublicWebsitePageHeaderSlide, index: number) {
  if (slide.type === "image") return picture(slide.image, slide.mobileImage, slide.alt, index);
  const fallback = picture(slide.poster, slide.mobilePoster, slide.alt, index);
  const description = !fallback && slide.alt ? `<span class="page-header-slide-visually-hidden" role="img" aria-label="${escapeHtml(slide.alt)}"></span>` : "";
  const mobile = slide.mobileSrc ? ` data-mobile-src="${escapeHtml(slide.mobileSrc)}"` : "";
  return `${fallback}${description}<video muted loop playsinline preload="none" aria-hidden="true" data-src="${escapeHtml(slide.src)}"${mobile}></video>`;
}

function slideCredit(slide: PublicWebsitePageHeaderSlide) {
  const desktop = slide.type === "image" ? slide.image : slide.poster;
  const mobile = slide.type === "image" ? slide.mobileImage : slide.mobilePoster;
  const credit = desktop?.credit ?? "";
  const mobileCredit = mobile ? mobile.credit ?? "" : credit;
  const span = (text: string, viewport: string) => text
    ? `<small class="page-header-slide-credit${viewport}">${escapeHtml(text)}</small>` : "";
  return credit === mobileCredit || !desktop ? span(credit || mobileCredit, "")
    : span(credit, " desktop") + span(mobileCredit, " mobile");
}

export function renderWebsitePageHeader(language: Language, header: PublicWebsitePageHeader) {
  if (!header.slides.length) return "";
  const labels = copy[language];
  const multiple = header.slides.length > 1;
  const seconds = header.autoplaySeconds;
  const interval = multiple && seconds !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  const showMotion = interval !== null || header.slides.some(slide => slide.type === "video");
  const position = (index: number) => labels.position.replace("{current}", String(index + 1)).replace("{total}", String(header.slides.length));
  const slides = header.slides.map((slide, index) => {
    const href = safeHref(slide.href);
    const label = escapeHtml(slide.label);
    const caption = (href && label ? `<a href="${href}" rel="noopener noreferrer">${label}</a>` : label) + slideCredit(slide);
    const role = multiple ? ` role="group" aria-roledescription="${labels.slide}" aria-label="${position(index)}"` : "";
    return `<figure class="page-header-slide" data-header-slide${role}>
      <div class="page-header-visual">${slideMarkup(slide, index)}</div>
      ${caption ? `<figcaption class="page-header-slide-caption">${caption}</figcaption>` : ""}</figure>`;
  }).join("");
  const arrows = multiple ? `<button type="button" data-slide-prev aria-label="${labels.previous}"><span aria-hidden="true">‹</span></button>
    <span data-slide-position aria-hidden="true">${position(0)}</span>
    <button type="button" data-slide-next aria-label="${labels.next}"><span aria-hidden="true">›</span></button>` : "";
  const motion = showMotion ? `<button type="button" data-slide-motion aria-label="${labels.pause}"
    data-pause-label="${labels.pause}" data-resume-label="${labels.play}"><span aria-hidden="true">Ⅱ</span></button>` : "";
  const controls = websitePageHeaderNeedsScript(header) ? `<div class="page-header-slide-controls" data-slide-controls hidden>${motion}${arrows}</div>
    <span class="page-header-slide-visually-hidden" data-slide-live role="status" aria-atomic="true"></span>` : "";
  const role = multiple ? ` aria-roledescription="${labels.carousel}"` : "";
  return `<section class="page-header-slides" aria-label="${labels.label}"${role} data-page-header-slides
    data-width="${header.width}" data-height="${header.height}"${interval ? ` data-interval="${interval}"` : ""}>${slides}${controls}</section>`;
}
