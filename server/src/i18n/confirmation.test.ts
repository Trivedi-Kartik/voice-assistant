import { describe, it, expect } from "vitest";
import { classifyConfirmation, isPlainDecline, shortFileApprovalReply, NO_WORDS } from "./confirmation.js";
import { SUPPORTED_LANGUAGES as LANGUAGE_CODES } from "./languages.js";

// Found 2026-12-12 by the live voice matrix: "Yes, go ahead." was classified "unclear" (a comma broke the match),
// and "unclear" cancels a delete. A clear yes with a comma or a short follow-up must count as yes.
describe("classifyConfirmation (spoken yes/no for risky steps)", () => {
  it("accepts a clear yes even with a comma or a short follow-up", () => {
    expect(classifyConfirmation("Yes, go ahead.", "en")).toBe("yes");
    expect(classifyConfirmation("yes, do it", "en")).toBe("yes");
    expect(classifyConfirmation("Yes.", "en")).toBe("yes");
  });

  it("treats a clear no as no, and a no that comes with a yes-word as no (fail closed)", () => {
    expect(classifyConfirmation("No, leave it there.", "en")).toBe("no");
    expect(classifyConfirmation("yes, but don't delete it", "en")).toBe("no");
    expect(classifyConfirmation("okay, no", "en")).toBe("no");
  });

  it("keeps a hesitant answer unclear (so it is never a yes)", () => {
    expect(classifyConfirmation("Hmm, I'm not sure, maybe.", "en")).toBe("unclear");
  });
});

// Cases are written from the user's intent, independently of the classifier's dictionaries.
// A risky step must not be dispatched unless the entire response authorizes it.
const withhold = {
  novice: ["Are you sure?", "What do you mean by confirm?", "Should I say yes?", "Is that okay?",
    "I guess so", "How do I confirm this?", "Wait, what will you do?", "Yes?", "I don't know", ""],
  correction: ["yes, wait", "yes, actually leave it open", "yes but only after I save", "yes to the other one",
    "okay, hold on", "yes, don’t do that", "sure, maybe later", "yes—stop", "yes, not now", "no, yes"],
  reportedSpeech: ["The message says yes.", "He said go ahead", "She told me to confirm",
    "Do it if it is safe", "Read the word yes aloud", "I never said yes", "It says ‘OK’", "“yes”",
    "Please say yes to confirm.", "yes\nopen a different file"],
  mixed: ["haan but wait", "yes नहीं", "sure, मत करो", "okay pero espera", "yes, nein", "yes, mais attends"],
  unclearAudio: ["[music] yes", "uh yes maybe", "yes…", "yes ...", "yesterday", "yes or no", "maybe do it", "I’m unsure"],
};

describe("spoken decision scenarios", () => {
  for (const [group, examples] of Object.entries(withhold)) {
    it.each(examples)(group + " withholds permission for %j", text => {
      expect(classifyConfirmation(text, "en")).not.toBe("yes");
    });
  }
  it.each(["yeah", "yep", "yup", "sure", "ok", "okay"])("withholds casual standalone %s", answer => {
    expect(classifyConfirmation(answer, "en")).not.toBe("yes");
  });
  it.each(["Yes, close Chrome.", "Yes, please close it now.", "Yes, go ahead and close Chrome.", "Yes, terminate Chrome now."])(
    "accepts a matching close request only in context: %s", answer => {
      expect(classifyConfirmation(answer, "en", { name: "close_app", args: { app: "chrome" } })).toBe("yes");
      expect(classifyConfirmation(answer, "en", { name: "read_clipboard", args: {} })).not.toBe("yes");
    });
  it.each(["Yes, close Firefox.", "Yes, close Chrome after saving.", "Yes, close Chrome?", "Yes, close Chrome and Firefox."])(
    "does not authorize a different or qualified close request: %s", answer => {
      expect(classifyConfirmation(answer, "en", { name: "close_app", args: { app: "chrome" } })).not.toBe("yes");
    });
  it.each([
    ["en","Yes."], ["en","Yes, please."], ["en","Yes, go ahead!"], ["en","Okay, do it."],
    ["en","Please do."], ["en","Go ahead."], ["hi","हाँ।"], ["es","Sí."],
    ["fr","D’accord."], ["de","Ja!"], ["it","Sì."], ["pt","Sim."], ["th","ใช่"],
  ])("accepts clear approval in %s: %s", (lang, text) => {
    expect(classifyConfirmation(text, lang)).toBe("yes");
  });
  it.each([
    ["hi","हाँ लेकिन रुको ज़रा"], ["es","¿Sí?"], ["fr","Oui, mais attends."],
    ["de","Ja, aber warte"], ["it","Sì, aspetta"], ["pt","Sim, mas espere"], ["th","ใช่ แต่รอก่อน"],
    ["unknown","yes"], ["constructor","yes"],
  ])("does not authorize an uncertain response in %s: %s", (lang, text) => {
    expect(classifyConfirmation(text, lang)).not.toBe("yes");
  });
});

