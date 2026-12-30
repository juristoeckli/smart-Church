import { useEffect, useState } from "react";

type Selection = { id: string; revision?: string };

// Keep the reviewed selection across focus and realtime reloads, but never across forms.
export function useServiceTemplateReview(form: object, calendarId: string | undefined, enabled: boolean, template?: Selection) {
  const [reviewed, setReviewed] = useState<{ form: object; calendarId?: string; id?: string; revision?: string }>();
  const current = reviewed?.form === form && reviewed.calendarId === calendarId;
  const id = template?.id;
  const revision = template?.revision;
  useEffect(() => {
    if (!enabled) setReviewed(undefined);
    else if (!current) setReviewed({ form, calendarId, id, revision });
  }, [current, enabled, form, calendarId, id, revision]);
  return {
    changed: enabled && current && (reviewed.id !== id || reviewed.revision !== revision),
    reset: () => setReviewed(undefined),
  };
}
