import { useEffect, useRef } from "react";
import { hasSkill, type throwPreview } from "@bb/game-engine";

export type ThrowInfo = NonNullable<ReturnType<typeof throwPreview>>;
const pct = (p: number) =>
  p > 0 && p < 0.001
    ? "< 0,1 %"
    : p.toLocaleString("fr-FR", { style: "percent", maximumFractionDigits: 1 });

export function ThrowLine({
  info,
  detail = false,
}: {
  info: ThrowInfo;
  detail?: boolean;
}) {
  const { target, thrower, landings } = info;
  const x = target.y * 10 + 5,
    y = target.x * 10 + 5;
  const peak = Math.max(...landings.map((c) => c.chance));
  return (
    <g pointerEvents="none">
      {landings.map(({ pos, roll, chance }) => (
        <g
          key={pos.x + "," + pos.y}
          transform={`translate(${pos.y * 10} ${pos.x * 10})`}
        >
          <rect
            width="9.6"
            height="9.6"
            rx="1"
            fill={!roll ? "#e11d48" : roll > 3 ? "#d97706" : "#059669"}
            fillOpacity={0.2 + (0.65 * chance) / peak}
            stroke="#ffffff66"
            strokeWidth=".2"
          />
          {detail && (
            <text
              x="5"
              y="6.5"
              textAnchor="middle"
              fill="white"
              fontWeight="bold"
              fontSize="4"
            >
              {roll ? roll + "+" : "×"}
            </text>
          )}
        </g>
      ))}
      <line
        x1={thrower.pos.y * 10 + 5}
        y1={thrower.pos.x * 10 + 5}
        x2={x}
        y2={y}
        stroke="#67e8f9"
        strokeWidth=".9"
        strokeDasharray="2 1"
      />
      <rect
        x={x - 4.6}
        y={y - 4.6}
        width="9.2"
        height="9.2"
        fill="none"
        stroke="#fde047"
        strokeWidth=".8"
      />
      <circle
        cx={thrower.pos.y * 10 + 5}
        cy={thrower.pos.x * 10 + 5}
        r="3.6"
        stroke="#67e8f9"
        strokeWidth="1"
        fill="none"
      />
    </g>
  );
}

export function ThrowPreview({
  info,
  cancel,
  confirm,
}: {
  info: ThrowInfo;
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
  const { thrower, thrown, target } = info;
  const view = (["y", "x"] as const).map((k) => {
    const min = Math.min(target[k] - 3, thrower.pos[k]);
    return [
      min * 10 - 1,
      (Math.max(target[k] + 3, thrower.pos[k]) - min + 1) * 10 + 2,
    ];
  });
  return (
    <dialog
      ref={ref}
      onCancel={cancel}
      aria-label="Lancer de coéquipier"
      className="m-auto w-[min(94vw,28rem)] max-h-[88dvh] overflow-auto rounded-2xl bg-slate-950 p-4 text-sm text-white backdrop:bg-black/40"
    >
      <h2 className="text-lg font-bold text-amber-300">
        {thrower.name} lance {thrown.name}
      </h2>
      <p>
        Case visée ({target.x + 1}, {target.y + 1}) · Lancer {info.threshold}+
      </p>
      <svg
        role="img"
        aria-label="Zone de dispersion et seuils d’atterrissage"
        className="my-2 h-48 w-full rounded-lg bg-slate-900"
        viewBox={[view[0][0], view[1][0], view[0][1], view[1][1]].join(" ")}
      >
        <ThrowLine info={info} detail />
      </svg>
      <p className="text-xs text-slate-300">
        Jaune · cible. Cases plus vives · arrivée plus probable. Chiffre · jet
        requis. × · collision.
      </p>
      <p className="my-2">
        1 déviation · {pct(info.accurate)} / 3 déviations ·{" "}
        {pct(info.inaccurate)}
      </p>
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-800 p-3">
        <strong className="text-emerald-300">Debout {pct(info.upright)}</strong>
        <span>Chute {pct(info.fall)}</span>
        <span>Collision {pct(info.collision)}</span>
        <span>Public {pct(info.crowd)}</span>
        <span className="col-span-2 text-rose-200">
          Maladresse {pct(info.fumble)} · les deux tombent, turnover
        </span>
      </div>
      {thrown.hasBall && (
        <p>
          Touchdown direct · {pct(info.touchdown)}. Le ballon rebondit en cas de
          chute.
        </p>
      )}
      {hasSkill(thrower, "always-hungry") && (
        <p className="text-amber-200">Toujours affamé · test préalable à 2+.</p>
      )}
      <p className="mt-2 text-xs text-slate-300">
        Si le lancer est tenté, hors Pro. Collision · chute automatique. Public
        · jet de blessure.
      </p>
      <div className="sticky bottom-0 mt-3 flex gap-2 bg-slate-950 py-1">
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
          Confirmer le lancer
        </button>
      </div>
    </dialog>
  );
}
