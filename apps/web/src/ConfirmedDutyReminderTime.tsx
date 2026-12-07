import { formatUserDate } from "./date-format";
import { translate } from "./i18n";

export function ConfirmedDutyReminderTime({ sentAt }: { sentAt?: string }) {
  if (!sentAt) return null;
  return <small><time dateTime={sentAt}>
    {translate("events.confirmedDutyReminderSentAt").replace("{time}", formatUserDate(sentAt, true))}
  </time></small>;
}
