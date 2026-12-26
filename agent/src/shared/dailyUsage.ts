export interface DailyUsage {
  day: string;
  turnCount: number;
  groqSttSeconds: number;
  groqTokensIn: number;
  groqTokensOut: number;
}

// Only forward validated totals to the renderer, even on mismatched server versions.
export function parseDailyUsage(raw: unknown): DailyUsage {
  if (!raw || typeof raw !== "object") throw new Error("invalid_usage");
  const {day, turnCount, groqSttSeconds, groqTokensIn, groqTokensOut} = raw as DailyUsage;
  if (typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day)
    || !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day
    || ![turnCount, groqSttSeconds, groqTokensIn, groqTokensOut].every(n => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error("invalid_usage");
  }
  return {day, turnCount, groqSttSeconds, groqTokensIn, groqTokensOut};
}
