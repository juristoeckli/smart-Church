export const postalAddressLimits = { street: 160, additionalLine: 160, city: 100, region: 100, postalCode: 24, country: 100 } as const;
export type PostalAddress = Partial<Record<keyof typeof postalAddressLimits, string>>;
