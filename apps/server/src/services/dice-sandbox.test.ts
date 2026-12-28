import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { diceSandbox } from "./dice-sandbox";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE DiceTheme(slug TEXT PRIMARY KEY, enabled INTEGER, priceCrowns INTEGER);
    INSERT INTO DiceTheme VALUES ('base',1,NULL),('blue',1,20),('red',0,30);
    CREATE TABLE UserDiceTheme(userId TEXT,themeId TEXT);
    INSERT INTO UserDiceTheme VALUES ('other','blue');
  `);
  const shop = diceSandbox(db, true);
  db.exec("INSERT INTO SandboxOffer VALUES ('blue',250,1),('red',300,1)");
  return { db, shop };
}

it("checks flag, ownership, price and version before purchase", () => {
  const { db, shop } = fixture();
  try {
    expect(() => diceSandbox(db, false)).toThrow("sandbox-disabled");
    expect(() => shop.preview("red")).toThrow("not-for-sale");
    expect(() => shop.order("other","1","blue",250,1)).toThrow("already-owned");
    expect(() => shop.order("alice","1","blue",1,1)).toThrow("offer-changed");
    expect(() => shop.order("alice","1","blue",250,2)).toThrow("offer-changed");
    expect(shop.history("alice")).toHaveLength(0);
    shop.equip("alice","base");
    expect(shop.selection("alice")).toBe("base");
  } finally { db.close(); }
});

it("grants once and revokes only the simulated purchase", () => {
  const { db, shop } = fixture();
  try {
    const buy = () => shop.order("alice","a","blue",250,1);
    expect(buy()).toBe("pending");
    expect(buy()).toBe("pending");
    expect(() => shop.equip("alice","blue")).toThrow("not-owned");
    expect(() => shop.simulate("bob","a","confirm")).toThrow("missing-order");
    expect(() => shop.order("alice","a","blue",100,1)).toThrow("request-conflict");
    expect(shop.simulate("alice","a","confirm")).toBe("confirmed");
    expect(shop.simulate("alice","a","confirm")).toBe("confirmed");
    shop.equip("alice","blue");
    expect(shop.selection("alice")).toBe("blue");
    expect(shop.simulate("alice","a","refund")).toBe("refunded");
    expect(shop.simulate("alice","a","confirm")).toBe("refunded");
    expect(shop.simulate("alice","a","refund")).toBe("refunded");
    expect(shop.selection("alice")).toBe(null);
    expect(shop.history("alice").map((e) => e.status)).toEqual(["pending","confirmed","refunded"]);
    expect(shop.history("other")).toHaveLength(0);
    shop.equip("other","blue");
    expect(shop.selection("other")).toBe("blue");
  } finally { db.close(); }
});

it("preserves independent rights and handles out-of-order events", () => {
  const { db, shop } = fixture();
  try {
    shop.order("alice","1","blue",250,1);
    expect(shop.simulate("alice","1","refund")).toBe("cancelled");
    expect(shop.simulate("alice","1","confirm")).toBe("cancelled");
    shop.order("alice","2","blue",250,1);
    shop.simulate("alice","2","confirm");
    shop.equip("alice","blue");
    db.exec("INSERT INTO UserDiceTheme VALUES ('alice','blue')");
    shop.simulate("alice","2","refund");
    expect(shop.selection("alice")).toBe("blue");
  } finally { db.close(); }
});

it("rolls back a failed event write with the entitlement", () => {
  const { db, shop } = fixture();
  try {
    shop.order("a","o","blue",250,1);
    db.exec("CREATE TRIGGER broken BEFORE INSERT ON SandboxEvent BEGIN SELECT RAISE(ABORT,'journal'); END");
    expect(() => shop.simulate("a","o","confirm")).toThrow("journal");
    expect(() => shop.equip("a","blue")).toThrow("not-owned");
    expect(shop.history("a")).toHaveLength(1);
  } finally { db.close(); }
});

it("requires a fresh order after repricing and rejects a second active order", () => {
  const { db, shop } = fixture();
  try {
    shop.order("a","first","blue",250,1);
    expect(() => shop.order("a","second","blue",250,1)).toThrow("UNIQUE");
    db.exec("UPDATE SandboxOffer SET version=2, cents=300 WHERE theme='blue'");
    expect(() => shop.simulate("a","first","confirm")).toThrow("offer-changed");
    expect(shop.simulate("a","first","refund")).toBe("cancelled");
    expect(shop.order("a","second","blue",300,2)).toBe("pending");
    expect(shop.simulate("a","second","confirm")).toBe("confirmed");
    expect(shop.history("a").map((event) => event.cents)).toEqual([250,250,300,300]);
  } finally { db.close(); }
});
