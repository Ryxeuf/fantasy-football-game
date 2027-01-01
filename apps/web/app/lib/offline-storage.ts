import { offlineOwner } from "./auth-storage";

export const prefix = "na:private:v1:";
export function privateKey(kind: string, id: string) {
  const owner = offlineOwner();
  return owner
    ? prefix +
        encodeURIComponent(owner) +
        ":" +
        kind +
        ":" +
        encodeURIComponent(id)
    : "";
}
export function readLocal<T>(key: string): T | null {
  if (!key) return null;
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : null;
}
export function saveLocal(key: string, value: unknown) {
  if (!key)
    throw new Error("Connectez-vous pour enregistrer sur cet appareil.");
  localStorage.setItem(key, JSON.stringify(value));
}
export async function prepareKit() {
  if (!navigator.serviceWorker || !window.caches)
    throw new Error("Mode hors ligne indisponible sur ce navigateur.");
  await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const cache = await caches.open("na-public-kit-v1");
  await cache.addAll(
    ["/offline-kit", "/offline-kit.js"].map(
      (path) => new Request(path, { cache: "reload", credentials: "omit" }),
    ),
  );
  localStorage.setItem("na:kit-date", String(Date.now()));
}
