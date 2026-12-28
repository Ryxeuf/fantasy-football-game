"use client";
import { useEffect, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { API_BASE } from "../../../../../auth-client";
import { RULESET_OPTIONS, getRulesetLabel } from "../../../ruleset-utils";
import { parseRequiredSkillSlugs } from "../../../../../skills/skill-prerequisites";
import SkillPrerequisitesField, {
  type PrerequisiteOption,
} from "./SkillPrerequisitesField";

const categories = ["General", "Agility", "Strength", "Passing", "Mutation", "Trait", "Scélérates", "StarPlayerRule"];

type Skill = {
  engineRules?: { file: string; line: number; code: string }[] | null;
  id: string;
  slug: string;
  ruleset: string;
  nameFr: string;
  nameEn: string;
  description: string;
  descriptionEn?: string | null;
  category: string;
  isElite: boolean;
  isPassive: boolean;
  isModified: boolean;
  excludedFromSelection: boolean;
  requiredSkills?: string | null;
};

async function fetchJSON(path: string) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: token ? `Bearer ${token}` : "" },
  });
  if (!res.ok)
    throw new Error(
      (await res.json().catch(() => ({})))?.error || `Erreur ${res.status}`,
    );
  return res.json();
}

async function putJSON(path: string, data: any) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    method: "PUT",
    headers: {
      Authorization: token ? `Bearer ${token}` : "",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });
  if (!res.ok)
    throw new Error(
      (await res.json().catch(() => ({})))?.error || `Erreur ${res.status}`,
    );
  return res.json();
}

