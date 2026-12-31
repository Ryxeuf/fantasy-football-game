import { useEffect, useRef } from "react";
import {
  getOnTheBallReactivePlayers,
  hasAnimosityAgainst,
  hasSkill,
  type GameState,
  type passPreview,
} from "@bb/game-engine";

export type PassInfo = NonNullable<ReturnType<typeof passPreview>>;
const pct = (p: number) =>
  p.toLocaleString("fr-FR", { style: "percent", maximumFractionDigits: 1 });
const ranges = {
  quick: "Passe rapide",
  short: "Passe courte",
  long: "Passe longue",
  bomb: "Bombe",
};

export function PassLine({ info }: { info: PassInfo }) {
  const { passer, target, threats } = info;
  const xy = (p: typeof passer) => ({
    cx: p.pos.y * 10 + 5,
    cy: p.pos.x * 10 + 5,
  });
  const a = xy(passer),
    b = xy(target);
  return (
    <g pointerEvents="none">
      <line
        x1={a.cx}
        y1={a.cy}
        x2={b.cx}
        y2={b.cy}
        stroke="#082f49"
        strokeWidth="2"
      />
      <line
        x1={a.cx}
        y1={a.cy}
        x2={b.cx}
        y2={b.cy}
        stroke="#67e8f9"
        strokeWidth="1"
        strokeDasharray="2 1"
      />
      {[passer, target, ...threats.map((t) => t.player)].map((p, i) => (
        <g key={p.id}>
          <circle
            {...xy(p)}
            r="4.3"
            stroke={i > 1 ? "#fb7185" : i ? "#86efac" : "#67e8f9"}
            strokeWidth=".8"
            fill="#020617"
          />
          <text
            x={xy(p).cx}
            y={xy(p).cy + 1.6}
            textAnchor="middle"
            fill="white"
            fontWeight="bold"
            fontSize="4.5"
          >
            {p.number}
          </text>
        </g>
      ))}
    </g>
  );
}

export function PassPreview({
  state,
  info,
  cancel,
  confirm,
}: {
  state: GameState;
  info: PassInfo;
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
  const { passer: a, target: b } = info;
  const view = [
    Math.min(a.pos.y, b.pos.y) * 10 - 2,
    Math.min(a.pos.x, b.pos.x) * 10 - 2,
    Math.abs(a.pos.y - b.pos.y) * 10 + 14,
    Math.abs(a.pos.x - b.pos.x) * 10 + 14,
  ];
  return (
    <dialog
      ref={ref}
      onCancel={cancel}
      aria-label={
        info.handoff
          ? "Prévisualiser la transmission"
          : "Prévisualiser la passe"
      }
      className="m-auto w-[min(94vw,28rem)] max-h-[88dvh] overflow-auto rounded-2xl bg-slate-950 p-4 text-sm text-white backdrop:bg-black/40"
    >
      <h2 className="text-lg font-bold text-amber-300">
        {info.handoff
          ? "Transmission"
          : info.range
            ? ranges[info.range]
            : "Passe désespérée"}
      </h2>
      <p>
        <span className="text-cyan-200">
          #{a.number} {a.name}
        </span>{" "}
        →{" "}
        <span className="text-green-200">
          #{b.number} {b.name}
        </span>
      </p>
      <svg
        role="img"
        aria-label={
          info.handoff
            ? "Transmission au voisin"
            : "Trajectoire et intercepteurs en rouge"
        }
        className="my-2 h-32 w-full rounded-lg bg-emerald-950"
        viewBox={view.join(" ")}
      >
        <PassLine info={info} />
      </svg>
      <div className="mb-2 grid grid-cols-2 gap-2 text-center">
        <div className="rounded-lg bg-emerald-950 p-2">
          {info.handoff ? "Transmission réussie" : "Passe complétée"}
          <strong className="block text-xl text-emerald-200">
            {pct(info.complete)}
          </strong>
        </div>
        <div className="rounded-lg bg-red-950 p-2">
          Turnover direct
          <strong className="block text-xl text-rose-200">
            {pct(info.turnover)}
          </strong>
        </div>
      </div>
      {info.handoff ? (
        <p>Transmission directe · aucun jet de passe ni interception.</p>
      ) : (
        <>
          <p>Interception · {pct(info.interception)}</p>
          {info.threats.map((t) => (
            <p key={t.player.id} className="text-rose-200">
              #{t.player.number} {t.player.name} · {t.threshold}+ ·{" "}
              {pct(t.chance)}
            </p>
          ))}
          {info.cloud && info.threats.length > 0 && (
            <p>Interceptions réussies à relancer.</p>
          )}
          <p>
            Lancer {info.throwTarget}+ · {pct(info.accurate)}
            {info.pass ? " (Passe, sauf sur un 1)" : ""}
          </p>
        </>
      )}
      <p>
        {info.scatter ? (
          "Déviation obligatoire · aucune réception directe"
        ) : info.noHands ? (
          "Sans ballon · réception impossible"
        ) : (
          <>
            Réception si le ballon arrive · {info.catchTarget}+ ·{" "}
            {pct(info.reception)}
            {info.retry ? " (relance incluse)" : ""}
          </>
        )}
      </p>
      {info.safe && <p>Passe assurée · ballon conservé si le lancer échoue.</p>}
      {hasAnimosityAgainst(a, b) && (
        <p className="text-amber-200">Animosité · test préalable à 2+.</p>
      )}
      {!info.handoff && !!getOnTheBallReactivePlayers(state, a.team).length && (
        <p className="text-amber-200">
          Sur le ballon peut modifier ces chances.
        </p>
      )}
      <p className="mt-2 text-xs text-slate-300">
        {info.handoff
          ? "Si la transmission est tentée, hors rebonds"
          : "Si le lancer est tenté, aux positions actuelles, hors rebonds"}
        {!info.handoff && hasSkill(a, "pro") ? " et Pro" : ""}.
      </p>
      <div className="mt-3 flex gap-2">
        <button
          className="min-h-11 flex-1 rounded-lg bg-slate-700"
          onClick={cancel}
        >
          Annuler
        </button>
        <button
          className="min-h-11 flex-1 rounded-lg bg-emerald-400 font-bold text-slate-950"
          onClick={confirm}
        >
          {info.handoff ? "Confirmer la transmission" : "Confirmer la passe"}
        </button>
      </div>
    </dialog>
  );
}
