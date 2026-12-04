import { performance } from 'node:perf_hooks';
import { setup } from '../src/core/game-state';
import { resumeResolution, startResolution } from '../src/resolution/command-runner';
import type { ResolutionRunner, ResolutionStart } from '../src/resolution/contracts';

const iterations = 2000;
const warmup = 200;
const take = { id: 'accept', kind: 'accept' } as const;

function benchmark(onPitch: 7 | 11, decisions: 1 | 2) {
  const origin = setup();
  const [player] = origin.players;
  origin.players = Array.from({ length: onPitch * 2 }, (_, index) => {
    const team = index < onPitch ? 'A' : 'B';
    return {
      ...player,
      id: team + index,
      team,
      pos: { x: index % 14, y: Math.floor(index / 14) + 1 },
    };
  });
  origin.gameLog = Array.from({ length: 200 }, () => origin.gameLog[0]);
  const start: ResolutionStart = {
    commandId: 'benchmark',
    command: { type: 'BLOCK', playerId: 'A0', targetId: `B${onPitch}` },
    origin,
    originRevision: 0,
    format: onPitch === 7 ? 'sevens' : 'bb11',
  };
  const runner: ResolutionRunner = {
    engineVersion: 'benchmark-v1',
    rng: () => 0.5,
    validate: () => true,
    execute(ctx) {
      for (let index = 0; index < decisions; index++) {
        const value = ctx.roll({ key: `die/${index}`, faces: 6, purpose: 'block', actor: 'A0' });
        ctx.emit({ key: `result/${index}`, type: 'die', payload: { value } });
        ctx.decide({
          key: `pick/${index}`,
          rule: 'reaction',
          required: true,
          coach: index === 0 ? 'B' : 'A',
          options: [take],
        });
      }
    },
  };
  const times: number[] = [];
  let bytes = 0;
  for (let sample = 0; sample < warmup + iterations; sample++) {
    const begin = performance.now();
    let result = startResolution(start, 'A', runner);
    while (result.status === 'waiting') {
      const serialized = JSON.stringify(result.replay);
      bytes = Math.max(bytes, Buffer.byteLength(serialized));
      result = resumeResolution(
        JSON.parse(serialized),
        result.decision.coach,
        {
          expectedRevision: result.revision,
          decisionId: result.decision.id,
          optionId: take.id,
        },
        runner
      );
    }
    if (result.status !== 'completed') throw new Error(JSON.stringify(result));
    if (sample >= warmup) times.push(performance.now() - begin);
  }
  times.sort((left, right) => left - right);
  return {
    onPitch,
    decisions,
    bytes,
    p50Ms: times[Math.floor(times.length * 0.5)],
    p95Ms: times[Math.floor(times.length * 0.95)],
    p99Ms: times[Math.floor(times.length * 0.99)],
  };
}

// eslint-disable-next-line no-console -- This benchmark is a command-line script.
console.table([benchmark(7, 1), benchmark(7, 2), benchmark(11, 1), benchmark(11, 2)]);
