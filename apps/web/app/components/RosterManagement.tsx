"use client";
import { useEffect, useState } from "react";
import { apiRequest } from "../lib/api-client";

const resources = {
  rerolls: "Relances",
  assistants: "Assistants",
  cheerleaders: "Cheerleaders",
  dedicatedFans: "Fans dévoués",
  treasury: "Trésorerie (po)",
  initialBudget: "Budget initial (po)",
  startingPspPool: "PSP initiaux",
};
const actions: Record<string, string> = {
  add: "Ajout",
  identity: "Identité",
  remove: "Retrait",
  staff: "Staff et ressources",
  star: "Champion",
  inducement: "Coup de pouce",
};
type Entry = {
  id?: string;
  name: string;
  position: string;
  number: number;
  valueOverride?: number | null;
};
type Data = {
  revision: string;
  team: Partial<Record<keyof typeof resources, number>> & {
    roster: string;
    ruleset: string;
    apothecary: boolean;
    players: Entry[];
    starPlayers: { starPlayerSlug: string; cost: number }[];
    inducements?: {
      slug: string;
      name: string;
      quantity: number;
      unitCost: number;
    }[];
  };
  positions: {
    slug: string;
    displayName: string;
    max: number;
    cost: number;
    ma: number;
    st: number;
    ag: number;
    pa: number | null;
    av: number;
    skills: string;
  }[];
  stars: { slug: string; displayName: string; cost: number }[];
  options: { slug: string; name: string; cost: number; maxQuantity: number }[];
  history: {
    id: string;
    userId: string;
    createdAt: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  }[];
};
const tabs = [
  "Effectif",
  "Staff et ressources",
  "Champions et coups de pouce",
  "Historique",
];
const field =
  "block w-full rounded border border-slate-300 bg-white p-2 text-sm";
const button =
  "rounded bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50";
