export const websiteShareChannels = ["copy-link", "device", "email", "whatsapp", "facebook", "telegram", "linkedin", "x"] as const;
export type WebsiteShareChannel = (typeof websiteShareChannels)[number];

export function normalizeWebsiteShareChannels(value: unknown): WebsiteShareChannel[] | null {
  if (!Array.isArray(value) || value.length > websiteShareChannels.length) return null;
  const channels: WebsiteShareChannel[] = [];
  for (const entry of value) {
    const channel = websiteShareChannels.find(channel => channel === entry);
    if (!channel || channels.includes(channel)) return null;
    channels.push(channel);
  }
  return channels;
}
