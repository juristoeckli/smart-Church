import { websiteExternalServices, type WebsiteExternalBlock, type WebsiteExternalCategory, type WebsiteExternalProvider } from "@smart-church/contracts";

type Translate = (text: string) => string;
const categories: Record<WebsiteExternalCategory, string> = {
  map: "Maps", newsletter: "Newsletter", donation: "Donations", service: "Other services", devotional: "Daily devotional",
};
const providers = Object.keys(websiteExternalServices) as WebsiteExternalProvider[];
export const emptyWebsiteExternalBlock: WebsiteExternalBlock = { type: "external-service", label: "", provider: "google-maps", url: "" };

export function WebsiteExternalServiceFields({ block, t, onChange }: {
  block: WebsiteExternalBlock; t: Translate; onChange: (block: WebsiteExternalBlock) => void;
}) {
  return <>
    <label>{t("External service provider")}
      <select value={block.provider} onChange={event => {
        const provider = providers.find(choice => choice === event.target.value);
        if (provider) onChange({ ...block, provider, url: "" });
      }}>
        {(Object.keys(categories) as WebsiteExternalCategory[]).map(category =>
          <optgroup key={category} label={t(categories[category])}>
            {providers.filter(provider => websiteExternalServices[provider].category === category).map(provider =>
              <option key={provider} value={provider}>{websiteExternalServices[provider].name}</option>)}
          </optgroup>)}
      </select>
    </label>
    <label>{t("Public service URL or iframe code")}
      <textarea required rows={3} maxLength={12000} value={block.url}
        onChange={event => onChange({ ...block, url: event.target.value })} />
    </label>
    <p>{t("Copy the provider's public embed or share URL, or the iframe element alone. Embedded services load after visitor consent; hosted services open on the provider's website.")}</p>
  </>;
}

export function WebsiteExternalServicePreview({ block, t }: { block: WebsiteExternalBlock; t: Translate }) {
  return <section className="block">
    <h3 data-no-translate>{block.label || websiteExternalServices[block.provider].name}</h3>
    <p>{t("Visitors choose whether to open this external service.")}</p>
  </section>;
}