export default function EditSkillPage() {
  const router = useRouter();
  const params = useParams();
  const skillId = params.id as string;
  
  const [skill, setSkill] = useState<Skill | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [requiredSkills, setRequiredSkills] = useState<string[]>([]);
  const [prerequisiteOptions, setPrerequisiteOptions] = useState<PrerequisiteOption[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadData();
  }, [skillId]);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await fetchJSON("/auth/me");
      const user = me?.user;
      const roles: string[] | undefined = Array.isArray(user?.roles)
        ? user.roles
        : user?.role
          ? [user.role]
          : undefined;
      if (!roles || !roles.includes("admin")) {
        router.push("/");
        return;
      }
      const { skill: data } = await fetchJSON(`/admin/data/skills/${skillId}`);
      setSkill(data);
      setRequiredSkills(parseRequiredSkillSlugs(data.requiredSkills));
      const { skills: sameRuleset } = await fetchJSON(
        `/admin/data/skills?ruleset=${encodeURIComponent(data.ruleset)}`,
      );
      setPrerequisiteOptions(
        (sameRuleset as Skill[])
          .filter((other) => other.slug !== data.slug)
          .sort((a, b) => a.nameFr.localeCompare(b.nameFr, "fr")),
      );
    } catch (e: any) {
      setError(e.message || "Erreur");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!skill) return;
    setSaving(true);
    setError(null);
    const formData = new FormData(e.currentTarget);
    try {
      const data = {
        nameFr: formData.get("nameFr"),
        nameEn: formData.get("nameEn"),
        description: formData.get("description"),
        descriptionEn: formData.get("descriptionEn") || null,
        category: formData.get("category"),
        isElite: formData.get("isElite") === "on",
        isPassive: formData.get("isPassive") === "on",
        isModified: formData.get("isModified") === "on",
        excludedFromSelection: formData.get("excludedFromSelection") === "on",
        requiredSkills,
      };
      await putJSON(`/admin/data/skills/${skill.id}`, data);
      router.push("/admin/data/skills");
    } catch (e: any) {
      setError(e.message || "Erreur lors de la mise à jour");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div>Chargement...</div>;
  if (!skill) return <div>Compétence non trouvée</div>;

  return (
    <div className="max-w-4xl mx-auto">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">Modifier une compétence</h1>
        <button
          onClick={() => router.push("/admin/data/skills")}
          className="px-4 py-2 bg-gray-400 text-white rounded hover:bg-gray-500"
        >
          Annuler
        </button>
      </div>

      {error && <p className="text-red-600 text-sm mb-4 p-3 bg-red-50 border border-red-200 rounded">{error}</p>}

      {skill.ruleset === "season_3" && (
        <section className="mb-6 rounded-lg border border-slate-300 bg-white p-4 text-slate-900">
          <h2 className="mb-3 text-lg font-semibold">Vérification de la règle · V3</h2>
          <div className="grid gap-4 md:grid-cols-[2fr_3fr]">
            <div className="min-w-0">
              <h3 className="font-semibold">Compendium · texte enregistré</h3>
              <p className="mt-2 whitespace-pre-wrap">{skill.description || "Description française absente"}</p>
              {skill.descriptionEn && <details className="mt-3"><summary>English</summary>{skill.descriptionEn}</details>}
            </div>
            <div className="min-w-0">
              <h3 className="font-semibold">Moteur · TypeScript</h3>
              <p className="my-2 text-sm text-slate-600">Extraits repérés dans le registre et les appels directs. Une déclaration seule ne garantit pas l’application en match.</p>
              {!skill.engineRules ? <p>Sources du moteur indisponibles.</p> :
                skill.engineRules.length === 0 ? <p>Aucune référence directe trouvée.</p> :
                skill.engineRules.map(({ file, line, code }, i) => (
                  <details key={file + line} open={i === 0} className="mb-2 rounded border">
                    <summary className="cursor-pointer break-all bg-slate-100 p-2 text-sm">{file} · L{line}</summary>
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words bg-slate-950 p-3 text-xs leading-5 text-slate-100"><code>{code}</code></pre>
                  </details>
                ))}
            </div>
          </div>
        </section>
      )}
      <form onSubmit={handleSubmit} className="bg-white p-6 border rounded shadow-sm">
        <div className="mb-4 p-3 bg-gray-50 rounded">
          <div className="text-sm text-gray-600 flex gap-6">
            <div><strong>Slug:</strong> {skill.slug}</div>
            <div>
              <strong>Ruleset:</strong>{" "}
              <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                skill.ruleset === "season_3" 
                  ? "bg-emerald-100 text-emerald-800" 
                  : "bg-amber-100 text-amber-800"
              }`}>
                {getRulesetLabel(skill.ruleset)}
              </span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 mb-6">
          <div>
            <label className="block text-sm font-medium mb-1">Catégorie *</label>
            <select
              name="category"
              defaultValue={skill.category}
              required
              className="w-full border rounded px-3 py-2"
            >
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-6 pb-2">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name="isElite"
                defaultChecked={skill.isElite}
                className="w-5 h-5 text-yellow-500 border-gray-300 rounded focus:ring-yellow-500"
              />
              <span className="text-sm font-medium flex items-center gap-1">
                <span className="text-yellow-500">⭐</span> Elite
              </span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name="isPassive"
                defaultChecked={skill.isPassive}
                className="w-5 h-5 text-blue-500 border-gray-300 rounded focus:ring-blue-500"
              />
              <span className="text-sm font-medium">Passive</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                name="isModified"
                defaultChecked={skill.isModified}
                className="w-5 h-5 text-purple-500 border-gray-300 rounded focus:ring-purple-500"
              />
              <span className="text-sm font-medium">Modifiée *</span>
            </label>
            <label
              className="flex items-center gap-2 cursor-pointer"
              title="Reste valide si déjà possédée, mais plus sélectionnable en création/évolution de joueur"
            >
              <input
                type="checkbox"
                name="excludedFromSelection"
                defaultChecked={skill.excludedFromSelection}
                className="w-5 h-5 text-red-500 border-gray-300 rounded focus:ring-red-500"
              />
              <span className="text-sm font-medium flex items-center gap-1">
                <span className="text-red-500">🚫</span> Exclue de la sélection
              </span>
            </label>
          </div>
          <SkillPrerequisitesField
            value={requiredSkills}
            options={prerequisiteOptions}
            onChange={setRequiredSkills}
          />
          <div>
            <label className="block text-sm font-medium mb-1">Nom (FR) *</label>
            <input
              type="text"
              name="nameFr"
              defaultValue={skill.nameFr}
              required
              className="w-full border rounded px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Nom (EN) *</label>
            <input
              type="text"
              name="nameEn"
              defaultValue={skill.nameEn}
              required
              className="w-full border rounded px-3 py-2"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-sm font-medium mb-1">Description (FR) *</label>
            <textarea
              name="description"
              defaultValue={skill.description}
              required
              rows={4}
              className="w-full border rounded px-3 py-2"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-sm font-medium mb-1">Description (EN)</label>
            <textarea
              name="descriptionEn"
              defaultValue={skill.descriptionEn || ""}
              rows={4}
              className="w-full border rounded px-3 py-2"
            />
          </div>
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {saving ? "Mise à jour..." : "Mettre à jour"}
          </button>
          <button
            type="button"
            onClick={() => router.push("/admin/data/skills")}
            className="px-4 py-2 bg-gray-400 text-white rounded hover:bg-gray-500"
          >
            Annuler
          </button>
        </div>
      </form>
    </div>
  );
}

