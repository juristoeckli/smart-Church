export type WebsiteExpandableBlock = { type: "expandable"; label: string; text: string; open: boolean };

type Translate = (text: string) => string;

export function WebsiteExpandableBlockFields({ block, t, onChange }: {
  block: WebsiteExpandableBlock;
  t: Translate;
  onChange: (block: WebsiteExpandableBlock) => void;
}) {
  return <>
    <label>{t("Section heading")}
      <input required maxLength={120} value={block.label}
        onChange={event => onChange({ ...block, label: event.target.value })} />
    </label>
    <label>{t("Text")}
      <textarea required rows={4} maxLength={4000} value={block.text}
        onChange={event => onChange({ ...block, text: event.target.value })} />
    </label>
    <label>
      <input type="checkbox" checked={block.open}
        onChange={event => onChange({ ...block, open: event.target.checked })} />
      {t("Expanded by default")}
    </label>
  </>;
}

export function WebsiteExpandableBlockPreview({ block, t }: { block: WebsiteExpandableBlock; t: Translate }) {
  return <details className="block" open={block.open}>
    <summary data-no-translate>{block.label.trim() || t("Expandable content")}</summary>
    <p data-no-translate>{block.text}</p>
  </details>;
}
