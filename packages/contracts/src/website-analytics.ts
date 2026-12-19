export type WebsiteAnalyticsSettings = {
  revision: number;
  enabled: boolean;
  timezone: string;
  defaultDays: number;
};

export type WebsiteAnalyticsSummary = {
  pageviews: number;
  visits: number;
  visitors: number;
  bounces: number;
  bounceRate: number;
  averageDurationSeconds: number;
};

export type WebsiteAnalyticsChoice = { key: string; label: string };
export type WebsiteAnalyticsBreakdown = WebsiteAnalyticsChoice & WebsiteAnalyticsSummary;
export type WebsiteAnalyticsDay = WebsiteAnalyticsSummary & { date: string };

export type WebsiteAnalyticsDimensions<T> = {
  pages: T[];
  browsers: T[];
  devices: T[];
  os: T[];
  countries: T[];
  referrers: T[];
};

export type WebsiteAnalyticsReport = {
  start: string;
  end: string;
  timezone: string;
  summary: WebsiteAnalyticsSummary;
  days: WebsiteAnalyticsDay[];
  breakdowns: WebsiteAnalyticsDimensions<WebsiteAnalyticsBreakdown>;
  choices: WebsiteAnalyticsDimensions<WebsiteAnalyticsChoice>;
};
