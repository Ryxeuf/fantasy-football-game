"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import { apiRequest, ApiClientError } from "../lib/api-client";
import { enqueue, drain, pendingEvents } from "../lib/offline-events";
import {
  privateKey,
  readLocal,
  saveLocal,
  prepareKit,
} from "../lib/offline-storage";

type Side = {
  name: string;
  players: { name: string; number: number; id: string }[];
};
type Sheet = {
  id: string;
  status: string;
  contentRevision?: number;
  submittedByHomeAt?: string | null;
  submittedByAwayAt?: string | null;
};

export function useOfflineSheet(
  id: string,
  sheet: Sheet | undefined,
  home: Side | null,
  away: Side | null,
  editable: boolean,
  refresh: () => Promise<void>,
  form: Record<string, unknown>,
) {
  const [rows, setRows] = useState<ReturnType<typeof pendingEvents>>([]);
  const [online, setOnline] = useState(true);
  const [message, setMessage] = useState("");
  const [syncing, setSyncing] = useState(false);
  const running = useRef(false);
  const revision = sheet?.contentRevision;
  const ready = !!sheet && revision !== undefined;
  const path = "/leagues/pairings/" + encodeURIComponent(id) + "/sheet/events";
  const post = useCallback(
    (body: unknown) =>
      apiRequest(path, { method: "POST", body: JSON.stringify(body) }),
    [path],
  );
  const sync = useCallback(async () => {
    if (running.current || !ready) return;
    running.current = true;
    try {
      const queue = pendingEvents(id);
      setRows(queue);
      if (!navigator.onLine || !queue.length || queue[0].item.conflict) return;
      setSyncing(true);
      await drain(id, post);
      const remaining = pendingEvents(id);
      setRows(remaining);
      setMessage(remaining.length ? "" : "Événements synchronisés.");
      await refresh();
    } catch {
      setMessage(
        "Synchronisation impossible. Vérifiez le réseau et le stockage local.",
      );
    } finally {
      running.current = false;
      setSyncing(false);
    }
  }, [id, post, ready, refresh]);
  useEffect(() => {
    function update() {
      setOnline(navigator.onLine);
      void sync();
    }
    update();
    const timer = setInterval(() => {
      if (navigator.onLine && document.visibilityState === "visible")
        void sync();
    }, 30000);
    window.addEventListener("na-session-change", update);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener("storage", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("na-session-change", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener("storage", update);
    };
  }, [sync]);
  async function send(
    body: {
      kind: string;
      team: string;
      mutationId: string;
      confirmDuplicateOf?: string;
    },
    label: string,
  ) {
    if (!ready || !sheet || revision === undefined) return post(body);
    const session = privateKey("event", id);
    if (navigator.onLine && !pendingEvents(id).length) {
      try {
        return await post(body);
      } catch (e) {
        if (e instanceof ApiClientError || !(e instanceof TypeError)) throw e;
      }
    }
    try {
      if (!session || session !== privateKey("event", id))
        throw new Error("Session modifiée");
      enqueue(id, sheet.id, revision, body, label);
      setRows(pendingEvents(id));
      setMessage("");
    } catch {
      throw new Error(
        "Enregistrement local impossible. Gardez cette saisie ouverte.",
      );
    }
  }
  const signed = sheet?.submittedByHomeAt || sheet?.submittedByAwayAt;
  // Actualiser seulement une copie explicitement préparée, jamais une
  // révision en attente de rapprochement avec le serveur.
  useEffect(() => {
    if (!ready || !sheet) return;
    try {
      const key = privateKey("sheet", id);
      const copy = readLocal<{ sheetId: string; revision: number }>(key);
      if (!copy) return;
      if (!editable || signed || copy.sheetId !== sheet.id) {
        localStorage.removeItem(key);
      } else if (copy.revision !== revision && !pendingEvents(id).length) {
        saveLocal(key, { ...copy, revision });
      }
    } catch {
      setMessage("Impossible d’actualiser le kit sur cet appareil.");
    }
  }, [id, ready, sheet, signed, editable, revision]);
  const first = rows[0];
  function resolve(keep: boolean) {
    if (!first || revision === undefined || !sheet) return;
    if (keep) {
      const { item, key } = first;
      if (sheet.id !== item.body.offlineBase.sheetId || signed || !editable)
        return;
      saveLocal(key, {
        label: item.label,
        order: item.order,
        body: {
          ...item.body,
          confirmDuplicateOf: item.duplicate,
          offlineBase: { ...item.body.offlineBase, revision },
        },
      });
    } else if (window.confirm("Retirer uniquement cette saisie locale ?"))
      localStorage.removeItem(first.key);
    setMessage("");
    void sync();
  }
  async function prepare() {
    if (!home || !away || !sheet || !ready) return;
    const key = privateKey("sheet", id);
    const side = ({ name, players }: Side) => ({
      name,
      players: players.map(({ name, id, number }) => ({ name, id, number })),
    });
    try {
      await prepareKit();
      if (key !== privateKey("sheet", id)) return;
      saveLocal(key, {
        id,
        form,
        sheetId: sheet.id,
        revision,
        home: side(home),
        away: side(away),
        url: location.pathname,
        date: Date.now(),
      });
      setMessage(
        "Kit prêt. Après fermeture, rouvrez cette adresse pour saisir les événements. Les signatures exigent une connexion.",
      );
    } catch {
      setMessage("Préparation impossible. Vérifiez le réseau et le stockage.");
    }
  }
  const panel =
    ready && (editable || first) ? (
      <section
        className="rounded-lg border bg-white p-3 text-sm text-slate-900"
        aria-live="polite"
      >
        <div className="flex flex-wrap items-center gap-3">
          <strong>
            {online
              ? syncing
                ? "Synchronisation…"
                : first
                  ? rows.length + " en attente"
                  : "En ligne"
              : "Hors ligne · signatures indisponibles"}
          </strong>
          {editable && !signed && online && (
            <button type="button" className="underline" onClick={prepare}>
              Préparer le kit hors ligne
            </button>
          )}
          {first && online && !first.item.conflict && (
            <button type="button" disabled={syncing} onClick={sync}>
              Synchroniser
            </button>
          )}
        </div>
        {message && <p>{message}</p>}
        {rows.map(({ key, item }) => (
          <p key={key}>En attente · {item.label}</p>
        ))}
        {first?.item.conflict && (
          <div className="mt-2 rounded bg-amber-50 p-2">
            <strong>Conflit · {first.item.label}</strong>
            <p>{first.item.conflict} Vérifiez le journal avant de choisir.</p>
            {online &&
              editable &&
              !signed &&
              first.item.body.offlineBase.sheetId === sheet?.id && (
                <button
                  className="mr-3 underline"
                  type="button"
                  onClick={() => resolve(true)}
                >
                  {first.item.duplicate
                    ? "Confirmer un second événement"
                    : "Réessayer sur la version affichée"}
                </button>
              )}
            <button
              type="button"
              className="underline"
              onClick={() => resolve(false)}
            >
              Écarter ma saisie
            </button>
          </div>
        )}
      </section>
    ) : null;
  return { send, panel, blocked: !online || !!first || syncing };
}
