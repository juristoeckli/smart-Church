export const serviceEventBuiltInFactKeys = ["visitors", "firstTimeVisitors", "collection"] as const;
export type ServiceEventBuiltInFact = typeof serviceEventBuiltInFactKeys[number];

export type ServiceEventFactSelection = {
  factDefinitionIds?: string[] | null;
  builtInFactKeys?: ServiceEventBuiltInFact[] | null;
};

export type ServiceEventTemplateDefaults = ServiceEventFactSelection & {
  title?: string;
  kind?: "service" | "meeting" | "community" | "other";
  location?: string;
  description?: string;
  descriptionMarkdown?: string | null;
  startTime?: string;
  endTime?: string;
  localResponsibleContactIds?: string[];
  delegateStaffing?: boolean;
};