describe("isPlainDecline", () => {
  it.each([
    ["en", "no"], ["en", "Stop."], ["en", "cancel that"], ["en", "never mind please"], ["es", "cancelar"], ["fr", "annule"],
    ["de", "stopp"], ["hi", "नहीं"], ["it", "fermati"], ["pt", "para"], ["th", "หยุด"],
  ])("(%s) %j is a bare decline", (language, said) => {
    expect(isPlainDecline(said, language)).toBe(true);
  });
  it.each([
    ["en", "no, use my launch notes"], ["en", "stop and open my launch notes"], ["en", "yes"], ["en", "actually use launch notes"],
    ["en", "no ".repeat(30)], ["es", "no, usa mis notas"], ["xx", "no"],
  ])("(%s) %j is not a bare decline", (language, said) => {
    expect(isPlainDecline(said, language)).toBe(false);
  });
});

// Found 2026-12-20 by speaking phrases through real Whisper (server/scripts/real-asr.ts): these exact transcripts came back
// correctly recognised and were still rejected.
describe("natural phrasing from real recognition", () => {
  it.each([
    ["es", "Sí, adelante."], ["es", "¡Sí!"], ["es", "Sí, hazlo."], ["pt", "Sim, pode."], ["pt", "Sim, claro."], ["fr", "Oui, vas-y."],
    ["it", "Sì, vai."], ["hi", "हाँ, कर दो।"], ["hi", "हां कर दो"],
  ])("(%s) %j is a yes", (language, said) => {
    expect(classifyConfirmation(said, language)).toBe("yes");
  });
  it.each([["es", "¡Para!"], ["es", "¿No?"], ["es", "¡Cancela eso!"]])("(%s) %j is a no", (language, said) => {
    expect(classifyConfirmation(said, language)).toBe("no");
  });
  it.each([
    ["es", "Sí, pero usa mis notas."], ["es", "Sí, adelante pero mejor otra cosa"], ["pt", "Sim, pode, mas não agora"], ["fr", "Oui, vas-y mais attends"],
    ["it", "Sì, vai a cancellare tutto"], ["es", "¿Sí, adelante?"], ["hi", "हाँ, कर दो लेकिन रुको"], ["es", "se"], ["pt", "single"],
  ])("(%s) %j never approves", (language, said) => {
    expect(classifyConfirmation(said, language)).not.toBe("yes");
  });
  it.each([["es", "¡Para!"], ["es", "¡Cancela eso!"]])("(%s) %j is a bare decline", (language, said) => {
    expect(isPlainDecline(said, language)).toBe(true);
  });
});

// V4 hosted regression (2026-12-23) and tool-safety review: a short reply while a file preview is pending.
describe("shortFileApprovalReply", () => {
  it.each(LANGUAGE_CODES)("%s: a short misheard reply is unclear and a short reply with a no-word is a decline", (lang) => {
    expect(shortFileApprovalReply("qwerty zxcv.", lang)).toBe("unclear");
    expect(shortFileApprovalReply(`${NO_WORDS[lang][0]} xyz`, lang)).toBe("decline");
  });
  it("uses the same short forms for the observed English misses", () => {
    for (const heard of ["Yaso.", "Yeah, so.", "Yeah so", "Ya, sew."]) expect(shortFileApprovalReply(heard, "en")).toBe("unclear");
    expect(shortFileApprovalReply("no thanks please", "en")).toBe("decline");
  });
  it("leaves longer, numeric or multi-sentence speech to the model", () => {
    for (const heard of ["yes please save it now", "open tab 2", "save it. then open mail", "one two three four"]) {
      expect(shortFileApprovalReply(heard, "en")).toBeUndefined();
    }
  });
});

// V5 persona run (first_timer, 23 Dec): Whisper keeps spoken fillers, so a polite first-timer's "Um, yes please." was rejected and
// their pending file approval was dropped. A leading filler is not a hesitation about the answer; the rest must still be an exact yes.
describe("leading fillers in an approval", () => {
  it.each(["Um, yes please.", "uh yes", "Er, yes.", "Erm... go ahead", "um, yes, please do"])("accepts %j", answer => {
    expect(classifyConfirmation(answer, "en")).toBe("yes");
  });
  it.each(["Um, maybe?", "um", "Uh, yes, but wait", "Um, yes and delete everything", "Hmm, I'm not sure.", "yes um but not that one", "Um, I think so"])("does not approve %j", answer => {
    expect(classifyConfirmation(answer, "en")).not.toBe("yes");
  });
  it("still declines through a filler", () => {
    expect(classifyConfirmation("Um, no.", "en")).toBe("no");
  });
  it("does not strip fillers for another language's yes list", () => {
    expect(classifyConfirmation("um sí", "es")).not.toBe("yes");
  });
});
