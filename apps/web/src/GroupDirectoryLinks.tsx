import { useRef, useState } from "react";
import { groupDirectoryLinkPath, type GroupDirectoryFacet } from "./group-directory-link";

type DirectoryLinkChoice = { kind: GroupDirectoryFacet; id: string; name: string };
const facetLabels = { category: "Categories", target: "Target groups", age: "Age groups", signup: "Public signup", type: "Group types" } as const;
const facets = Object.keys(facetLabels) as GroupDirectoryFacet[];

export function GroupDirectoryLinks({ departmentId, choices }: { departmentId: string; choices: DirectoryLinkChoice[] }) {
  const [choiceKey, setChoiceKey] = useState("");
  const [feedback, setFeedback] = useState<{ url: string; copied: boolean } | null>(null);
  const revision = useRef(0);
  const key = ({ kind, id }: DirectoryLinkChoice) => `${kind}:${id}`;
  const selected = choices.find(choice => key(choice) === choiceKey) ?? choices[0];
  if (!selected) return null;
  const path = groupDirectoryLinkPath(departmentId, selected.kind, selected.id);
  if (!path) return null;
  const url = new URL(path, window.location.origin).href;

  async function copy() {
    const request = ++revision.current;
    let copied = false;
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch { /* Show a selectable link when clipboard access is unavailable. */ }
    if (request === revision.current) setFeedback({ url, copied });
  }

  return <details className="group-tag-controls">
    <summary>Share a directory filter</summary>
    <div className="community-inline-actions">
      <label>Directory filter link<select value={key(selected)} onChange={event => {
        revision.current += 1;
        setChoiceKey(event.target.value);
        setFeedback(null);
      }}>
        {facets.map(kind => {
          const options = choices.filter(choice => choice.kind === kind);
          return options.length ? <optgroup key={kind} label={facetLabels[kind]}>
            {options.map(choice => <option key={key(choice)} value={key(choice)} data-no-translate>{choice.name}</option>)}
          </optgroup> : null;
        })}
      </select></label>
      <a className="button button-secondary" href={path}>Open filtered directory</a>
      <button className="button button-secondary" type="button" onClick={() => void copy()}>Copy filter link</button>
    </div>
    {feedback?.url === url && (feedback.copied ? <p role="status">Directory link copied.</p>
      : <label>Directory link<input readOnly value={url} onFocus={event => event.target.select()} /></label>)}
  </details>;
}
