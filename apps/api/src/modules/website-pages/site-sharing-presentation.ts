import { createHash } from "node:crypto";
import type { WebsiteShareChannel } from "@smart-church/contracts";

type Language = "en" | "de" | "fr" | "it";
const copy = {
  en: { heading: "Share this content", copy: "Copy link", device: "Share via device", email: "Email", link: "Shareable link", copied: "Link copied.", manual: "Select and copy the link.", unavailable: "Sharing is unavailable. Select and copy the link." },
  de: { heading: "Inhalt teilen", copy: "Link kopieren", device: "Über Gerät teilen", email: "E-Mail", link: "Link zum Teilen", copied: "Link kopiert.", manual: "Markieren und kopieren Sie den Link.", unavailable: "Teilen ist nicht verfügbar. Markieren und kopieren Sie den Link." },
  fr: { heading: "Partager ce contenu", copy: "Copier le lien", device: "Partager via l’appareil", email: "E-mail", link: "Lien à partager", copied: "Lien copié.", manual: "Sélectionnez et copiez le lien.", unavailable: "Le partage est indisponible. Sélectionnez et copiez le lien." },
  it: { heading: "Condividi questo contenuto", copy: "Copia link", device: "Condividi tramite dispositivo", email: "E-mail", link: "Link da condividere", copied: "Link copiato.", manual: "Seleziona e copia il link.", unavailable: "Condivisione non disponibile. Seleziona e copia il link." },
};

const providers = {
  email: { href: "mailto:?subject={title}&body={url}" },
  whatsapp: { label: "WhatsApp", href: "https://wa.me/?text={title}%20{url}" },
  facebook: { label: "Facebook", href: "https://www.facebook.com/sharer/sharer.php?u={url}" },
  telegram: { label: "Telegram", href: "https://t.me/share/url?url={url}&text={title}" },
  linkedin: { label: "LinkedIn", href: "https://www.linkedin.com/sharing/share-offsite/?url={url}" },
  x: { label: "X", href: "https://twitter.com/intent/tweet?url={url}&text={title}" },
} as const;

function escapeHtml(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function shareUrl(template: string, title: string, url: string) {
  return template.replaceAll("{title}", encodeURIComponent(title)).replaceAll("{url}", encodeURIComponent(url));
}

export function renderWebsiteSharing(language: Language, channels: readonly WebsiteShareChannel[], title: string, canonicalHref: string, origin: string | null) {
  if (!channels.length) return "";
  const words = copy[language];
  const shareTitle = title.replace(/[\p{Cc}\p{Cs}]/gu, " ");
  const absoluteUrl = origin ? origin + canonicalHref : "";
  const controls = channels.map(channel => {
    if (channel === "copy-link") return '<button type="button" data-share-copy hidden>' + escapeHtml(words.copy) + '</button>';
    if (channel === "device") return '<button type="button" data-share-device hidden>' + escapeHtml(words.device) + '</button>';
    const provider = providers[channel];
    const label = channel === "email" ? words.email : providers[channel].label;
    const href = absoluteUrl ? ' href="' + escapeHtml(shareUrl(provider.href, shareTitle, absoluteUrl)) + '"' : " hidden";
    return '<a data-share-template="' + escapeHtml(provider.href) + '"' + href
      + (channel === "email" ? "" : ' target="_blank" rel="noopener noreferrer"') + '>' + escapeHtml(label) + '</a>';
  }).join("");
  const visibleWithoutScript = absoluteUrl && channels.some(channel => channel !== "copy-link" && channel !== "device");
  return '<section class="website-content-sharing" data-website-sharing data-share-path="' + escapeHtml(canonicalHref)
    + '" data-share-url="' + escapeHtml(absoluteUrl) + '" data-share-title="' + escapeHtml(shareTitle)
    + '" data-share-copied="' + escapeHtml(words.copied) + '" data-share-manual="' + escapeHtml(words.manual)
    + '" data-share-unavailable="' + escapeHtml(words.unavailable) + '" aria-labelledby="website-sharing-title"'
    + (visibleWithoutScript ? "" : " hidden") + '><h2 id="website-sharing-title">' + escapeHtml(words.heading)
    + '</h2><div class="website-sharing-actions">' + controls + '</div>'
    + '<label data-share-fallback hidden>' + escapeHtml(words.link) + '<input type="url" value="' + escapeHtml(absoluteUrl)
    + '" readonly></label><p data-share-status role="status" aria-live="polite"></p></section>';
}

export const websiteSharingScript = `(() => {
  const root = document.querySelector("[data-website-sharing]");
  if (!root) return;
  let url;
  try {
    const target = new URL(root.dataset.shareUrl || root.dataset.sharePath, window.location.origin);
    if (target.protocol !== "https:" && target.protocol !== "http:") return;
    url = target.href;
  } catch { return; }
  const title = root.dataset.shareTitle || "";
  const status = root.querySelector("[data-share-status]");
  const fallback = root.querySelector("[data-share-fallback]");
  const field = fallback.querySelector("input");
  const actions = root.querySelector(".website-sharing-actions");
  const showLink = (message, focus = true) => {
    field.value = url;
    fallback.hidden = false;
    status.textContent = message;
    if (focus) { field.focus(); field.select(); }
  };
  for (const link of root.querySelectorAll("[data-share-template]")) {
    link.href = link.dataset.shareTemplate.replaceAll("{title}", encodeURIComponent(title)).replaceAll("{url}", encodeURIComponent(url));
    link.hidden = false;
  }
  const copy = root.querySelector("[data-share-copy]");
  if (copy) {
    copy.hidden = false;
    copy.addEventListener("click", async () => {
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") throw new Error();
        await navigator.clipboard.writeText(url);
        fallback.hidden = true;
        status.textContent = root.dataset.shareCopied;
      } catch { showLink(root.dataset.shareManual); }
    });
  }
  const device = root.querySelector("[data-share-device]");
  if (device && typeof navigator.share === "function") {
    device.hidden = false;
    device.addEventListener("click", async () => {
      try { await navigator.share({ title, url }); }
      catch (error) { if (error?.name !== "AbortError") showLink(root.dataset.shareUnavailable); }
    });
  }
  if (!Array.from(actions.children).some(child => !child.hidden)) showLink(root.dataset.shareUnavailable, false);
  root.hidden = false;
})();`;

export const websiteSharingScriptHash = "'sha256-" + createHash("sha256").update(websiteSharingScript).digest("base64") + "'";
export const websiteSharingStyles = ".website-content-sharing{border-top:1px solid var(--line);margin-block:2rem;padding-top:1rem}.website-content-sharing h2{font-size:1.15rem;margin:0 0 .75rem}.website-sharing-actions{display:flex;flex-wrap:wrap;gap:.5rem}.website-sharing-actions :is(a,button){font:inherit;display:inline-flex;align-items:center;padding:.5rem .75rem;border:1px solid var(--line);border-radius:var(--card-radius);color:inherit;background:transparent;text-decoration:none;cursor:pointer}.website-sharing-actions [hidden],.website-content-sharing [hidden],.website-content-sharing[hidden]{display:none}.website-content-sharing :is(a,button):focus-visible{outline:2px solid currentColor;outline-offset:2px}.website-content-sharing label{display:grid;gap:.35rem;margin-top:.75rem}.website-content-sharing input{font:inherit;width:100%;padding:.45rem;border:1px solid var(--line);border-radius:var(--card-radius);color:inherit;background:transparent}.website-content-sharing [role=status]:empty{display:none}";
