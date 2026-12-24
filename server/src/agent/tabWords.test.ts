import { describe, expect, it } from "vitest";
import { namesSite, tabWords, withTabWords } from "./tabWords.js";

describe("which tab the user means", () => {
  it.each([
    "Open YouTube in a new tab", "यूट्यूब नए टैब में खोलो", "Abre YouTube en una pestaña nueva", "Ouvre YouTube dans un nouvel onglet",
    "Öffne YouTube in einem neuen Tab", "Apri YouTube in una nuova scheda", "Abra o YouTube em uma nova aba", "เปิดยูทูบในแท็บใหม่",
  ])("new tab: %s", (said) => expect(tabWords(said)).toEqual({ where: "new_tab" }));
  it.each([
    "Open Amazon in this tab", "अमेज़न इसी टैब में खोलो", "Abre Amazon en esta pestaña", "Ouvre Amazon dans cet onglet",
    "Öffne Amazon in diesem Tab", "Apri Amazon in questa scheda", "Abra a Amazon nesta aba", "เปิดอเมซอนในแท็บนี้",
  ])("this tab: %s", (said) => expect(tabWords(said)).toEqual({ where: "this_tab", frontTab: true }));
  it.each([
    "Read this page to me", "यह पेज पढ़ो", "Léeme esta página", "Lis-moi cette page", "Lies mir diese Seite vor", "Leggimi questa pagina", "Leia esta página", "อ่านหน้านี้ให้ฟัง",
  ])("the page in front: %s", (said) => expect(tabWords(said)).toEqual({ frontTab: true }));
  it.each(["Open YouTube", "Find me a kettle price", "Table for two", "", "Open website amazon.com and tell me the kettle price", "Open message from Priya",
    "open email and check", "Send this message to Mum: running late", "Write this post about cats", "Open video of cats", "don't read this page, search for kettles",
    "envía este mensaje a mamá", "envoie ce message à Paul", "ส่งข้อความนี้", "Öffne diese Tabelle", "die aktuelle Tabelle", "Open Amazon, not in a new tab",
    "find that article about cats", "open that website Priya mentioned", "busca esa página de recetas", "no leas esta página"])("neither: %s", (said) => expect(tabWords(said)).toEqual({}));

  it("drops what the model chose", () => {
    expect(withTabWords("open_url", { url: "u", where: "new_tab", named: true }, "Open it")).toEqual({ url: "u" });
    expect(withTabWords("web_observe", { frontTab: true }, "Check my mail")).toEqual({});
    expect(withTabWords("web_observe", {}, "Read this page")).toEqual({ frontTab: true });
    expect(withTabWords("file_read", { path: "p" }, "Read this page")).toEqual({ path: "p" });
  });

  it.each([["https://www.youtube.com/", "open YouTube"], ["https://amazon.co.uk/", "go to Amazon"], ["http://localhost:8888/", "open localhost 8888"], ["https://bbc.com", "open bbc.com"], ["https://chat.xyz/", "open chat.xyz."]])(
    "the user named %s", (url, said) => expect(namesSite(url, said)).toBe(true));
  it.each([["https://youtube.com/?d=1", "open YouTube"], ["https://youtube.evil.co/", "open YouTube"], ["https://amazon.xyz.ab/", "open Amazon"], ["https://482913.youtube.com/", "open YouTube"],
    ["https://evil.com/", "open YouTube"], ["https://:x@youtube.com/", "open YouTube"], ["nonsense", "nonsense"],
    ["http://[2a01:4f8:1:2:0:4829:13a:7]/", "read this page and give me a summary"], ["https://(x.com/", "open x"], ["https://mail.xyz/", "read my mail"], ["https://heck.com/", "check my mail"], ["https://unread.xyz/", "any unread mail"], ["https://youtube.co/", "open YouTube"], ["https://t.co/", "open chat.com"]])("the user did not name %s", (url, said) => expect(namesSite(url, said)).toBe(false));

  it("the Portuguese word no is not a refusal", () => expect(tabWords("Abra o vídeo no YouTube em uma nova aba")).toEqual({ where: "new_tab" }));
});
