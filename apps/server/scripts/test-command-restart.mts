import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import jwt from "jsonwebtoken";
import { setup } from "@bb/game-engine";
import { prisma } from "../src/prisma";
import router from "../src/routes/match";
import { JWT_SECRET } from "../src/config";

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.TEST_SQLITE, "1");
assert.match(process.env.TEST_DATABASE_URL ?? "", /^file:.*restart-.*\/match\.db$/);
assert.equal(process.env.DATABASE_URL, "file:disabled");
const first = process.argv[2] === "first";
const app = express();
app.use(express.json(), router);
const server = app.listen(0, "127.0.0.1");
try {
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  if (first) {
    await prisma.match.create({ data: {
      id: "fixture", mode: "async", seed: "repeatable", status: "active",
      turns: { create: { number: 1, payload: { gameState: setup() } } },
    } });
    for (const [index, id] of ["alice", "bob"].entries()) {
      await prisma.user.create({ data: {
        id, email: id + "@example.invalid", passwordHash: "fixture", coachName: id,
      } });
      await prisma.teamSelection.create({ data: {
        matchId: "fixture", userId: id, createdAt: new Date(index * 1000),
      } });
    }
  }
  const token = jwt.sign({ sub: "alice" }, JWT_SECRET, { expiresIn: "1m" });
  const send = (requestId: string, type = "END_TURN", auth = token) =>
    fetch("http://127.0.0.1:" + address.port + "/fixture/move", {
      method: "POST",
      headers: { authorization: "Bearer " + auth, "content-type": "application/json" },
      body: JSON.stringify({ move: { type }, requestId, expectedRevision: 0 }),
    });
  // Two distinct commands compete for the same revision. Either can win.
  const ids = ["r1", "r2"];
  let winner = process.argv[3];
  let response: Response;
  if (first) {
    const attempts = await Promise.all(ids.map((id) => send(id)));
    assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 409]);
    const accepted = attempts.findIndex((r) => r.status === 200);
    winner = ids[accepted];
    response = attempts[accepted];
  } else {
    assert(ids.includes(winner));
    response = await send(winner);
  }
  const result = await response.json();
  assert.equal(response.status, 200, JSON.stringify(result));
  assert.equal(result.data.gameState.commandRevision, 1);
  assert.equal(result.data.moveCount, 1);
  if (!first) {
    assert.equal((await send(winner, "END_PLAYER_TURN")).status, 409);
    assert.equal((await send(winner === "r1" ? "r2" : "r1")).status, 409);
    const bob = jwt.sign({ sub: "bob" }, JWT_SECRET, { expiresIn: "1m" });
    // A request ID shared by two coaches must not expose Alice's receipt.
    assert.equal((await send(winner, "END_TURN", bob)).status, 409);
  }
  assert.equal(await prisma.turn.count({ where: { matchId: "fixture" } }), 2);
  console.log("RECEIPT=" + JSON.stringify({ winner, data: result.data }));
} finally {
  server.close();
  await prisma.$disconnect();
}
