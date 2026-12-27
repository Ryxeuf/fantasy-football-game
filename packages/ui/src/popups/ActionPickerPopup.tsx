import React from "react";

type Action =
  | "SECURE_BALL"
  | "MOVE"
  | "BLOCK"
  | "BLITZ"
  | "PASS"
  | "HANDOFF"
  | "FOUL"
  | "THROW_TEAM_MATE";

interface ActionPickerPopupProps {
  playerName: string;
  current?: Action | null;
  onChange?: () => void;
  onStart?: () => void;
  startLabel?: string;
  busy?: boolean;
  blitzReady?: boolean;
  available: Array<Action>;
  onPick: (action: Action) => void;
  onClose: () => void;
}

export default function ActionPickerPopup({
  playerName, current, onChange, onStart, startLabel, busy, blitzReady,
  available,
  onPick,
  onClose,
}: ActionPickerPopupProps) {
  const actions = available;
  if (current) return (
    <div className="fixed inset-x-2 bottom-3 z-50 mx-auto flex max-w-md flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400 bg-slate-950 p-3 text-white shadow-xl">
      <strong className="text-sm">{label(current)}</strong>
      <button type="button" disabled={busy} data-testid="change-action" onClick={onChange}
        className="rounded-lg border border-slate-400 px-3 py-2 text-sm">Changer d’action</button>
      {current === "BLITZ" && <span className="w-full text-sm">{blitzReady
        ? "Choisissez l’adversaire à bloquer." : "Choisissez la case d’approche."}</span>}
      {onStart && <button type="button" disabled={busy} onClick={onStart}
        className="w-full rounded-lg bg-amber-400 p-2 font-semibold text-slate-950">{startLabel}</button>}
    </div>
  );
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-2 flex justify-center z-50">
      <div className="pointer-events-auto bg-white text-slate-950 rounded-lg p-3 w-full max-w-md max-h-[45dvh] overflow-y-auto shadow-xl">
        <h3 className="text-xl font-bold mb-2 text-center">Choisir l'action</h3>
        <div className="text-sm text-gray-600 text-center mb-4">
          {playerName}
        </div>
        <div className="grid grid-cols-2 gap-2 mb-2">
          {actions.map((a) => (
            <button
              key={a}
              type="button" disabled={busy} data-testid={"pick-" + a}
              onClick={() => onPick(a)}
              className="px-4 py-3 border rounded-lg hover:bg-gray-50 text-sm font-semibold"
            >
              {label(a)}
            </button>
          ))}
        </div>
        <div className="text-center">
          <button onClick={onClose} className="px-6 py-2 bg-gray-200 rounded">
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}

function label(a: Action) {
  switch (a) {
    case "SECURE_BALL":
      return "Sécuriser le ballon (2+, fin d’activation)";
    case "MOVE":
      return "Mouvement";
    case "BLOCK":
      return "Blocage";
    case "BLITZ":
      return "Blitz";
    case "PASS":
      return "Passe";
    case "HANDOFF":
      return "Transmission";
    case "FOUL":
      return "Faute";
    case "THROW_TEAM_MATE":
      return "Lancer coéquipier";
  }
}
