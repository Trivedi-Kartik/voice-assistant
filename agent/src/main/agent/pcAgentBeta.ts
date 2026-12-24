// Karvix 2 PC agent beta switch (docs/plans/2026-12-12-restore-computer-use-default.md). On by default since 2026-12-24:
// most users never open Settings. computer_use_task stays available beside it, behind its own screen grant. When on, this
// build announces "pc_agent" and the server also offers pc_task. Pure on purpose (no Electron import) for plain node tests.
export const PC_AGENT_FEATURE = "pc_agent";
// Device opt-in, independent of the PC agent beta.
export const SCREEN_OK_FEATURE = "screen_ok";
// Announced with the PC agent beta only. The server then sends writePreview on file_write actions; an older server never does,
// so the device keeps today's behaviour with it.
export const WRITE_PREVIEW_FEATURE = "write_preview";

// Never chosen means on. Once chosen, only an explicit true is on; anything corrupt is off.
export function normalizeBeta(value: unknown): boolean {
  return value === undefined || value === true;
}

// Real bug caught by the device tests. Missing and corrupt settings granted access.
export function screenPermissionOn(value: unknown): boolean {
  return value === true;
}

// Older servers use assistant_audio to recognize clients that enforce screen
// permission. Keep that signal and explicitly opt out of server speech.
export function clientFeatures(beta: boolean, screenOk: boolean): string[] {
  const features = ["assistant_audio", "local_tts"];
  if (beta) features.push(PC_AGENT_FEATURE, WRITE_PREVIEW_FEATURE);
  if (screenOk) features.push(SCREEN_OK_FEATURE);
  return features;
}
