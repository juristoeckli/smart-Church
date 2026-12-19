export const websiteMediaProviders = ["youtube", "vimeo", "spotify", "apple-podcasts", "soundcloud", "podbean", "podigee", "direct"] as const;
export type WebsiteMediaProvider = typeof websiteMediaProviders[number];
export type WebsiteMediaSource = {
  provider: WebsiteMediaProvider;
  mediaType: "audio" | "video";
  transport: "iframe" | "file";
  sourceUrl: string;
  embedUrl: string;
  origin: string;
};

const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com",
  "youtu.be", "www.youtu.be", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const vimeoHosts = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);
const appleHosts = new Set(["podcasts.apple.com", "embed.podcasts.apple.com"]);
const soundcloudHosts = new Set(["soundcloud.com", "www.soundcloud.com", "api.soundcloud.com", "w.soundcloud.com"]);
const podbeanHosts = new Set(["podbean.com", "www.podbean.com"]);
const youtubeVideo = /^[A-Za-z0-9_-]{11}$/;
const youtubePlaylist = /^(?:PL|UU|OLAK5uy_)[A-Za-z0-9_-]{8,80}$/;
const numericId = /^[1-9][0-9]{0,15}$/;
const commonTracking = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
const harmlessValue = /^[A-Za-z0-9_. +#-]{0,160}$/;
const forbiddenText = /[\p{Cc}\s<>"'\\]/u;

function publicHttpsUrl(value: unknown) {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  if (cleaned.length > 2000 || forbiddenText.test(cleaned)) return null;
  const raw = /^https:\/\/([a-z0-9.-]+(?::443)?)(\/[^?#]*)?(?:\?[^#]*)?$/i.exec(cleaned);
  if (!raw) return null;
  const path = raw[2] || "/";
  // Reject alternate encodings of separators, control bytes, and dot segments before URL parsing.
  if (/%(?:0[0-9a-f]|1[0-9a-f]|7f|2e|2f|5c)/i.test(path)) return null;
  try {
    const url = new URL(cleaned);
    return url.pathname === path && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

function query(url: URL, accepted: readonly string[], discarded: readonly string[] = []) {
  const active = new Set(accepted), ignored = new Set([...commonTracking, ...discarded]);
  const values = new Map<string, string>(), seen = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (seen.has(key)) return null;
    seen.add(key);
    if (active.has(key)) {
      if (!value || forbiddenText.test(value)) return null;
      values.set(key, value);
    } else if (!ignored.has(key) || !harmlessValue.test(value)) return null;
  }
  return values;
}

function media(
  provider: WebsiteMediaProvider, mediaType: WebsiteMediaSource["mediaType"],
  sourceUrl: string | URL, embedUrl: string | URL, transport: WebsiteMediaSource["transport"] = "iframe",
): WebsiteMediaSource {
  const embed = new URL(embedUrl);
  return { provider, mediaType, transport, sourceUrl: sourceUrl.toString(), embedUrl: embed.href, origin: embed.origin };
}

function videoStart(value: string) {
  if (/^\d{1,10}$/.test(value)) {
    const seconds = Number(value);
    return seconds <= 2_147_483_647 ? seconds : null;
  }
  const parts = /^(?:(\d{1,6})h)?(?:(\d{1,8})m)?(?:(\d{1,10})s)?$/.exec(value);
  if (!parts) return null;
  const seconds = Number(parts[1] ?? 0) * 3600 + Number(parts[2] ?? 0) * 60 + Number(parts[3] ?? 0);
  return seconds <= 2_147_483_647 ? seconds : null;
}

function youtube(url: URL) {
  const parsed = query(url, ["v", "list", "listType", "start", "t"],
    ["si", "feature", "pp", "index", "rel", "controls", "autoplay", "mute", "playsinline", "fs", "enablejsapi"]);
  if (!parsed) return null;
  const path = url.pathname.replace(/\/$/, "");
  const isShortHost = url.hostname === "youtu.be" || url.hostname === "www.youtu.be";
  const privacyHost = url.hostname.endsWith("youtube-nocookie.com");
  const mode = parsed.get("listType"), list = parsed.get("list"), watchId = parsed.get("v");
  if ((mode !== undefined && (mode !== "playlist" || !list)) || (list && !youtubePlaylist.test(list))) return null;

  let video: string | undefined;
  if (isShortHost) video = /^\/([A-Za-z0-9_-]{11})$/.exec(path)?.[1];
  else if (!privacyHost && path === "/watch") video = watchId;
  else if (path !== "/embed/videoseries") video = (privacyHost ? /^\/embed\/([A-Za-z0-9_-]{11})$/ : /^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})$/).exec(path)?.[1];

  if (watchId && (path !== "/watch" || isShortHost || privacyHost)) return null;
  if (video && !youtubeVideo.test(video)) return null;
  const playlistPath = !isShortHost && (path === "/embed" || path === "/embed/videoseries" || (!privacyHost && path === "/playlist"));
  if (!video && !(playlistPath && list)) return null;
  if (parsed.has("start") && parsed.has("t")) return null;
  const seconds = videoStart(parsed.get("start") ?? parsed.get("t") ?? "0");
  if (seconds === null) return null;

  const source = new URL(video ? "https://www.youtube.com/watch" : "https://www.youtube.com/playlist");
  const embed = new URL("https://www.youtube-nocookie.com/embed" + (video ? "/" + video : ""));
  if (video) source.searchParams.set("v", video);
  if (list) {
    source.searchParams.set("list", list);
    embed.searchParams.set("listType", "playlist");
    embed.searchParams.set("list", list);
  }
  if (seconds) {
    source.searchParams.set("t", String(seconds));
    embed.searchParams.set("start", String(seconds));
  }
  return media("youtube", "video", source, embed);
}

function vimeo(url: URL) {
  if (!query(url, [], ["dnt", "autoplay", "muted", "loop", "title", "byline", "portrait", "badge", "app_id", "pip", "share", "shareId"])) return null;
  const path = url.pathname.replace(/\/$/, "");
  const parts = path.split("/").slice(1);
  if (url.hostname === "player.vimeo.com") {
    if (parts.length !== 2 || parts[0] !== "video" || !numericId.test(parts[1]!)) return null;
    return media("vimeo", "video", "https://vimeo.com/" + parts[1], "https://player.vimeo.com/video/" + parts[1] + "?dnt=1");
  }
  const regular = /^\/([0-9]+)$/.exec(path);
  const nested = /^\/(?:channels\/[A-Za-z0-9_-]+|groups\/[A-Za-z0-9_-]+\/videos|(?:album|showcase)\/[0-9]+\/video)\/([0-9]+)$/.exec(path);
  const videoId = regular?.[1] ?? nested?.[1];
  if (videoId && numericId.test(videoId)) {
    return media("vimeo", "video", "https://vimeo.com/" + videoId, "https://player.vimeo.com/video/" + videoId + "?dnt=1");
  }
  const series = /^\/(showcase|album|event)\/([0-9]+)(?:\/embed)?$/.exec(path);
  if (!series || !numericId.test(series[2]!)) return null;
  const prefix = series[1] === "event" ? "event" : "album";
  return media("vimeo", "video", "https://vimeo.com/" + prefix + "/" + series[2], "https://vimeo.com/" + prefix + "/" + series[2] + "/embed");
}

function spotify(url: URL) {
  if (!query(url, [], ["si", "nd", "theme"])) return null;
  const m = /^(?:\/intl-[a-z]{2})?(?:\/embed)?\/(artist|album|track|playlist|show|episode)\/([A-Za-z0-9]{22})\/?$/.exec(url.pathname);
  if (!m) return null;
  return media("spotify", "audio", `https://open.spotify.com/${m[1]}/${m[2]}`, `https://open.spotify.com/embed/${m[1]}/${m[2]}`);
}

function apple(url: URL) {
  const parsed = query(url, ["i", "size"], ["itscg", "itsct", "ls", "mttnsubad", "theme", "at", "ct", "mt"]);
  if (!parsed) return null;
  const parts = url.pathname.replace(/\/$/, "").split("/").slice(1);
  const region = /^[a-z]{2}$/.test(parts[0] ?? "") ? parts.shift()! : "us";
  const kind = parts.shift();
  const isEmbed = url.hostname === "embed.podcasts.apple.com";
  const size = parsed.get("size");
  const requestedEpisode = parsed.get("i");
  if ((size && size !== "small" && size !== "large") || (requestedEpisode && !numericId.test(requestedEpisode))) return null;
  if (kind === "episode" && !isEmbed) return null;
  if (kind !== "podcast" && kind !== "episode") return null;
  if (kind === "episode" && (parts.length !== 1 || requestedEpisode)) return null;
  if (parts.length < 1 || parts.length > 2) return null;
  const last = parts.at(-1)!;
  if ((!isEmbed || parts.length > 1) && !/^id[0-9]+$/.test(last)) return null;
  const id = last.replace(/^id/, "");
  if (!numericId.test(id)) return null;
  const episodeId = kind === "episode" ? id : requestedEpisode;
  const embed = new URL(`https://embed.podcasts.apple.com/${region}/${episodeId ? "episode" : "podcast"}/${episodeId ?? id}`);
  if (size) embed.searchParams.set("size", size);
  // Apple's own player links for episodes resolve to the same region/episode endpoint even without a show slug.
  return media("apple-podcasts", "audio", embed, embed);
}

const soundcloudSlug = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
const soundcloudReserved = new Set(["charts", "discover", "search", "upload", "settings", "you", "pages", "people", "terms-of-use", "creators", "pro", "stations"]);

function soundcloudSource(url: URL): URL | null {
  const path = url.pathname.replace(/\/$/, "");
  if (url.hostname === "api.soundcloud.com") {
    if (!query(url, []) || !/^\/(?:tracks|playlists|users)\/[1-9][0-9]{0,15}$/.test(path)) return null;
    return new URL("https://api.soundcloud.com" + path);
  }
  if (url.hostname !== "soundcloud.com" && url.hostname !== "www.soundcloud.com") return null;
  const parsed = query(url, ["in"], ["si", "ref"]);
  if (!parsed) return null;
  const fromSet = parsed.get("in");
  if (fromSet && !/^[A-Za-z0-9_-]+\/sets\/[A-Za-z0-9_-]+$/.test(fromSet)) return null;
  const parts = path.split("/").slice(1);
  if (parts.length < 1 || parts.length > 3 || !parts.every(item => soundcloudSlug.test(item)) || soundcloudReserved.has(parts[0]!.toLowerCase())
    || (parts.length === 3 && parts[1] !== "sets")) return null;
  return new URL("https://soundcloud.com" + path);
}

function soundcloud(url: URL) {
  let source: URL | null;
  if (url.hostname === "w.soundcloud.com") {
    if (url.pathname !== "/player/" && url.pathname !== "/player") return null;
    const parsed = query(url, ["url"], ["auto_play", "color", "buying", "sharing", "download", "show_artwork",
      "show_playcount", "show_user", "show_comments", "show_reposts", "show_teaser", "start_track", "single_active", "visual"]);
    const nested = parsed?.get("url");
    // The provider's legacy widget snippets sometimes use its own HTTP API URL.
    const compatible = nested?.replace(/^http:\/\/api\.soundcloud\.com\//, "https://api.soundcloud.com/");
    const resource = publicHttpsUrl(compatible);
    source = resource ? soundcloudSource(resource) : null;
  } else source = soundcloudSource(url);
  if (!source) return null;
  const embed = new URL("https://w.soundcloud.com/player/");
  embed.searchParams.set("url", source.href);
  return media("soundcloud", "audio", source, embed);
}

function podbean(url: URL) {
  if (url.pathname !== "/player-v2" && url.pathname !== "/player-v2/") return null;
  const parsed = query(url, ["i"], ["from", "pbad", "share", "download", "rtl", "fonts", "skin", "font-color",
    "logo_link", "btn-skin", "size", "square", "order", "num", "season", "height", "autoplay"]);
  const id = parsed?.get("i");
  if (!id || !/^[A-Za-z0-9]{3,12}-[A-Fa-f0-9]{5,18}-(?:pb|pbblog-playlist|pbblog)$/.test(id)) return null;
  const embed = new URL("https://www.podbean.com/player-v2/");
  embed.searchParams.set("i", id);
  return media("podbean", "audio", embed, embed);
}

const podigeeTenant = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.podigee\.io$/;
const podigeeLocales = new Set(["de-DE", "en-US", "es-ES", "nl-NL", "pl-PL"]);

function podigee(url: URL) {
  const parsed = query(url, ["context", "locale"]);
  if (!parsed) return null;
  const context = parsed.get("context"), locale = parsed.get("locale");
  if ((context && context !== "external") || (locale && !podigeeLocales.has(locale))) return null;
  const path = url.pathname.replace(/\/$/, "");
  const episode = /^\/([1-9][0-9]{0,8}-[a-z0-9]+(?:-[a-z0-9]+)*)(?:\/embed)?$/.exec(path)?.[1];
  if ((path && path !== "/embed" && !episode) || (episode && episode.length > 180)) return null;
  const embed = new URL(url.origin + (episode ? "/" + episode : "") + "/embed");
  embed.searchParams.set("context", "external");
  if (locale) embed.searchParams.set("locale", locale);
  return media("podigee", "audio", embed, embed);
}

function direct(url: URL) {
  if (url.search || !/\.(?:mp3|mp4)$/i.test(url.pathname)) return null;
  const host = url.hostname;
  const labels = host.split(".");
  const tld = labels.at(-1) ?? "";
  if (host.length > 253 || labels.length < 2 || !/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld)
    || /^(?:localhost|local|internal|arpa|test|example|invalid|onion)$/.test(tld)
    || !labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  return media("direct", /\.mp3$/i.test(url.pathname) ? "audio" : "video", url, url, "file");
}

/** Normalize an explicit provider URL locally. This function never resolves hosts or contacts a media provider. */
export function normalizeWebsiteMediaSource(value: unknown): WebsiteMediaSource | null {
  const url = publicHttpsUrl(value);
  if (!url) return null;
  const { hostname } = url;
  if (youtubeHosts.has(hostname)) return youtube(url);
  if (vimeoHosts.has(hostname)) return vimeo(url);
  if (hostname === "open.spotify.com") return spotify(url);
  if (appleHosts.has(hostname)) return apple(url);
  if (soundcloudHosts.has(hostname)) return soundcloud(url);
  if (podbeanHosts.has(hostname)) return podbean(url);
  if (podigeeTenant.test(hostname)) return podigee(url);
  return direct(url);
}
