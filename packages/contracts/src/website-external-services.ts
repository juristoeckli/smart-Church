export const websiteExternalServices = {
  "google-maps": { name: "Google Maps", category: "map" },
  openstreetmap: { name: "OpenStreetMap", category: "map" },
  umap: { name: "uMap", category: "map" },
  brevo: { name: "Brevo", category: "newsletter" },
  rapidmail: { name: "Rapidmail", category: "newsletter" },
  givt: { name: "Givt", category: "donation" },
  "kd-onlinespende": { name: "KD-Onlinespende", category: "donation" },
  paypal: { name: "PayPal", category: "donation" },
  payrexx: { name: "Payrexx", category: "donation" },
  raisenow: { name: "RaiseNow", category: "donation" },
  "spende-app": { name: "Spende.app", category: "donation" },
  twingle: { name: "Twingle", category: "donation" },
  kirchenjahr: { name: "Evangelisches Kirchenjahr", category: "service" },
  eventfrog: { name: "Eventfrog", category: "service" },
  konzertmeister: { name: "Konzertmeister", category: "service" },
  livevoice: { name: "LiveVoice", category: "service" },
  matterport: { name: "Matterport", category: "service" },
  "microsoft-forms": { name: "Microsoft Forms", category: "service" },
  stadtradeln: { name: "STADTRADELN", category: "service" },
  zeeg: { name: "Zeeg", category: "service" },
  losungen: { name: "Losungen", category: "devotional" },
} as const;

export type WebsiteExternalProvider = keyof typeof websiteExternalServices;
export type WebsiteExternalCategory = typeof websiteExternalServices[WebsiteExternalProvider]["category"];

export type WebsiteExternalBlock = {
  type: "external-service";
  label: string;
  provider: WebsiteExternalProvider;
  url: string;
};
