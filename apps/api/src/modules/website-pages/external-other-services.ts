export const otherServiceProviders = ["kirchenjahr", "eventfrog", "konzertmeister", "livevoice", "matterport",
  "microsoft-forms", "stadtradeln", "zeeg", "losungen"] as const;

type ServiceSource = { sourceUrl: string; embedUrl: string | null; category: "service" | "devotional" };
type Validators = Readonly<Record<string, RegExp>>;

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const decimal = /^\d{1,8}$/;
const hexColor = /^[a-f0-9]{6}$/i;
const bool = /^(?:true|false)$/;
const flag = /^[01]$/;
const slug = "[A-Za-z0-9_-]{1,100}";

function publicUrl(value: unknown) {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (raw.length > 2000 || /[\p{Cc}\s<>"'\\]/u.test(raw)) return null;
  const parts = /^https:\/\/([a-z0-9.-]+)(\/[^?#]*)?(?:\?[^#]*)?$/i.exec(raw);
  if (!parts || /%(?:0[0-9a-f]|1[0-9a-f]|7f|2e|2f|5c)/i.test(parts[2] ?? "")) return null;
  try {
    const url = new URL(raw);
    return url.pathname === (parts[2] ?? "/") && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

function checkedQuery(url: URL, validators: Validators, required: readonly string[] = []) {
  const seen = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (/[\p{Cc}\p{Cs}\uFFFD]/u.test(key) || /[\p{Cc}\p{Cs}\uFFFD]/u.test(value) ||
        seen.has(key) || !Object.hasOwn(validators, key) || !validators[key]!.test(value)) return false;
    seen.add(key);
  }
  return required.every(key => seen.has(key));
}

function embedded(url: URL, sourceUrl = url.href): ServiceSource {
  return { sourceUrl, embedUrl: url.href, category: "service" };
}

function linked(url: URL, category: ServiceSource["category"] = "service"): ServiceSource {
  return { sourceUrl: url.href, embedUrl: null, category };
}

// Provider documentation: https://kirchenjahr-evangelisch.de/material/#kalenderwidget
function kirchenjahr(url: URL) {
  if (url.hostname !== "kirchenjahr-evangelisch.de" && url.hostname !== "www.kirchenjahr-evangelisch.de") return null;
  if (!["/widget", "/widget/", "/widget/widget.php"].includes(url.pathname) ||
      !checkedQuery(url, { size: /^(?:small|big)$/, fields: /^(?:[0-9]|1[0-3])(?:,(?:[0-9]|1[0-3])){0,13}$/,
        date: /^\d{4}-\d{2}-\d{2}$/, current: /^true$/, holiday_slug: /^[a-z0-9-]{1,100}$/ })) return null;
  return embedded(url);
}

// The UUID "key" in the public calendar embed is its published widget identifier.
function eventfrog(url: URL) {
  if (/^embed\.eventfrog\.(?:ch|de|at)$/.test(url.hostname)) {
    if (!/^\/(?:de|en|fr|it)\/(?:p|events|event|eventgroup)\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+){0,5}\.html$/.test(url.pathname)) return null;
    if (!checkedQuery(url, { key: uuid, color: hexColor, showSearch: bool, excludeOrgs: bool,
      geoRadius: /^\d{1,3}$/, showInfoBox: bool, showDescription: bool, showMap: bool, showOrganizer: bool,
      showOrganiser: bool, showSponsoring: bool, infobox: flag, description: flag, location: flag,
      organisator: flag, sponsors: flag })) return null;
    return embedded(url);
  }
  if (!/^(?:www\.)?eventfrog\.(?:ch|de|at)$/.test(url.hostname) || url.search) return null;
  return /^\/(?:de|en|fr|it)\/(?:p|events)\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+){0,5}\.html$/.test(url.pathname) ||
    /^\/(?:[A-Za-z0-9_-]{3,80})$/.test(url.pathname) ? linked(url) : null;
}

// Public HTML list export (not an account API): Konzertmeister's documented configurator creates this signed public URL.
function konzertmeister(url: URL) {
  if (url.hostname === "konzertmeister.site" && /^\/[A-Za-z0-9_-]{1,100}\/?$/.test(url.pathname) && !url.search) return linked(url);
  if (url.hostname !== "rest.konzertmeister.app" ||
      !/^\/api\/v[23]\/org\/OALS_[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/upcomingappointments$/i.test(url.pathname)) return null;
  if (!checkedQuery(url, { limit: /^[1-9][0-9]{0,2}$/, display: /^(?:light|dark)$/, lang: /^(?:de|en|fr|it|nl|es)$/,
    showDescription: bool, onlyPublicsite: bool, hash: /^[a-f0-9]{64}$/i }, url.pathname.includes("/v3/") ? ["hash"] : [])) return null;
  return embedded(url);
}

// LiveVoice documents the listener code and iframe style options; listener passwords must be entered at LiveVoice.
function livevoice(url: URL) {
  if (url.hostname !== "livevoice.io") return null;
  const invite = /^\/listen\/(\d{6})\/?$/.exec(url.pathname);
  if (invite && !url.search) {
    const embed = new URL("https://livevoice.io/en/channels/embedded");
    embed.searchParams.set("code", invite[1]!);
    return embedded(embed, url.href);
  }
  if (!/^\/(?:en|de|fr|es|it)\/(?:channels|streams)\/embedded\/?$/.test(url.pathname) ||
      !checkedQuery(url, { code: /^\d{6}$/, show_messages: bool, messages: bool, show_header_image: bool,
        spacing_top: /^\d{1,3}$/, spacing_bottom: /^\d{1,3}$/, text_color: hexColor, color: hexColor,
        background_color: hexColor, button_color: hexColor }, ["code"])) return null;
  return embedded(url);
}

function matterport(url: URL) {
  if (url.hostname !== "my.matterport.com" || !["/show", "/show/"].includes(url.pathname) ||
      !checkedQuery(url, { m: /^[A-Za-z0-9]{11}$/, play: flag, qs: flag, brand: flag, mls: /^[012]$/,
        help: /^[012]$/, tour: flag, lp: flag, ts: /^\d{1,3}$/ }, ["m"])) return null;
  url.pathname = "/show/";
  return embedded(url);
}

function microsoftForms(url: URL) {
  if (url.hostname !== "forms.office.com" && url.hostname !== "forms.cloud.microsoft") return null;
  if (/^\/r\/[A-Za-z0-9]{6,24}\/?$/.test(url.pathname) && !url.search) return linked(url);
  if (url.pathname !== "/Pages/ResponsePage.aspx" && url.pathname !== "/Pages/ResponsePage") return null;
  if (!checkedQuery(url, { id: /^[A-Za-z0-9_-]{12,300}$/, embed: bool }, ["id"])) return null;
  url.searchParams.delete("embed");
  const original = url.href;
  url.searchParams.set("embed", "true");
  return embedded(url, original);
}

function stadtradeln(url: URL) {
  if (url.hostname !== "login.stadtradeln.de" ||
      !/^\/specials\/radelmeter\/(?:city|team)\/[1-9][0-9]{0,10}\/?$/.test(url.pathname) ||
      !checkedQuery(url, { L: /^[01]$/ })) return null;
  return embedded(url);
}

// Zeeg's official embed.min.js sets isIframe=1 and uses the public username/event slug or RF slug.
function zeeg(url: URL) {
  if (url.hostname !== "zeeg.me" ||
      !new RegExp("^/(?:(?:RF/)" + slug + "|" + slug + "(?:/" + slug + ")?)/?$").test(url.pathname)) return null;
  if (/^\/(?:en|de|fr|es|it|login|logout|signup|register|dashboard|admin|api|settings|cancel|reschedule)(?:\/|$)/i.test(url.pathname) ||
      !checkedQuery(url, { isIframe: /^1$/, embed_layout: /^(?:desktop|mobile)$/, hide_details: flag, hide_cover: flag,
        event_page: flag, background_color: hexColor, text_color: hexColor, primary_color: hexColor,
        redirect_parent: /^false$/ })) return null;
  url.searchParams.delete("isIframe");
  url.searchParams.delete("redirect_parent");
  const original = url.href;
  url.searchParams.set("isIframe", "1");
  url.searchParams.set("redirect_parent", "false");
  return embedded(url, original);
}

// Publisher provides official daily text links and licensed data downloads, but no documented public standalone iframe.
function losungen(url: URL) {
  if (url.hostname !== "www.losungen.de" && url.hostname !== "losungen.de") return null;
  if (url.search || (url.pathname !== "/" && !/^\/fileadmin\/media-losungen\/heute\/20[0-9]{2}\/kalender\.html$/.test(url.pathname))) return null;
  return linked(url, "devotional");
}

export function normalizeOtherServiceSource(provider: string, value: unknown): ServiceSource | null {
  const url = publicUrl(value);
  if (!url) return null;
  switch (provider) {
    case "kirchenjahr": return kirchenjahr(url);
    case "eventfrog": return eventfrog(url);
    case "konzertmeister": return konzertmeister(url);
    case "livevoice": return livevoice(url);
    case "matterport": return matterport(url);
    case "microsoft-forms": return microsoftForms(url);
    case "stadtradeln": return stadtradeln(url);
    case "zeeg": return zeeg(url);
    case "losungen": return losungen(url);
    default: return null;
  }
}
