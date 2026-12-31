"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  clockLeft,
  type SheetClockView,
  type ClockSide,
  type SheetClock,
} from "@bb/shared-types";
import { apiRequest } from "../../../../lib/api-client";

const button =
  "min-h-11 rounded-lg border border-slate-500 px-3 text-sm font-bold disabled:opacity-50";
const input = "min-h-11 min-w-0 rounded-lg bg-white px-2 text-slate-950";
function display(ms: number) {
  const seconds = Math.ceil(ms / 1000);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

export default function LiveClock({
  pairingId,
  names,
  onTurn,
}: {
  pairingId: string;
  names: Record<ClockSide, string>;
  onTurn: (half: 1 | 2, turn: number, limit: number) => void;
}) {
  const url = "/leagues/pairings/" + pairingId + "/sheet/clock";
  const [view, setView] = useState<SheetClockView>();
  const [now, setNow] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<SheetClock["mode"]>("turn");
  const [alerts, setAlerts] = useState(false);
  const [field, setField] = useState("rerolls");
  const sync = useRef({ revision: -1, server: 0, local: 0 });
  const lock = useRef(false);
  const alerted = useRef("");
  const accept = useCallback((data: SheetClockView) => {
    if (!Number.isFinite(data?.now)) return;
    const revision = data.clock?.revision ?? 0;
    if (
      revision < sync.current.revision ||
      (revision === sync.current.revision && data.now < sync.current.server)
    )
      return;
    sync.current = { revision, server: data.now, local: performance.now() };
    setNow(data.now);
    setView(data);
    setError((old) =>
      old.startsWith("Synchronisation impossible") ? "" : old,
    );
  }, []);
  const refresh = useCallback(async () => {
    try {
      accept(await apiRequest<SheetClockView>(url));
    } catch {
      setError("Synchronisation impossible. Vérifiez votre connexion.");
    }
  }, [url, accept]);
  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => {
      if (!document.hidden && !lock.current) void refresh();
    }, 3000);
    const wake = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(poll);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [refresh]);
  const c = view?.clock;
  const running = c?.startedAt != null && !!view?.editable;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(
      () =>
        setNow(sync.current.server + performance.now() - sync.current.local),
      250,
    );
    return () => clearInterval(timer);
  }, [running]);
  const { half, turn, limit } = c ?? {};
  useEffect(() => {
    if (half && turn && limit) onTurn(half, turn, limit);
  }, [half, turn, limit, onTurn]);
  const expired = c && c.mode !== "off" && clockLeft(c, c.active, now) === 0;
  useEffect(() => {
    if (!c || !running || !alerts || !expired) return;
    const key = [c.half, c.turn, c.active].join("-");
    if (alerted.current !== key) {
      alerted.current = key;
      navigator.vibrate?.([200, 100, 200]);
    }
  }, [c, alerts, running, expired]);
  async function send(command: object) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      accept(
        await apiRequest<SheetClockView>(url, {
          method: "POST",
          body: JSON.stringify({ ...command, revision: c?.revision ?? 0 }),
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Commande refusée");
      await refresh();
    } finally {
      window.setTimeout(() => {
        lock.current = false;
        setBusy(false);
      }, 450);
    }
  }
  if (!view) return error ? <p role="alert">{error}</p> : null;
  if (!view.editable) return null;
  const sides = ["home", "away"] as const;
  const options = sides.map((side) => (
    <option key={side} value={side}>
      {names[side]}
    </option>
  ));
  return (
    <section
      aria-label="Horloge Live"
      className="space-y-2 rounded-xl bg-slate-900 p-3 text-white"
    >
      {error && (
        <p role="alert" className="text-amber-300">
          {error}
        </p>
      )}
      {!c ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            void send({
              action: "start",
              mode,
              seconds: mode === "off" ? 1 : Number(data.get("seconds")),
              first: data.get("first"),
            });
          }}
        >
          <label className="grid gap-1 text-sm">
            Horloge
            <select
              className={input}
              value={mode}
              onChange={(e) => setMode(e.target.value as SheetClock["mode"])}
            >
              <option value="turn">Par tour</option>
              <option value="bank">Réserve par coach</option>
              <option value="off">Compteurs seuls</option>
            </select>
          </label>
          {mode !== "off" && (
            <label className="grid gap-1 text-sm">
              Secondes
              <input
                className={input + " w-24"}
                key={mode}
                name="seconds"
                type="number"
                min={1}
                max={14400}
                required
                defaultValue={mode === "turn" ? 240 : 1800}
              />
            </label>
          )}
          <label className="grid min-w-0 flex-1 gap-1 text-sm">
            Premier coach
            <select name="first" className={input}>
              {options}
            </select>
          </label>
          <button className={button} disabled={busy}>
            Démarrer
          </button>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap justify-between gap-2">
            <strong>
              {c.finished
                ? "Tours terminés"
                : "Mi-temps " + c.half + " · Tour " + c.turn + "/" + c.limit}
            </strong>
            {c.mode !== "off" && (
              <span>
                {running
                  ? c.mode === "bank"
                    ? "Réserve"
                    : "Par tour"
                  : "En pause"}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {sides.map((side) => (
              <div
                key={side}
                className={
                  "min-w-0 rounded-lg p-2 " +
                  (c.active === side && !c.finished
                    ? "bg-amber-300 text-slate-950"
                    : "bg-slate-800")
                }
              >
                <div className="truncate font-bold">
                  {c.active === side && !c.finished ? "▶ " : ""}
                  {names[side]}
                </div>
                {c.mode !== "off" && (
                  <div className="text-3xl font-bold tabular-nums">
                    {display(clockLeft(c, side, now))}
                  </div>
                )}
                <button
                  type="button"
                  className={button + " w-full"}
                  disabled={busy || c.finished || !c.rerolls[side]}
                  aria-label={"Utiliser une relance pour " + names[side]}
                  onClick={() => send({ action: "use", side })}
                >
                  Relances {c.rerolls[side]} −
                </button>
              </div>
            ))}
          </div>
          {expired && !c.finished && (
            <p role="status">Temps écoulé · le match continue.</p>
          )}
          {!c.finished && (
            <div className="flex gap-2">
              {c.mode !== "off" && (
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => send({ action: running ? "pause" : "resume" })}
                >
                  {running ? "Pause" : "Reprendre"}
                </button>
              )}
              <button
                type="button"
                className={button + " flex-1 bg-emerald-700"}
                disabled={busy}
                onClick={() => send({ action: "next" })}
              >
                {c.turn === c.limit && c.active !== c.first
                  ? c.half === 1
                    ? "Mi-temps"
                    : "Terminer les tours"
                  : "Passer la main"}
              </button>
            </div>
          )}
          {c.mode !== "off" && (
            <label className="block text-sm">
              <input
                type="checkbox"
                checked={alerts}
                onChange={(e) => setAlerts(e.target.checked)}
              />{" "}
              Vibrer à zéro sur cet appareil si disponible
            </label>
          )}
          <details>
            <summary className="cursor-pointer py-2">
              Corriger · {c.corrections.length} modification(s)
            </summary>
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                void send({
                  action: "correct",
                  side: data.get("side"),
                  field,
                  value: Number(data.get("value")),
                });
              }}
            >
              <select
                className={input}
                aria-label="Équipe à corriger"
                name="side"
              >
                {options}
              </select>
              <select
                className={input}
                aria-label="Compteur"
                value={field}
                onChange={(e) => setField(e.target.value)}
              >
                <option value="rerolls">Relances</option>
                <option value="active">Coach actif</option>
                <option value="turn">Tour</option>
                {c.mode !== "off" && (
                  <option value="seconds">Secondes restantes</option>
                )}
              </select>
              {field !== "active" && (
                <input
                  className={input + " w-24"}
                  name="value"
                  aria-label="Nouvelle valeur"
                  type="number"
                  required
                  min={field === "turn" ? 1 : 0}
                  max={
                    field === "seconds"
                      ? c.duration / 1000
                      : field === "turn"
                        ? c.limit
                        : 16
                  }
                />
              )}
              <button className={button} disabled={busy}>
                Appliquer
              </button>
            </form>
            {c.corrections.map((item, i) => (
              <p key={i} className="text-xs">
                {new Date(item.at).toLocaleTimeString("fr-FR")} ·{" "}
                {item.by === "commissioner" ? "Commissaire" : names[item.by]} ·{" "}
                {item.before
                  .replace("rerolls", "Relances")
                  .replace("seconds", "Temps (s)")
                  .replace("turn", "Tour")
                  .replace("active", "Coach actif")
                  .replace(
                    /home|away/g,
                    (side) => names[side as ClockSide],
                  )}{" "}
                →{" "}
                {item.after === "home" || item.after === "away"
                  ? names[item.after]
                  : item.after}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
