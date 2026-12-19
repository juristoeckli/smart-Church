export type WebsiteMediaProvider = "youtube" | "vimeo" | "spotify" | "apple-podcasts" | "soundcloud" | "podbean" | "podigee" | "direct";
export type WebsiteMediaBlock = { label: string; provider: WebsiteMediaProvider; url: string }
  & ({ type: "audio" } | { type: "video" });

type Translate = (text: string) => string;
const providers = {
  youtube: "YouTube", vimeo: "Vimeo", spotify: "Spotify", "apple-podcasts": "Apple Podcasts",
  soundcloud: "SoundCloud", podbean: "Podbean", podigee: "Podigee", direct: "",
} as const;
const choices: Record<WebsiteMediaBlock["type"], readonly WebsiteMediaProvider[]> = {
  audio: ["spotify", "apple-podcasts", "soundcloud", "podbean", "podigee", "direct"],
  video: ["youtube", "vimeo", "direct"],
};

function providerName(type: WebsiteMediaBlock["type"], provider: WebsiteMediaProvider, t: Translate) {
  return provider === "direct" ? t(type === "audio" ? "MP3 file" : "MP4 file") : providers[provider];
}

export function WebsiteMediaBlockFields({ block, t, onChange }: {
  block: WebsiteMediaBlock; t: Translate; onChange: (block: WebsiteMediaBlock) => void;
}) {
  return <>
    <label>{t("Media provider")}
      <select value={block.provider} onChange={event => {
        const provider = choices[block.type].find(choice => choice === event.target.value);
        if (provider) onChange({ ...block, provider, url: "" });
      }}>
        {choices[block.type].map(provider => <option value={provider} key={provider}>{providerName(block.type, provider, t)}</option>)}
      </select>
    </label>
    <label>{t("Public media URL")}
      <input type="url" required maxLength={2000} value={block.url} onChange={event => onChange({ ...block, url: event.target.value })} />
    </label>
  </>;
}

export function WebsiteMediaBlockPreview({ block, t }: { block: WebsiteMediaBlock; t: Translate }) {
  return <section className="block">
    <h3 data-no-translate>{block.label || providerName(block.type, block.provider, t)}</h3>
    <p>{t("Visitors choose whether to load this media.")}</p>
  </section>;
}
