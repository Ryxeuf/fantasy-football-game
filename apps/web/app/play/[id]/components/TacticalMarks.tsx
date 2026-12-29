import type { blockForecast } from "../utils/block-preview";

export type Tactics = NonNullable<ReturnType<typeof blockForecast>>;

export function TacticalMarks({
  info,
  inset = false,
}: {
  info: Tactics;
  inset?: boolean;
}) {
  const cells = [
    ...info.pushes
      .filter((p) => inset || !p.crowd)
      .map((p) => ({
        pos: p,
        label: p.crowd ? "!" : p.chain ? "»" : "◇",
        color: "#fde047",
      })),
    ...info.marked.map((p) => ({ pos: p.pos, label: "×", color: "#fca5a5" })),
    ...info.offensive.map((p) => ({
      pos: p.pos,
      label: "+",
      color: "#6ee7b7",
    })),
    ...info.defensive.map((p) => ({
      pos: p.pos,
      label: "−",
      color: "#7dd3fc",
    })),
    { pos: info.attacker.pos, label: "A", color: "#6ee7b7" },
    { pos: info.target.pos, label: "C", color: "#7dd3fc" },
  ];
  return (
    <g pointerEvents="none" aria-hidden="true">
      {cells.map(({ pos, label, color }) => (
        <g
          key={label + ":" + pos.x + ":" + pos.y}
          transform={`translate(${pos.y * 10} ${pos.x * 10})`}
        >
          <rect
            x=".45"
            y=".45"
            width="9.1"
            height="9.1"
            fill={inset ? "#172338" : "none"}
            stroke={color}
            strokeWidth=".8"
            rx="1"
          />
          <g transform={inset ? "translate(5 5)" : "translate(2.6 2.6)"}>
            <circle r={inset ? 4 : 2.6} fill="#020617" />
            <text
              textAnchor="middle"
              y={inset ? 2 : 1.75}
              fontSize={inset ? 6 : 5}
              fontWeight="bold"
              fill={color}
            >
              {label}
            </text>
          </g>
        </g>
      ))}
    </g>
  );
}

export function TacticalKey({ info }: { info: Tactics }) {
  const { x, y } = info.target.pos;
  return (
    <div className="flex items-center gap-2 text-xs">
      <svg
        className="w-28 shrink-0"
        viewBox={`${y * 10 - 20} ${x * 10 - 20} 50 50`}
        role="img"
        aria-label="Placement au contact, dans le sens du terrain"
      >
        <TacticalMarks info={info} inset />
      </svg>
      <div>
        <p className="text-emerald-300">A Attaquant · + soutien</p>
        <p className="text-sky-300">C Cible · − soutien adverse</p>
        {!!info.marked.length && (
          <p className="text-red-300">
            × Soutien neutralisé par marquage ·{" "}
            {info.marked.map((p) => p.name).join(", ")}
          </p>
        )}
        <p className="text-yellow-300">
          {info.pushes.some((p) => p.crowd)
            ? "! Sortie dans le public"
            : info.pushes.some((p) => p.chain)
              ? "» Poussée en chaîne"
              : "◇ Cases de recul"}
        </p>
        <p className="text-slate-300">Recul standard avant compétences.</p>
      </div>
    </div>
  );
}
