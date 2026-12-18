import { createHash } from "node:crypto";

export type MediaDirectiveSource = { origin: string; transport: "iframe" | "file" };

export const websiteMediaConsentScript = `document.addEventListener("click", event => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest("button[data-media-toggle]");
  const block = button?.closest("[data-website-media]");
  const player = block?.querySelector("[data-media-player]");
  if (!button || !block || !player) return;

  if (button.getAttribute("aria-expanded") === "true") {
    const previous = player.firstElementChild;
    if (previous instanceof HTMLMediaElement) {
      previous.pause();
      previous.removeAttribute("src");
      previous.load();
    }
    player.replaceChildren();
    player.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.textContent = button.dataset.loadLabel;
    return;
  }

  const { mediaKind, mediaUrl, mediaTitle } = block.dataset;
  if (!mediaUrl || !mediaUrl.startsWith("https://")) return;
  if (mediaKind === "iframe") {
    const frame = document.createElement("iframe");
    frame.title = mediaTitle;
    frame.referrerPolicy = block.dataset.mediaProvider === "youtube" ? "strict-origin-when-cross-origin" : "no-referrer";
    frame.sandbox.add("allow-scripts", "allow-same-origin", "allow-presentation");
    if (["newsletter", "donation", "service"].includes(block.dataset.mediaCategory)) frame.sandbox.add("allow-forms");
    if (block.dataset.mediaCategory === "donation") frame.sandbox.add("allow-popups", "allow-popups-to-escape-sandbox");
    frame.allow = block.dataset.mediaCategory === "donation" ? "payment; fullscreen" : "fullscreen; encrypted-media; picture-in-picture";
    frame.src = mediaUrl;
    player.replaceChildren(frame);
  } else if (mediaKind === "audio" || mediaKind === "video") {
    const media = document.createElement(mediaKind);
    media.controls = true;
    media.preload = "none";
    if (mediaTitle) media.setAttribute("aria-label", mediaTitle);
    if (media instanceof HTMLVideoElement) media.playsInline = true;
    media.src = mediaUrl;
    player.replaceChildren(media);
  } else {
    return;
  }
  player.hidden = false;
  button.setAttribute("aria-expanded", "true");
  button.textContent = button.dataset.hideLabel;
});`;

const consentHash = createHash("sha256").update(websiteMediaConsentScript, "utf8").digest("base64");

export function websiteMediaPolicy(sources: readonly MediaDirectiveSource[], ownMedia = false, inlineScriptHashes: readonly string[] = []) {
  const frames = new Set<string>();
  const files = new Set<string>();
  for (const { origin, transport } of sources) {
    try {
      const url = new URL(origin);
      if (url.protocol !== "https:" || url.origin !== origin) continue;
      (transport === "iframe" ? frames : files).add(origin);
    } catch {
      continue;
    }
  }
  const needsConsent = frames.size > 0 || files.size > 0;
  if (ownMedia) files.add("'self'");
  const scripts = [...(needsConsent ? [`'sha256-${consentHash}'`] : []), ...inlineScriptHashes];
  return [
    ...(scripts.length ? ["script-src " + scripts.join(" ")] : []),
    ...(frames.size ? ["frame-src " + [...frames].sort().join(" ")] : []),
    ...(files.size ? ["media-src " + [...files].sort().join(" ")] : []),
  ].join("; ");
}
