import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

export type ExternalFeedSubscription = { origin: string; groupId: string };
export type ExternalFeedPost = ExternalFeedSubscription & {
  id: string;
  groupName: string;
  locationName: string;
  title: string;
  body: string;
  publishedAt: string;
};

type PublicGroup = { id: string; name: string; locationName: string };
type ExternalLookup<T> = { subscription: ExternalFeedSubscription; value: T | null };
type Search = { origin: string; query: string };
type Translate = (text: string) => string;
type Props = { departmentId: string; csrfToken: string; t: Translate; onSubscriptionsChange: (subscriptions: ExternalFeedSubscription[]) => void };

const subscriptionPath = "/api/modules/community-feed/external-subscriptions";
const externalGroupsPath = "/api/public/community-feed/external/groups";
const maxSubscriptions = 30;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function normalizeExternalFeedOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim());
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    const localHttp = url.protocol === "http:" && loopback.has(url.hostname)
      && typeof window !== "undefined" && loopback.has(window.location.hostname);
    return url.protocol === "https:" || localHttp ? url.origin : null;
  } catch {
    return null;
  }
}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function readGroup(value: unknown): PublicGroup | null {
  const row = record(value);
  if (!row || typeof row.id !== "string" || !uuidPattern.test(row.id) || typeof row.name !== "string"
    || !row.name.trim() || row.name.length > 160 || typeof row.locationName !== "string" || row.locationName.length > 160) return null;
  return { id: row.id.toLowerCase(), name: row.name, locationName: row.locationName };
}

function subscriptionKey(subscription: ExternalFeedSubscription) {
  return subscription.origin + "/" + subscription.groupId;
}

async function remoteJson(origin: string, path: string, signal: AbortSignal): Promise<Record<string, unknown>> {
  const safeOrigin = normalizeExternalFeedOrigin(origin);
  if (!safeOrigin) throw new Error("Invalid external Feed website address.");
  const response = await fetch(new URL(path, safeOrigin), {
    credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
    signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]), headers: { Accept: "application/json" },
  });
  if (!response.ok || !response.body) throw new Error("The public Feed is unavailable.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.length;
      if (bytes > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new Error("The public Feed response is too large.");
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    const payload = record(JSON.parse(body + decoder.decode()));
    if (!payload) throw new Error("The public Feed response is invalid.");
    return payload;
  } finally {
    reader.releaseLock();
  }
}

async function findExternalGroups(origin: string, filter: SearchParams, signal: AbortSignal) {
  const payload = await remoteJson(origin, externalGroupsPath + "?" + new URLSearchParams(filter), signal);
  if (!Array.isArray(payload.groups)) throw new Error("Public groups are unavailable.");
  const groups = new Map<string, PublicGroup>();
  for (const value of payload.groups.slice(0, 50)) {
    const group = readGroup(value);
    if (group) groups.set(group.id, group);
  }
  return [...groups.values()];
}
type SearchParams = { q: string } | { groupId: string };

async function readSubscribedGroup(subscription: ExternalFeedSubscription, signal: AbortSignal) {
  const groups = await findExternalGroups(subscription.origin, { groupId: subscription.groupId }, signal);
  return groups.find(group => group.id === subscription.groupId) ?? null;
}

async function readExternalPosts(subscription: ExternalFeedSubscription, signal: AbortSignal) {
  const path = externalGroupsPath + "/" + encodeURIComponent(subscription.groupId) + "/posts";
  const payload = await remoteJson(subscription.origin, path, signal);
  const group = readGroup(payload.group);
  if (!group || group.id !== subscription.groupId || !Array.isArray(payload.posts)) throw new Error("The public Feed is unavailable.");
  const posts = new Map<string, ExternalFeedPost>();
  for (const item of payload.posts.slice(0, 50)) {
    const entry = record(item);
    if (!entry || typeof entry.id !== "string" || !uuidPattern.test(entry.id) || typeof entry.title !== "string" || entry.title.length > 120
      || typeof entry.body !== "string" || entry.body.length > 4000 || typeof entry.publishedAt !== "string"
      || !Number.isFinite(Date.parse(entry.publishedAt))) continue;
    const id = entry.id.toLowerCase();
    posts.set(id, {
      ...subscription, id, groupName: group.name, locationName: group.locationName,
      title: entry.title, body: entry.body, publishedAt: entry.publishedAt,
    });
  }
  return [...posts.values()];
}

function useRemoteRefresh(active: boolean) {
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(current => current + 1), []);
  useEffect(() => {
    if (!active) return;
    const ifVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(ifVisible, 60_000);
    window.addEventListener("offline", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", ifVisible);
    document.addEventListener("visibilitychange", ifVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("focus", ifVisible);
      document.removeEventListener("visibilitychange", ifVisible);
    };
  }, [active, refresh]);
  return { online: typeof navigator === "undefined" || navigator.onLine, refresh, revision };
}

