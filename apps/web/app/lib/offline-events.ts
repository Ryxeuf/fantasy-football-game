import { offlineOwner } from "./auth-storage";
import { privateKey, readLocal, saveLocal } from "./offline-storage";

export type Pending = {
  body: {
    kind: string;
    team: string;
    mutationId: string;
    confirmDuplicateOf?: string;
    offlineBase: { sheetId: string; userId: string; revision: number };
  };
  label: string;
  order: number;
  conflict?: string;
  duplicate?: string;
};
export function pendingEvents(id: string) {
  const key = privateKey("event", id);
  if (!key) return [];
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(key + ":"))
    .map((k) => ({ key: k, item: readLocal<Pending>(k)! }))
    .filter((e) => e.item)
    .sort((a, b) => a.item.order - b.item.order || a.key.localeCompare(b.key));
}
export function enqueue(
  id: string,
  sheetId: string,
  revision: number,
  event: { kind: string; team: string; mutationId: string },
  label: string,
) {
  const userId = offlineOwner();
  if (!userId) throw new Error("Compte indisponible");
  const key = privateKey("event", id) + ":" + event.mutationId;
  if (readLocal(key)) return;
  const prev = pendingEvents(id).at(-1);
  const next = prev ? prev.item.body.offlineBase.revision + 1 : revision;
  saveLocal(key, {
    label,
    order: (prev?.item.order ?? 0) + 1,
    body: { ...event, offlineBase: { sheetId, userId, revision: next } },
  });
}
export async function drain(
  id: string,
  send: (body: Pending["body"]) => Promise<unknown>,
) {
  for (const { key, item } of pendingEvents(id)) {
    if (item.conflict || offlineOwner() !== item.body.offlineBase.userId)
      return;
    try {
      await send(item.body);
      localStorage.removeItem(key);
    } catch (e) {
      const error = e as {
        status?: number;
        message?: string;
        details?: { event?: { id?: string } };
      };
      if (!error.status || error.status >= 500 || error.status === 429) throw e;
      if (localStorage.getItem(key))
        saveLocal(key, {
          ...item,
          conflict: error.message || "Action refusée",
          duplicate: error.details?.event?.id,
        });
      return;
    }
  }
}
