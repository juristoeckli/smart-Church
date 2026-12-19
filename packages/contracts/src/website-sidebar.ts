export type WebsiteSidebarEntry = { kind: "element" | "group"; id: string };
export type WebsiteSidebarSelection = { mode: "hidden" | "custom"; entries: WebsiteSidebarEntry[] };