function useExternalResults<T>(
  departmentId: string, subscriptions: readonly ExternalFeedSubscription[],
  load: (subscription: ExternalFeedSubscription, signal: AbortSignal) => Promise<T | null>,
) {
  const serialized = JSON.stringify(subscriptions.slice(0, maxSubscriptions));
  const { online, refresh, revision } = useRemoteRefresh(subscriptions.length > 0);
  const key = JSON.stringify([departmentId, serialized, revision]);
  const [result, setResult] = useState<{ key: string; values: ExternalLookup<T>[] } | null>(null);

  useEffect(() => {
    if (!online || serialized === "[]") return;
    const controller = new AbortController();
    const targets = JSON.parse(serialized) as ExternalFeedSubscription[];
    let index = 0;
    async function lookup() {
      while (!controller.signal.aborted && index < targets.length) {
        const subscription = targets[index++];
        let value: T | null;
        try { value = await load(subscription, controller.signal); }
        catch { value = null; }
        if (!controller.signal.aborted) {
          setResult(previous => {
            const retained = previous?.key === key
              ? previous.values.filter(item => subscriptionKey(item.subscription) !== subscriptionKey(subscription)) : [];
            return { key, values: [...retained, { subscription, value }] };
          });
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(6, targets.length) }, lookup));
    return () => controller.abort();
  }, [serialized, key, online, load]);

  const values = online && result?.key === key ? result.values : [];
  return {
    values, online, refresh, loading: online && values.length < Math.min(maxSubscriptions, subscriptions.length),
    unavailableCount: online ? values.filter(item => item.value === null).length : subscriptions.length,
  };
}

export function useExternalFeedPosts(departmentId: string, subscriptions: readonly ExternalFeedSubscription[]) {
  const { values, loading, unavailableCount, refresh } = useExternalResults(departmentId, subscriptions, readExternalPosts);
  return {
    posts: values.flatMap(item => item.value ?? []).sort((left, right) => Date.parse(right.publishedAt) - Date.parse(left.publishedAt)),
    loading, unavailableCount, refresh,
  };
}

async function readSubscriptions(response: Response) {
  const payload = record(await response.json().catch(() => null));
  if (!response.ok || !Array.isArray(payload?.subscriptions)) {
    throw new Error(typeof payload?.error === "string" ? payload.error : "Could not save or load external subscriptions.");
  }
  const subscriptions = new Map<string, ExternalFeedSubscription>();
  for (const value of payload.subscriptions.slice(0, maxSubscriptions)) {
    const entry = record(value);
    const origin = typeof entry?.origin === "string" ? normalizeExternalFeedOrigin(entry.origin) : null;
    if (!origin || typeof entry?.groupId !== "string" || !uuidPattern.test(entry.groupId)) continue;
    const subscription = { origin, groupId: entry.groupId.toLowerCase() };
    subscriptions.set(subscriptionKey(subscription), subscription);
  }
  return [...subscriptions.values()];
}

