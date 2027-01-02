"use client";
import { useEffect, useState } from "react";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function useMobileInstall(en: boolean) {
  const [offer, setOffer] = useState<InstallEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setInstalled(
      !!window.matchMedia?.("(display-mode: standalone)").matches ||
        !!(navigator as Navigator & { standalone?: boolean }).standalone,
    );
    function ready(event: Event) {
      if (
        window.innerWidth >= 1024 ||
        typeof (event as InstallEvent).prompt !== "function"
      )
        return;
      event.preventDefault();
      setOffer(event as InstallEvent);
      setHelp(false);
    }
    function done() {
      setInstalled(true);
      setOffer(null);
    }
    window.addEventListener("beforeinstallprompt", ready);
    window.addEventListener("appinstalled", done);
    return () => {
      window.removeEventListener("beforeinstallprompt", ready);
      window.removeEventListener("appinstalled", done);
    };
  }, []);
  async function install() {
    if (!offer) {
      setHelp(!help);
      return;
    }
    setOffer(null);
    setBusy(true);
    try {
      await offer.prompt();
      const choice = await offer.userChoice;
      if (choice.outcome === "accepted") setInstalled(true);
    } catch {
      setHelp(true);
    } finally {
      setBusy(false);
    }
  }
  if (installed) return null;
  return (
    <div className="space-y-2 px-2">
      <button
        className="min-h-11 rounded-lg bg-emerald-800 px-3 py-2 text-sm font-semibold text-white"
        type="button"
        onClick={install}
        disabled={busy}
        aria-expanded={offer ? undefined : help}
      >
        {en ? "Install NuffleArena" : "Installer NuffleArena"}
      </button>
      {help && (
        <p role="status" className="text-sm text-gray-700">
          {en
            ? "On iPhone or iPad, open Safari, tap Share, then Add to Home Screen. On Android, open the browser menu and choose Install app or Add to Home screen if available."
            : "Sur iPhone ou iPad, ouvre Safari, touche Partager puis Sur l’écran d’accueil. Sur Android, ouvre le menu du navigateur et choisis Installer l’application ou Ajouter à l’écran d’accueil si disponible."}
        </p>
      )}
    </div>
  );
}
