"use client";
import { useRef, useState } from "react";
import {
  downloadCoachFile,
  previewTemplate,
  readTemplate,
} from "../../../lib/coach-files";

type Template = ReturnType<typeof readTemplate>;
export default function TemplateTools({
  en,
  data,
  positions,
  limits,
  apply,
  advanced,
  conflict,
}: {
  en: boolean;
  data: Template;
  advanced: boolean;
  conflict: (
    draft: Template,
  ) => "stars" | "specialists" | "bigGuys" | "advancements" | undefined;
  positions: (Parameters<typeof readTemplate>[2][number] & {
    displayName: string;
  })[];
  limits: Parameters<typeof readTemplate>[3];
  apply: (template: Template) => void;
}) {
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<ReturnType<
    typeof previewTemplate
  > | null>(null);
  const request = useRef(0);
  const issue = pending && conflict(pending.draft);
  const errors = {
    stars: en
      ? "Too many players including your stars."
      : "Trop de joueurs en comptant tes stars.",
    specialists: en
      ? "Too many non-linemen."
      : "Trop de joueurs hors Trois-quarts pour ce format.",
    bigGuys: en ? "Too many Big Guys." : "Plafond de Gros Bras dépassé.",
    advancements: en
      ? "Remove advancements on departing players first."
      : "Retire d’abord les améliorations des joueurs qui vont disparaître.",
  };
  const labels = {
    rerolls: en ? "Rerolls" : "Relances",
    assistants: "Assistants",
    cheerleaders: "Cheerleaders",
    dedicatedFans: en ? "Dedicated fans" : "Fans dévoués",
    apothecary: en ? "Apothecary" : "Apothicaire",
  };
  function value(v: number | boolean) {
    return typeof v === "number"
      ? v
      : v
        ? en
          ? "Yes"
          : "Oui"
        : en
          ? "No"
          : "Non";
  }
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
      if (share && typeof navigator.share === "function") {
        try {
          if (navigator.canShare?.({ files: [f] })) {
            await navigator.share({ files: [f] });
            setMessage("");
            return;
          }
        } catch (e) {
          if (
            typeof e === "object" &&
            e !== null &&
            "name" in e &&
            e.name === "AbortError"
          )
            return;
        }
      }
      downloadCoachFile(f);
      if (share) {
        setMessage(
          en
            ? "Sharing unavailable. JSON download started."
            : "Partage indisponible. Téléchargement du JSON lancé.",
        );
        return;
      }
      setMessage("");
    } catch (e) {
      if (
        typeof e === "object" &&
        e !== null &&
        "name" in e &&
        e.name === "AbortError"
      )
        return;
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
      {advanced && (
        <p>
          {en
            ? "Stars, advancements, SPP and inducements stay local. Competition membership is never imported."
            : "Stars, améliorations, PSP et coups de pouce restent locaux. Aucune inscription à une compétition n’est importée."}
        </p>
      )}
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
            const id = ++request.current;
            const f = event.target.files?.[0];
            event.target.value = "";
            setPending(null);
            setMessage("");
            if (!f) return;
            try {
              if (f.size > 32768) throw Error("Size");
              const preview = previewTemplate(
                await f.text(),
                data,
                positions,
                limits,
              );
              if (id === request.current) setPending(preview);
            } catch {
              if (id !== request.current) return;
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
        <div className="space-y-2">
          <h3 className="font-semibold">
            {en ? "Current → imported" : "Actuel → importé"}
          </h3>
          <ul>
            {positions.map((p) => (
              <li key={p.slug}>
                {p.displayName} · {data.counts[p.slug] ?? 0} →{" "}
                {pending.draft.counts[p.slug]}
              </li>
            ))}
            {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
              <li key={k}>
                {labels[k]} · {value(data[k])} → {value(pending.draft[k])}
              </li>
            ))}
          </ul>
          {!!pending.ignored.length && (
            <p className="break-all">
              {en ? "Ignored fields" : "Champs ignorés"} ·{" "}
              {pending.ignored.join(", ")}
            </p>
          )}
          {issue && <p role="alert">{errors[issue]}</p>}
          <button
            disabled={!!issue}
            className={style}
            type="button"
            onClick={() => {
              apply(pending.draft);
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
            ({Object.values(pending.draft.counts).reduce((a, b) => a + b, 0)})
          </button>
          <button
            type="button"
            className={style}
            onClick={() => setPending(null)}
          >
            {en ? "Cancel" : "Annuler"}
          </button>
        </div>
      )}
      <p role="status">{message}</p>
    </details>
  );
}