function ExternalGroupSearch({ subscriptions, busy, t, follow }: {
  subscriptions: readonly ExternalFeedSubscription[];
  busy: boolean;
  t: Translate;
  follow: (subscription: ExternalFeedSubscription) => void;
}) {
  const [origin, setOrigin] = useState("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search | null>(null);
  const [error, setError] = useState("");
  const { online, revision, refresh } = useRemoteRefresh(search !== null);
  const [result, setResult] = useState<{ search: Search; revision: number; groups: PublicGroup[] | null } | null>(null);

  useEffect(() => {
    if (!search || !online) return;
    const controller = new AbortController();
    void findExternalGroups(search.origin, { q: search.query }, controller.signal).then(groups => {
      if (!controller.signal.aborted) setResult({ search, revision, groups });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ search, revision, groups: null });
    });
    return () => controller.abort();
  }, [search, revision, online]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const candidate = normalizeExternalFeedOrigin(origin);
    setError(candidate ? "" : "Enter a Smart Church website address using HTTPS.");
    setSearch(candidate ? { origin: candidate, query: query.trim() } : null);
    if (candidate) refresh();
  }

  const current = online && result && result.search === search && result.revision === revision ? result : null;
  const selected = new Set(subscriptions.map(subscriptionKey));
  return <>
    <form className="community-post-edit-form" onSubmit={submit}>
      <label>{t("Smart Church website address")}
        <input type="url" required maxLength={255} value={origin} placeholder="https://church.example.org"
          onChange={event => { setOrigin(event.target.value); setSearch(null); }} />
      </label>
      <label>{t("Group name")}
        <input type="search" maxLength={100} value={query} onChange={event => { setQuery(event.target.value); setSearch(null); }} />
      </label>
      <div className="form-actions">
        <button className="button button-secondary" type="submit">{t("Find public groups")}</button>
      </div>
    </form>
    {error && <p role="alert">{t(error)}</p>}
    {search && !online && <p role="status">{t("External groups are unavailable while offline.")}</p>}
    {search && online && !current && <p role="status">{t("Finding public groups…")}</p>}
    {current?.groups === null && <p role="alert">{t("Could not load public groups from this website.")}</p>}
    {current?.groups?.length === 0 && <p>{t("No matching public groups.")}</p>}
    {current?.groups && current.groups.length > 0 && <ul className="community-upcoming-list">
      {current.groups.map(group => {
        const subscription = { origin: current.search.origin, groupId: group.id };
        const followed = selected.has(subscriptionKey(subscription));
        return <li key={group.id} className="community-upcoming-item">
          <div><strong data-no-translate>{group.name}</strong><p data-no-translate>{group.locationName}</p></div>
          <button className="button button-secondary" type="button"
            disabled={busy || followed || subscriptions.length >= maxSubscriptions}
            aria-label={`${t(followed ? "Following external group" : "Follow external group")}: ${group.name}`}
            onClick={() => follow(subscription)}>{t(followed ? "Following" : "Follow group")}</button>
        </li>;
      })}
    </ul>}
    {subscriptions.length >= maxSubscriptions && <p>{t("You can follow up to 30 external groups.")}</p>}
  </>;
}

function LocationExternalFeedSubscriptions({ departmentId, csrfToken, t, onSubscriptionsChange }: Props) {
  const [open, setOpen] = useState(false);
  const [subscriptions, setSubscriptions] = useState<ExternalFeedSubscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const scope = useRef<AbortController | null>(null);
  const names = useExternalResults(departmentId, open ? subscriptions : [], readSubscribedGroup);
  const byKey = new Map(names.values.map(item => [subscriptionKey(item.subscription), item.value]));

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    setLoading(true);
    setError("");
    void fetch(subscriptionPath, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(readSubscriptions).then(result => {
        if (controller.signal.aborted) return;
        setSubscriptions(result);
        onSubscriptionsChange(result);
      }).catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load external subscriptions.");
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, reload, onSubscriptionsChange]);

  async function change(subscription: ExternalFeedSubscription, method: "PUT" | "DELETE") {
    const controller = scope.current;
    if (!controller || controller.signal.aborted || busy || loading) return;
    setBusy(true);
    setError("");
    try {
      const result = await readSubscriptions(await fetch(subscriptionPath, {
        method, cache: "no-store", signal: controller.signal,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify(subscription),
      }));
      if (controller.signal.aborted) return;
      setSubscriptions(result);
      onSubscriptionsChange(result);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update external subscriptions.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <details className="directory-card" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("External group subscriptions")}</summary>
    {open && <section className="community-notification-preference-group" aria-busy={loading || busy}>
      {error && <p role="alert">{t(error)}</p>}
      {error && <button type="button" className="button button-secondary" disabled={busy || loading}
        onClick={() => setReload(current => current + 1)}>{t("Reload external subscriptions")}</button>}
      {loading && <p role="status">{t("Loading external subscriptions…")}</p>}
      {subscriptions.length > 0 && <ul className="community-upcoming-list">
        {subscriptions.map(subscription => {
          const key = subscriptionKey(subscription);
          const group = byKey.get(key);
          const name = group?.name ?? t("External group unavailable");
          return <li key={key} className="community-upcoming-item">
            <div>
              <strong data-no-translate={group ? true : undefined}>
                {names.online && !byKey.has(key) && names.loading ? t("Loading external group…") : name}
              </strong>
              <p data-no-translate>{subscription.origin}</p>
              {group && <small data-no-translate>{group.locationName}</small>}
            </div>
            <button className="button button-secondary" type="button" disabled={loading || busy}
              aria-label={`${t("Unfollow external group")}: ${group?.name ?? subscription.origin}`}
              onClick={() => void change(subscription, "DELETE")}>{t("Unfollow group")}</button>
          </li>;
        })}
      </ul>}
      <ExternalGroupSearch subscriptions={subscriptions} busy={loading || busy} t={t} follow={subscription => void change(subscription, "PUT")} />
    </section>}
  </details>;
}

export function ExternalFeedSubscriptions(props: Props) {
  return <LocationExternalFeedSubscriptions key={props.departmentId} {...props} />;
}
