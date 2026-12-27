"use client";

export default function MatchError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section
      role="alert"
      className="mx-auto my-12 max-w-md rounded-xl border border-amber-400 bg-slate-950 p-6 text-white"
    >
      <h1 className="font-heading text-xl font-bold">
        Le terrain n’a pas pu s’afficher
      </h1>
      <p className="my-4">
        Rechargez la partie pour récupérer le dernier état enregistré. Aucun
        nouveau jet de dés ne sera effectué par cette action.
      </p>
      {error.digest && <p className="text-xs">Référence : {error.digest}</p>}
      <button
        type="button"
        className="mb-2 w-full rounded-lg bg-emerald-700 p-3 font-bold"
        onClick={() => {
          const url = new URL(window.location.href);
          url.searchParams.set("terrain", "simple");
          window.location.assign(url.href);
        }}
      >
        Ouvrir le terrain simplifié
      </button>
      <a href="/play" className="mb-3 block text-center underline">
        Retour à mes matchs
      </a>
      <button
        type="button"
        onClick={reset}
        className="mb-2 w-full rounded-lg bg-amber-400 p-3 font-bold text-slate-950"
      >
        Réessayer
      </button>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="w-full rounded-lg border border-slate-400 p-3"
      >
        Recharger la partie
      </button>
    </section>
  );
}