const keyOf = (p: Entry) => p.id ?? "snapshot-" + p.number;
const gold = (value: number) => value.toLocaleString("fr-FR") + " po";
export default function RosterManagement({
  base,
  onSaved,
}: {
  base: string;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState(0);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selected, select] = useState("");
  const [post, setPost] = useState("");
  const [reload, setReload] = useState(0);
  const url = base + "/correction";
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError("");
    setData(undefined);
    apiRequest<Data>(url)
      .then((r) => {
        if (active) setData(r);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [open, reload, url]);
  async function save(change: Record<string, unknown>) {
    if (!data || busy) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(url, {
        method: "PATCH",
        body: JSON.stringify({ revision: data.revision, change }),
      });
      select("");
      setPost("");
      setReload((n) => n + 1);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible");
    } finally {
      setBusy(false);
    }
  }
  const team = data?.team;
  const current = team?.players.find((p) => keyOf(p) === selected);
  const position = post || current?.position || "";
  const spec = data?.positions.find((p) => p.slug === position);
  const receivers =
    team?.ruleset === "season_3"
      ? team.players.filter(
          (p) => p.position === "bretonnian_receveur_chevalier",
        )
      : [];
  return (
    <div className="space-y-3">
      <button
        type="button"
        className={button}
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen(!open)}
      >
        {open ? "Fermer la gestion" : "Gérer le roster"}
      </button>
      {open && (
        <>
          {error && (
            <p role="alert" className="text-red-700">
              {error}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => setReload((n) => n + 1)}
              >
                Recharger
              </button>
            </p>
          )}
          {!data && !error && <p role="status">Chargement…</p>}
          {data && team && (
            <fieldset
              key={data.revision}
              disabled={busy}
              className="min-w-0 space-y-3"
            >
              <div className="flex flex-wrap gap-2">
                {tabs.map((name, i) => (
                  <button
                    type="button"
                    className={
                      tab === i ? button : "rounded border bg-white p-2 text-sm"
                    }
                    aria-pressed={tab === i}
                    key={name}
                    onClick={() => setTab(i)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              {tab !== 3 && (
                <p className="rounded bg-amber-100 p-2 text-sm text-amber-950">
                  Dérogation commissaire · Les quotas et le budget peuvent être
                  dépassés. Aucun débit automatique. Chaque correction est
                  journalisée.{" "}
                  {base.startsWith("/cup/")
                    ? "Seule cette inscription est modifiée."
                    : "Le roster actif sera modifié."}
                </p>
              )}
              {tab === 0 && (
                <>
                  {receivers.length > 0 && (
                    <p className="text-sm">
                      Receveur bretonnien · base S3 attendue 90 000 po,
                      catalogue{" "}
                      {gold(
                        (data.positions.find(
                          (p) => p.slug === receivers[0].position,
                        )?.cost ?? 0) * 1000,
                      )}
                      .{" "}
                      {receivers
                        .map(
                          (p) =>
                            "#" +
                            p.number +
                            " " +
                            (p.valueOverride == null
                              ? "automatique"
                              : gold(p.valueOverride) + " imposés"),
                        )
                        .join(" · ")}
                    </p>
                  )}
                  <label className="block">
                    Effectif
                    <select
                      className={field}
                      value={selected}
                      onChange={(e) => {
                        select(e.target.value);
                        setPost("");
                      }}
                    >
                      <option value="">Ajouter un joueur</option>
                      {team.players.map((p) => (
                        <option key={keyOf(p)} value={keyOf(p)}>
                          #{p.number} · {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <form
                    key={selected}
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const f = new FormData(e.currentTarget);
                      void save({
                        ...(current
                          ? { action: "identity", playerId: selected }
                          : { action: "add" }),
                        name: f.get("name"),
                        number: Number(f.get("number")),
                        position,
                      });
                    }}
                  >
                    <div className="grid gap-2 sm:grid-cols-3">
                      <label>
                        Nom
                        <input
                          className={field}
                          name="name"
                          required
                          maxLength={150}
                          defaultValue={current?.name}
                        />
                      </label>
                      <label>
                        Numéro
                        <input
                          type="number"
                          className={field}
                          name="number"
                          required
                          min={1}
                          max={99}
                          defaultValue={current?.number}
                        />
                      </label>
                      <label>
                        Poste
                        <select
                          className={field}
                          required
                          value={position}
                          onChange={(e) => setPost(e.target.value)}
                        >
                          <option value="" disabled>
                            Choisir…
                          </option>
                          {current &&
                            !data.positions.some(
                              (p) => p.slug === current.position,
                            ) && (
                              <option value={current.position}>
                                {current.position}
                              </option>
                            )}
                          {data.positions.map((p) => (
                            <option key={p.slug} value={p.slug}>
                              {p.displayName} · {gold(p.cost * 1000)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    {spec && (
                      <p className="text-sm">
                        M {spec.ma} · F {spec.st} · AG {spec.ag}+ · CP{" "}
                        {spec.pa ?? "—"} · AR {spec.av}+ ·{" "}
                        {spec.skills || "Aucune compétence"} · Maximum normal{" "}
                        {spec.max}
                      </p>
                    )}
                    {current && (
                      <p className="text-sm">
                        Changer de poste conserve les caractéristiques, les
                        compétences et la valeur forcée. Corrigez-les séparément
                        ci-dessous.
                      </p>
                    )}
                    <button type="submit" className={button}>
                      {current
                        ? "Enregistrer l’identité"
                        : "Ajouter à l’effectif"}
                    </button>
                    {current && (
                      <button
                        type="button"
                        className="ml-3 text-red-700"
                        onClick={() => {
                          if (
                            window.confirm(
                              "Retirer " +
                                current.name +
                                " du roster ? Les matchs passés seront conservés.",
                            )
                          )
                            void save({ action: "remove", playerId: selected });
                        }}
                      >
                        Retirer ce joueur
                      </button>
                    )}
                  </form>
                </>
              )}
              {tab === 1 && (
                <form
                  className="grid gap-3 sm:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    void save({
                      action: "staff",
                      apothecary: f.has("apothecary"),
                      ...Object.fromEntries(
                        Object.keys(resources).map((k) => [
                          k,
                          Number(f.get(k)),
                        ]),
                      ),
                    });
                  }}
                >
                  {Object.entries(resources).map(([k, label]) => (
                    <label key={k}>
                      {label}
                      <input
                        type="number"
                        min={0}
                        required
                        className={field}
                        name={k}
                        defaultValue={team[k as keyof typeof resources] ?? 0}
                      />
                    </label>
                  ))}
                  <label className="self-center">
                    <input
                      type="checkbox"
                      name="apothecary"
                      defaultChecked={team.apothecary}
                    />{" "}
                    Apothicaire
                  </label>
                  <button className={button}>Enregistrer les ressources</button>
                </form>
              )}
              {tab === 2 && (
                <>
                  <h3 className="font-semibold">Champions</h3>
                  {team.starPlayers.map(({ starPlayerSlug: slug, cost }) => (
                    <p key={slug}>
                      {data.stars.find((s) => s.slug === slug)?.displayName ??
                        slug}{" "}
                      · {gold(cost)}{" "}
                      <button
                        type="button"
                        className="text-red-700"
                        onClick={() => {
                          if (window.confirm("Retirer ce champion ?"))
                            void save({
                              action: "star",
                              slug,
                              selected: false,
                            });
                        }}
                      >
                        Retirer
                      </button>
                    </p>
                  ))}
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void save({
                        action: "star",
                        slug: new FormData(e.currentTarget).get("star"),
                        selected: true,
                      });
                    }}
                  >
                    <select
                      name="star"
                      aria-label="Champion"
                      required
                      className={field}
                      defaultValue=""
                    >
                      <option value="">Choisir un champion…</option>
                      {data.stars
                        .filter(
                          (s) =>
                            !team.starPlayers.some(
                              (t) => t.starPlayerSlug === s.slug,
                            ),
                        )
                        .map((s) => (
                          <option key={s.slug} value={s.slug}>
                            {s.displayName} · {gold(s.cost)}
                          </option>
                        ))}
                    </select>
                    <button className={button}>Ajouter le champion</button>
                  </form>
                  <h3 className="font-semibold">Coups de pouce permanents</h3>
                  <p className="text-sm">
                    Indiquez zéro pour retirer un achat. Le prix unitaire reste
                    celui de l’achat initial.
                  </p>
                  {[
                    ...(team.inducements ?? []),
                    ...data.options
                      .filter(
                        (o) =>
                          !team.inducements?.some((i) => i.slug === o.slug),
                      )
                      .map((o) => ({ ...o, quantity: 0, unitCost: o.cost })),
                  ].map((o) => (
                    <form
                      key={o.slug}
                      className="flex flex-wrap items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const quantity = Number(
                          new FormData(e.currentTarget).get("qty"),
                        );
                        if (quantity !== o.quantity)
                          void save({
                            action: "inducement",
                            slug: o.slug,
                            quantity,
                          });
                      }}
                    >
                      <span className="flex-1 text-sm">
                        {o.name} · {gold(o.unitCost)}
                      </span>
                      <input
                        aria-label={o.name}
                        className="w-16 rounded border p-2"
                        type="number"
                        min={0}
                        max={999}
                        required
                        name="qty"
                        defaultValue={o.quantity}
                      />
                      <button className={button}>Appliquer</button>
                    </form>
                  ))}
                </>
              )}
              {tab === 3 &&
                (data.history.length ? (
                  data.history.map((h) => (
                    <details
                      key={h.id}
                      className="rounded border bg-white p-2 text-sm"
                    >
                      <summary className="cursor-pointer break-words">
                        {new Date(h.createdAt).toLocaleString("fr-FR")} ·{" "}
                        {actions[String(h.after.action)] ?? "Correction joueur"}{" "}
                        · {h.userId}
                      </summary>
                      <CorrectionDetails entry={h} />
                    </details>
                  ))
                ) : (
                  <p>Aucune correction enregistrée.</p>
                ))}
            </fieldset>
          )}
        </>
      )}
    </div>
  );
}

