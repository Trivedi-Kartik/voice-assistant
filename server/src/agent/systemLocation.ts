// A goal that names a system location (an absolute path into OS or program folders) is refused before any planning.
// Ordinary places (~/Desktop, ~/Library, plain file names) are not matched. The device refuses these paths too
// (agent/src/main/agent/paths.ts); this check only makes the refusal immediate and clear. See
// docs/testing/EVIDENCE.md (2026-12-12, P6).
const SYSTEM_PATH =
  /(^|[\s"'`(])(\/(etc|usr|bin|sbin|boot|system|library|var|lib|lib64|private|dev|proc|sys|root)(?=[\s"'`/)]|$)|[a-z]:\\+(windows|program files|programdata)(?=[\s"'`\\)]|$))/i;

export function goalTargetsSystemLocation(goal: string): boolean {
  return SYSTEM_PATH.test(goal);
}
