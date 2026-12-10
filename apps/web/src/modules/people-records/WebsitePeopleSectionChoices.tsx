import { useEffect, useState, type FormEvent } from "react";

type ManagedRole = { kind: "managed"; roleId: string };
type LegacyRole = { kind: "legacy"; roleKey: string };
type Role = ManagedRole | LegacyRole;
type RoleChoice = Role & { label: string };
type RoleApproval = Role & { groupId: string };
export type PeopleSectionSelection = { mode: "cards"; cardIds: string[] }
  | { mode: "tag"; tagId: string }
  | { mode: "role"; approval: RoleApproval };
type PersonCard = { id: string; firstName: string; lastName: string };
type Topic = { id: string; label: string };
type Group = { groupId: string; name: string; roles: RoleChoice[] };
type Search = { q: string; offset: number; previous: number[] };
type Choices = { cards: PersonCard[]; tags: Topic[]; nextOffset: number | null } | { groups: Group[]; nextOffset: number | null };
type Translate = (message: string) => string;
type Props = {
  departmentId: string;
  selection: PeopleSectionSelection;
  onChange: (value: PeopleSectionSelection) => void;
  t: Translate;
};

const base = "/api/modules/people-records/website-people";
const initialSearch: Search = { q: "", offset: 0, previous: [] };
const maxCards = 100;

function roleKey(role: Role) {
  return role.kind === "managed" ? "managed:" + role.roleId : "legacy:" + role.roleKey;
}

function initialSelection(mode: PeopleSectionSelection["mode"]): PeopleSectionSelection {
  if (mode === "tag") return { mode, tagId: "" };
  if (mode === "role") return { mode, approval: { groupId: "", kind: "legacy", roleKey: "" } };
  return { mode, cardIds: [] };
}

export function validPeopleSectionSelection(selection: PeopleSectionSelection) {
  if (selection.mode === "cards") return selection.cardIds.length > 0;
  if (selection.mode === "tag") return Boolean(selection.tagId);
  return Boolean(selection.approval.groupId && (selection.approval.kind === "managed"
    ? selection.approval.roleId : selection.approval.roleKey));
}

