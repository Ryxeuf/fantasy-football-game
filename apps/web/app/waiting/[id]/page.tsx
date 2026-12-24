"use client";
import { useEffect, useState } from "react";
import { apiRequest } from "../../lib/api-client";

type Summary = {
  id: string;
  status: string;
  teams: {
    local: { name: string; coach: string };
    visitor: { name: string; coach: string };
  };
  acceptances?: { local: boolean; visitor: boolean };
};

export default function WaitingPage({ params }: { params: { id: string } }) {
  const matchId = params.id;
  const [copied, setCopied] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [acceptedOnce, setAcceptedOnce] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelled, setCancelled] = useState(false);

  useEffect(() => {
    let timer: any;
    let aborted = false;
    const fetchSummary = async () => {
      try {
        setError(null);
        const token = localStorage.getItem("auth_token");
        if (!token) {
          window.location.href = "/login";
          return;
        }
        const data = await apiRequest<Summary>(`/match/${matchId}/summary`);
        setSummary(data);
        if (
          data?.status === "active" ||
          data?.status === "prematch" ||
          data?.status === "prematch-setup"
        ) {
          // Dès que la partie devient active ou en pré-match, rediriger vers /play/[id]
          window.location.href = `/play/${matchId}`;
          return;
        }
        if (data?.status === "cancelled") {
          setCancelled(true);
          aborted = true;
          return;
        }
      } catch (e: any) {
        setError(e?.message || "Erreur");
      } finally {
        if (!aborted) {
          timer = setTimeout(fetchSummary, 2000);
        }
      }
    };
    fetchSummary();
    return () => {
      aborted = true;
      if (timer) clearTimeout(timer);
    };
  }, [matchId]);

  const safeAcceptances = summary?.acceptances || {
    local: false,
    visitor: false,
  };
  const localAccepted = safeAcceptances.local;
  const visitorAccepted = safeAcceptances.visitor;

  async function acceptMatch() {
    try {
      setAccepting(true);
      setError(null);

      // Vérifier le statut avant d'essayer d'accepter
      if (
        summary?.status === "prematch" ||
        summary?.status === "active" ||
        summary?.status === "prematch-setup"
      ) {
        setError("Le match a déjà commencé");
        return;
      }

      const token = localStorage.getItem("auth_token");
      if (!token) {
        window.location.href = "/login";
        return;
      }
      await apiRequest<{ ok: boolean; started?: boolean }>("/match/accept", {
        method: "POST",
        body: JSON.stringify({ matchId }),
      });
      setAcceptedOnce(true);
      // Actualiser une fois immédiatement après acceptation
      try {
        const sumData = await apiRequest<Summary>(
          `/match/${matchId}/summary`,
        );
        setSummary(sumData);
        // Vérifier et rediriger manuellement si statut changé
        if (
          sumData?.status === "prematch-setup" ||
          sumData?.status === "prematch" ||
          sumData?.status === "active"
        ) {
          window.location.href = `/play/${matchId}`;
        }
      } catch {
        // Si le rafraîchissement échoue, on laisse le polling principal reprendre.
      }
    } catch (e: any) {
      setError(e?.message || "Erreur lors de l'acceptation");
    } finally {
      setAccepting(false);
    }
  }

  async function handleCancel() {
    const confirmed = window.confirm(
      "Voulez-vous vraiment annuler ce match ? Cette action est definitive.",
    );
    if (!confirmed) return;
    try {
      setCancelling(true);
      setError(null);
      const token = localStorage.getItem("auth_token");
      if (!token) {
        window.location.href = "/login";
        return;
      }
      await apiRequest<{ ok: boolean; status: string }>(
        `/match/${matchId}/cancel`,
        { method: "POST" },
      );
      setCancelled(true);
      window.location.href = "/play";
    } catch (e: any) {
      setError(e?.message || "Erreur lors de l'annulation");
    } finally {
      setCancelling(false);
    }
  }

  if (cancelled) {
    return (
      <div className="max-w-lg mx-auto p-6 space-y-4" data-testid="waiting-room">
        <h1 className="text-2xl font-bold">Match annule</h1>
        <p className="text-sm text-gray-700">
          Ce match a ete annule. Vous pouvez retourner au lobby pour en creer un
          nouveau.
        </p>
        <a className="px-3 py-2 bg-neutral-200 rounded inline-block" href="/play">
          Retour au lobby
        </a>
      </div>
    );
  }

  const canCancel = summary?.status === "pending" && !cancelling;

  return (
    <div className="max-w-lg mx-auto p-6 space-y-4" data-testid="waiting-room">
      <h1 className="text-2xl font-bold">En attente des acceptations</h1>
      <div className="rounded-xl border bg-white p-4">
        <p className="text-sm">Partagez cet identifiant avec votre adversaire</p>
        <code className="block select-all break-all py-2">{matchId}</code>
        <button type="button" className="rounded-lg bg-nuffle-gold px-4 py-2 font-semibold"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(window.location.origin + "/play?join=" + encodeURIComponent(String(matchId)));
              setCopied(true);
            } catch {
              setError("Copiez l’identifiant ci-dessus et envoyez-le à votre adversaire.");
            }
          }}>{copied ? "Lien copié" : "Copier le lien d’invitation"}</button>
      </div>
      {error && <p className="text-red-600 text-sm">{error}</p>}
      <div className="rounded border bg-white p-4 space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-medium">
              {summary?.teams?.local?.name || "—"}
            </div>
            <div className="text-sm text-gray-600">
              Coach: {summary?.teams?.local?.coach || "—"}
            </div>
          </div>
          <div
            data-testid="acceptance-local"
            data-accepted={localAccepted ? "true" : "false"}
            className={`px-2 py-1 text-sm rounded ${localAccepted ? "bg-green-100 text-green-800" : "bg-yellow-100 text-yellow-800"}`}
          >
            {localAccepted ? "Accepté" : "En attente"}
          </div>
        </div>
        {summary?.teams?.visitor?.name && (
          <div className="flex items-center justify-between">
            <div className="text-right">
              <div className="font-medium">{summary?.teams?.visitor?.name}</div>
              <div className="text-sm text-gray-600">
                Coach: {summary?.teams?.visitor?.coach || "—"}
              </div>
            </div>
            <div
              data-testid="acceptance-visitor"
              data-accepted={visitorAccepted ? "true" : "false"}
              className={`px-2 py-1 text-sm rounded ${visitorAccepted ? "bg-green-100 text-green-800" : "bg-yellow-100 text-yellow-800"}`}
            >
              {visitorAccepted ? "Accepté" : "En attente"}
            </div>
          </div>
        )}
      </div>
      <p className="text-sm text-gray-600">
        La page se mettra à jour automatiquement.
      </p>
      <div className="flex gap-2">
        <a className="px-3 py-2 bg-neutral-200 rounded" href="/play">
          Retour au lobby
        </a>
        <a
          className="px-3 py-2 bg-neutral-200 rounded"
          href={`/team/select?matchId=${matchId}`}
        >
          Choisir/Changer d'équipe
        </a>
        {!acceptedOnce && summary?.status === "pending" && (
          <button
            data-testid="waiting-accept-button"
            onClick={acceptMatch}
            disabled={accepting}
            className="bg-green-500 text-white px-4 py-2 rounded"
          >
            Accepter
          </button>
        )}
        {canCancel && (
          <button
            data-testid="waiting-cancel-button"
            onClick={handleCancel}
            disabled={cancelling}
            className="bg-red-500 text-white px-4 py-2 rounded disabled:opacity-50"
          >
            {cancelling ? "Annulation..." : "Annuler le match"}
          </button>
        )}
      </div>
    </div>
  );
}
