export function isPastorServiceRole(name: string) {
  const role = name.normalize("NFC").trim().replace(/\s+/gu, " ");
  return /^(?:(?:gast[ -]?|gemeinde[ -]?|jugend[ -]?)?(?:pastor|pfarrer)(?:[/:*]?in|\(in\))?|(?:lead|senior|assistant|associate|guest|youth) pastor|pastore|pastora|pasteur(?:e)?|ministre)$/iu.test(role);
}
