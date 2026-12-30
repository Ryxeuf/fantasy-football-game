"use client";
import { useEffect, useState } from "react";
import { API_BASE } from "../../auth-client";
import NotificationPreferences from "../../components/NotificationPreferences";
import EmailDigestPreference from "../../components/EmailDigestPreference";
import PrivateProfileToggle from "./PrivateProfileToggle";
import DiceThemeSummaryCard from "./DiceThemeSummaryCard";
import CrownsCard from "./CrownsCard";
import NafNumberCard from "./NafNumberCard";

type UserProfile = {
  id: string;
  email: string;
  name?: string | null;
  coachName: string;
  firstName?: string | null;
  lastName?: string | null;
  dateOfBirth?: string | null;
  discordUserId?: string | null;
  /** Numéro NAF vérifié auprès de thenaf.net (optionnels : API antérieure). */
  nafNumber?: number | null;
  nafName?: string | null;
  nafVerifiedAt?: string | null;
  role?: string;
  roles?: string[];
  patreon?: boolean;
  isSupporter?: boolean;
  supporterTier?: string | null;
  privateProfile?: boolean;
  eloRating: number;
  createdAt: string;
  updatedAt: string;
  _count: {
    teams: number;
    matches: number;
    createdMatches: number;
    teamSelections: number;
    createdLocalMatches?: number;
    /** Rencontres de coupe de ses équipes (créées par le commissaire). */
    cupMatchesPlayed?: number;
  };
};

const DISCORD_ID_REGEX = /^\d{17,20}$/;

async function fetchJSON(path: string) {
  const token = localStorage.getItem("auth_token");
  if (!token) {
    window.location.href = "/login";
    throw new Error("Non authentifié");
  }
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    if (res.status === 401) {
      window.location.href = "/login";
    }
    const error = await res.json().catch(() => ({}));
    throw new Error(error?.error || `Erreur ${res.status}`);
  }
  return res.json();
}

