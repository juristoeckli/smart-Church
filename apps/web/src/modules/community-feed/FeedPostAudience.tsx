import { useState, type FormEvent } from "react";
import type { PostAudienceLimit, PostVisibility } from "./GroupSubscriptions";

export function FeedPostAudience({ visibility, maximum, publicGroup, canChange, save, t }: {
  visibility: PostVisibility;
  maximum: PostAudienceLimit;
  publicGroup: boolean;
  canChange: boolean;
  save: (visibility: PostVisibility) => Promise<void>;
  t: (message: string) => string;
}) {
  const [draft, setDraft] = useState(visibility);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const locationAllowed = maximum === "location" || visibility === "location";
  const followAllowed = maximum === "location" || visibility === "group";
  const validChange = draft !== visibility && (draft !== "location" || locationAllowed) && (draft !== "group" || followAllowed);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canChange || busy || !validChange) return;
    setBusy(true);
    setError("");
    try {
      await save(draft);
    } catch (reason) {
      setError(reason instanceof Error ? t(reason.message) : t("Could not update the post audience."));
    } finally {
      setBusy(false);
    }
  }

  if (!canChange) return <p className="community-post-audience-summary">
    {visibility === "members" ? t("Visible to group members")
      : visibility === "group" ? t("Follows group visibility") : t("Visible to everyone at this location")}
  </p>;

  return <form className="community-post-audience-form" onSubmit={event => void submit(event)}>
    <label>{t("Post audience")}
      <select value={draft} disabled={busy} onChange={event => setDraft(event.target.value as PostVisibility)}>
        <option value="location" disabled={!locationAllowed}>{t("Everyone in this location")}</option>
        <option value="group" disabled={!followAllowed}>{t("Follow group visibility")}</option>
        <option value="members">{t("Group members only")}</option>
      </select>
    </label>
    <button className="button button-secondary" type="submit" disabled={busy || !validChange}>
      {busy ? t("Saving…") : t("Save audience")}
    </button>
    {draft === "group" && publicGroup && <p>{t("Anyone with the link can read this post while the group is public.")}</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
