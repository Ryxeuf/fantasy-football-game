"use client";
import { useState } from "react";
import { downloadCoachFile, readTemplate } from "../../../lib/coach-files";

type Template = ReturnType<typeof readTemplate>;
export default function TemplateTools({
  en,
  data,
  positions,
  limits,
  apply,
}: {
  en: boolean;
  data: Template;
  positions: Parameters<typeof readTemplate>[2];
  limits: Parameters<typeof readTemplate>[3];
  apply: (template: Template) => void;
}) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<Template | null>(null);
  const style =
    "min-h-11 rounded-lg border px-3 font-semibold hover:bg-gray-100";
  function file() {
    const json = JSON.stringify({ version: 1, ...data }, null, 2);
    readTemplate(json, data, positions, limits);
    return new File([json], "nufflearena-" + data.roster + ".json", {
      type: "application/json",
    });
  }
  async function send(share: boolean) {
    try {
      const f = file();
      if (share && navigator.canShare?.({ files: [f] }))
        await navigator.share({ files: [f] });
      else downloadCoachFile(f);
      setMessage("");
    } catch (e) {
      if (e instanceof Error && e.name === "AbortError") return;
      setMessage(
        en
          ? "Check quantities or try downloading again."
          : "Vérifie les quantités ou réessaie le téléchargement.",
      );
    }
  }
  return (
    <details className="rounded-xl border bg-white p-3 text-sm text-gray-900">
      <summary className="cursor-pointer py-3 font-semibold">
        {en
          ? "Import or share a lineup"
          : "Importer ou partager une composition"}
      </summary>
      <p>
        {en
          ? "Positions and staff only. Select the same roster, season and format before importing. Other settings stay unchanged."
          : "Postes et staff uniquement. Choisis le même roster, la même saison et le même format avant import. Les autres réglages restent inchangés."}
      </p>
      <div className="my-3 flex flex-wrap gap-2">
        <button type="button" className={style} onClick={() => send(false)}>
          {en ? "Download JSON" : "Télécharger le JSON"}
        </button>
        <button type="button" className={style} onClick={() => send(true)}>
          {en ? "Share or download" : "Partager ou télécharger"}
        </button>
      </div>
      <label>
        {en ? "Import JSON" : "Importer un JSON"}
        <input
          type="file"
          accept=".json,application/json"
          className="block w-full py-3"
          onChange={async (event) => {
            const f = event.target.files?.[0];
            event.target.value = "";
            setPending(null);
            setMessage("");
            if (!f) return;
            try {
              if (f.size > 32768) throw Error("Size");
              setPending(readTemplate(await f.text(), data, positions, limits));
            } catch {
              setMessage(
                en
                  ? "Invalid or incompatible file."
                  : "Fichier invalide ou incompatible.",
              );
            }
          }}
        />
      </label>
      {pending && (
        <button
          className={style}
          type="button"
          onClick={() => {
            apply(pending);
            setPending(null);
            setMessage(
              en
                ? "Applied. Check the budget before saving."
                : "Composition appliquée. Vérifie le budget avant de créer l’équipe.",
            );
          }}
        >
          {en
            ? "Replace positions and staff"
            : "Remplacer les postes et le staff"}{" "}
          ({Object.values(pending.counts).reduce((a, b) => a + b, 0)})
        </button>
      )}
      <p role="status">{message}</p>
    </details>
  );
}
