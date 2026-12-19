const tones = ["inherit", "canvas", "panel", "accent"] as const;
type Tone = (typeof tones)[number];

export type WebsitePageTones = { header: Tone; content: Tone; footer: Tone };

export const defaultWebsitePageTones: Readonly<WebsitePageTones> = {
  header: "inherit", content: "inherit", footer: "inherit",
};

const regions = [
  { key: "header", label: "Header color style" },
  { key: "content", label: "Content color style" },
  { key: "footer", label: "Footer color style" },
] as const;
const toneLabels: Record<Tone, string> = {
  inherit: "Use website default",
  canvas: "Page background",
  panel: "Surface",
  accent: "Accent",
};

type Props = {
  value: WebsitePageTones;
  onChange: (value: WebsitePageTones) => void;
  t: (message: string) => string;
};

export function WebsitePageToneFields({ value, onChange, t }: Props) {
  return <details>
    <summary>{t("Page color styles")}</summary>
    {regions.map(({ key, label }) => <label key={key}>
      {t(label)}
      <select value={value[key]} onChange={event => {
        const tone = tones.find(candidate => candidate === event.target.value);
        if (tone) onChange({ ...value, [key]: tone });
      }}>
        {tones.map(tone => <option key={tone} value={tone}>{t(toneLabels[tone])}</option>)}
      </select>
    </label>)}
  </details>;
}
