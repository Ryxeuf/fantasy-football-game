import { useEffect, useRef } from "react";
import type { foulPreview } from "@bb/game-engine";

type Info = NonNullable<ReturnType<typeof foulPreview>>;
const pct = (p: number) =>
  p.toLocaleString("fr-FR", { style: "percent", maximumFractionDigits: 1 });
const names = (players: Info["offense"]) =>
  players.map((p) => `#${p.number} ${p.name}`).join(", ") || "Aucun";

export function FoulPreview({
  info,
  cancel,
  confirm,
}: {
  info: Info;
  cancel: () => void;
  confirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (el.showModal) el.showModal();
    else el.setAttribute("open", "");
    return () => el.close?.();
  }, []);
  const { attacker, target, offense, defense, required } = info;
  return (
    <dialog
      ref={ref}
      onCancel={cancel}
      aria-label="Prévisualiser l’agression"
      className="fixed inset-0 m-auto max-h-[85dvh] w-[94vw] max-w-md overflow-y-auto rounded-2xl bg-slate-950 p-5 text-white backdrop:bg-black/60"
    >
      <h2 className="text-xl font-bold">Agresser {target.name} ?</h2>
      <p className="mb-4 text-slate-300">Avec {attacker.name}</p>
      <p className="text-emerald-300">
        Soutiens (+{offense.length}) · {names(offense)}
      </p>
      <p className="text-rose-300">
        Défense (−{defense.length}) · {names(defense)}
      </p>
      {info.dirtyPlayerBonus > 0 && (
        <p>Joueur déloyal +{info.dirtyPlayerBonus}</p>
      )}
      {info.ironHardSkinActive && (
        <p>La peau de la cible annule le bonus de compétence.</p>
      )}
      <div className="my-4 rounded-lg bg-slate-800 p-3">
        <p className="flex justify-between font-bold">
          <span>
            Armure percée ·{" "}
            {required > 12 ? "impossible" : `2D6 ≥ ${Math.max(2, required)}`}
          </span>
          {pct(info.armor)}
        </p>
        <p className="mt-3 text-sm text-slate-300">
          Par agression, avant les soins
        </p>
        <dl className="mt-2 grid grid-cols-3 text-center">
          {(["stunned", "ko", "casualty"] as const).map((key, i) => (
            <div key={key}>
              <dt>{["Sonné", "KO", "Blessé"][i]}</dt>
              <dd className="font-bold">{pct(info[key])}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="flex justify-between font-bold text-amber-300">
        <span>Expulsion</span>
        {pct(info.expelled)}
      </p>
      <p className="text-sm">
        {info.sneaky
          ? "Les doubles sont ignorés."
          : "Double sur l’armure ou la blessure."}{" "}
        {info.strictRef && "Arbitre supplémentaire sur 1 au D6."}
      </p>
      {info.bribe && (
        <p className="text-sm">
          Pot-de-vin automatique si repéré ({pct(info.detected)}). Annule
          l’expulsion sur 2+.
        </p>
      )}
      <div className="mt-5 flex gap-2">
        <button
          type="button"
          className="flex-1 rounded-lg border p-3"
          onClick={cancel}
        >
          Annuler
        </button>
        <button
          type="button"
          className="flex-1 rounded-lg bg-amber-400 p-3 font-bold text-black"
          onClick={confirm}
        >
          Agresser
        </button>
      </div>
    </dialog>
  );
}
