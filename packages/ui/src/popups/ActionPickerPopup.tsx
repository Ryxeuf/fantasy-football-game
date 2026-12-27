import React from "react";

type Action =
  | "MOVE"
  | "BLOCK"
  | "BLITZ"
  | "PASS"
  | "HANDOFF"
  | "FOUL"
  | "THROW_TEAM_MATE";

interface ActionPickerPopupProps {
  playerName: string;
  available: Array<Action>;
  onPick: (action: Action) => void;
  onClose: () => void;
}

export default function ActionPickerPopup({
  playerName,
  available,
  onPick,
  onClose,
}: ActionPickerPopupProps) {
  const actions = available;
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
