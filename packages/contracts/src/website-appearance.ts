export const websiteAppearanceColorKeys = ["canvas", "panel", "ink", "line", "accent", "muted"] as const;
export type WebsiteAppearanceColorKey = typeof websiteAppearanceColorKeys[number];
export type WebsiteAppearanceColors = Record<WebsiteAppearanceColorKey, string>;
export type WebsiteAppearancePalette = { light: WebsiteAppearanceColors; dark: WebsiteAppearanceColors };

export type WebsiteSiteAppearance = {
  theme: "default" | "modern" | "classic";
  typography: "default" | "sans" | "serif";
  palette: "default" | "ocean" | "plum" | "custom";
  custom: WebsiteAppearancePalette | null;
};

export const websiteAppearancePalettes = {
  default: {
    light: { canvas: "#f8f6f0", panel: "#fffdf8", ink: "#24261e", line: "#dedacd", accent: "#42685b", muted: "#51594b" },
    dark: { canvas: "#18211d", panel: "#222c25", ink: "#edf3e8", line: "#4c5b51", accent: "#a6d4b9", muted: "#c6d0c3" },
  },
  ocean: {
    light: { canvas: "#f0f5f7", panel: "#ffffff", ink: "#1b2932", line: "#c8d7df", accent: "#235e77", muted: "#465d69" },
    dark: { canvas: "#15242e", panel: "#1e3340", ink: "#eef6fa", line: "#4e6877", accent: "#9fd5ed", muted: "#bbced9" },
  },
  plum: {
    light: { canvas: "#f7f2f7", panel: "#fffafd", ink: "#392738", line: "#dfcfdd", accent: "#783d6e", muted: "#654f63" },
    dark: { canvas: "#2a1e2b", panel: "#362737", ink: "#f8eef7", line: "#735c73", accent: "#eab3df", muted: "#dfc7db" },
  },
} as const satisfies Record<Exclude<WebsiteSiteAppearance["palette"], "custom">, WebsiteAppearancePalette>;

export function websiteAppearanceColors(appearance: WebsiteSiteAppearance) {
  return appearance.palette === "custom" ? appearance.custom ?? websiteAppearancePalettes.default : websiteAppearancePalettes[appearance.palette];
}

const systemFont = 'system-ui, sans-serif';
const serifFont = 'Georgia, "Times New Roman", serif';

export function websiteAppearanceFonts(typography: WebsiteSiteAppearance["typography"]) {
  return { body: typography === "serif" ? serifFont : systemFont, heading: typography === "sans" ? systemFont : serifFont };
}
