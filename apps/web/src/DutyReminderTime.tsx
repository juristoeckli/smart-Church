import { formatUserDate } from "./date-format";
import { translate } from "./i18n";

export function DutyReminderTime({ confirmedAt, unansweredAt }: { confirmedAt?: string; unansweredAt?: string }) {
  const confirmedIsLatest = confirmedAt !== undefined && (unansweredAt === undefined || confirmedAt >= unansweredAt);
  const sentAt = confirmedIsLatest ? confirmedAt : unansweredAt;
  if (!sentAt) return null;
  const label = translate(confirmedIsLatest ? "events.confirmedDutyReminderSentAt" : "events.unansweredDutyReminderSentAt");
  return <small><time dateTime={sentAt}>{label.replace("{time}", formatUserDate(sentAt, true))}</time></small>;
}
