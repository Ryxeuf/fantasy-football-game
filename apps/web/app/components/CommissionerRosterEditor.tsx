"use client";

import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../lib/api-client";
import type { RosterPlayer } from "./TeamRosterPanel";
import RosterManagement from "./RosterManagement";

interface EditorData {
  revision: string;
  before: Pick<RosterPlayer, "ma" | "st" | "ag" | "pa" | "av" | "spp"> & {
    valueOverride: number | null;
    skills: string[];
  };
  catalogue: { slug: string; nameFr: string }[];
}

interface Props {
  base: string;
  players: RosterPlayer[];
  onSaved: () => void;
}

const labels = {
  ma: "M",
  st: "F",
  ag: "AG",
  pa: "CP",
  av: "AR",
  spp: "PSP",
} as const;
const field =
  "block w-full rounded border border-gray-300 bg-white p-2 text-sm";

export default function CommissionerRosterEditor({
  base,
  players,
  onSaved,
}: Props) {
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const player = players.find((p) => p.id === id);
  return (
    <section className="my-4 space-y-3 rounded-xl border border-amber-300 bg-white p-4">
      <RosterManagement key={base} base={base} onSaved={onSaved} />
      <label className="block font-semibold">
        Corriger le roster · Commissaire
        <select
          className={field}
          disabled={busy}
          value={id}
          onChange={(e) => setId(e.target.value)}
        >
          <option value="">Choisir un joueur…</option>
          {players
            .filter((p) => !p.dead && p.number !== null)
            .map((p) => (
              <option key={p.id} value={p.id}>
                #{p.number} · {p.name} · {p.positionName ?? p.position}
              </option>
            ))}
        </select>
      </label>
      {player && (
        <PlayerForm
          key={base + id}
          url={`${base}/players/${encodeURIComponent(id)}/correction`}
          value={player.value}
          busy={busy}
          setBusy={setBusy}
          onSaved={onSaved}
          onClose={() => setId("")}
        />
      )}
    </section>
  );
}

function PlayerForm({
  url,
  value,
  busy,
  setBusy,
  onSaved,
  onClose,
}: {
  url: string;
  value?: number;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onSaved: () => void;
  onClose: () => void;
}) {
  const [data, setData] = useState<EditorData | null>(null);
  const [skills, setSkills] = useState<string[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    apiRequest<EditorData>(url)
      .then((result) => {
        if (cancelled) return;
        setSkills(result.before.skills);
        setData(result);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data || busy) return;
    const form = new FormData(e.currentTarget);
    const numbers = Object.fromEntries(
      [...Object.keys(labels), "valueOverride"].map((key) => [
        key,
        form.get(key) === "" ? null : Number(form.get(key)),
      ]),
    );
    setBusy(true);
    setError("");
    try {
      await apiRequest(url, {
        method: "PATCH",
        body: JSON.stringify({ ...numbers, skills, revision: data.revision }),
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return <p role="status">{error || "Chargement du joueur…"}</p>;
  return (
    <form onSubmit={save}>
      <fieldset disabled={busy} className="space-y-3">
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {(Object.keys(labels) as Array<keyof typeof labels>).map((key) => (
            <label key={key}>
              {labels[key]}
              <input
                className={field}
                name={key}
                type="number"
                min={key === "spp" ? 0 : 1}
                max={key === "spp" ? 99999 : key === "av" ? 2147483647 : 10}
                required={key !== "pa"}
                defaultValue={data.before[key] ?? ""}
                placeholder="—"
              />
            </label>
          ))}
        </div>
        <label className="block">
          Valeur fixe en po · valeur actuelle {value?.toLocaleString("fr-FR")}{" "}
          po
          <input
            className={field}
            name="valueOverride"
            type="number"
            min={0}
            max={10000000}
            defaultValue={data.before.valueOverride ?? ""}
            placeholder="Automatique"
          />
        </label>
        <p className="text-sm text-gray-600">
          Laissez la valeur vide pour rétablir le calcul automatique. Une CP
          vide signifie sans passe.
        </p>
        <div className="flex flex-wrap gap-2">
          {skills.map((slug) => (
            <button
              type="button"
              className="rounded-full bg-amber-100 px-3 py-1 text-sm"
              key={slug}
              onClick={() => setSkills(skills.filter((s) => s !== slug))}
            >
              {data.catalogue.find((s) => s.slug === slug)?.nameFr ?? slug} ×
            </button>
          ))}
        </div>
        <select
          className={field}
          aria-label="Ajouter une compétence"
          value=""
          onChange={(e) => {
            if (e.target.value) setSkills([...skills, e.target.value]);
          }}
        >
          <option value="">Ajouter une compétence…</option>
          {data.catalogue
            .filter((s) => !skills.includes(s.slug))
            .map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.nameFr}
              </option>
            ))}
        </select>
        <p className="text-sm text-gray-600">
          Les ajouts sont gratuits. Retirer une compétence acquise supprime son
          amélioration sans rembourser les PSP.
        </p>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <button
          className="rounded bg-slate-900 px-4 py-2 text-white"
          type="submit"
        >
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button className="ml-3" type="button" onClick={onClose}>
          Annuler
        </button>
      </fieldset>
    </form>
  );
}