export default function ProfilePage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState<Partial<UserProfile>>({});
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordData, setPasswordData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchJSON("/auth/me");
        setProfile(data.user);
        setFormData(data.user);
      } catch (e: any) {
        setError(e.message || "Erreur lors du chargement du profil");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    try {
      const token = localStorage.getItem("auth_token");
      if (!token) {
        window.location.href = "/login";
        throw new Error("Non authentifié");
      }
      const res = await fetch(`${API_BASE}/auth/me`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(formData),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error?.error || `Erreur ${res.status}`);
      }
      const data = await res.json();
      setProfile(data.user);
      setEditing(false);
    } catch (e: any) {
      setError(e.message || "Erreur lors de la sauvegarde");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (profile) {
      setFormData(profile);
    }
    setEditing(false);
    setError(null);
  };

  const handlePasswordChange = async () => {
    setPasswordError(null);
    setPasswordSuccess(null);
    
    // Validation
    if (!passwordData.currentPassword || !passwordData.newPassword || !passwordData.confirmPassword) {
      setPasswordError("Tous les champs sont requis");
      return;
    }
    
    if (passwordData.newPassword.length < 8) {
      setPasswordError("Le nouveau mot de passe doit contenir au moins 8 caractères");
      return;
    }
    
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      setPasswordError("Les nouveaux mots de passe ne correspondent pas");
      return;
    }
    
    setSavingPassword(true);
    try {
      const token = localStorage.getItem("auth_token");
      if (!token) {
        window.location.href = "/login";
        throw new Error("Non authentifié");
      }
      const res = await fetch(`${API_BASE}/auth/me/password`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          currentPassword: passwordData.currentPassword,
          newPassword: passwordData.newPassword,
        }),
      });
      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error?.error || `Erreur ${res.status}`);
      }
      setPasswordSuccess("Mot de passe modifié avec succès");
      setPasswordData({
        currentPassword: "",
        newPassword: "",
        confirmPassword: "",
      });
      setChangingPassword(false);
    } catch (e: any) {
      setPasswordError(e.message || "Erreur lors du changement de mot de passe");
    } finally {
      setSavingPassword(false);
    }
  };

  const getInitials = (coachName?: string, name?: string | null, email?: string) => {
    const nameToUse = coachName || name;
    if (nameToUse) {
      return nameToUse
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);
    }
    if (email) {
      return email[0].toUpperCase();
    }
    return "?";
  };

  const handleDeleteAccount = async () => {
    setDeleteError(null);

    const confirmed = window.confirm(
      "Êtes-vous sûr de vouloir supprimer votre compte ? Cette action désactivera définitivement votre accès."
    );
    if (!confirmed) {
      return;
    }

    try {
      setDeletingAccount(true);
      const token = localStorage.getItem("auth_token");
      if (!token) {
        window.location.href = "/login";
        throw new Error("Non authentifié");
      }

      const res = await fetch(`${API_BASE}/auth/me`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (!res.ok) {
        const error = await res.json().catch(() => ({}));
        throw new Error(error?.error || `Erreur ${res.status}`);
      }

      // On supprime le token local et on redirige vers la page d'accueil
      localStorage.removeItem("auth_token");
      window.location.href = "/";
    } catch (e: any) {
      setDeleteError(e.message || "Erreur lors de la suppression du compte");
    } finally {
      setDeletingAccount(false);
    }
  };

  if (loading) {
    return (
      <div className="w-full p-6">
        <div className="text-center py-12">
          <div className="text-gray-500">Chargement du profil...</div>
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="w-full p-6">
        <div className="bg-red-50 border border-red-200 rounded-lg p-4">
          <p className="text-red-800">{error || "Profil non trouvé"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full p-6 space-y-6">
      <h1 className="text-3xl font-bold">Mon Profil</h1>

      {/* Informations principales */}
      <div className="bg-white border border-gray-200 rounded-lg p-6">
        <div className="flex items-start justify-between gap-6">
          <div className="flex items-start gap-6 flex-1">
            <div className="w-20 h-20 rounded-full bg-nuffle-bronze text-white flex items-center justify-center font-bold text-2xl">
              {getInitials(profile.coachName, profile.name, profile.email)}
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-3 mb-2">
                <h2 className="text-2xl font-bold">{profile.coachName || profile.name || "Utilisateur"}</h2>
                {(profile.isSupporter ?? profile.patreon) && (
                  <span
                    className="px-3 py-1 bg-orange-100 text-orange-800 rounded-full text-sm font-semibold"
                    title={profile.supporterTier ?? undefined}
                  >
                    Supporter
                  </span>
                )}
              </div>
              <p className="text-gray-600 font-mono">{profile.email}</p>
              {(profile.firstName || profile.lastName) && (
                <p className="text-gray-600 mt-1">
                  {profile.firstName} {profile.lastName}
                </p>
              )}
            </div>
          </div>
          {!editing && (
            <button
              onClick={() => setEditing(true)}
              className="px-4 py-2 bg-nuffle-bronze text-white rounded hover:bg-nuffle-gold transition-colors"
            >
              ✏️ Modifier
            </button>
          )}
        </div>
      </div>

      {/* Formulaire d'édition */}
      {editing && (
        <div className="bg-white border border-gray-200 rounded-lg p-6">
          <h3 className="text-xl font-bold mb-4">Modifier mon profil</h3>
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">
              <p className="text-red-800">{error}</p>
            </div>
          )}
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Email <span className="text-red-500">*</span>
              </label>
              <input
                type="email"
                value={formData.email || ""}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nom de coach <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={formData.coachName || ""}
                onChange={(e) => setFormData({ ...formData, coachName: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Prénom
              </label>
              <input
                type="text"
                value={formData.firstName || ""}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value || null })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nom
              </label>
              <input
                type="text"
                value={formData.lastName || ""}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value || null })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Date de naissance
              </label>
              <input
                type="date"
                value={formData.dateOfBirth ? formData.dateOfBirth.split("T")[0] : ""}
                onChange={(e) => setFormData({ ...formData, dateOfBirth: e.target.value || null })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze"
              />
            </div>
            <div>
              <label
                htmlFor="discordUserId"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Identifiant Discord
              </label>
              <input
                id="discordUserId"
                type="text"
                inputMode="numeric"
                pattern="\d{17,20}"
                placeholder="Ex : 012345678901234567"
                value={formData.discordUserId ?? ""}
                onChange={(e) =>
                  setFormData({ ...formData, discordUserId: e.target.value || null })
                }
                aria-invalid={
                  !!formData.discordUserId &&
                  !DISCORD_ID_REGEX.test(formData.discordUserId)
                }
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze font-mono"
              />
              <p className="text-xs text-gray-500 mt-1">
                Suite de 17 à 20 chiffres. Active le rattachement automatique
                des dons Ko-fi quand le donateur a lié son compte Discord.{" "}
                <a
                  href="https://support.discord.com/hc/fr/articles/206346498-O%C3%B9-puis-je-trouver-mon-identifiant-d-utilisateur-de-serveur-de-message"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-nuffle-bronze underline"
                >
                  Comment trouver mon Discord ID ?
                </a>
              </p>
              {!!formData.discordUserId &&
                !DISCORD_ID_REGEX.test(formData.discordUserId) && (
                  <p className="text-xs text-red-600 mt-1">
                    Format invalide : 17 à 20 chiffres uniquement.
                  </p>
                )}
            </div>
            <div className="flex gap-3 pt-4">
              <button
                data-testid="profile-save"
                onClick={handleSave}
                disabled={
                  saving ||
                  !formData.email ||
                  !formData.coachName ||
                  (!!formData.discordUserId &&
                    !DISCORD_ID_REGEX.test(formData.discordUserId))
                }
                className="px-4 py-2 bg-nuffle-bronze text-white rounded hover:bg-nuffle-gold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? "Enregistrement..." : "Enregistrer"}
              </button>
              <button
                onClick={handleCancel}
                disabled={saving}
                className="px-4 py-2 bg-gray-200 text-gray-700 rounded hover:bg-gray-300 transition-colors disabled:opacity-50"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Statistiques joueur */}
      <div className="bg-white border border-gray-200 rounded-lg p-6">
        <h3 className="text-xl font-bold mb-4">Statistiques</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="bg-nuffle-gold/10 border border-nuffle-gold/30 p-4 rounded-lg">
            <div className="text-3xl font-bold text-nuffle-bronze">{profile.eloRating ?? 1000}</div>
            <div className="text-sm text-gray-600 mt-1">ELO</div>
          </div>
          <div className="bg-blue-50 p-4 rounded-lg">
            <div className="text-3xl font-bold text-blue-700">{profile._count?.teams ?? 0}</div>
            <div className="text-sm text-gray-600 mt-1">Équipes créées</div>
          </div>
          {(profile._count?.matches ?? 0) > 0 && (
            <div className="bg-green-50 p-4 rounded-lg">
              <div className="text-3xl font-bold text-green-700">
                {profile._count.matches}
              </div>
              {/* Le compteur inclut le match offline de chaque feuille de
                  LIGUE validée : « en ligne » seul était faux. */}
              <div className="text-sm text-gray-600 mt-1">Parties jouées (ligue et en ligne)</div>
            </div>
          )}
          {(profile._count?.cupMatchesPlayed ?? 0) > 0 && (
            <div className="bg-green-50 p-4 rounded-lg" data-testid="profile-cup-matches">
              <div className="text-3xl font-bold text-green-700">
                {profile._count.cupMatchesPlayed}
              </div>
              <div className="text-sm text-gray-600 mt-1">Rencontres de coupe jouées</div>
            </div>
          )}
          {(profile._count?.createdMatches ?? 0) > 0 && (
            <div className="bg-yellow-50 p-4 rounded-lg">
              <div className="text-3xl font-bold text-yellow-700">
                {profile._count.createdMatches}
              </div>
              <div className="text-sm text-gray-600 mt-1">Parties créées (en ligne)</div>
            </div>
          )}
          <div className="bg-purple-50 p-4 rounded-lg">
            <div className="text-3xl font-bold text-purple-700">{profile._count?.teamSelections ?? 0}</div>
            <div className="text-sm text-gray-600 mt-1">Sélections d'équipe</div>
          </div>
          <div className="bg-pink-50 p-4 rounded-lg">
            <div className="text-3xl font-bold text-pink-700">{profile._count?.createdLocalMatches ?? 0}</div>
            <div className="text-sm text-gray-600 mt-1">Matchs locaux créés</div>
          </div>
        </div>
      </div>

      {/* Informations de compte */}
      {!editing && (
        <div className="bg-white border border-gray-200 rounded-lg p-6">
          <h3 className="text-xl font-bold mb-4">Informations du compte</h3>
          <dl className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <dt className="text-sm font-medium text-gray-600">Date d'inscription</dt>
              <dd className="mt-1 text-sm text-gray-900">
                {new Date(profile.createdAt).toLocaleDateString("fr-FR", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </dd>
            </div>
            <div>
              <dt className="text-sm font-medium text-gray-600">Dernière mise à jour</dt>
              <dd className="mt-1 text-sm text-gray-900">
                {new Date(profile.updatedAt).toLocaleDateString("fr-FR", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}
              </dd>
            </div>
            {profile.dateOfBirth && (
              <div>
                <dt className="text-sm font-medium text-gray-600">Date de naissance</dt>
                <dd className="mt-1 text-sm text-gray-900">
                  {new Date(profile.dateOfBirth).toLocaleDateString("fr-FR", {
                    year: "numeric",
                    month: "long",
                    day: "numeric",
                  })}
                </dd>
              </div>
            )}
            {profile.discordUserId && (
              <div>
                <dt className="text-sm font-medium text-gray-600">Identifiant Discord</dt>
                <dd className="mt-1 text-sm text-gray-900 font-mono">
                  {profile.discordUserId}
                </dd>
              </div>
            )}
          </dl>
        </div>
      )}

      {/* Changement de mot de passe */}
      <div className="bg-white border border-gray-200 rounded-lg p-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xl font-bold">Sécurité</h3>
          {!changingPassword && (
            <button
              onClick={() => {
                setChangingPassword(true);
                setPasswordError(null);
                setPasswordSuccess(null);
                setPasswordData({
                  currentPassword: "",
                  newPassword: "",
                  confirmPassword: "",
                });
              }}
              className="px-4 py-2 bg-nuffle-bronze text-white rounded hover:bg-nuffle-gold transition-colors"
            >
              🔒 Changer le mot de passe
            </button>
          )}
        </div>
        
        {changingPassword && (
          <div className="space-y-4">
            {passwordError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                <p className="text-red-800">{passwordError}</p>
              </div>
            )}
            {passwordSuccess && (
              <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                <p className="text-green-800">{passwordSuccess}</p>
              </div>
            )}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Mot de passe actuel <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                value={passwordData.currentPassword}
                onChange={(e) => setPasswordData({ ...passwordData, currentPassword: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze"
                required
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Nouveau mot de passe <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                value={passwordData.newPassword}
                onChange={(e) => setPasswordData({ ...passwordData, newPassword: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze"
                required
                minLength={8}
              />
              <p className="text-xs text-gray-500 mt-1">Au moins 8 caractères</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Confirmer le nouveau mot de passe <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                value={passwordData.confirmPassword}
                onChange={(e) => setPasswordData({ ...passwordData, confirmPassword: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-nuffle-bronze"
                required
                minLength={8}
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={handlePasswordChange}
                disabled={savingPassword || !passwordData.currentPassword || !passwordData.newPassword || !passwordData.confirmPassword}
                className="px-4 py-2 bg-nuffle-bronze text-white rounded hover:bg-nuffle-gold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {savingPassword ? "Enregistrement..." : "Enregistrer"}
              </button>
              <button
                onClick={() => {
                  setChangingPassword(false);
                  setPasswordError(null);
                  setPasswordSuccess(null);
                  setPasswordData({
                    currentPassword: "",
                    newPassword: "",
                    confirmPassword: "",
                  });
                }}
                disabled={savingPassword}
                className="px-4 py-2 bg-gray-200 text-gray-700 rounded hover:bg-gray-300 transition-colors disabled:opacity-50"
              >
                Annuler
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Numéro NAF, vérifié automatiquement auprès de thenaf.net */}
      {profile && (
        <NafNumberCard
          initial={{
            nafNumber: profile.nafNumber ?? null,
            nafName: profile.nafName ?? null,
            nafVerifiedAt: profile.nafVerifiedAt ?? null,
          }}
        />
      )}

      {/* Profil prive (S26.3k) */}
      {profile && (
        <PrivateProfileToggle
          initialValue={profile.privateProfile === true}
          publicProfileHref={"/coach/" + encodeURIComponent("~" + profile.id)}
        />
      )}

      <section className="bg-white border border-gray-200 rounded-lg p-6">
        <h3 className="text-xl font-bold mb-2">Mes distinctions</h3>
        <p className="text-sm text-gray-600 mb-3">Retrouve tes badges et choisis ceux que tu veux mettre en avant sur ton profil public.</p>
        <a href="/me/badges" className="font-semibold text-nuffle-bronze underline">Gérer mes badges</a>
      </section>

      {/* Preferences de notifications */}
      <NotificationPreferences />

      {/* Reengagement Phase B — opt-in digest e-mail hebdomadaire */}
      <EmailDigestPreference />

      {/* Couronnes (flag `crowns` ; masquées quand il est OFF) */}
      <CrownsCard />

      {/* Thème de dés (flag `dice_themes` ; masqué quand il est OFF) */}
      <DiceThemeSummaryCard />

      {/* Actions rapides */}
      <div className="bg-white border border-gray-200 rounded-lg p-6">
        <h3 className="text-xl font-bold mb-4">Actions rapides</h3>
        <div className="flex flex-wrap gap-3">
          <a
            href="/me/teams"
            className="px-4 py-2 bg-nuffle-bronze text-white rounded hover:bg-nuffle-gold transition-colors"
          >
            ⚽ Gérer mes équipes
          </a>
          {(() => {
            const roles: string[] | undefined = Array.isArray(profile.roles)
              ? profile.roles
              : profile.role
                ? [profile.role]
                : undefined;
            return !!roles && roles.includes("admin");
          })() && (
            <a
              href="/admin"
              className="px-4 py-2 bg-purple-600 text-white rounded hover:bg-purple-700 transition-colors"
            >
              🔧 Administration
            </a>
          )}
        </div>
      </div>

      {/* Suppression du compte */}
      <div className="bg-white border border-gray-200 rounded-lg p-6">
        <h3 className="text-xl font-bold mb-4 text-red-600">Suppression du compte</h3>
        {deleteError && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-4">
            <p className="text-red-800">{deleteError}</p>
          </div>
        )}
        <p className="text-sm text-gray-700 mb-4">
          La suppression de votre compte désactive votre accès à la plateforme. Vos données de jeu
          existantes peuvent être conservées pour les statistiques, mais vous ne pourrez plus vous reconnecter.
        </p>
        <button
          onClick={handleDeleteAccount}
          disabled={deletingAccount}
          className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {deletingAccount ? "Suppression en cours..." : "🗑️ Supprimer mon compte"}
        </button>
      </div>
    </div>
  );
}

