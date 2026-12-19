export function peopleGroupTypeOptions(groups: readonly { key: string | null; label?: string }[]) {
  const labels = new Map<string, Set<string>>();
  for (const { key, label } of groups) {
    if (!key) continue;
    const groupLabels = labels.get(key) ?? new Set<string>();
    groupLabels.add(label ?? key);
    labels.set(key, groupLabels);
  }
  return [...labels].map(([key, names]) => ({ key, label: [...names].sort((a, b) => a.localeCompare(b)).join(" / ") }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}
