import { useState } from "react";
import { Laptop, Moon, Sun } from "lucide-react";
import type { UserLanguage } from "@smart-church/contracts";
import "./theme-control.css";

export type ThemePreference = "system" | "light" | "dark";

const themeLabels: Record<UserLanguage, { system: string; light: string; dark: string; menu: string }> = {
  en: { system: "Use system setting", light: "Light mode", dark: "Dark mode", menu: "Color theme" },
  de: { system: "Systemeinstellung verwenden", light: "Heller Modus", dark: "Dunkler Modus", menu: "Farbschema" },
  fr: { system: "Utiliser le réglage système", light: "Mode clair", dark: "Mode sombre", menu: "Thème de couleur" },
  it: { system: "Usa impostazione di sistema", light: "Modalità chiara", dark: "Modalità scura", menu: "Tema colore" },
};

export function ThemeControl({ preference, onChange, language }: { preference: ThemePreference; onChange: (preference: ThemePreference) => void; language: UserLanguage }) {
  const [isOpen, setIsOpen] = useState(false);
  const Icon = preference === "system" ? Laptop : preference === "dark" ? Moon : Sun;
  const labels = themeLabels[language];
  const label = preference === "system" ? labels.system : preference === "dark" ? labels.dark : labels.light;

  return <div className="theme-control" onKeyDown={(event) => { if (event.key === "Escape") setIsOpen(false); }}>
    <button className="theme-control-button" type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>
      <Icon size={17} aria-hidden="true" />
    </button>
    {isOpen && <div className="theme-control-menu" role="menu" aria-label={labels.menu}>
      {(["system", "light", "dark"] as const).map((theme) => <button key={theme} type="button" role="menuitemradio" aria-checked={preference === theme} onClick={() => { onChange(theme); setIsOpen(false); }}>
        {theme === "system" ? labels.system : theme === "light" ? labels.light : labels.dark}
      </button>)}
    </div>}
  </div>;
}