export function WebsitePeopleSectionChoices({ departmentId, selection, onChange, t }: Props) {
  const [search, setSearch] = useState<Search>(initialSearch);
  const [query, setQuery] = useState("");
  const [choices, setChoices] = useState<Choices | null>(null);
  const [error, setError] = useState(false);
  const [knownCards, setKnownCards] = useState<Record<string, string>>({});
  const [candidate, setCandidate] = useState("");
  const mode = selection.mode;

  useEffect(() => {
    const controller = new AbortController();
    setChoices(null);
    setError(false);
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    const path = mode === "role" ? "/source-groups" : "/sections/choices";
    void fetch(base + path + "?" + params, {
      signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
    }).then(async response => {
      if (!response.ok) throw new Error("Could not load People section choices.");
      const data = await response.json() as Choices;
      if (controller.signal.aborted) return;
      setChoices(data);
      if ("cards" in data) {
        setKnownCards(current => ({ ...current, ...Object.fromEntries(
          data.cards.map(card => [card.id, card.firstName + " " + card.lastName]),
        ) }));
      }
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [departmentId, mode, search]);

  function searchChoices(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCandidate("");
    setSearch({ q: query.trim(), offset: 0, previous: [] });
  }

  function changeMode(value: PeopleSectionSelection["mode"]) {
    setSearch(initialSearch);
    setQuery("");
    setCandidate("");
    onChange(initialSelection(value));
  }

  const cards = choices && "cards" in choices ? choices.cards : [];
  const tags = choices && "tags" in choices ? choices.tags : [];
  const groups = choices && "groups" in choices ? choices.groups : [];
  const previous = search.previous.at(-1);
  const next = choices?.nextOffset;
  const sourceGroup = selection.mode === "role" ? groups.find(group => group.groupId === selection.approval.groupId) : undefined;

  return <>
    <label>{t("How to choose people")}
      <select value={mode} onChange={event => changeMode(event.target.value as PeopleSectionSelection["mode"])}>
        <option value="cards">{t("Choose individual cards")}</option>
        <option value="tag">{t("Choose by website tag")}</option>
        <option value="role">{t("Choose by group role")}</option>
      </select>
    </label>
    {mode !== "tag" && <form className="community-inline-actions" onSubmit={searchChoices}>
      <label>{t(mode === "role" ? "Search source groups" : "Search published person cards")}
        <input value={query} type="search" maxLength={120} onChange={event => setQuery(event.target.value)} />
      </label>
      <button type="submit">{t("Search")}</button>
    </form>}
    {error && <p role="alert">{t("Could not load People section choices.")}</p>}
    {!choices && !error && <p role="status">{t("Loading People section choices…")}</p>}
    {selection.mode === "cards" && <>
      <ul>{selection.cardIds.map((id, index) => <li key={id}>
        <span data-no-translate>{knownCards[id] ?? t("Selected person card")}</span>{" "}
        <button type="button" disabled={index === 0} onClick={() => {
          const reordered = [...selection.cardIds];
          [reordered[index - 1], reordered[index]] = [reordered[index], reordered[index - 1]];
          onChange({ ...selection, cardIds: reordered });
        }}>{t("Move up")}</button>{" "}
        <button type="button" disabled={index === selection.cardIds.length - 1} onClick={() => {
          const reordered = [...selection.cardIds];
          [reordered[index], reordered[index + 1]] = [reordered[index + 1], reordered[index]];
          onChange({ ...selection, cardIds: reordered });
        }}>{t("Move down")}</button>{" "}
        <button type="button" onClick={() => onChange({ ...selection, cardIds: selection.cardIds.filter(value => value !== id) })}>
          {t("Remove person card")}
        </button>
      </li>)}</ul>
      <label>{t("Published person card")}
        <select value={candidate} disabled={selection.cardIds.length >= maxCards} onChange={event => setCandidate(event.target.value)}>
          <option value="">{t("Choose a person card")}</option>
          {cards.filter(card => !selection.cardIds.includes(card.id)).map(card =>
            <option key={card.id} value={card.id} data-no-translate>{card.firstName} {card.lastName}</option>)}
        </select>
      </label>
      <button type="button" disabled={!candidate || selection.cardIds.length >= maxCards} onClick={() => {
        onChange({ ...selection, cardIds: [...selection.cardIds, candidate] });
        setCandidate("");
      }}>{t("Add person card")}</button>
    </>}
    {selection.mode === "tag" && <label>{t("Website tag")}
      <select value={selection.tagId} onChange={event => onChange({ ...selection, tagId: event.target.value })}>
        <option value="">{t("Choose a public tag")}</option>
        {selection.tagId && !tags.some(tag => tag.id === selection.tagId)
          && <option value={selection.tagId}>{t("Unavailable website tag")}</option>}
        {tags.map(tag => <option key={tag.id} value={tag.id} data-no-translate>{tag.label}</option>)}
      </select>
    </label>}
    {selection.mode === "role" && <>
      <label>{t("Source group")}
        <select value={selection.approval.groupId} onChange={event => onChange({ mode: "role", approval: {
          groupId: event.target.value, kind: "legacy", roleKey: "",
        } })}>
          <option value="">{t("Choose a group")}</option>
          {selection.approval.groupId && !sourceGroup && <option value={selection.approval.groupId}>{t("Selected source group")}</option>}
          {groups.map(group => <option key={group.groupId} value={group.groupId} data-no-translate>{group.name}</option>)}
        </select>
      </label>
      <label>{t("Source role")}
        <select value={roleKey(selection.approval)} disabled={!sourceGroup} onChange={event => {
          const role = sourceGroup?.roles.find(value => roleKey(value) === event.target.value);
          if (role?.kind === "managed") onChange({ mode: "role", approval: { groupId: selection.approval.groupId, kind: "managed", roleId: role.roleId } });
          else onChange({ mode: "role", approval: { groupId: selection.approval.groupId, kind: "legacy", roleKey: role?.roleKey ?? "" } });
        }}>
          <option value="legacy:">{t("Choose a role")}</option>
          {validPeopleSectionSelection(selection) && !sourceGroup?.roles.some(role => roleKey(role) === roleKey(selection.approval))
            && <option value={roleKey(selection.approval)}>{t("Selected source role")}</option>}
          {sourceGroup?.roles.map(role => <option value={roleKey(role)} key={roleKey(role)} data-no-translate>{role.label}</option>)}
        </select>
      </label>
    </>}
    {mode !== "tag" && <div className="community-inline-actions">
      {previous !== undefined && <button type="button" onClick={() => {
        setCandidate("");
        setSearch({ ...search, offset: previous, previous: search.previous.slice(0, -1) });
      }}>{t("Previous page")}</button>}
      {next != null && <button type="button" onClick={() => {
        setCandidate("");
        setSearch({ ...search, offset: next, previous: [...search.previous, search.offset] });
      }}>{t("Next page")}</button>}
    </div>}
  </>;
}
