import { useEffect, useState } from "react";
import { publicLanguage, publicText } from "./public-translations";

type Post = { title: string; body: string; publishedAt: string; groupName: string };
type Result = { postId: string; post: Post | null };

const labels = {
  en: { loading: "Loading post…", unavailable: "This community post link is unavailable.", untitled: "Community post" },
  de: { loading: "Beitrag wird geladen …", unavailable: "Dieser Beitragslink ist nicht verfügbar.", untitled: "Gemeindebeitrag" },
  fr: { loading: "Chargement de la publication…", unavailable: "Ce lien de publication est indisponible.", untitled: "Publication de la communauté" },
  it: { loading: "Caricamento del post…", unavailable: "Questo link al post non è disponibile.", untitled: "Post della comunità" },
};

export function PublicCommunityPost({ postId }: { postId: string }) {
  const language = publicLanguage();
  const text = labels[language];
  const [result, setResult] = useState<Result | null>(null);
  const current = result?.postId === postId ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    async function loadPost() {
      try {
        const response = await fetch(`/api/public/community-posts/${encodeURIComponent(postId)}`, {
          cache: "no-store", credentials: "omit", signal: controller.signal,
        });
        const post: Post | null = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setResult({ postId, post });
      } catch {
        if (!controller.signal.aborted) setResult({ postId, post: null });
      }
    }
    void loadPost();
    return () => controller.abort();
  }, [postId]);

  return <main className="public-registration-page" lang={language}>
    <meta name="robots" content="noindex, nofollow" />
    <section className="public-registration-card">
      {!current ? <p className="public-registration-message" role="status">{text.loading}</p> :
        current.post ? <>
          <h1>{current.post.title || text.untitled}</h1>
          <p>{current.post.groupName} · <time dateTime={current.post.publishedAt}>
            {new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(current.post.publishedAt))}
          </time></p>
          <p className="public-registration-description" style={{ overflowWrap: "anywhere" }}>{current.post.body}</p>
        </> : <h1>{text.unavailable}</h1>}
      <footer>{publicText(language, "smartChurch")}</footer>
    </section>
  </main>;
}
