import type { Projection } from "../utils/push-preview";
export function PushMarks({ preview }: { preview: Projection }) {
  return (
    <g pointerEvents="none" aria-hidden="true">
      {preview.arrows.map(({ from, to, kind }, i) => {
        const x = from.y * 10 + 5,
          y = from.x * 10 + 5,
          dx = to.y - from.y,
          dy = to.x - from.x;
        const color =
          kind === "out"
            ? "#fb7185"
            : kind === "choice"
              ? "#fff"
              : kind === "push"
                ? "#fde047"
                : "#67e8f9";
        const length = kind === "out" ? 4.7 : Math.hypot(dx, dy) * 10;
        return (
          <g
            key={i}
            transform={`translate(${x} ${y}) rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})`}
          >
            {kind === "stay" ? (
              <circle r="4" fill="none" stroke={color} strokeWidth="1" />
            ) : (
              <>
                <path
                  d={`M0 0H${length - 2}`}
                  stroke="#0f172a"
                  strokeWidth="2"
                />
                <path
                  d={`M0 0H${length - 2}`}
                  stroke={color}
                  strokeWidth="1.2"
                  strokeDasharray={
                    kind === "choice" || kind === "follow"
                      ? "1.4 0.8"
                      : undefined
                  }
                />
                <path
                  d={`M${length} 0l-3.5 -2v4z`}
                  fill={color}
                  stroke="#0f172a"
                  strokeWidth=".35"
                />
              </>
            )}
          </g>
        );
      })}
    </g>
  );
}

export function PushInset({ preview }: { preview: Projection }) {
  const points = preview.arrows.flatMap((a) => [a.from, a.to]);
  if (!points.length) return null;
  const x = points.map((p) => p.y * 10),
    y = points.map((p) => p.x * 10);
  const left = Math.min(...x),
    top = Math.min(...y);
  const width = Math.max(...x) - left + 10,
    height = Math.max(...y) - top + 10;
  return (
    <svg
      className="h-24 w-24 shrink-0 rounded-lg bg-emerald-950"
      viewBox={[left - 2, top - 2, width + 4, height + 4].join(" ")}
      aria-label="Aperçu de la repousse et de la poursuite"
      role="img"
    >
      {Array.from({ length: (width * height) / 100 }, (_, i) => (
        <rect
          key={i}
          x={left + ((i * 10) % width)}
          y={top + Math.floor((i * 10) / width) * 10}
          width={10}
          height={10}
          fill="none"
          stroke="#64748b"
          strokeWidth=".2"
        />
      ))}
      <PushMarks preview={preview} />
    </svg>
  );
}
