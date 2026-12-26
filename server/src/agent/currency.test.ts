import { describe, expect, it } from "vitest";
import { keepCurrency } from "./currency.js";

const page = (price: string) => [`Kettle shop. Blue kettle: ${price}. In stock.`];

describe("keepCurrency: a price keeps the currency it had on the page", () => {
  it.each([
    ["La tetera azul cuesta 1499 rublos.", "1499 rupees", "La tetera azul cuesta 1499 rupees."], // the real one
    ["It costs $1,499.", "₹1,499", "It costs ₹1,499."],
    ["It costs $1,499 today.", "1499 rupees", "It costs 1,499 rupees today."],
    ["Es kostet 12,50 Euro.", "£12.50", "Es kostet £12,50."],
    ["Il coûte **1 499 euros**.", "¥1499", "Il coûte **¥1 499**."],
    ["कीमत 1499 रूबल है।", "₹1,499.00", "कीमत ₹1499 है।"],
    ["ราคา 1499 บาทครับ", "1499 yen", "ราคา 1499 yenครับ"],
    ["Custa 1.499 euros.", "R$ 1.499", "Custa R$1.499."],
    ["It is 1,49,999 dollars.", "Rs. 1,49,999", "It is Rs.1,49,999."],
  ])("%s with %s on the page", (reply, price, fixed) => expect(keepCurrency(reply, page(price), "how much is it")).toBe(fixed));

  it.each([
    ["La tetera cuesta 1499 rupias.", "1499 rupees"],
    ["Es kostet 1.499 Rupien.", "₹1,499"],
    ["नीली केतली की कीमत 1499 रुपये है।", "1499 rupees"],
    ["ราคา 1,499 รูปีครับ", "₹1,499"],
    ["Cuesta 1499 yenes.", "¥1499"],
    ["It is 1499 yuan.", "¥1499"],
    ["Cuesta 1499 pesos.", "$1,499"], // "$" is also the peso sign
    ["It costs 1499 dollars.", "NZ$1,499"],
    ["It costs 1499 New Zealand dollars.", "1499 dollars"],
    ["About 16 euros.", "1499 rupees"], // a converted price is another number
    ["You won 1499 rupees.", "1499 rupees"],
    ["It has 1499 reviews.", "1499 rupees"],
    ["It costs 1499 dollars.", "1499 in stock"], // the page names no currency for it: nothing to put back
    ["It costs $5 or €5.", "$5 / €5"],
    // Found by review: weights, decoys, conversions and big amounts.
    ["The 10 pound dumbbell costs 25 dollars.", "10 lb $25. Delivery $10"],
    ["Der Artikel wiegt 5 Pfund.", "Gewicht 5 lb, Versand 5 €"],
    ["The total is 1499 dollars.", "1499 US dollars. Note: 1499 rupees"],
    ["It is 20 dollars, about 18 euros.", "$20. Delivery ₹18"],
    ["It is about 18 euros.", "$20. Delivery ₹18"],
    ["That is 18 euros, or 20 dollars.", "Delivery ₹18"],
    ["They raised $3 million.", "€3 ticket"],
    ["They raised $3M.", "€3 ticket"],
    ["They raised $3.5 million.", "€3 ticket"],
    ["It raised $3.5M.", "Newsletter €3"],
    ["The total is 1499 dollars.", "Total.....1499 US dollars. Note: 1499 rupees"],
    ["It costs 5 euros.", "5 rupees. 5 pieces left"],
  ])("leaves %s alone (%s)", (reply, price) => expect(keepCurrency(reply, page(price), "how much is it")).toBe(reply));

  it("does not touch a currency the user asked for", () => {
    expect(keepCurrency("100 dollars is roughly 100 euros.", page("100 dollars"), "how many euros is 100 dollars")).toBe("100 dollars is roughly 100 euros.");
  });
  it("understands a currency asked for without its accent", () => {
    expect(keepCurrency("Son 5 dólares.", page("5 rupees"), "cuanto es en dolares")).toBe("Son 5 dólares.");
  });
  it("replaces the whole currency name", () => {
    expect(keepCurrency("ราคา 20 ดอลลาร์สหรัฐ", page("20 บาท"), "ราคา")).toBe("ราคา 20 บาท");
  });
  it("reads a price that follows an escaped line break in a tool result", () => {
    expect(keepCurrency("It costs 5 euros.", [JSON.stringify({ message: "Price:\n5 rupees\nBuy" })], "price?")).toBe("It costs 5 rupees.");
    expect(keepCurrency("It costs 5 euros.", [JSON.stringify({ message: "Price\nRs 5\nBuy" })], "price?")).toBe("It costs Rs5.");
  });
  it("stays fast on a long page", () => {
    const t = Date.now();
    for (const hostile of ["111 ", "1,111 ", "1", "1,11", "$1 ", "rs. "]) keepCurrency("It costs 5 euros.", ["5 rupees ", hostile.repeat(100_000)], "price?");
    expect(Date.now() - t).toBeLessThan(1500);
  });
});
