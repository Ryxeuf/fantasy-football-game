"use client";
import { useEffect, useState } from "react";
import { useDisplayLanguage } from "../contexts/LanguageContext";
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
  const en = useDisplayLanguage() === "en";
  const messages = {
    ready: en
      ? "Available on this device. Refresh before your next match."
      : "Disponible sur cet appareil. Actualisez avant le prochain match.",
    error: en
      ? "Download failed. Check your connection and free space."
      : "Téléchargement impossible. Vérifiez la connexion et l’espace disponible.",
    removed: en ? "Local copy removed." : "Copie locale retirée.",
    blocked: en
      ? "Device storage unavailable."
      : "Stockage local indisponible.",
  };
  const [status, setStatus] = useState<keyof typeof messages>();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    try {
      setStatus(undefined);
      setSaved(!!team && !!localStorage.getItem(privateKey("team", team.id)));
    } catch {
      setSaved(false);
      setStatus("blocked");
    }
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
      setStatus("ready");
    } catch {
      setStatus("error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
      <button
        type="button"
        className="min-h-11 rounded bg-emerald-800 px-3 py-2 text-white"
        disabled={busy}
        onClick={download}
      >
        {busy
          ? en
            ? "Downloading…"
            : "Téléchargement…"
          : saved
            ? en
              ? "Refresh offline roster"
              : "Actualiser le roster hors ligne"
            : team
              ? en
                ? "Save roster offline"
                : "Garder ce roster hors ligne"
              : en
                ? "Download rules in French"
                : "Télécharger les règles hors ligne"}
      </button>
      {team && saved && (
        <button
          type="button"
          className="min-h-11"
          disabled={busy}
          onClick={() => {
            try {
              localStorage.removeItem(privateKey("team", team.id));
              setSaved(false);
              setStatus("removed");
            } catch {
              setStatus("blocked");
            }
          }}
        >
          {en ? "Remove local copy" : "Retirer la copie"}
        </button>
      )}
      <a className="underline" href="/offline-kit">
        {en ? "Offline kit" : "Kit hors ligne"}
      </a>
      <span role="status">{status && messages[status]}</span>
    </div>
  );
}
