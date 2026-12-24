export interface CommandMetadata {
  requestId?: string;
  expectedRevision?: number;
}

export function revisionOf(state: unknown): number {
  return (state as { commandRevision?: number } | null)?.commandRevision ?? 0;
}

// A conditional write acquires the match row until transaction completion.
// Always load the snapshot AFTER this statement (also works on SQLite).
export async function lockActiveMatch(tx: any, id: string): Promise<boolean> {
  const result = await tx.match.updateMany({
    where: { id, status: "active" },
    data: { status: "active" },
  });
  return result.count === 1;
}
