import { useEffect, useState } from "react";
import { publicErrorText, publicLanguage, publicText } from "./public-translations";

type GroupDetails = { name: string; description: string; locationName: string; contactHref?: string };
type Result = { groupId: string; group: GroupDetails | null };

export function PublicGroup({ groupId }: { groupId: string }) {
  const language = publicLanguage();
  const [result, setResult] = useState<Result | null>(null);
  const current = result?.groupId === groupId ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    async function loadGroup() {
      try {
        const response = await fetch(`/api/public/groups/${encodeURIComponent(groupId)}`, {
          cache: "no-store", credentials: "omit", signal: controller.signal,
        });
        const group: GroupDetails | null = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setResult({ groupId, group });
      } catch {
        if (!controller.signal.aborted) setResult({ groupId, group: null });
      }
    }
    void loadGroup();
    return () => controller.abort();
  }, [groupId]);

  return <main className="public-registration-page" lang={language}>
    <meta name="robots" content="noindex, nofollow" />
    <section className="public-registration-card">
      {!current ? <p className="public-registration-message" role="status">{publicText(language, "groupLoading")}</p> :
        current.group ? <>
          <h1>{current.group.name}</h1>
          <p>{current.group.locationName}</p>
          {current.group.description && <p className="public-registration-description">{current.group.description}</p>}
          {current.group.contactHref && <a className="button button-primary" href={current.group.contactHref}>{publicText(language, "contactLeader")}</a>}
        </> :
          <h1>{publicErrorText(language, "This group link is unavailable.")}</h1>}
      <footer>{publicText(language, "smartChurch")}</footer>
    </section>
  </main>;
}
