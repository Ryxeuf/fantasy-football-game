import { chapters, compendium, type CompendiumBlock } from "../compendium/data";

export const dynamic = "force-static";
const escapeText = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function block(b: CompendiumBlock): string {
  switch (b.type) {
    case "heading":
      return "<h3>" + escapeText(b.text) + "</h3>";
    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      return (
        "<" +
        tag +
        ">" +
        b.items.map((t) => "<li>" + escapeText(t) + "</li>").join("") +
        "</" +
        tag +
        ">"
      );
    }
    case "table":
      return (
        "<div><table><caption>" +
        escapeText(b.caption ?? "") +
        "</caption>" +
        [b.columns, ...b.rows]
          .map(
            (row) =>
              "<tr>" +
              row.map((t) => "<td>" + escapeText(t) + "</td>").join("") +
              "</tr>",
          )
          .join("") +
        "</table></div>"
      );
    case "dice":
      return escapeText(b.caption ?? "");
    case "callout":
      return (
        "<aside>" + escapeText((b.title ?? "") + " " + b.text) + "</aside>"
      );
    case "paragraph":
      return "<p>" + escapeText(b.text) + "</p>";
  }
}
export function GET() {
  return new Response(
    `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NuffleArena · Kit hors ligne</title>
<style>body{overflow-wrap:anywhere;margin:auto;padding:1rem;max-width:52rem;font:1rem/1.5 system-ui;background:#fcfaf5;color:#212c31}summary,h1,h2{font-weight:bold;color:#754314}summary,button{padding:.8rem;cursor:pointer}details,aside{background:white;border:1px solid #d5c6ae;border-radius:.5rem;padding:.5rem;margin:.5rem 0}div{overflow:auto}td{border-bottom:1px solid #ddd;padding:.4rem}tr:first-child{font-weight:bold}select,button{font:inherit;max-width:calc(100% - .6rem);min-height:44px;margin:.3rem}</style>
<h1>NuffleArena · Kit hors ligne</h1><p id="date"></p><section id="private"></section>
<article lang="fr"><h2>Compendium · Saison 3</h2><p>${escapeText(compendium.meta.version)} · ${escapeText(compendium.meta.disclaimer)}</p>
${chapters.map((c) => "<details><summary>" + escapeText(c.title) + "</summary>" + c.blocks.map(block).join("") + "</details>").join("")}
</article><script src="/offline-kit.js" defer></script></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}
