"use client";

import { useState } from "react";
import { getTeamColors, getTeamSpriteManifest, getTabletopMiniatureRoles } from "@bb/game-engine";
import { apiRequest } from "../../../lib/api-client";
import { useFeatureFlagOrOff } from "../../../hooks/useFeatureFlag";
import { ONLINE_PLAY_FLAG } from "../../../lib/featureFlagKeys";

const hex = (color: number) => "#" + color.toString(16).padStart(6, "0");

interface Props { teamId: string; rosterSlug?: string; initialPrimary?: string | null; initialSecondary?: string | null }
type SavedPalette = { jerseyPrimary: string | null; jerseySecondary: string | null };

/** Three existing atlas layers; tint only the material masks, not skin, leather or metal. */
function MiniaturePreview({ rosterSlug, role, primary, secondary }: { rosterSlug: string; role: number; primary: string; secondary: string }) {
  const atlas = getTeamSpriteManifest(rosterSlug);
  const roles = getTabletopMiniatureRoles(rosterSlug);
  if (!atlas?.primaryMaskUrl || !atlas.secondaryMaskUrl || !roles[role]) return null;
  const position = `${roles.length > 1 ? role * 100 / (roles.length - 1) : 0}% center`;
  const atlasSize = `${roles.length * 100}% 100%`;
  return (
    <div role="img" aria-label={`Aperçu du maillot : ${roles[role].label}`} className="relative mx-auto h-40 w-40 isolate"
      style={{ backgroundImage: `url(${atlas.atlasUrl})`, backgroundSize: atlasSize, backgroundPosition: position, backgroundRepeat: "no-repeat" }}>
      {[[atlas.primaryMaskUrl, primary], [atlas.secondaryMaskUrl, secondary]].map(([url, color]) => (
        <div key={url} className="absolute inset-0" style={{
          backgroundColor: color,
          mixBlendMode: "multiply",
          maskImage: `url(${url})`, WebkitMaskImage: `url(${url})`,
          maskSize: atlasSize, WebkitMaskSize: atlasSize,
          maskPosition: position, WebkitMaskPosition: position,
          maskRepeat: "no-repeat", WebkitMaskRepeat: "no-repeat",
        }} />
      ))}
    </div>
  );
}

export default function TeamJerseyEditor(props: Props) {
  // The jersey palette is exclusively an online-play customization.
  const enabled = useFeatureFlagOrOff(ONLINE_PLAY_FLAG);
  return enabled ? <TeamJerseyForm {...props} /> : null;
}

function TeamJerseyForm({ teamId, rosterSlug = "human", initialPrimary, initialSecondary }: Props) {
  const roles = getTabletopMiniatureRoles(rosterSlug);
  const defaults = getTeamColors(rosterSlug);
  const defaultPrimary = hex(defaults.primary);
  const defaultSecondary = hex(defaults.secondary);
  const [saved, setSaved] = useState<SavedPalette>({ jerseyPrimary: initialPrimary ?? null, jerseySecondary: initialSecondary ?? null });
  const [primary, setPrimary] = useState(initialPrimary ?? defaultPrimary);
  const [secondary, setSecondary] = useState(initialSecondary ?? defaultSecondary);
  const [role, setRole] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const dirty = primary !== (saved.jerseyPrimary ?? defaultPrimary) || secondary !== (saved.jerseySecondary ?? defaultSecondary);

  async function save(reset = false) {
    if (busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await apiRequest<{ team: SavedPalette }>(`/team/${encodeURIComponent(teamId)}/jersey`, {
        method: "PATCH",
        body: JSON.stringify({ primary: reset ? null : primary, secondary: reset ? null : secondary }),
      });
      setSaved(result.team);
      setPrimary(result.team.jerseyPrimary ?? defaultPrimary);
      setSecondary(result.team.jerseySecondary ?? defaultSecondary);
      setMessage("Maillot enregistré pour vos prochains matchs.");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Impossible d'enregistrer le maillot.");
    } finally { setBusy(false); }
  }

  if (!roles.length) return null;
  return (
    <section className="rounded-lg border bg-white p-4" data-testid="team-jersey-editor">
      <h3 className="text-lg font-semibold">Maillot de l'équipe</h3>
      <p className="mt-1 text-sm text-gray-600">Choisissez les couleurs des figurines. Elles sont conservées pour vos prochains matchs en ligne.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg bg-gradient-to-br from-stone-100 to-stone-300 p-3">
          <MiniaturePreview rosterSlug={rosterSlug} role={role} primary={primary} secondary={secondary} />
          <label className="block text-sm font-medium">Poste
            <select className="ml-2 rounded border bg-white p-1" value={role} onChange={e => setRole(Number(e.target.value))}>
              {roles.map((item, i) => <option key={item.frame} value={i}>{item.label}</option>)}
            </select>
          </label>
        </div>
        <div className="space-y-3">
          <label className="flex items-center justify-between gap-2 text-sm font-medium">Couleur du maillot
            <input type="color" aria-label="Couleur du maillot" value={primary} disabled={busy} onChange={e => setPrimary(e.target.value)} />
          </label>
          <label className="flex items-center justify-between gap-2 text-sm font-medium">Couleur des épaulières
            <input type="color" aria-label="Couleur des épaulières" value={secondary} disabled={busy} onChange={e => setSecondary(e.target.value)} />
          </label>
          <button type="button" className="rounded-md bg-blue-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy || !dirty} onClick={() => void save()}>Enregistrer le maillot</button>
          <button type="button" className="block text-sm underline disabled:opacity-50" disabled={busy || (!dirty && !saved.jerseyPrimary)} onClick={() => void save(true)}>Rétablir les couleurs par défaut</button>
          {message && <p role="status" className="text-sm text-green-700">{message}</p>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        </div>
      </div>
    </section>
  );
}
