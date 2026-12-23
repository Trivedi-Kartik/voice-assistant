const test = require("node:test");
const assert = require("node:assert/strict");
const { previewExcerpt } = require("../dist/main/agent/previewExcerpt.js");

test("invisible and bidi characters do not survive", () => {
  const bad = ["\u061C", "\u2060", "\u2061", "\u2064", "\u00AD", "\u180E", "\uFFF9", "\uFFFB", "\uFE00", "\uFE0F", "\u200B", "\u202E", "\u{E0041}", "\u{E007F}"];
  for (const ch of bad) {
    const out = previewExcerpt(`ab${ch}cd`);
    assert.equal(out, "ab cd", `U+${ch.codePointAt(0).toString(16)}`);
  }
  assert.equal(previewExcerpt("a\u{E0041}\u{E0042}\u{E0043}b"), "a b");
  assert.equal(previewExcerpt("ok \u202Etxt.exe"), "ok txt.exe");
});

const secrets = [
  ["Passwort: hunter2", "hunter2"], ["Kennwort = hunter2", "hunter2"], ["Geheimzahl 7391", "7391"],
  ["contraseña: x9y8z7", "x9y8z7"], ["clave abc123", "abc123"],
  ["mot de passe: x9y8z7", "x9y8z7"], ["mdp : zz99qq", "zz99qq"],
  ["parola d'ordine: x9y8z7", "x9y8z7"], ["codice segreto 5512", "5512"],
  ["senha: x9y8z7", "x9y8z7"], ["segredo qwerty1", "qwerty1"],
  ["पासवर्ड: x9y8z7", "x9y8z7"], ["पिन 4821", "4821"], ["गुप्त abc123", "abc123"],
  ["รหัสผ่าน x9y8z7", "x9y8z7"], ["พิน 4821", "4821"], ["ความลับ abc123", "abc123"],
  ["PIN 4821", "4821"], ["pin: 4821", "4821"], ["password hunter2", "hunter2"], ["cvv 123", "123"], ["otp 998877", "998877"],
  ["my code is 4821", "4821"], ["mon code est 4821", "4821"], ["mi código es 4821", "4821"], ["il codice è 4821", "4821"],
  ["meu código é 4821", "4821"], ["mein Kode is 4821", "4821"], ["code 123456789", "123456789"], ["secret code 12345", "12345"],
  ["api key abcd1234", "abcd1234"], ["token abc123", "abc123"],
];
for (const [input, value] of secrets) {
  test(`redacts: ${input}`, () => {
    const out = previewExcerpt(input);
    assert.ok(!out.includes(value), `leaked ${value} in ${JSON.stringify(out)}`);
  });
}

test("ordinary text is unchanged", () => {
  for (const t of ["buy milk and eggs", "meeting at 10 with the team", "call mom tomorrow", "ये एक सामान्य वाक्य है", "สวัสดีครับ วันนี้อากาศดี",
    "the pinball code of conduct", "opinion pending", "Hallo Welt", "see you at 2024 events"])
    assert.equal(previewExcerpt(t), t);
});
