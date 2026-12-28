// Test-only adapter. No payment API, production Prisma client or wallet access.
interface SandboxDB {
  exec(sql: string): void;
  prepare(sql: string): {
    get(...values: (string | number)[]): Record<string, unknown> | undefined;
    all(...values: (string | number)[]): Record<string, unknown>[];
    run(...values: (string | number)[]): unknown;
  };
}

export function diceSandbox(db: SandboxDB, enabled: boolean) {
  if (!enabled || process.env.NODE_ENV !== "test") throw new Error("sandbox-disabled");
  if (db.prepare("PRAGMA database_list").all().some((row) => row.file !== "")) {
    throw new Error("memory-only");
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS SandboxOffer (
      theme TEXT PRIMARY KEY, cents INTEGER NOT NULL CHECK(cents > 0),
      version INTEGER NOT NULL CHECK(version > 0)
    );
    CREATE TABLE IF NOT EXISTS SandboxOrder (
      id TEXT PRIMARY KEY, coach TEXT NOT NULL, theme TEXT NOT NULL,
      cents INTEGER NOT NULL, version INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','confirmed','refunded','cancelled'))
    );
    CREATE UNIQUE INDEX IF NOT EXISTS one_active_order ON SandboxOrder(coach,theme)
      WHERE status IN ('pending','confirmed');
    CREATE TABLE IF NOT EXISTS SandboxEvent (
      seq INTEGER PRIMARY KEY, orderId TEXT NOT NULL, status TEXT NOT NULL,
      UNIQUE(orderId,status)
    );
    CREATE TABLE IF NOT EXISTS SandboxSelection (coach TEXT PRIMARY KEY, theme TEXT NOT NULL);
  `);
  function atomic<T>(fn: () => T) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  function preview(theme: string) {
    const row = db.prepare(`SELECT o.cents,o.version FROM SandboxOffer o
      JOIN DiceTheme d ON d.slug=o.theme
      WHERE o.theme=? AND d.enabled=1 AND d.priceCrowns>0`).get(theme);
    if (!row) throw new Error("not-for-sale");
    return { theme, cents: Number(row.cents), version: Number(row.version), currency: "EUR" };
  }
  function owned(coach: string, theme: string) {
    return !!db.prepare(`SELECT 1 FROM UserDiceTheme WHERE userId=? AND themeId=?
      UNION ALL SELECT 1 FROM SandboxOrder WHERE coach=? AND theme=? AND status='confirmed'
      UNION ALL SELECT 1 FROM DiceTheme WHERE slug=? AND priceCrowns IS NULL AND enabled=1`)
      .get(coach, theme, coach, theme, theme);
  }
  function record(id: string, status: string) {
    db.prepare("INSERT INTO SandboxEvent(orderId,status) VALUES (?,?)").run(id, status);
  }
  function order(coach: string, id: string, theme: string, cents: number, version: number) {
    return atomic(() => {
      const prior = db.prepare("SELECT * FROM SandboxOrder WHERE id=?").get(id);
      if (prior) {
        if (prior.coach !== coach || prior.theme !== theme ||
            prior.cents !== cents || prior.version !== version) throw new Error("request-conflict");
        return prior.status;
      }
      const offer = preview(theme);
      if (offer.version !== version || offer.cents !== cents) throw new Error("offer-changed");
      if (owned(coach, theme)) throw new Error("already-owned");
      db.prepare("INSERT INTO SandboxOrder VALUES (?,?,?,?,?,'pending')")
        .run(id, coach, theme, offer.cents, offer.version);
      record(id, "pending");
      return "pending";
    });
  }
  function simulate(coach: string, id: string, action: "confirm" | "refund") {
    return atomic(() => {
      const row = db.prepare("SELECT * FROM SandboxOrder WHERE id=? AND coach=?").get(id, coach);
      if (!row) throw new Error("missing-order");
      const theme = String(row.theme);
      let status = row.status;
      if (action === "confirm" && status === "pending") {
        const offer = preview(theme);
        if (offer.version !== row.version || offer.cents !== row.cents) throw new Error("offer-changed");
        status = owned(coach, theme) ? "cancelled" : "confirmed";
      }
      if (action === "refund") {
        if (status === "pending") status = "cancelled";
        else if (status === "confirmed") status = "refunded";
      }
      if (status === row.status) return status;
      db.prepare("UPDATE SandboxOrder SET status=? WHERE id=?").run(String(status), id);
      record(id, String(status));
      if (!owned(coach, theme)) {
        db.prepare("DELETE FROM SandboxSelection WHERE coach=? AND theme=?").run(coach, theme);
      }
      return status;
    });
  }
  function equip(coach: string, theme: string) {
    atomic(() => {
      if (!owned(coach, theme)) throw new Error("not-owned");
      db.prepare("INSERT OR REPLACE INTO SandboxSelection VALUES (?,?)").run(coach, theme);
    });
  }
  function selection(coach: string) {
    const row = db.prepare("SELECT theme FROM SandboxSelection WHERE coach=?").get(coach);
    return row && owned(coach, String(row.theme)) ? String(row.theme) : null;
  }
  function history(coach: string) {
    return db.prepare(`SELECT e.orderId,e.status,o.theme,o.cents,o.version
      FROM SandboxEvent e JOIN SandboxOrder o ON o.id=e.orderId
      WHERE o.coach=? ORDER BY e.seq`).all(coach);
  }
  return { preview, order, simulate, equip, selection, history };
}
