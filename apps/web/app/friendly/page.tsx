"use client";
import { FRIENDLY_FLAG } from "../lib/featureFlagKeys";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useOptionalFeatureFlagContext } from "../contexts/FeatureFlagContext";
import { apiRequest } from "../lib/api-client";
import { matchSheetHref } from "../lib/competition-links";
import { dynamicRoute } from "../lib/typed-route";

type Team = { id: string; name: string; ruleset: string; format: string };
type Fixture = {
  id: string;
  createdAt: string;
  expiresAt: string;
  homeTeam: { name: string };
  awayTeam: { name: string } | null;
  sheet: {
    status: string;
    scoreHome: number | null;
    scoreAway: number | null;
  } | null;
};
const button =
  "min-h-11 rounded-lg bg-emerald-800 px-4 font-semibold text-white disabled:opacity-50";
export default function FriendlyPage() {
  const router = useRouter();
  const flags = useOptionalFeatureFlagContext();
  const enabled = flags?.flags.has(FRIENDLY_FLAG);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState("");
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [token, setToken] = useState("");
  const [offer, setOffer] = useState<{ id: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    const data = await apiRequest<{ fixtures: Fixture[] }>("/friendly");
    setFixtures(data.fixtures);
    setOffer((prev) =>
      prev && data.fixtures.some((f) => f.id === prev.id && !f.awayTeam)
        ? prev
        : null,
    );
  }, []);
  useEffect(() => {
    const code = window.location.hash.slice(1);
    if (/^[a-f0-9]{64}$/.test(code))
      sessionStorage.setItem("friendly-invite", code);
    if (code)
      window.history.replaceState(window.history.state, "", "/friendly");
    setToken(sessionStorage.getItem("friendly-invite") ?? "");
    if (!localStorage.getItem("auth_token")) {
      router.replace("/login?redirect=/friendly");
      return;
    }
    if (!enabled) return;
    Promise.all([apiRequest<{ teams: Team[] }>("/team/mine"), refresh()])
      .then(([data]) => {
        setTeams(data.teams);
        setTeamId(data.teams[0]?.id ?? "");
      })
      .catch(() =>
        setMessage("Chargement impossible. Réessaie dans un instant."),
      );
  }, [enabled, refresh, router]);
  useEffect(() => {
    if (!enabled || !fixtures.some((f) => !f.awayTeam)) return;
    const timer = setInterval(() => {
      if (!document.hidden) void refresh().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [fixtures, enabled, refresh]);
  function forget() {
    sessionStorage.removeItem("friendly-invite");
    setToken("");
  }
  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      const result = await apiRequest<{ id: string; token?: string }>(
        "/friendly",
        {
          method: "POST",
          body: JSON.stringify({ teamId, ...(token ? { token } : {}) }),
        },
      );
      if (token) {
        forget();
        router.push(dynamicRoute(matchSheetHref("friendly", result.id)));
        return;
      }
      setOffer({
        id: result.id,
        url: window.location.origin + "/friendly#" + result.token,
      });
      await refresh();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Invitation indisponible.");
    } finally {
      setBusy(false);
    }
  }
  async function cancel(id: string) {
    setBusy(true);
    try {
      await apiRequest("/friendly/" + id, { method: "DELETE" });
      await refresh();
    } catch {
      setMessage("Impossible d’annuler cette invitation. Actualise la liste.");
    } finally {
      setBusy(false);
    }
  }
  if (flags?.loading) return <p className="p-6">Chargement…</p>;
  if (!enabled)
    return (
      <p className="p-6">
        Les matchs amicaux ne sont pas activés pour ton compte.
      </p>
    );
  return (
    <main className="mx-auto max-w-2xl space-y-5 p-4 text-slate-900">
      <Link href="/me/teams" className="underline">
        ← Mes équipes
      </Link>
      <h1 className="text-2xl font-bold">Matchs amicaux</h1>
      <p>
        Chaque coach choisit son équipe. Même saison et même format requis. La
        seconde signature clôt le match sans modifier les équipes ni les
        classements.
      </p>
      <section className="space-y-3 rounded-xl border bg-white p-4">
        <h2 className="font-bold">
          {token ? "Rejoindre une rencontre" : "Inviter un coach"}
        </h2>
        <label className="block">
          Mon équipe
          <select
            className="mt-1 block min-h-11 w-full rounded-lg border p-2"
            value={teamId}
            onChange={(e) => setTeamId(e.target.value)}
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.ruleset === "season_2" ? "S2" : "S3"} ·{" "}
                {t.format === "sevens" ? "Sevens" : "11"}
              </option>
            ))}
          </select>
        </label>
        {!teams.length && (
          <Link className="block underline" href="/me/teams/new">
            Créer une équipe
          </Link>
        )}
        <button className={button} disabled={busy || !teamId} onClick={submit}>
          {token ? "Accepter l’invitation" : "Créer un lien et un QR code"}
        </button>
        {token && (
          <button className="min-h-11 px-3 underline" onClick={forget}>
            Ignorer
          </button>
        )}
        {offer && (
          <div className="space-y-3">
            <p>
              Invitation à usage unique, valable 24 h. Garde ce lien avant de
              quitter la page.
            </p>
            <QRCodeSVG
              value={offer.url}
              size={192}
              marginSize={4}
              title="Invitation au match amical"
            />
            <input
              aria-label="Lien d’invitation"
              readOnly
              className="w-full rounded border p-2"
              value={offer.url}
              onFocus={(e) => e.target.select()}
            />
            <button
              className={button}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(offer.url);
                  setMessage("Lien copié.");
                } catch {
                  setMessage("Sélectionne le lien pour le copier.");
                }
              }}
            >
              Copier le lien
            </button>
          </div>
        )}
        <p role="status">{message}</p>
      </section>
      <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Mes rencontres</h2>
        <button className="min-h-11 px-2 underline" onClick={() => refresh().catch(() => setMessage("Actualisation impossible."))}>Actualiser</button>
      </div>
      {!fixtures.length && <p>Aucune rencontre pour le moment.</p>}
      {fixtures.map((f) => (
        <article
          key={f.id}
          className="space-y-2 rounded-xl border bg-white p-4"
        >
          <p className="text-sm">
            {new Date(f.createdAt).toLocaleDateString("fr-FR")}
          </p>
          <h3 className="break-words font-bold">
            {f.homeTeam.name} ·{" "}
            {f.awayTeam?.name ?? "En attente d’un adversaire"}
          </h3>
          <p className="text-sm text-slate-600">{!f.awayTeam
            ? "Lien valable jusqu’au " + new Date(f.expiresAt).toLocaleString("fr-FR")
            : f.sheet?.status === "validated" ? "Résultat validé"
            : f.sheet?.status === "submitted_home" ? "Signature attendue · " + f.awayTeam.name
            : f.sheet?.status === "submitted_away" ? "Signature attendue · " + f.homeTeam.name
            : f.sheet ? "Saisie en cours" : "Prêt à jouer"}</p>
          {f.awayTeam ? (
            <Link
              className="inline-flex min-h-11 items-center font-semibold text-emerald-800 underline"
              href={dynamicRoute(matchSheetHref("friendly", f.id))}
            >
              {f.sheet?.status === "validated"
                ? f.sheet.scoreHome +
                  " – " +
                  f.sheet.scoreAway +
                  " · Voir la feuille"
                : "Ouvrir la feuille de match"}
            </Link>
          ) : (
            <button
              className="min-h-11 text-red-800 underline"
              disabled={busy}
              onClick={() => cancel(f.id)}
            >
              Annuler l’invitation
            </button>
          )}
        </article>
      ))}
    </main>
  );
}
