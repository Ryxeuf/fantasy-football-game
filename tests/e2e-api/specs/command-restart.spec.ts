import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("restores a five-square route and a concurrent async receipt after restart", () => {
  const dir = mkdtempSync(join(tmpdir(), "arena-restart-"));
  const options = {
    cwd: resolve("../../apps/server"),
    env: {
      ...process.env, FEATURE_FLAGS_FORCE_ENABLED: "true", NODE_ENV: "test", TEST_SQLITE: "1",
      TEST_DATABASE_URL: "file:" + join(dir, "match.db").replaceAll("\\", "/"),
      DATABASE_URL: "file:disabled", JWT_SECRET: "restart-test-jwt-secret-only-for-fixtures",
      MATCH_SECRET: "restart-test-match-secret-only-for-fixtures",
    },
    encoding: "utf8" as const, timeout: 30000,
  };
  try {
    execFileSync("pnpm", ["exec", "prisma", "db", "push", "--schema",
      "prisma/sqlite/schema.prisma", "--skip-generate"], options);
    const run = (phase: string, winner = "") => {
      const stdout = execFileSync(process.execPath, ["--import", "tsx",
        "scripts/test-command-restart.mts", phase, winner], options);
      const line = stdout.split("\n").find((s) => s.startsWith("RECEIPT="));
      if (!line) throw new Error("Missing command receipt");
      return JSON.parse(line.slice("RECEIPT=".length));
    };
    const first = run("first");
    expect(run("retry", first.winner)).toEqual(first);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 100000);