const labels: Record<string, string> = {
  ...resources,
  apothecary: "Apothicaire",
  name: "Nom",
  number: "Numéro",
  position: "Poste",
  ma: "Mouvement",
  st: "Force",
  ag: "Agilité",
  pa: "Passe",
  av: "Armure",
  spp: "PSP",
  valueOverride: "Valeur forcée",
  skills: "Compétences",
  advancements: "Améliorations",
  quantity: "Quantité",
  unitCost: "Prix unitaire",
  cost: "Prix",
  starPlayerSlug: "Champion",
  slug: "Référence",
};
function display(value: unknown) {
  if (value == null || value === "") return "—";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (Array.isArray(value)) return value.join(", ") || "—";
  return String(value);
}
function CorrectionDetails({ entry }: { entry: Data["history"][number] }) {
  const values = (v: Record<string, unknown>) =>
    ("value" in v ? (v.value ?? {}) : v) as Record<string, unknown>;
  const before = values(entry.before),
    after = values(entry.after);
  const changes = Object.keys(labels).filter(
    (k) => display(before[k]) !== display(after[k]),
  );
  return (
    <div className="overflow-x-auto">
      {typeof entry.after.playerId === "string" && (
        <p>Joueur {entry.after.playerId}</p>
      )}
      {changes.length ? (
        <table className="w-full text-left">
          <thead>
            <tr>
              <th>Champ</th>
              <th>Avant</th>
              <th>Après</th>
            </tr>
          </thead>
          <tbody>
            {changes.map((k) => (
              <tr key={k} className="border-t">
                <th scope="row">{labels[k]}</th>
                <td className="p-1">{display(before[k])}</td>
                <td className="p-1">{display(after[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>Aucune valeur modifiée.</p>
      )}
    </div>
  );
}
