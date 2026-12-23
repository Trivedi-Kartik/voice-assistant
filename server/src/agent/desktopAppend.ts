const filename = String.raw`(?<stem>[a-z0-9][a-z0-9_-]{0,79})(?<extension>\.txt|\s+dot\s+(?:txt|text))`;
const appendTo = new RegExp(`^(?:append|add) (?<content>.+?) to ${filename} on my desktop$`, "i");
const appendIn = new RegExp(`^in ${filename} on my desktop,? (?:append|add) (?<content>.+)$`, "i");
const useInstead = new RegExp(`^use ${filename}(?: on my desktop)?$`, "i");

function exactFilename(stem: string, extension: string): string {
  return `${stem}${extension.startsWith(".") ? extension : ".txt"}`;
}

function clean(utterance: string): string {
  return utterance.trim().replace(/[.!]$/, "").replace(/\s+/g, " ");
}

function desktopAppend(utterance: string): { content: string; name: string } | undefined {
  const text = clean(utterance);
  if (text.length > 512) return undefined;
  const fields = appendTo.exec(text)?.groups ?? appendIn.exec(text)?.groups;
  if (!fields) return undefined;
  const { content, stem, extension } = fields;
  // Leave compound commands with explicit follow-up actions on the ordinary tool loop.
  if (/\b(?:and then|and (?:remind|set|send|open|save|write|delete|replace|move|copy|close|create))\b/i.test(content) || /[.!?;]/.test(content)) return undefined;
  return { content, name: exactFilename(stem, extension) };
}

export function isStandaloneDesktopAppend(utterance: string, language: string): boolean {
  return language === "en" && desktopAppend(utterance) !== undefined;
}

export function isDesktopAppendWithReminder(utterance: string, language: string): boolean {
  if (language !== "en") return false;
  const combined = /^(.*?)(?:,)? and remind me (?:in|at) .+$/i.exec(clean(utterance));
  return combined !== null && desktopAppend(combined[1]) !== undefined;
}

export function redirectedAppendName(utterance: string, originalContent: string): string | undefined {
  const prefix = /^(?:actually,?|(?:yes,? )?but|no,?)(?:\s+)/i;
  const correction = clean(utterance);
  if (!prefix.test(correction) || !/ instead$/i.test(correction)) return undefined;
  const replacement = correction.replace(prefix, "").replace(/ instead$/i, "");
  const use = useInstead.exec(replacement);
  if (use) return exactFilename(use[1], use[2]);
  const restated = desktopAppend(replacement);
  if (restated && clean(restated.content).toLowerCase() === clean(originalContent).toLowerCase()) return restated.name;
  return undefined;
}
