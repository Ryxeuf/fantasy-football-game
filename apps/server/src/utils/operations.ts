// Fixed dimensions only. Never return a URL, query, ID or user-supplied label.
export function operationFor(method: string, url: string) {
  const path = url.split("?", 1)[0].replace(/\/$/, "");
  if (method === "POST") {
    if (/^\/team\/(build|create-from-roster|[^/]+\/duplicate)$/.test(path))
      return "team_create";
    if (path === "/match/create" || path === "/friendly") return "match_create";
    if (/^\/match\/[^/]+\/(move|route)$/.test(path)) return "match_save";
  }
  if (method === "GET" && /^\/match\/[^/]+\/state$/.test(path))
    return "match_resume";
  const sheet = /^\/(?:cup|leagues)\/pairings\/[^/]+\/sheet(\/.*)?$/.exec(path);
  if (!sheet) return;
  const suffix = sheet[1] ?? "";
  if (method === "GET" && !suffix) return "sheet_resume";
  if (method === "POST" && !suffix) return "sheet_create";
  if (method === "POST" && suffix === "/validate") return "sheet_validate";
  if (
    (method === "PATCH" && /^\/(pre-match|post-match)$/.test(suffix)) ||
    (method === "POST" &&
      /^\/(events|submit|unsubmit|clock|refresh|engine|inducements-done|raise-dead|hate-choices|invalidate)$/.test(
        suffix,
      )) ||
    (method === "DELETE" && /^\/events\/[^/]+$/.test(suffix))
  )
    return "sheet_save";
}

export type Operation = NonNullable<ReturnType<typeof operationFor>>;

export function outcomeFor(status: number) {
  if (status >= 500) return "server_error";
  if (status === 409) return "conflict";
  if (status >= 400) return "rejected";
  if (status >= 300 && status !== 304) return "redirect";
  return "success";
}
