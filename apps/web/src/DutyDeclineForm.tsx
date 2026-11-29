import { useId, useState } from "react";
import { translate } from "./i18n";

export function DutyDeclineForm({ disabled, onCancel, onConfirm }: {
  disabled?: boolean;
  onCancel: () => void;
  onConfirm: (reason?: string) => Promise<boolean>;
}) {
  const help = useId();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = disabled || saving;

  async function submit() {
    if (busy) return;
    setSaving(true);
    try {
      if (await onConfirm(reason.trim() || undefined)) onCancel();
    } finally {
      setSaving(false);
    }
  }

  return <div className="duty-decline-form">
    <label>{translate("events.dutyDeclineReason")}<textarea rows={2} maxLength={500} value={reason} aria-describedby={help}
      onChange={event => setReason(event.currentTarget.value)} disabled={busy} /></label>
    <small id={help}>{translate("events.dutyDeclineVisibility")}</small>
    <div className="duty-decline-actions">
      <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>{translate("events.cancel")}</button>
      <button type="button" className="button button-primary" disabled={busy} onClick={() => void submit()}>{translate("overview.declineDuty")}</button>
    </div>
  </div>;
}
