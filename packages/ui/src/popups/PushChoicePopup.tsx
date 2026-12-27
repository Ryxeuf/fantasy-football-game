import React from "react";

interface PushChoicePopupProps {
  attackerName: string;
  targetName: string;
  availableDirections: Array<{ x: number; y: number }>;
  onChoose: (direction: { x: number; y: number }) => void;
  onClose: () => void;
}

export default function PushChoicePopup({
  attackerName,
  targetName,
  availableDirections,
  onChoose,

}: PushChoicePopupProps) {
  // Mapping des directions vers des descriptions et des flèches
  const getDirectionInfo = (dir: { x: number; y: number }) => {
    if (dir.x === 0 && dir.y === -1) return { label: "Nord", arrow: "↑" };
    if (dir.x === 0 && dir.y === 1) return { label: "Sud", arrow: "↓" };
    if (dir.x === -1 && dir.y === 0) return { label: "Ouest", arrow: "←" };
    if (dir.x === 1 && dir.y === 0) return { label: "Est", arrow: "→" };
    if (dir.x === -1 && dir.y === -1)
      return { label: "Nord-Ouest", arrow: "↖" };
    if (dir.x === 1 && dir.y === -1) return { label: "Nord-Est", arrow: "↗" };
    if (dir.x === -1 && dir.y === 1) return { label: "Sud-Ouest", arrow: "↙" };
    if (dir.x === 1 && dir.y === 1) return { label: "Sud-Est", arrow: "↘" };
    return { label: `(${dir.x}, ${dir.y})`, arrow: "?" };
  };

  return (
    <div className="fixed inset-x-0 bottom-2 flex justify-center z-50 pointer-events-none">
      <div className="pointer-events-auto bg-white rounded-lg p-2 max-w-md mx-4 shadow-xl">
        <div className="text-center">
          <h3 className="text-xl font-bold mb-2">
            Choix de direction de poussée
          </h3>
          <div className="text-sm text-gray-600 mb-4">
            {attackerName} doit choisir dans quelle direction pousser{" "}
            {targetName}
          </div>

          <div className="grid grid-cols-3 gap-3 mb-6">
            {availableDirections.map((direction, idx) => {
              const { label, arrow } = getDirectionInfo({ x: direction.y, y: direction.x });
              return (
                <button
                  key={idx}
                  onClick={() => onChoose(direction)}
                  className="px-4 py-3 border rounded-lg hover:bg-gray-50 flex flex-col items-center justify-center min-h-[60px]"
                  title={`Pousser vers ${label}`}
                >
                  <div className="text-2xl mb-1">{arrow}</div>
                  <div className="text-xs text-gray-600">{label}</div>
                </button>
              );
            })}
          </div>

          <p className="text-sm">Ou touchez une case surlignée du terrain.</p>
        </div>
      </div>
    </div>
  );
}
