"use client";

/**
 * Composants d'ecoute / controles "in-game" sans logique metier (UI helpers).
 *
 * - `TurnNotificationListener` : declenche la notification "c'est ton tour"
 *   via `useTurnNotification` (hook). Ne rend rien.
 * - `SoundEffectsListener` : joue les SFX sur changement de gameLog via
 *   `useSoundEffects` (hook). Ne rend rien.
 * - `SoundToggleButton` : bouton flottant mute/unmute, UI pure cliente du
 *   `sound-manager`.
 *
 * Extraits de `play/[id]/page.tsx` dans le cadre du refactor S26.0b.
 */

import { useState, useCallback, useEffect, useRef } from "react";
import { type ExtendedGameState } from "@bb/game-engine";
import { useTurnNotification } from "../hooks/useTurnNotification";
import { useSoundEffects } from "../hooks/useSoundEffects";
import { getSoundManager } from "../hooks/sound-manager";

interface TurnNotificationListenerProps {
  isMyTurn: boolean;
  isActiveMatch: boolean;
}

export function TurnNotificationListener({
  isMyTurn,
  isActiveMatch,
}: TurnNotificationListenerProps) {
  useTurnNotification({ isMyTurn, isActiveMatch });
  return null;
}

interface SoundEffectsListenerProps {
  state: ExtendedGameState | null;
}

export function SoundEffectsListener({ state }: SoundEffectsListenerProps) {
  useSoundEffects({ state });
  return null;
}

export function SoundToggleButton({ musicEnabled = true }: { musicEnabled?: boolean }) {
  const track = useRef<HTMLAudioElement>(null);
  const [playing,setPlaying] = useState(false);
  const [error,setError] = useState(false);
  useEffect(() => {
    const pauseHidden = () => {
      if (document.hidden && track.current && !track.current.paused) track.current.pause();
    };
    document.addEventListener("visibilitychange", pauseHidden);
    return () => document.removeEventListener("visibilitychange", pauseHidden);
  }, []);
  useEffect(() => {
    const unlock = () => { if (!getSoundManager().isMuted()) getSoundManager().unlock(); };
    window.addEventListener("pointerdown",unlock);
    return () => window.removeEventListener("pointerdown",unlock);
  }, []);
  useEffect(() => {
    if (!musicEnabled) track.current?.pause();
  },[musicEnabled]);
  const [muted, setMuted] = useState(() => getSoundManager().isMuted());
  const handleToggle = useCallback(() => {
    const newMuted = getSoundManager().toggleMuted();
    if (newMuted) track.current?.pause();
    else getSoundManager().unlock();
    setMuted(newMuted);
  }, []);
  return (
    <div className="flex shrink-0 items-center gap-1">
    <audio ref={track} src="/audio/arena.mp3" preload="none" loop
      onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} />
    {musicEnabled && <button type="button" aria-pressed={playing}
      aria-label={playing ? "Arrêter la musique" : "Jouer la musique"}
      className="h-9 w-9 rounded-full bg-slate-800 text-lg text-white aria-pressed:bg-emerald-700"
      onClick={()=>{
        const el = track.current;
        if (!el) return;
        if (!el.paused) { el.pause(); return; }
        if (muted) handleToggle();
        el.volume = .35;
        setError(false);
        void el.play().catch(()=>setError(true));
      }}>♫</button>}
    {error && <span role="alert" className="text-xs">Audio indisponible</span>}
    <button
      onClick={handleToggle}
      className="shrink-0 bg-gray-800 hover:bg-gray-700 text-white rounded-full w-10 h-10 flex items-center justify-center shadow-lg transition-colors"
      title={muted ? "Activer le son" : "Couper le son"}
      aria-label={muted ? "Activer le son" : "Couper le son"}
    >
      {muted ? (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
          <path d="M11 5L6 9H2v6h4l5 4V5z" />
          <line x1="23" y1="9" x2="17" y2="15" />
          <line x1="17" y1="9" x2="23" y2="15" />
        </svg>
      ) : (
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5">
          <path d="M11 5L6 9H2v6h4l5 4V5z" />
          <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
        </svg>
      )}
    </button>
    </div>
  );
}
