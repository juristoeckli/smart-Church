import { useState } from "react";
import type { ModuleContext } from "../../module-registry";
import { WebsitePageImageBlockFields } from "./WebsitePageImageBlocks";

export type WebsitePageSeo = { title: string; description: string; imageId: string | null };

export const defaultWebsitePageSeo: WebsitePageSeo = { title: "", description: "", imageId: null };

type Props = {
  value: WebsitePageSeo; pageTitle: string; pageSubtitle: string;
  scope: Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
  refresh: number; t: (message: string) => string; onChange: (value: WebsitePageSeo) => void;
};

export function WebsitePageSeoFields({ value, pageTitle, pageSubtitle, scope, refresh, t, onChange }: Props) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Search and sharing")}</summary>
    {open && <>
      <label>{t("Search title")}
        <input value={value.title} maxLength={160} placeholder={pageTitle}
          onChange={event => onChange({ ...value, title: event.target.value })} />
      </label>
      <label>{t("Search description")}
        <textarea value={value.description} maxLength={320} rows={3} placeholder={pageSubtitle}
          onChange={event => onChange({ ...value, description: event.target.value })} />
      </label>
      <fieldset>
        <legend>{t("Social preview image")}</legend>
        <WebsitePageImageBlockFields block={{ type: "image", label: "", imageId: value.imageId ?? "" }}
          scope={scope} t={t} refresh={refresh} onChange={block => {
            if (block.type === "image") onChange({ ...value, imageId: block.imageId || null });
          }} />
        {value.imageId && <button type="button" onClick={() => onChange({ ...value, imageId: null })}>
          {t("Clear social preview image")}
        </button>}
      </fieldset>
    </>}
  </details>;
}
