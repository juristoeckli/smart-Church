export const changeLabels = {
  en: "Change from last year", de: "Änderung zum Vorjahr",
  fr: "Écart sur un an", it: "Variazione rispetto all’anno scorso",
};

export function previousYearMonth(period: string) {
  return String(Number(period.slice(0, 4)) - 1) + period.slice(4);
}

// Keep reported decimal precision, including money, without floating-point rounding.
export function factChange(current?: string | null, prior?: string | null) {
  if (!current || !prior || ![current, prior].every(value => /^-?\d+(?:\.\d+)?$/.test(value))) return "—";
  const scale = Math.max(...[current, prior].map(value => value.split(".")[1]?.length ?? 0));
  const units = (value: string) => {
    const [whole, fraction = ""] = value.split(".");
    return BigInt(whole + fraction.padEnd(scale, "0"));
  };
  const difference = units(current) - units(prior);
  const sign = difference > 0 ? "+" : difference < 0 ? "−" : "";
  const digits = difference.toString().replace("-", "").padStart(scale + 1, "0");
  return sign + (scale ? digits.slice(0, -scale) + "." + digits.slice(-scale) : digits);
}
