"use client";

import { useState } from "react";
import { ApiClientError } from "../../../../lib/api-client";

type Fields = Record<string, unknown>;
export type SheetDraftPatch = Fields & { base: Fields };
export type SheetSave = (patch: SheetDraftPatch) => Promise<unknown>;
type Draft = Record<string, { value: unknown; base: unknown }>;

const equal = (first: unknown, second: unknown) =>
  JSON.stringify(first) === JSON.stringify(second);

export function useSheetDraft<T extends Fields>(
  server: T,
  groups: readonly (readonly string[])[] = [],
) {
  const [draft, setDraft] = useState<Draft>({});
  const [conflict, setConflict] = useState<Fields | null>(null);
  const [busy, setBusy] = useState(false);
  const groupOf = (field: string) =>
    groups.find((group) => group.includes(field)) ?? [field];
  const values = { ...server };
  for (const [field, entry] of Object.entries(draft)) {
    (values as Fields)[field] = entry.value;
  }

  function set<K extends keyof T & string>(field: K, value: T[K]) {
    setDraft((previous) => {
      const current = { ...previous };
      const group = groupOf(field);
      for (const key of group) {
        current[key] ??= { base: server[key], value: server[key] };
      }
      current[field] = { ...current[field], value };
      if (group.every((key) => equal(current[key].value, server[key]))) {
        for (const key of group) delete current[key];
      }
      return current;
    });
  }

  function patch(): SheetDraftPatch {
    const result: SheetDraftPatch = { base: {} };
    for (const [field, entry] of Object.entries(draft)) {
      result[field] = entry.value;
      result.base[field] = entry.base;
    }
    return result;
  }

  function resolve(saved: Fields, keepLocal: boolean) {
    setDraft((previous) => {
      const current = { ...previous };
      for (const field of Object.keys(saved)) {
        for (const key of groupOf(field)) {
          if (!current[key]) continue;
          if (keepLocal) {
            current[key] = {
              ...current[key],
              base: Object.hasOwn(saved, key) ? saved[key] : server[key],
            };
          } else {
            delete current[key];
          }
        }
      }
      return current;
    });
    setConflict(null);
  }

  async function submit(save: SheetSave) {
    setBusy(true);
    try {
      const result = await save(patch());
      if (
        result instanceof ApiClientError &&
        result.code === "sheet_conflict"
      ) {
        const details = result.details as { fields?: Fields } | undefined;
        if (details?.fields) setConflict(details.fields);
      } else if (!(result instanceof Error)) {
        setDraft((previous) =>
          Object.fromEntries(
            Object.entries(previous).filter(
              ([field, entry]) => draft[field] !== entry,
            ),
          ),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return {
    values,
    set,
    patch,
    resolve,
    submit,
    busy,
    conflict,
    dirty: Object.keys(draft).length > 0,
  };
}
