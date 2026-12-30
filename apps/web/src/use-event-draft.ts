import { useLayoutEffect } from "react";

export type EventDraftRef = { current: "saving" | "unsaved" | undefined };

export function useEventDraft(draftState: EventDraftRef | undefined, keepDraft: boolean, saving: boolean) {
  useLayoutEffect(() => {
    if (!keepDraft) return;
    if (draftState) draftState.current = saving ? "saving" : "unsaved";
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      if (draftState) draftState.current = undefined;
      window.removeEventListener("beforeunload", warn);
    };
  }, [draftState, keepDraft, saving]);
}
