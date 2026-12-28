"use client";
import { useState } from "react";
import Link from "next/link";
import { getBlockDiceChooser } from "@bb/game-engine";
import { useFeatureFlagOrOff } from "../../hooks/useFeatureFlag";
import { ONLINE_PLAY_FLAG, AI_TRAINING_FLAG } from "../../lib/featureFlagKeys";

export function TrainingLink({ fr }: { fr: boolean }) {
  const online = useFeatureFlagOrOff(ONLINE_PLAY_FLAG);
  const training = useFeatureFlagOrOff(AI_TRAINING_FLAG);
  if (!online || !training) return null;
  return <Link href="/play?training=intro"
    className="mt-4 block rounded-lg bg-emerald-800 p-3 text-center font-bold text-white">
    {fr ? "Préparer mon premier match · IA facile" : "Set up my first match · Easy AI"}
  </Link>;
}

const box = "mt-4 rounded-xl bg-slate-950 p-4 text-white";
const button = "min-h-11 rounded-lg border border-amber-300 px-3 py-2 disabled:opacity-60";

function Pitch({ fr }: { fr: boolean }) {
  const [x, setX] = useState(1);
  const [picked, pick] = useState(false);
  const [ended, end] = useState(false);
  return (
    <section className={box}>
      <p aria-live="polite">
        {ended ? (fr ? "Tour terminé. À l’adversaire de jouer." : "Turn over. Opponent to play.")
          : x === 2 ? (fr ? "Un point utilisé. Termine le tour." : "One point spent. End your turn.")
          : picked ? (fr ? "Avance d’une case vers la droite." : "Move one square right.")
          : (fr ? "Sélectionne le n° 7 · Mouvement 6" : "Select #7 · Movement 6")}
      </p>
      <div className="my-3 grid grid-cols-4 gap-1">
        {[0, 1, 2, 3].map((cell) => (
          <button type="button" key={cell}
            aria-label={cell === x ? "#7" : (fr ? "Case " : "Square ") + (cell + 1)}
            className={"min-h-14 rounded font-bold " +
              (cell === x ? "bg-amber-300 text-slate-950" :
                picked && cell === 2 ? "bg-emerald-500 text-black" : "bg-emerald-950")}
            disabled={x === 2 || (cell !== x && !(picked && cell === 2))}
            onClick={() => {
              if (cell === x) pick(!picked);
              else { setX(cell); pick(false); }
            }}>
            {cell === x ? "#7" : picked && cell === 2 ? "→" : "·"}
          </button>
        ))}
      </div>
      {ended ? <button type="button" className={button}
        onClick={() => { setX(1); end(false); }}>{fr ? "Rejouer" : "Replay"}</button>
        : <button type="button" className={button} disabled={x !== 2}
          onClick={() => end(true)}>{fr ? "Fin du tour" : "End turn"}</button>}
    </section>
  );
}

export function PracticeStep({ id, fr }: { id: string; fr: boolean }) {
  const [answer, setAnswer] = useState<number>();
  const quiz: Record<string, [string, string, string, number, string]> = {
    turn: fr
      ? ["Quel joueur déplacer en premier pour limiter le risque ?", "Le joueur libre", "Le joueur qui doit esquiver", 0, "Fais les actions sans jet avant une esquive si le plan le permet."]
      : ["Which player should move first to limit risk?", "The unmarked player", "The player who must dodge", 0, "Do safe actions first when possible."],
    block: [
      fr ? "Force 3 contre 4, sans soutien. Qui choisit le dé ?" : "Strength 3 against 4, no assists. Who picks?",
      fr ? "Attaquant" : "Attacker", fr ? "Défenseur" : "Defender",
      getBlockDiceChooser(3, 4) === "attacker" ? 0 : 1,
      fr ? "Le défenseur a l’avantage de force." : "The defender has higher strength.",
    ],
    pickup: fr
      ? ["Ramassage raté sans relance. Que se passe-t-il ?", "Je continue", "Turnover", 1, "Le ballon rebondit et ton tour prend fin."]
      : ["Failed pickup with no re-roll. What happens?", "Keep playing", "Turnover", 1, "The ball bounces and your turn ends."],
    "next-steps": fr
      ? ["Onze joueurs disponibles sur terrain standard. Combien au minimum sur la ligne centrale d’engagement ?", "Trois", "Deux", 0, "Place trois joueurs au centre et au plus deux par aile."]
      : ["With eleven players on a standard pitch, how many must start on the central line of scrimmage?", "Three", "Two", 0, "Place three centrally and at most two on each wing."],
  };
  if (id === "move") return <Pitch fr={fr} />;
  if (!Object.prototype.hasOwnProperty.call(quiz, id)) return null;
  const [question, first, second, correct, reason] = quiz[id];
  return <section className={box}>
    <p>{question}</p>
    <div className="my-3 flex flex-wrap gap-2">
      {[first, second].map((label, index) => (
        <button type="button" className={button} key={index}
          aria-pressed={answer === index} onClick={() => setAnswer(index)}>{label}</button>
      ))}
    </div>
    <p role="status">{answer === undefined ? "" : answer === correct
      ? (fr ? "Bien joué ! " : "Correct! ") + reason
      : fr ? "Essaie encore." : "Try again."}</p>
  </section>;
}
