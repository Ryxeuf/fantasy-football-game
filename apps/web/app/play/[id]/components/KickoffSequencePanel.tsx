"use client";

/**
 * Panneau d'UI pour la sequence de kickoff pre-match.
 *
 * Couvre les 4 sous-etapes (`kickoffStep`):
 * - place-ball : kicker pose le ballon (instructions adverses sinon)
 * - kick-deviation : bouton "Calculer la deviation"
 * - kickoff-event : bouton "Resoudre l'evenement"
 * - undefined : spinner d'attente
 *
 * Les actions API sont passees en props (extraites dans
 * utils/kickoff-actions.ts par S26.0d) ; ce composant ne gere que la
 * presentation et le clic.
 *
 * Extrait de `play/[id]/page.tsx` dans le cadre du refactor S26.0g.
 */

import { type ExtendedGameState } from "@bb/game-engine";

interface KickoffSequencePanelProps {
  state: ExtendedGameState;
  myTeamSide: "A" | "B" | null;
  busy?: boolean;
  error?: string | null;
  allowOtherCoach?: boolean;
  onCalculateDeviation: () => void | Promise<void>;
  onResolveKickoffEvent: () => void | Promise<void>;
}

export function KickoffSequencePanel({
  state,
  myTeamSide,
  busy = false, error, allowOtherCoach = false,
  onCalculateDeviation,
  onResolveKickoffEvent,
}: KickoffSequencePanelProps) {
  const pre = state.preMatch;
  const kicking = pre?.kickingTeam;
  const mine = myTeamSide === kicking && !!myTeamSide;
  const step = pre?.kickoffStep;
  const kicker = kicking === "A" ? state.teamNames.teamA : state.teamNames.teamB;
  const canRoll = mine || (allowOtherCoach && !!myTeamSide);
  return (
    <section aria-label="Coup d’envoi" className="space-y-3 rounded-xl bg-slate-950 p-4 text-white">
      <h2 className="font-heading text-lg font-bold text-amber-300">Coup d’envoi · {step === "place-ball" ? "1" : step === "kick-deviation" ? "2" : "3"}/3</h2>
      {step === "place-ball" ? (
        <p>{mine ? "Touchez une case éclairée dans la moitié adverse, même occupée, pour placer le ballon." : `${kicker} doit placer le ballon. Vous n’avez rien à faire pour le moment.`}</p>
      ) : step === "kick-deviation" ? (
        <><p>Ballon placé. Lancez le D8 de direction et le D6 de distance.</p>
        {canRoll ? <button type="button" disabled={busy} onClick={onCalculateDeviation} className="w-full rounded-lg bg-amber-400 p-3 font-bold text-slate-950 disabled:opacity-50">Lancer la déviation</button> : <p>En attente de {kicker}…</p>}</>
      ) : step === "kickoff-event" ? (
        <><p>Déviation terminée. Lancez les 2D6 de l’événement.</p>
        {canRoll ? <button type="button" disabled={busy} onClick={onResolveKickoffEvent} className="w-full rounded-lg bg-amber-400 p-3 font-bold text-slate-950 disabled:opacity-50">Lancer l’événement</button> : <p>En attente de {kicker}…</p>}</>
      ) : <p>Préparation du coup d’envoi…</p>}
      {busy && <p aria-live="polite">Enregistrement…</p>}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </section>
  );
}
