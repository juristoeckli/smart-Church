export type ServiceEventTemplateDefaults = {
  title?: string;
  kind?: "service" | "meeting" | "community" | "other";
  location?: string;
  description?: string;
  startTime?: string;
  endTime?: string;
};
