export type WebsiteOverviewKind = "calendar" | "groups" | "news";
export type WebsiteOverviewAxis = "calendar" | "topic" | "category" | "target" | "age" | "group";
export type WebsiteOverviewFilters = Partial<Record<WebsiteOverviewAxis, string[]>>;
export type WebsiteOverviewVisitorQuery = Partial<Record<WebsiteOverviewAxis, string>>;
export type WebsiteOverviewChoices = Partial<Record<WebsiteOverviewAxis, { id: string; name: string }[]>>;

export const websiteOverviewAxes: Record<WebsiteOverviewKind, readonly WebsiteOverviewAxis[]> = {
  calendar: ["calendar", "topic"],
  groups: ["category", "target", "age"],
  news: ["group", "topic"],
};
export const websiteOverviewMaxSelections = 100;
export const websiteOverviewHorizonLimits = { days: 366, months: 12, years: 1 } as const;

export type WebsiteOverviewSettings = {
  kind: WebsiteOverviewKind;
  sourceId: string;
  heading: string;
  preselection: WebsiteOverviewFilters;
  visitorFilters: WebsiteOverviewFilters;
  presentation: "cards" | "list" | "compact";
  showImages: boolean;
  showExcerpt: boolean;
  placeholderImageId: string | null;
  emptyText: string;
  limit: number;
  horizon: { amount: number; unit: keyof typeof websiteOverviewHorizonLimits } | null;
};
