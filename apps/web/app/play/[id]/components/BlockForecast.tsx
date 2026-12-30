import { TacticalKey } from "./TacticalMarks";
import { useEffect, useRef } from "react";
import { hasSkill, type Player } from "@bb/game-engine";
import { getSkillDescription } from "../../../me/teams/skills-data";
import type { blockForecast } from "../utils/block-preview";

type Forecast = NonNullable<ReturnType<typeof blockForecast>>;
const percent = (n: number) =>
  (100 * n).toLocaleString("fr-FR", { maximumFractionDigits: 1 }) + " %";

function skills(
  player: Player,
  attacking: boolean,
  blitz: boolean,
  ruleset?: string,
) {
  const relevant = attacking
    ? [
        "block",
        "wrestle",
        "tackle",
        "dauntless",
        "frenzy",
        "pro",
        "brawler",
        "mighty-blow-1",
        "claws",
        "bone-head",
        "really-stupid",
        "grab",
        ...(blitz ? ["horns", "juggernaut"] : []),
      ]
    : [
        "block",
        "wrestle",
        "dodge",
        "sidestep",
        "stand-firm",
        "fend",
        "foul-appearance",
        "dump-off",
        "thick-skull",
        "trickster",
      ];
  return relevant
    .filter((s) => hasSkill(player, s))
    .map((s) => getSkillDescription(s, "fr", ruleset)?.name)
    .filter(Boolean)
    .join(" · ");
}

export function BlockForecast({
  info,
  ruleset,
}: {
  info: Forecast;
  ruleset?: string;
}) {
  const line = (p: Player, helpers: Player[], attacking: boolean) => {
    const names = helpers.map(
      (h) => "#" + h.number + (hasSkill(h, "guard") ? " (Garde)" : ""),
    );
    if (attacking && info.fans) names.push("Fans en folie");
    const relevant = skills(p, attacking, info.blitz, ruleset);
    return (
      <div className="min-w-0 break-words">
        <strong className={attacking ? "text-emerald-300" : "text-sky-300"}>
          #{p.number} {p.name}
        </strong>
        <p>Soutiens · {names.join(", ") || "Aucun"}</p>
        {relevant && <p className="text-amber-200">{relevant}</p>}
      </div>
    );
  };
  return (
    <section
      role="status"
      className="w-full space-y-2 rounded-xl bg-slate-900 p-3 text-left text-sm text-white"
    >
      <strong>
        {info.blitz ? "Blitz" : "Blocage"} · {info.summary}
      </strong>
      <TacticalKey info={info} />
      <div className="grid grid-cols-2 gap-3">
        {line(info.attacker, info.offensive, true)}
        {line(info.target, info.defensive, false)}
      </div>
      {info.dauntless && (
        <p>
          Intrépide · {percent(info.dauntless.chance)} de réussite →{" "}
          {info.dauntless.label}
        </p>
      )}
      {info.tackle && <p>Tacle neutralise Esquive.</p>}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg bg-emerald-950 p-2">
          Cible seule au sol
          <strong className="block text-lg text-emerald-300">
            {percent(info.success)}
          </strong>
        </div>
        <div className="rounded-lg bg-red-950 p-2">
          Ton joueur au sol
          <strong className="block text-lg text-red-200">
            {percent(info.risk)}
          </strong>
        </div>
      </div>
      <p className="text-xs text-slate-300">
        Valeurs de base sans relance. Premier blocage hors trajet, tests
        préalables et sortie de terrain. Le coach choisit le dé le plus
        favorable à son camp.
      </p>
      {info.retry && (
        <div className="rounded-lg bg-slate-800 p-2 text-xs">
          <strong className="text-amber-200">
            Avec {info.retry.names.join(" ou ")} si disponible au contact
          </strong>
          <p>
            Cible seule au sol {percent(info.retry.success)} · Chute de ton
            joueur {percent(info.retry.risk)}
          </p>
          <p>Un dé relancé en priorité pour éviter la chute.</p>
        </div>
      )}
    </section>
  );
}

export function BlockDialog({
  info,
  ruleset,
  cancel,
  confirm,
}: {
  info: Forecast;
  ruleset?: string;
  cancel: () => void;
  confirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    if (node.showModal) node.showModal();
    else node.setAttribute("open", "");
    return () => node.close?.();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Confirmer le blocage"
      onCancel={cancel}
      className="m-auto max-h-[85dvh] w-[min(94vw,30rem)] overflow-auto rounded-2xl bg-slate-950 p-3 text-white backdrop:bg-black/60"
    >
      <BlockForecast info={info} ruleset={ruleset} />
      <div className="mt-3 flex gap-2">
        <button
          className="min-h-12 flex-1 rounded-xl bg-slate-700"
          onClick={cancel}
        >
          Annuler
        </button>
        <button
          className="min-h-12 flex-1 rounded-xl bg-amber-400 font-bold text-slate-950"
          onClick={confirm}
        >
          Confirmer le blocage
        </button>
      </div>
    </dialog>
  );
}
