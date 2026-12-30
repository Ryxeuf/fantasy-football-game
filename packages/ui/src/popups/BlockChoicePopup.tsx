import React from "react";
import { BLOCK_DIE_FACE_INFO, type BlockResult } from "@bb/game-engine";
import BlockDiceIcon from "../components/BlockDiceIcon";

interface BlockChoicePopupProps {
  attackerName: string;
  defenderName: string;
  chooser: "attacker" | "defender";
  options: BlockResult[];
  describe?: (face: BlockResult) => string | undefined;
  onChoose: (result: BlockResult) => void;
  onClose: () => void;
}

export default function BlockChoicePopup({
  attackerName,
  defenderName,
  chooser,
  options,
  describe,
  onChoose,
  onClose,
}: BlockChoicePopupProps) {
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg max-h-[85dvh] overflow-y-auto p-4 max-w-md mx-4 shadow-xl">
        <div className="text-center">
          <h3 className="text-xl font-bold mb-2">Choix du dé de blocage</h3>
          <div className="text-sm text-gray-600 mb-4">
            {chooser === "attacker"
              ? `${attackerName} choisit`
              : `${defenderName} choisit`}
          </div>

          <div className="grid grid-cols-1 gap-2 mb-6">
            {options.map((opt, idx) => (
              <button
                key={idx}
                onClick={() => onChoose(opt)}
                className="px-3 py-2 border rounded-lg hover:bg-gray-50 flex items-center text-left gap-2"
                title={BLOCK_DIE_FACE_INFO[opt].effectFr}
              >
                <BlockDiceIcon result={opt} size={48} />
                <span className="text-sm leading-tight text-gray-800">
                  {BLOCK_DIE_FACE_INFO[opt].nameFr}
                  {describe && <span className="block mt-1 text-xs">{describe(opt)}</span>}
                </span>
              </button>
            ))}
          </div>

          <button onClick={onClose} className="px-6 py-2 bg-gray-200 rounded">
            Annuler
          </button>
        </div>
      </div>
    </div>
  );
}
