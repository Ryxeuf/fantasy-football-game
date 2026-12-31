import { expect, it } from 'vitest';
import { makePlayer, baseState } from '../__tests__/helpers';
import { passPreview } from './passing';

function fixture() {
  const a = makePlayer({
    id: 'a',
    team: 'A',
    pa: 3,
    pos: { x: 4, y: 5 },
    skills: [],
    hasBall: true,
  });
  const b = makePlayer({ id: 'b', team: 'A', ag: 3, pos: { x: 10, y: 5 }, skills: [] });
  return baseState([a, b]);
}
it('separates throw and reception without consuming the ball', () => {
  const s = fixture();
  const before = JSON.stringify(s);
  const p = passPreview(s, 'a', 'b')!;
  expect(p.accurate).toBeCloseTo(4 / 6);
  expect(p.reception).toBeCloseTo(4 / 6);
  expect(p.complete).toBeCloseTo(4 / 9);
  expect(p.turnover).toBeCloseTo(5 / 9);
  expect(JSON.stringify(s)).toEqual(before);
});
it('combines independent interception attempts only on the line', () => {
  const s = fixture();
  for (const x of [6, 7, 8])
    s.players.push(
      makePlayer({
        id: String(x),
        team: 'B',
        pos: { x, y: 5 },
        ag: 3,
        skills: [],
        stunned: x === 8,
      })
    );
  const p = passPreview(s, 'a', 'b')!;
  expect(p.threats.map(t => t.player.id)).toEqual(['6', '7']);
  expect(p.interception).toBeCloseTo(1 - (4 / 6) ** 2);
  expect(p.complete).toBeCloseTo((4 / 6) ** 4);
  s.players[1].pos.x = 12;
  s.players[0].skills = ['cloud-burster'];
  expect(passPreview(s, 'a', 'b')!.interception).toBeCloseTo(1 - (1 - 1 / 9) ** 2);
});
it('excludes natural ones from Pass, includes Catch and separates possession from completion', () => {
  const s = fixture();
  s.players[0].skills = ['pass', 'safe-pass'];
  s.players[1].skills = ['catch'];
  const p = passPreview(s, 'a', 'b')!;
  expect(p.accurate).toBeCloseTo((4 / 6) * (1 + 1 / 6));
  expect(p.reception).toBeCloseTo(8 / 9);
  expect(p.turnover).toBeCloseTo(p.accurate / 9);
  s.players[1].skills = ['no-hands'];
  expect(passPreview(s, 'a', 'b')!.complete).toBe(0);
  s.players[0].skills = ['hail-mary-pass'];
  expect(passPreview(s, 'a', 'b')!.turnover).toBeCloseTo(1 / 3);
});

it("hands off without a throw, interception or passer skill", () => {
  const s = fixture();
  expect(passPreview(s, "a", "b", true)).toBeUndefined();
  s.players[1].pos = { x: 5, y: 5 };
  s.players[0].skills = ["hail-mary-pass", "safe-pass"];
  s.players[1].skills = ["catch"];
  const p = passPreview(s, "a", "b", true)!;
  expect(p.throwTarget).toBeNull();
  expect(p.interception).toBe(0);
  expect(p.complete).toBeCloseTo(8 / 9);
  expect(p.turnover).toBeCloseTo(1 / 9);
});
