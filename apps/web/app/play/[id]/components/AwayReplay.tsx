"use client";
import { useEffect, useRef, useState } from "react";

import { PixiBoard, type TerrainSkinId } from "@bb/ui";
import type { ExtendedGameState } from "@bb/game-engine";
import { replayPose, type Recap } from "./replay-pose";
import { PitchBoundary } from "./LitePitch";
export type { Recap } from "./replay-pose";

export function AwayReplay({ recap, dismiss, state }: { state?: ExtendedGameState; recap: Recap; dismiss: () => void }) {
  const [open, setOpen] = useState(false);
  const [playing, play] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [index, seek] = useState(0);
  const [phase, setPhase] = useState(1);
  const elapsed = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = recap.frames[index];
  const last = recap.frames.length - 1;
  useEffect(() => {
    if (!open) return;
    const node = dialog.current!;
    if (node.showModal) node.showModal();
    else node.setAttribute("open", "");
    return () => node.close?.();
  }, [open]);
  useEffect(() => {
    if (!open || !playing) return;
    const duration = frame.label === "Déplacement" && frame.notes.length <= 1 ? 590 : 1650;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let lastTime = performance.now();
    let id: number;
    function tick(now: number) {
      elapsed.current += Math.max(0, now - lastTime) * speed;
      lastTime = now;
      const t = Math.min(1, elapsed.current / duration);
      setPhase(reduce || !index ? 1 : t);
      if (t < 1) id = requestAnimationFrame(tick);
      else if (index < last) {
        elapsed.current = 0;
        setPhase(reduce ? 1 : 0);
        seek(index + 1);
      } else play(false);
    }
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [index, last, speed, playing, open, frame]);
  const pose = replayPose(recap.frames[Math.max(0, index - 1)], frame, phase);
  const board = open && state ? {
    ...state, gameLog: [], playerActions: {}, ball: pose.ball,
    players: pose.players.flatMap(p => {
      const player = state.players.find(x => x.id === p.id);
      if (!player) return [];
      return [{ ...player, pos: { x: p.x, y: p.y }, hasBall: p.carrier, pm: p.pm ?? player.pm,
        stunned: p.down, state: p.down && p.stunned ? "stunned" as const : "active" as const }];
    }),
  } : undefined;
  const fallback = (
      <svg viewBox="0 0 150 260" role="img" aria-label="Terrain en relecture" className="mx-auto h-[min(52dvh,145vw)] max-w-full">
        <rect width="150" height="260" fill="#204b37"/>
        <path d="M0 5H150M0 255H150" stroke="#ad934c" strokeWidth="10" opacity=".5"/>
        <path d="M0 130H150M40 0V260M110 0V260" stroke="#ffedbd" strokeWidth=".7"/>
        {Array.from({ length: 26 }, (_, i) => <path key={i} d={`M0 ${i*10}h150 M${i*10} 0v260`} stroke="white" opacity=".2" strokeWidth=".25"/>)}
        {pose.players.map(p => <g key={p.id} style={{ transform: `translate(${p.y*10+5}px,${p.x*10+5}px)` }}
          >
          <circle r="4.3" fill={p.team === "A" ? "#b83242" : "#1d4ed8"} opacity={p.down ? .5 : 1}
            stroke={p.carrier ? "#ffcc38" : "white"} strokeWidth={p.carrier ? 1.4 : .4}/>
          <text y="1.8" textAnchor="middle" fill="white" fontWeight="bold" fontSize="5">{p.n}</text>
          {p.down && <path d="M-3 3L3 -3" stroke="white" strokeWidth=".75"/>}
        </g>)}
        {pose.ball && !pose.players.some(p => p.carrier) &&
          <ellipse cx={pose.ball.y*10+5} cy={pose.ball.x*10+5} rx="3" ry="2" fill="#92400e" stroke="#fde68a"/>}
      </svg>
  );
  const button = "min-h-11 rounded-lg bg-slate-800 px-3 text-sm font-bold text-white disabled:opacity-40";
  return <>
    <button className="rounded-lg bg-amber-400 px-3 py-3 text-sm font-bold text-slate-950"
      onClick={() => { seek(0); play(true); setOpen(true); }}>Revoir les actions adverses</button>
    {open && <dialog ref={dialog} onCancel={dismiss} aria-label="Actions adverses"
      className="m-auto w-[min(96vw,36rem)] overflow-auto rounded-2xl bg-slate-950 p-3 text-white backdrop:bg-black/80">
      <div className="mb-2 flex items-center justify-between gap-2">
        <strong className="text-amber-300">{index + 1}/{last + 1} · {frame.label}</strong>
        <button className={button} onClick={dismiss}>Fermer</button>
      </div>
      <div className="mx-auto w-full max-w-[36dvh]">
        {board ? <PitchBoundary fallback={fallback}>
          <PixiBoard state={board} replayPose={pose} teamRosters={board.teamRosters}
            terrainSkin={board.terrainSkin as TerrainSkinId} showDiceOverlay={false} />
        </PitchBoundary> : fallback}
      </div>
      <div className="my-2 max-h-24 overflow-auto text-sm" key={index}>
        {frame.notes.map((note,i) => <p key={i}>{note}</p>)}
      </div>
      <input className="w-full accent-amber-400" type="range" aria-label="Action" min={0} max={last} value={index}
        onChange={e => { play(false); elapsed.current = 0; setPhase(1); seek(Number(e.target.value)); }}/>
      <div className="flex flex-wrap justify-center gap-2">
        <button className={button} onClick={() => {
          if (index === last && phase === 1) { elapsed.current = 0; seek(0); play(true); } else play(!playing);
        }}>{index === last && phase === 1 ? "Revoir" : playing ? "Pause" : "Lecture"}</button>
        {[1,2,4].map(n => <button key={n} className={button + " aria-pressed:bg-emerald-700"}
          aria-pressed={n === speed} onClick={() => setSpeed(n)}>×{n}</button>)}
      </div>
    </dialog>}
  </>;
}
