import { useEffect, useRef, useState, type FormEvent } from "react";
import "./community-feed-details.css";
import "./website-news-tag-settings.css";

type Props = { departmentId: string; csrfToken: string; t: (message: string) => string; importGeneration?: number };
type Tag = { id: string; revision: number; name: string; label: string | null; slug: string; sortOrder: number; visible: boolean };
type TaggablePost = { id: string; publicationId: string; title: string; groupName: string; publishedAt: string; tagIds: string[] };
type TagDraft = { id?: string; revision?: number; name: string; label: string; slug: string; slugCustomized: boolean; sortOrder: string; visible: boolean };
type PostDraft = { post: TaggablePost; tagIds: string[] };
type SearchPage = { query: string; offset: number };
type PostPage = { posts: TaggablePost[]; nextOffset: number | null };

const route = "/api/modules/community-feed/website-news";
const nameLimit = 120;
const slugLimit = 60;
const sortLimit = 10_000;
const searchLimit = 120;
const maxPostTags = 100;
const slugPattern = "[a-z0-9]+(-[a-z0-9]+)*";
const validSlug = new RegExp(`^${slugPattern}$`);
const staleTag = "This tag changed. Reload before saving.";
const stalePost = "This post's tags changed. Reload before saving.";
const missingTag = "Website News tag was not found.";
const missingPost = "An eligible imported post was not found.";
const visibleErrors = new Set([
  staleTag,
  stalePost,
  missingTag,
  missingPost,
  "Site administrator access is required to manage Website News tags.",
  "Website News tags are temporarily unavailable.",
  "Community Feed is disabled for this location.",
  "A Website News tag already uses this slug.",
  "This location is read-only.",
  "Provide a valid tag name and label.",
  "Configure Website News before adding tags.",
  "Enter valid search text.",
  "Choose each tag only once.",
  "Choose tags from this location.",
]);
const emptyTag: TagDraft = { name: "", label: "", slug: "", slugCustomized: false, sortOrder: "0", visible: true };

function tagDraftFor(tag: Tag): TagDraft {
  return { ...tag, label: tag.label ?? "", slugCustomized: true, sortOrder: String(tag.sortOrder) };
}

function slugFromTitle(title: string) {
  return title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ß", "ss")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, slugLimit).replace(/-$/, "");
}

function sameTags(first: string[], second: string[]) {
  return first.length === second.length && first.every(id => second.includes(id));
}

