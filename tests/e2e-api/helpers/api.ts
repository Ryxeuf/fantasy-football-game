import { API_BASE } from "./env";

/**
 * Wrapper REST typé pour l'API Express du serveur.
 *
 * - `post`/`get` lancent une erreur explicite sur status >= 400
 * - `rawPost`/`rawGet` retournent la Response brute pour tester les cas d'erreur
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function parseJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function authHeader(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function post<TResponse = unknown>(
  path: string,
  token: string | null,
  body: unknown,
): Promise<TResponse> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeader(token),
    },
    body: JSON.stringify(body ?? {}),
  });
  const json = await parseJson(res);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `POST ${path} -> ${res.status}: ${
        (json as { error?: string } | null)?.error ?? res.statusText
      }`,
      json,
    );
  }
  return json as TResponse;
}

export async function get<TResponse = unknown>(
  path: string,
  token: string | null,
): Promise<TResponse> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { ...authHeader(token) },
  });
  const json = await parseJson(res);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `GET ${path} -> ${res.status}: ${
        (json as { error?: string } | null)?.error ?? res.statusText
      }`,
      json,
    );
  }
  return json as TResponse;
}

export async function rawPost(
  path: string,
  token: string | null,
  body: unknown,
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeader(token),
    },
    body: JSON.stringify(body ?? {}),
  });
}

export async function rawGet(
  path: string,
  token: string | null,
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    headers: { ...authHeader(token) },
  });
}

/**
 * L2.C.6 — PATCH brut pour les routes admin (status / creator).
 * Renvoie le `Response` natif sans parser, comme `rawGet` / `rawPost`.
 */
export async function rawPatch(
  path: string,
  token: string | null,
  body: unknown,
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      ...authHeader(token),
    },
    body: JSON.stringify(body ?? {}),
  });
}

async function sheetVersionedBody(
  actionPath: string,
  token: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if ("base" in body || "contentRevision" in body) return body;
  const sheetPath = actionPath.slice(0, actionPath.lastIndexOf("/"));
  const { data } = await get<{ data: { sheet: { contentRevision: number } } }>(sheetPath, token);
  return { ...body, contentRevision: data.sheet.contentRevision };
}

export async function postSheet<T = unknown>(
  path: string,
  token: string,
  body: Record<string, unknown> = {},
): Promise<T> {
  return post<T>(path, token, await sheetVersionedBody(path, token, body));
}

export async function rawPostSheet(
  path: string,
  token: string,
  body: Record<string, unknown> = {},
): Promise<Response> {
  return rawPost(path, token, await sheetVersionedBody(path, token, body));
}

export async function rawPatchSheet(
  path: string,
  token: string,
  body: Record<string, unknown>,
): Promise<Response> {
  return rawPatch(path, token, await sheetVersionedBody(path, token, body));
}

export async function put<TResponse = unknown>(
  path: string,
  token: string | null,
  body: unknown,
): Promise<TResponse> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...authHeader(token),
    },
    body: JSON.stringify(body ?? {}),
  });
  const json = await parseJson(res);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      `PUT ${path} -> ${res.status}: ${
        (json as { error?: string } | null)?.error ?? res.statusText
      }`,
      json,
    );
  }
  return json as TResponse;
}

export async function rawPut(
  path: string,
  token: string | null,
  body: unknown,
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      ...authHeader(token),
    },
    body: JSON.stringify(body ?? {}),
  });
}

export async function rawDelete(
  path: string,
  token: string | null,
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    method: "DELETE",
    headers: { ...authHeader(token) },
  });
}

/** Reset total de la DB in-memory (tests seulement). */
export async function resetDb(): Promise<void> {
  await fetch(`${API_BASE}/__test/reset`, { method: "POST" });
}

/**
 * S25.5 — Helper d'unwrap pour les routes ayant migre vers
 * `ApiResponse<T>` (`{ success, data, error }`). Permet aux specs
 * d'ecrire :
 *
 *   const league = unwrap(await post<{success: true; data: League}>(...));
 *
 * sans repeter `.data` partout. Ne touche pas au runtime des helpers
 * `get`/`post` qui restent generiques (les specs envelope-aware comme
 * leaderboard, feature-flags, achievements, friends continuent de lire
 * `.data` / `.meta` / `.success` directement).
 */
export function unwrap<T>(envelope: { data: T }): T {
  return envelope.data;
}
