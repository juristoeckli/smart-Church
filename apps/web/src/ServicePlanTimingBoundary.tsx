import type { ServicePlanItem } from "@smart-church/contracts";

export function withoutSourceOffsets(items: ServicePlanItem[]) {
  return items.map(({ sourceOffsetMinutes: _sourceOffsetMinutes, ...item }) => item);
}

export function servicePlanBeforeCount(items: ServicePlanItem[]): number | null {
  if (!items.some((item) => item.timing)) return null;
  const firstServiceItem = items.findIndex((item) => item.timing === "service");
  return firstServiceItem < 0 ? items.length : firstServiceItem;
}

export function normalizeServicePlanTiming(previous: ServicePlanItem[], next: ServicePlanItem[]): ServicePlanItem[] {
  let beforeCount = servicePlanBeforeCount(previous);
  if (beforeCount !== null && next.length > previous.length) {
    const insertedAt = next.findIndex((item) => !previous.includes(item));
    if (beforeCount === previous.length || insertedAt >= 0 && insertedAt < beforeCount) beforeCount++;
  } else if (beforeCount !== null && next.length < previous.length) {
    const removedAt = previous.findIndex((item) => !next.includes(item));
    if (removedAt >= 0 && removedAt < beforeCount) beforeCount--;
  }
  const items = withoutSourceOffsets(next);
  if (beforeCount === null) return items.map(({ timing: _timing, ...item }) => item);
  return items.map((item, index) => ({ ...item, timing: index < beforeCount ? "before-service" : "service" }));
}

export function ServicePlanTimingBoundary({ items, onChange }: {
  items: ServicePlanItem[]; onChange: (items: ServicePlanItem[]) => void;
}) {
  const beforeCount = servicePlanBeforeCount(items);
  const value = beforeCount === null ? "manual" : beforeCount >= items.length ? "all-before" : String(beforeCount);
  function update(nextValue: string) {
    if (nextValue === "manual") {
      onChange(withoutSourceOffsets(items).map(({ timing: _timing, ...item }) => item));
      return;
    }
    const nextBeforeCount = nextValue === "all-before" ? items.length : Number(nextValue);
    onChange(withoutSourceOffsets(items).map((item, index) => ({
      ...item,
      timing: index < nextBeforeCount ? "before-service" : "service",
    })));
  }
  return <label className="service-plan-timing-boundary">Service starts
    <select value={value} onChange={(event) => update(event.target.value)}>
      <option value="manual">Manual times</option>
      <option value="all-before">After all before-service items</option>
      {items.map((item, index) => <option key={item.agendaItemId ?? index} value={String(index)}>
        At {item.title.trim() || `item ${index + 1}`}
      </option>)}
    </select>
    <small>Items before the boundary are scheduled before the service; later items use service timing.</small>
  </label>;
}
