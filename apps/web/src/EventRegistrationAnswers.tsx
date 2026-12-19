import type { RegistrationQuestion } from "@smart-church/contracts";

export function RegistrationAnswers({ questions, prefix }: { questions: RegistrationQuestion[]; prefix: string }) {
  return <>{questions.map((question) => <label key={question.id}>
    {question.label}
    {question.type === "choice" ? <select name={prefix + question.id} required={question.required}>
      <option value="">—</option>
      {question.options?.map((option) => <option key={option} value={option}>{option}</option>)}
    </select> : <input name={prefix + question.id} maxLength={160} required={question.required} />}
  </label>)}</>;
}

export function readRegistrationAnswers(values: FormData, questions: RegistrationQuestion[], prefix: string) {
  return Object.fromEntries(questions.map(question => [question.id, String(values.get(prefix + question.id) ?? "")]));
}