function orderedTags(tags: Tag[]) {
  return [...tags].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

async function failureMessage(response: Response) {
  const result = await response.json().catch(() => null) as { error?: unknown } | null;
  return typeof result?.error === "string" && visibleErrors.has(result.error) ? result.error : "";
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(await failureMessage(response));
  return await response.json() as T;
}

function displayError(reason: unknown, fallback: string) {
  return reason instanceof Error && visibleErrors.has(reason.message) ? reason.message : fallback;
}

function WebsiteNewsTagSettingsLocation({ departmentId, csrfToken, t, importGeneration }: Props) {
  const [tags, setTags] = useState<Tag[]>([]);
  const [tagDraft, setTagDraft] = useState<TagDraft | null>(null);
  const [loadingTags, setLoadingTags] = useState(true);
  const [tagReload, setTagReload] = useState(0);
  const [tagError, setTagError] = useState("");
  const [tagNotice, setTagNotice] = useState("");
  const [tagConflict, setTagConflict] = useState(false);
  const [tagsReady, setTagsReady] = useState(false);
  const [queryInput, setQueryInput] = useState("");
  const [search, setSearch] = useState<SearchPage>({ query: "", offset: 0 });
  const [page, setPage] = useState<PostPage>({ posts: [], nextOffset: null });
  const [postDraft, setPostDraft] = useState<PostDraft | null>(null);
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [postError, setPostError] = useState("");
  const [postNotice, setPostNotice] = useState("");
  const [postConflict, setPostConflict] = useState(false);
  const [mutating, setMutating] = useState(false);
  const mutationScope = useRef<AbortController | null>(null);
  const mutationPending = useRef(false);
  const postRequest = useRef<AbortController | null>(null);
  const tagNameInput = useRef<HTMLInputElement>(null);
  const observedImport = useRef(importGeneration);

  useEffect(() => {
    const controller = new AbortController();
    mutationScope.current = controller;
    setLoadingTags(true);
    setTagError("");
    setTagNotice("");
    void fetch(`${route}/tags`, {
      headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
    }).then(response => json<{ tags: Tag[] }>(response))
      .then(data => {
        if (controller.signal.aborted) return;
        setTags(orderedTags(data.tags));
        setTagsReady(true);
        setTagConflict(false);
        setTagDraft(null);
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return;
        setTags([]);
        setTagsReady(false);
        setTagError(displayError(reason, "Could not load website tags."));
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingTags(false); });
    return () => controller.abort();
  }, [departmentId, tagReload]);

  useEffect(() => {
    const controller = new AbortController();
    postRequest.current = controller;
    setLoadingPosts(true);
    setPostError("");
    const params = new URLSearchParams({ q: search.query, offset: String(search.offset) });
    void fetch(`${route}/taggable-posts?${params}`, {
      headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
    }).then(response => json<PostPage>(response))
      .then(data => {
        if (controller.signal.aborted) return;
        setPage(previous => {
          if (!search.offset) return data;
          const known = new Set(previous.posts.map(post => post.id));
          return { posts: [...previous.posts, ...data.posts.filter(post => !known.has(post.id))], nextOffset: data.nextOffset };
        });
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setPostError(displayError(reason, "Could not load imported posts for tagging."));
      })
      .finally(() => { if (!controller.signal.aborted) setLoadingPosts(false); });
    return () => controller.abort();
  }, [departmentId, search]);

  useEffect(() => {
    if (mutating || observedImport.current === importGeneration) return;
    observedImport.current = importGeneration;
    postRequest.current?.abort();
    setLoadingPosts(true);
    setPage({ posts: [], nextOffset: null });
    setSearch(current => ({ query: current.query, offset: 0 }));
  }, [importGeneration, mutating]);

  const tagNames = new Map(tags.map(tag => [tag.id, tag.label || tag.name]));
  const normalizedTag = tagDraft && {
    name: tagDraft.name.trim(), label: tagDraft.label.trim() || null, slug: tagDraft.slug.trim(),
    sortOrder: Number(tagDraft.sortOrder), visible: tagDraft.visible,
  };
  const validTag = Boolean(normalizedTag && tagDraft?.sortOrder.trim() && normalizedTag.name && [...normalizedTag.name].length <= nameLimit
    && (!normalizedTag.label || [...normalizedTag.label].length <= nameLimit) && normalizedTag.slug.length <= slugLimit
    && validSlug.test(normalizedTag.slug) && Number.isInteger(normalizedTag.sortOrder)
    && normalizedTag.sortOrder >= 0 && normalizedTag.sortOrder <= sortLimit);
  const canWrite = tagsReady && !loadingTags && !loadingPosts && !mutating && !tagConflict;
  const postDirty = Boolean(postDraft && !sameTags(postDraft.post.tagIds, postDraft.tagIds));
  const editedTagId = tagDraft ? tagDraft.id ?? "" : undefined;

  useEffect(() => {
    if (editedTagId !== undefined) tagNameInput.current?.focus();
  }, [editedTagId]);

  function beginMutation() {
    const controller = mutationScope.current;
    if (!canWrite || mutationPending.current || !controller || controller.signal.aborted) return null;
    mutationPending.current = true;
    setMutating(true);
    return controller;
  }

  function endMutation(controller: AbortController) {
    mutationPending.current = false;
    if (!controller.signal.aborted) setMutating(false);
  }

  function send(path: string, method: "POST" | "PUT" | "DELETE", body: object, signal: AbortSignal) {
    return fetch(route + path, {
      method, signal, cache: "no-store",
      headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  function editTag(tag?: Tag) {
    setTagDraft(tag ? tagDraftFor(tag) : emptyTag);
    setTagError("");
    setTagNotice("");
  }

  function updateTagDraft(changes: Partial<TagDraft>) {
    setTagDraft(current => current && { ...current, ...changes });
  }

  async function saveTag(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tagDraft || !normalizedTag || !validTag) return;
    const controller = beginMutation();
    if (!controller) return;
    setTagError("");
    setTagNotice("");
    try {
      const existing = tagDraft.id;
      const response = await send(
        existing ? `/tags/${encodeURIComponent(existing)}` : "/tags",
        existing ? "PUT" : "POST",
        existing ? { ...normalizedTag, expectedRevision: tagDraft.revision } : normalizedTag,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const message = await failureMessage(response);
        if (controller.signal.aborted) return;
        const conflict = existing && (message === staleTag || message === missingTag || (!message && response.status === 409));
        if (conflict) setTagConflict(true);
        setTagError(message || (conflict ? staleTag : "Could not save the website tag."));
        return;
      }
      const tag = await json<Tag>(response);
      if (controller.signal.aborted) return;
      setTags(current => orderedTags([...current.filter(item => item.id !== tag.id), tag]));
      setTagDraft(null);
      setTagNotice("Website tag saved.");
    } catch {
      if (!controller.signal.aborted) setTagError("Could not save the website tag.");
    } finally {
      endMutation(controller);
    }
  }

  async function deleteTag(tag: Tag) {
    if (!window.confirm(`${t("Delete this website tag and remove it from its posts?")} ${tag.name}`)) return;
    const controller = beginMutation();
    if (!controller) return;
    setTagError("");
    setTagNotice("");
    try {
      const response = await send(`/tags/${encodeURIComponent(tag.id)}`, "DELETE", { expectedRevision: tag.revision }, controller.signal);
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const message = await failureMessage(response);
        if (controller.signal.aborted) return;
        const conflict = message === staleTag || message === missingTag || (!message && response.status === 409);
        if (conflict) setTagConflict(true);
        setTagError(message || (conflict ? staleTag : "Could not delete the website tag."));
        return;
      }
      const withoutTag = (ids: string[]) => ids.filter(id => id !== tag.id);
      setTags(current => current.filter(item => item.id !== tag.id));
      setTagDraft(current => current?.id === tag.id ? null : current);
      setPage(current => ({ ...current, posts: current.posts.map(post => ({ ...post, tagIds: withoutTag(post.tagIds) })) }));
      setPostDraft(current => current && {
        post: { ...current.post, tagIds: withoutTag(current.post.tagIds) }, tagIds: withoutTag(current.tagIds),
      });
      setTagNotice("Website tag deleted.");
    } catch {
      if (!controller.signal.aborted) setTagError("Could not delete the website tag.");
    } finally {
      endMutation(controller);
    }
  }

  function searchPosts(query: string) {
    postRequest.current?.abort();
    setPostDraft(null);
    setPostNotice("");
    setPostConflict(false);
    setLoadingPosts(true);
    setPage({ posts: [], nextOffset: null });
    setSearch({ query, offset: 0 });
  }

  async function savePostTags(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!postDraft || !postDirty || postConflict || postDraft.tagIds.length > maxPostTags) return;
    const controller = beginMutation();
    if (!controller) return;
    const { post, tagIds } = postDraft;
    setPostError("");
    setPostNotice("");
    try {
      const response = await send(`/taggable-posts/${encodeURIComponent(post.id)}`, "PUT", {
        publicationId: post.publicationId, expectedTagIds: post.tagIds, tagIds,
      }, controller.signal);
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const message = await failureMessage(response);
        if (controller.signal.aborted) return;
        if (message === missingPost || (!message && response.status === 404)) {
          searchPosts(search.query);
          setPostNotice("This post is no longer available to tag.");
          return;
        }
        if (response.status === 409) setPostConflict(true);
        setPostError(message || (response.status === 409 ? stalePost : "Could not save post tags."));
        return;
      }
      const data = await json<{ tagIds: string[] }>(response);
      if (controller.signal.aborted) return;
      setPage(current => ({ ...current, posts: current.posts.map(item => item.id === post.id ? { ...item, tagIds: data.tagIds } : item) }));
      setPostDraft(null);
      setPostNotice("Post tags saved.");
    } catch {
      if (!controller.signal.aborted) setPostError("Could not save post tags.");
    } finally {
      endMutation(controller);
    }
  }

  return <section className="community-feed-edit-settings website-news-tag-settings" aria-label={t("Website News tags")}>
    <h3>{t("Website News tags")}</h3>
    <p>{t("Create website tags and apply them to imported posts.")}</p>
    <section aria-label={t("Custom website tags")} aria-busy={loadingTags || mutating}>
      <h4>{t("Custom website tags")}</h4>
      {loadingTags && <p role="status">{t("Loading website tags…")}</p>}
      {tagError && <p role="alert">{t(tagError)}</p>}
      {tagNotice && <p role="status">{t(tagNotice)}</p>}
      {(tagConflict || (!tagsReady && tagError)) && <button className="button button-secondary" type="button"
        disabled={loadingTags || mutating} onClick={() => setTagReload(value => value + 1)}>{t("Reload website tags")}</button>}
      {tagsReady && <>
        {tags.length ? <ul className="community-upcoming-list">
          {tags.map(tag => <li className="community-upcoming-item" key={tag.id}>
            <div>
              <strong>{tag.name}</strong>
              <p>{tag.label && tag.label !== tag.name ? <>{tag.label} · </> : null}<code>{tag.slug}</code> · {tag.sortOrder}</p>
              {!tag.visible && <p>{t("Hidden from visitors")}</p>}
            </div>
            <div className="form-actions">
              <button className="button button-secondary" type="button" disabled={!canWrite}
                aria-label={`${t("Edit website tag")} ${tag.name}`} onClick={() => editTag(tag)}>{t("Edit")}</button>
              <button className="button button-secondary" type="button" disabled={!canWrite}
                aria-label={`${t("Delete website tag")} ${tag.name}`} onClick={() => void deleteTag(tag)}>{t("Delete")}</button>
            </div>
          </li>)}
        </ul> : <p>{t("No custom website tags yet.")}</p>}
        {!tagDraft && <button className="button button-secondary" type="button" disabled={!canWrite}
          onClick={() => editTag()}>{t("Create website tag")}</button>}
        {tagDraft && <form className="community-post-edit-form" onSubmit={event => void saveTag(event)}>
          <fieldset disabled={!canWrite}>
            <legend>{t(tagDraft.id ? "Edit website tag" : "Create website tag")}</legend>
            <label>{t("Tag name")}
              <input ref={tagNameInput} value={tagDraft.name} required maxLength={nameLimit * 2}
                onChange={event => {
                  const name = event.target.value;
                  setTagDraft(current => current && { ...current, name, slug: current.slugCustomized ? current.slug : slugFromTitle(name) });
                }} />
            </label>
            <label>{t("Public tag label")}
              <input value={tagDraft.label} maxLength={nameLimit * 2}
                onChange={event => updateTagDraft({ label: event.target.value })} />
            </label>
            <label>{t("Tag URL suffix")}
              <input value={tagDraft.slug} required pattern={slugPattern} maxLength={slugLimit} spellCheck={false}
                onChange={event => updateTagDraft({ slug: event.target.value, slugCustomized: true })} />
            </label>
            <p>{t("Use lowercase letters, numbers, and hyphens for the URL suffix.")}</p>
            <label>{t("Tag sort order")}
              <input type="number" min={0} max={sortLimit} step={1} value={tagDraft.sortOrder} required
                onChange={event => updateTagDraft({ sortOrder: event.target.value })} />
            </label>
            <label className="website-news-tag-checkbox">
              <input type="checkbox" checked={tagDraft.visible} onChange={event => updateTagDraft({ visible: event.target.checked })} />
              <span>{t("Show tag to visitors")}</span>
            </label>
          </fieldset>
          <div className="form-actions">
            <button className="button button-primary" type="submit" disabled={!canWrite || !validTag}>{t("Save website tag")}</button>
            <button className="button button-secondary" type="button" disabled={mutating}
              onClick={() => setTagDraft(null)}>{t("Cancel website tag edit")}</button>
          </div>
        </form>}
      </>}
    </section>
    <section aria-label={t("Tag imported posts")} aria-busy={loadingPosts || mutating}>
      <h4>{t("Tag imported posts")}</h4>
      <form className="community-post-edit-form" onSubmit={event => {
        event.preventDefault();
        if (!mutating) searchPosts(queryInput.trim());
      }}>
        <label>{t("Search imported posts")}
          <input type="search" value={queryInput} maxLength={searchLimit} disabled={mutating}
            onChange={event => setQueryInput(event.target.value)} />
        </label>
        <div className="form-actions">
          <button className="button button-secondary" type="submit" disabled={mutating}>{t("Search posts")}</button>
        </div>
      </form>
      {loadingPosts && <p role="status">{t("Loading imported posts…")}</p>}
      {postError && <p role="alert">{t(postError)}</p>}
      {postNotice && <p role="status">{t(postNotice)}</p>}
      {postError && <button className="button button-secondary" type="button" disabled={loadingPosts || mutating}
        onClick={() => searchPosts(search.query)}>{t("Reload imported posts")}</button>}
      {!loadingPosts && !postError && !page.posts.length && <p>{t("No eligible imported posts found.")}</p>}
      {page.posts.length > 0 && <ul className="community-upcoming-list">
        {page.posts.map(post => {
          const title = post.title || t("Untitled post");
          const names = post.tagIds.flatMap(id => tagNames.get(id) ?? []);
          const editing = postDraft?.post.id === post.id && postDraft.post.publicationId === post.publicationId ? postDraft : null;
          return <li className="community-upcoming-item" key={post.id}>
            <div>
              <strong>{title}</strong>
              <p>{post.groupName} · <time dateTime={post.publishedAt}>{new Date(post.publishedAt).toLocaleString()}</time></p>
              {names.length > 0 && <p>{names.join(", ")}</p>}
            </div>
            <button className="button button-secondary" type="button" disabled={!canWrite || postConflict || !tags.length}
              aria-expanded={Boolean(editing)}
              aria-label={`${t("Edit tags for")} ${title}`} onClick={() => {
                setPostDraft({ post, tagIds: post.tagIds });
                setPostNotice("");
                setPostError("");
              }}>{t("Edit post tags")}</button>
            {editing && <form className="community-post-edit-form website-news-post-tags" onSubmit={event => void savePostTags(event)}>
              <fieldset disabled={!canWrite || postConflict}>
                <legend>{t("Website tags for")} {title}</legend>
                {tags.map(tag => {
                  const selected = editing.tagIds.includes(tag.id);
                  return <label className="website-news-tag-checkbox" key={tag.id}>
                    <input type="checkbox" checked={selected} disabled={!selected && editing.tagIds.length >= maxPostTags}
                      onChange={() => setPostDraft(current => current && {
                        ...current, tagIds: selected ? current.tagIds.filter(id => id !== tag.id) : [...current.tagIds, tag.id],
                      })} />
                    <span>{tag.label || tag.name}{!tag.visible && <> · {t("Hidden from visitors")}</>}</span>
                  </label>;
                })}
              </fieldset>
              <div className="form-actions">
                <button className="button button-primary" type="submit" disabled={!canWrite || postConflict || !postDirty}>
                  {t("Save post tags")}
                </button>
                <button className="button button-secondary" type="button" disabled={mutating}
                  onClick={() => setPostDraft(null)}>{t("Cancel post tag edit")}</button>
              </div>
            </form>}
          </li>;
        })}
      </ul>}
      {page.nextOffset !== null && <button className="button button-secondary" type="button" disabled={loadingPosts || mutating || postConflict}
        onClick={() => {
          if (page.nextOffset !== null) setSearch({ ...search, offset: page.nextOffset });
        }}>{t("Load more imported posts")}</button>}
    </section>
  </section>;
}

export function WebsiteNewsTagSettings(props: Props) {
  return <WebsiteNewsTagSettingsLocation key={props.departmentId} {...props} />;
}
