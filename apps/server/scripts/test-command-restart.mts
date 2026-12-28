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
  // A five-square path must survive a lost HTTP response and a fresh process.
  if (first) {
    await prisma.match.create({ data: {
      id: "route", mode: "async", seed: "repeatable", status: "active",
      turns: { create: { number: 1, payload: { gameState: setup() } } },
    } });
    for (const [index, userId] of ["alice", "bob"].entries()) {
      await prisma.teamSelection.create({ data: {
        matchId: "route", userId, createdAt: new Date(index * 1000),
      } });
    }
  }
  const steps = [1, 2, 3, 4, 5].map(i => ({ x: 11, y: 7 - i }));
  const batch = await fetch("http://127.0.0.1:" + address.port + "/route/route", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ playerId: "A1", steps, requestId: "five", expectedRevision: 0 }),
  });
  const reply = await batch.json();
  assert.equal(batch.status, 200, JSON.stringify(reply));
  assert.equal(reply.data.gameState.commandRevision, 5);
  assert.equal(reply.data.moveCount, 5);
  assert.deepEqual(reply.data.gameState.players.find((p: { id: string }) => p.id === "A1").pos, steps[4]);
  const history = await prisma.turn.findMany({ where: { matchId: "route" }, orderBy: { number: "asc" } });
  assert.deepEqual(history.slice(1).map((t: any) => t.payload.move.to), steps);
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
  console.log("RECEIPT=" + JSON.stringify({ winner, data: result.data, route: reply.data }));
} finally {
  server.close();
  await prisma.$disconnect();
}
