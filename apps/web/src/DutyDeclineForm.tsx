import { useId, useState } from "react";
import { translate } from "./i18n";

type DutyCommentFormProps = {
  disabled?: boolean;
  onCancel: () => void;
  onConfirm: (reason?: string) => Promise<boolean>;
};

export function DutyDeclineForm(props: DutyCommentFormProps) {
  return <DutyCommentForm {...props} />;
}

export function DutyAcceptanceForm(props: DutyCommentFormProps) {
  return <DutyCommentForm {...props} confirming />;
}

function DutyCommentForm({ disabled, onCancel, onConfirm, confirming }: DutyCommentFormProps & { confirming?: boolean }) {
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
    <label>{translate(confirming ? "events.dutyConfirmationComment" : "events.dutyDeclineReason")}<textarea rows={2} maxLength={500} value={reason} aria-describedby={help}
      onChange={event => setReason(event.currentTarget.value)} disabled={busy} /></label>
    <small id={help}>{translate(confirming ? "events.dutyConfirmationVisibility" : "events.dutyDeclineVisibility")}</small>
    <div className="duty-decline-actions">
      <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>{translate("events.cancel")}</button>
      <button type="button" className="button button-primary" disabled={busy} onClick={() => void submit()}>{translate(confirming ? "overview.acceptDuty" : "overview.declineDuty")}</button>
    </div>
  </div>;
}
