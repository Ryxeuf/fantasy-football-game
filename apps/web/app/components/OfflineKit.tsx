"use client";
import { useEffect, useState } from "react";
import { prepareKit, privateKey, saveLocal } from "../lib/offline-storage";

type Player = {
  name: string;
  number: number;
  position: string;
  ma?: number;
  st?: number;
  ag?: number;
  pa?: number | null;
  av?: number;
  skills?: string | null;
};
export default function OfflineKit({
  team,
}: {
  team?: { id: string; name: string; players: Player[] };
}) {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    try {
      setSaved(!!team && !!localStorage.getItem(privateKey("team", team.id)));
    } catch {}
  }, [team?.id]);
  async function download() {
    setBusy(true);
    try {
      const key = team ? privateKey("team", team.id) : "";
      await prepareKit();
      if (team) {
        if (!key || key !== privateKey("team", team.id)) throw new Error();
        saveLocal(key, {
          name: team.name,
          date: Date.now(),
          players: team.players.map(
            ({ name, number, position, skills, ma, st, ag, pa, av }) => ({
              name,
              number,
              position,
              skills,
              ma,
              st,
              ag,
              pa,
              av,
            }),
          ),
        });
        setSaved(true);
      }
      setStatus(
        "Disponible sur cet appareil. Actualisez avant le prochain match.",
      );
    } catch {
      setStatus(
        "Téléchargement impossible. Vérifiez la connexion et l’espace disponible.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
      <button
        type="button"
        className="rounded bg-emerald-800 px-3 py-2 text-white"
        disabled={busy}
        onClick={download}
      >
        {busy
          ? "Téléchargement…"
          : saved
            ? "Actualiser le roster hors ligne"
            : team
              ? "Garder ce roster hors ligne"
              : "Télécharger les règles hors ligne"}
      </button>
      {team && saved && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            localStorage.removeItem(privateKey("team", team.id));
            setSaved(false);
            setStatus("Copie locale retirée.");
          }}
        >
          Retirer la copie
        </button>
      )}
      <a className="underline" href="/offline-kit">
        Kit hors ligne
      </a>
      <span role="status">{status}</span>
    </div>
  );
}
