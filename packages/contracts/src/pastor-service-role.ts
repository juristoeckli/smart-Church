export function isPastorServiceRole(name: string) {
  const role = name.normalize("NFC").trim().replace(/\s+/gu, " ")
    .replace(/ ?(?:# ?[1-9]\d?|\([1-9]\d?\)|[1-9]\d?)$/u, "");
  // Two titles and the separator can use at most three slashes (including gender suffixes).
  if (role.split(/[\/|]/u, 5).length === 5) return false;
  if (pastorTitle(role)) return true;
  // Require both translations to be explicit titles. A slash may also belong to "Pastor/in".
  for (const separator of role.matchAll(/[\/|]/gu)) {
    if (pastorTitle(role.slice(0, separator.index).trim()) &&
        pastorTitle(role.slice(separator.index + 1).trim())) return true;
  }
  return false;
}

function pastorTitle(role: string) {
  return /^(?:(?:gast[ -]?|gemeinde[ -]?|jugend[ -]?)?(?:pastor|pfarrer)(?:[/:*]?in|\(in\))?|(?:lead|senior|assistant|associate|guest|youth) pastor|pastore|pastora|pasteur(?:e)?|ministre)$/iu.test(role);
}
