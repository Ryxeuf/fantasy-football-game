"use client";
import { useEffect, useState, useCallback } from "react";
import { API_BASE } from "../../auth-client";
import BanUserModal from "./_components/BanUserModal";
import PasswordResetModal from "./_components/PasswordResetModal";
import { startImpersonation } from "../../lib/auth-storage";

type LeaderboardStatus = "visible" | "hidden_admin";

type User = {
  id: string;
  email: string;
  name?: string | null;
  coachName?: string | null;
  role?: string;
  roles?: string[];
  patreon?: boolean;
  valid?: boolean;
  lastLoginAt?: string | null;
  // Lot P.B.4 — moderation
  bannedAt?: string | null;
  bannedUntil?: string | null;
  banReason?: string | null;
  // Lot P.A.2 — soft-delete
  deletedAt?: string | null;
  deletionReason?: string | null;
  // Visibilite classement ELO (admin only)
  leaderboardStatus?: LeaderboardStatus;
  leaderboardStatusReason?: string | null;
  leaderboardStatusUpdatedAt?: string | null;
  leaderboardStatusUpdatedBy?: string | null;
  createdAt: string;
  updatedAt: string;
  _count: {
    teams: number;
    matches: number;
    createdMatches: number;
    teamSelections: number;
    createdLocalMatches?: number;
  };
};

type UserDetails = User & {
  teams: Array<{
    id: string;
    name: string;
    roster: string;
    createdAt: string;
    _count: { players: number };
  }>;
  matches: Array<{
    id: string;
    status: string;
    createdAt: string;
  }>;
  createdMatches: Array<{
    id: string;
    status: string;
    createdAt: string;
  }>;
  // On pourrait plus tard enrichir avec la liste détaillée des matchs locaux créés
};

type Pagination = {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

async function fetchJSON(path: string, options?: RequestInit) {
  const token = localStorage.getItem("auth_token");
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      ...options?.headers,
      Authorization: token ? `Bearer ${token}` : "",
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error?.error || `Erreur ${res.status}`);
  }
  return res.json();
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState<User[]>([]);
  const [pagination, setPagination] = useState<Pagination | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc");
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedUser, setSelectedUser] = useState<string | null>(null);
  const [userDetails, setUserDetails] = useState<UserDetails | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [teamDetails, setTeamDetails] = useState<any | null>(null);
  // Lot P.B.4 — ban modal state
  const [banModalUser, setBanModalUser] = useState<User | null>(null);
  const [banLoading, setBanLoading] = useState(false);
  // Lot P.C.2 — admin password reset
  const [passwordResetUser, setPasswordResetUser] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [passwordResetTempPwd, setPasswordResetTempPwd] = useState<string | null>(
    null,
  );
  const [passwordResetLoading, setPasswordResetLoading] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: currentPage.toString(),
        sortBy,
        sortOrder,
        ...(search && { search }),
        ...(roleFilter && { role: roleFilter }),
      });
      const data = await fetchJSON(`/admin/users?${params}`);
      setUsers(data.users);
      setPagination(data.pagination);
    } catch (e: any) {
      setError(e.message || "Erreur");
    } finally {
      setLoading(false);
    }
  }, [currentPage, sortBy, sortOrder, search, roleFilter]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleSort = (column: string) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortBy(column);
      setSortOrder("asc");
    }
    setCurrentPage(1);
  };

  const handleSearch = (value: string) => {
    setSearch(value);
    setCurrentPage(1);
  };

  const getEffectiveRoles = (user: { role?: string; roles?: string[] }): string[] => {
    if (Array.isArray(user.roles) && user.roles.length > 0) {
      return user.roles;
    }
    if (user.role) {
      return [user.role];
    }
    return ["user"];
  };

  const handleRolesChange = async (userId: string, nextRoles: string[]) => {
    if (nextRoles.length === 0) {
      alert("Un utilisateur doit avoir au moins un rôle.");
      return;
    }
    if (
      !confirm(
        `Voulez-vous vraiment appliquer les rôles suivants à cet utilisateur : ${nextRoles.join(
          ", ",
        )} ?`,
      )
    ) {
      return;
    }
    setActionLoading(userId);
    try {
      await fetchJSON(`/admin/users/${userId}/role`, {
        method: "PATCH",
        body: JSON.stringify({ roles: nextRoles }),
      });
      await loadUsers();
      if (selectedUser === userId && userDetails) {
        await loadUserDetails(userId);
      }
    } catch (e: any) {
      alert(e.message || "Erreur lors de la modification des rôles");
    } finally {
      setActionLoading(null);
    }
  };

  const handlePatreonChange = async (userId: string, patreon: boolean) => {
    setActionLoading(userId);
    try {
      await fetchJSON(`/admin/users/${userId}/patreon`, {
        method: "PATCH",
        body: JSON.stringify({ patreon }),
      });
      await loadUsers();
      if (selectedUser === userId && userDetails) {
        await loadUserDetails(userId);
      }
    } catch (e: any) {
      alert(e.message || "Erreur lors de la modification du statut Supporter");
    } finally {
      setActionLoading(null);
    }
  };

  const handleValidChange = async (userId: string, valid: boolean) => {
    setActionLoading(userId);
    try {
      await fetchJSON(`/admin/users/${userId}/valid`, {
        method: "PATCH",
        body: JSON.stringify({ valid }),
      });
      await loadUsers();
      if (selectedUser === userId && userDetails) {
        await loadUserDetails(userId);
      }
    } catch (e: any) {
      alert(e.message || "Erreur lors de la modification du statut de validation");
    } finally {
      setActionLoading(null);
    }
  };

  const handleLeaderboardStatusChange = async (
    userId: string,
    status: LeaderboardStatus,
    reason: string | null,
  ) => {
    setActionLoading(userId);
    try {
      await fetchJSON(`/admin/users/${userId}/leaderboard-status`, {
        method: "PATCH",
        body: JSON.stringify({
          status,
          ...(status === "hidden_admin" && reason ? { reason } : {}),
        }),
      });
      await loadUsers();
      if (selectedUser === userId && userDetails) {
        await loadUserDetails(userId);
      }
    } catch (e: any) {
      alert(e.message || "Erreur lors de la modification du statut de classement");
    } finally {
      setActionLoading(null);
    }
  };

  const handleDelete = async (userId: string, userEmail: string) => {
    // Lot P.A.2 — soft-delete : reversible via /restore. Pas plus
    // d'avertissement "irreversible".
    const reason = prompt(
      `Supprimer (soft-delete) le compte "${userEmail}" ?\n\nRaison (optionnelle, audit log) :`,
    );
    if (reason === null) return; // l'utilisateur a annule

    setActionLoading(userId);
    try {
      await fetchJSON(`/admin/users/${userId}`, {
        method: "DELETE",
        body: JSON.stringify({ reason: reason || undefined }),
      });
      await loadUsers();
      if (selectedUser === userId && userDetails) {
        await loadUserDetails(userId);
      }
    } catch (e: any) {
      alert(e.message || "Erreur lors de la suppression");
    } finally {
      setActionLoading(null);
    }
  };

  // Lot P.A.2 — restauration d'un compte soft-deleted.
  const handleRestore = async (userId: string) => {
    if (!confirm("Restaurer ce compte supprime ?")) return;
    setActionLoading(userId);
    try {
      await fetchJSON(`/admin/users/${userId}/restore`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await loadUsers();
      if (selectedUser === userId) {
        await loadUserDetails(userId);
      }
    } catch (e: any) {
      alert(e.message || "Erreur lors de la restauration");
    } finally {
      setActionLoading(null);
    }
  };

  // « Se connecter en tant que » — impersonation admin.
  const handleImpersonate = async (user: User) => {
    const label = user.coachName || user.email;
    if (
      !confirm(
        `Se connecter en tant que « ${label} » ?\n\nVotre session admin sera mise de côté ; vous pourrez y revenir via la bannière en haut de page.`,
      )
    ) {
      return;
    }
    setActionLoading(user.id);
    try {
      const data = await fetchJSON(`/admin/users/${user.id}/impersonate`, {
        method: "POST",
      });
      if (!data?.token) {
        throw new Error("Token d'impersonation manquant dans la réponse");
      }
      startImpersonation(data.token, label);
      // Rechargement complet vers l'accueil avec l'identité de la cible.
      window.location.href = "/";
    } catch (e: any) {
      alert(e.message || "Erreur lors de la connexion en tant que cet utilisateur");
      setActionLoading(null);
    }
  };

  // Lot P.B.4 — bannissement
  const openBanModal = (user: User) => {
    setBanModalUser(user);
  };

  const closeBanModal = () => {
    setBanModalUser(null);
    setBanLoading(false);
  };

  const handleBanConfirm = async (payload: {
    reason: string;
    durationDays: number;
  }) => {
    if (!banModalUser) return;
    setBanLoading(true);
    try {
      await fetchJSON(`/admin/users/${banModalUser.id}/ban`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      closeBanModal();
      await loadUsers();
      if (selectedUser === banModalUser.id) {
        await loadUserDetails(banModalUser.id);
      }
    } catch (e: any) {
      alert(e.message || "Erreur lors du bannissement");
      setBanLoading(false);
    }
  };

  const handleUnban = async (userId: string) => {
    if (!confirm("Lever le bannissement de cet utilisateur ?")) {
      return;
    }
    setActionLoading(userId);
    try {
      await fetchJSON(`/admin/users/${userId}/unban`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await loadUsers();
      if (selectedUser === userId) {
        await loadUserDetails(userId);
      }
    } catch (e: any) {
      alert(e.message || "Erreur lors du debannissement");
    } finally {
      setActionLoading(null);
    }
  };

  // Lot P.C.2 — admin password reset
  const openPasswordReset = (user: { id: string; email: string; name?: string | null }) => {
    setPasswordResetUser({ id: user.id, label: user.name || user.email });
    setPasswordResetTempPwd(null);
  };

  const closePasswordReset = () => {
    setPasswordResetUser(null);
    setPasswordResetTempPwd(null);
    setPasswordResetLoading(false);
  };

  const handlePasswordResetConfirm = async () => {
    if (!passwordResetUser) return;
    setPasswordResetLoading(true);
    try {
      const data = await fetchJSON(
        `/admin/users/${passwordResetUser.id}/password-reset`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setPasswordResetTempPwd(data.tempPassword);
    } catch (e: any) {
      alert(e.message || "Erreur lors du reset du mot de passe");
    } finally {
      setPasswordResetLoading(false);
    }
  };

  const loadUserDetails = async (userId: string) => {
    setSelectedUser(userId);
    try {
      const data = await fetchJSON(`/admin/users/${userId}`);
      setUserDetails(data.user);
    } catch (e: any) {
      alert(e.message || "Erreur lors du chargement des détails");
      setSelectedUser(null);
    }
  };

  const loadTeamDetails = async (teamId: string) => {
    setSelectedTeam(teamId);
    try {
      const data = await fetchJSON(`/admin/teams/${teamId}`);
      setTeamDetails(data.team);
    } catch (e: any) {
      alert(e.message || "Erreur lors du chargement des détails de l'équipe");
      setSelectedTeam(null);
    }
  };

  const formatCurrency = (value: number) => {
    return `${(value / 1000).toFixed(0)}k po`;
  };

  const SortIcon = ({ column }: { column: string }) => {
    if (sortBy !== column) return <span className="text-gray-400">↕</span>;
    return sortOrder === "asc" ? <span>↑</span> : <span>↓</span>;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-heading font-bold text-nuffle-anthracite mb-1">
            👥 Gestion des Utilisateurs
          </h1>
          <p className="text-sm text-gray-600">
            Gérez les utilisateurs et leurs permissions
          </p>
        </div>
        {pagination && (
          <div className="text-sm text-gray-600 bg-white px-4 py-2 rounded-lg border border-gray-200 self-start sm:self-auto">
            {pagination.total} utilisateur{pagination.total !== 1 ? "s" : ""}
          </div>
        )}
      </div>

      {/* Filtres et recherche */}
      <div className="bg-white rounded-xl shadow-lg border border-gray-200 p-3 sm:p-4">
        <div className="flex gap-3 sm:gap-4 items-stretch sm:items-center flex-col sm:flex-row sm:flex-wrap">
          <div className="flex-1 sm:min-w-[200px]">
            <input
              type="text"
              placeholder="Rechercher (email, nom)..."
              value={search}
              onChange={(e) => handleSearch(e.target.value)}
              className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-nuffle-gold focus:border-nuffle-gold outline-none transition-all"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="w-full sm:w-auto px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-nuffle-gold focus:border-nuffle-gold outline-none transition-all bg-white"
          >
            <option value="">Tous les rôles</option>
            <option value="user">User</option>
            <option value="admin">Admin</option>
            <option value="moderator">Moderator</option>
          </select>
        </div>
      </div>

      {/* Error Message */}
      {error && (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700 flex items-center gap-2">
          <span>⚠️</span>
          <span>{error}</span>
        </div>
      )}

      {/* Tableau */}
      <div className="bg-white rounded-xl shadow-lg border border-gray-200 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center">
            <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-nuffle-gold mb-4"></div>
            <p className="text-gray-500">Chargement...</p>
          </div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-gray-500">Aucun utilisateur trouvé</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full">
              <thead className="bg-gradient-to-r from-nuffle-gold/10 to-nuffle-gold/5">
              <tr>
                <th
                  className="text-left px-6 py-4 text-sm font-semibold text-nuffle-anthracite uppercase tracking-wider cursor-pointer hover:bg-nuffle-gold/20 transition-colors"
                  onClick={() => handleSort("email")}
                >
                  <div className="flex items-center gap-2">
                    Email <SortIcon column="email" />
                  </div>
                </th>
                <th
                  className="text-left px-6 py-4 text-sm font-semibold text-nuffle-anthracite uppercase tracking-wider cursor-pointer hover:bg-nuffle-gold/20 transition-colors"
                  onClick={() => handleSort("name")}
                >
                  <div className="flex items-center gap-2">
                    Nom <SortIcon column="name" />
                  </div>
                </th>
                <th
                  className="text-left px-6 py-4 text-sm font-semibold text-nuffle-anthracite uppercase tracking-wider cursor-pointer hover:bg-nuffle-gold/20 transition-colors"
                  onClick={() => handleSort("role")}
                >
                  <div className="flex items-center gap-2">
                    Rôle <SortIcon column="role" />
                  </div>
                </th>
                <th className="text-left px-6 py-4 text-sm font-semibold text-nuffle-anthracite uppercase tracking-wider">
                  Validé
                </th>
                <th className="text-left px-6 py-4 text-sm font-semibold text-nuffle-anthracite uppercase tracking-wider">
                  Statistiques
                </th>
                <th
                  className="text-left px-6 py-4 text-sm font-semibold text-nuffle-anthracite uppercase tracking-wider cursor-pointer hover:bg-nuffle-gold/20 transition-colors"
                  onClick={() => handleSort("createdAt")}
                >
                  <div className="flex items-center gap-2">
                    Créé le <SortIcon column="createdAt" />
                  </div>
                </th>
                <th
                  className="text-left px-6 py-4 text-sm font-semibold text-nuffle-anthracite uppercase tracking-wider cursor-pointer hover:bg-nuffle-gold/20 transition-colors"
                  onClick={() => handleSort("lastLoginAt")}
                >
                  <div className="flex items-center gap-2">
                    Dernière connexion <SortIcon column="lastLoginAt" />
                  </div>
                </th>
                <th className="text-left px-6 py-4 text-sm font-semibold text-nuffle-anthracite uppercase tracking-wider">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {users.map((u) => (
                <tr
                  key={u.id}
                  className="hover:bg-gray-50 cursor-pointer transition-colors duration-150"
                  onClick={() => loadUserDetails(u.id)}
                >
                  <td className="px-6 py-4 font-mono text-xs text-gray-600">
                    {u.email}
                    {u.deletedAt && (
                      <span
                        data-testid={`badge-deleted-${u.id}`}
                        className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-800"
                      >
                        supprime
                      </span>
                    )}
                  </td>
                  <td className="px-6 py-4 font-medium text-gray-900">
                    {u.name || "—"}
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        (Array.isArray(u.roles) ? u.roles.includes("admin") : u.role === "admin")
                          ? "bg-purple-100 text-purple-800"
                          : "bg-gray-100 text-gray-800"
                      }`}
                    >
                      {(() => {
                        const roles = getEffectiveRoles(u);
                        return roles.join(", ");
                      })()}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                        u.valid
                          ? "bg-green-100 text-green-800"
                          : "bg-red-100 text-red-800"
                      }`}
                    >
                      {u.valid ? "✓ Validé" : "✗ Non validé"}
                    </span>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex gap-3 text-xs text-gray-600">
                      <span title="Équipes">⚽ {u._count.teams}</span>
                      <span title="Parties">🎲 {u._count.matches}</span>
                      <span title="Parties créées">➕ {u._count.createdMatches}</span>
                      {typeof u._count.createdLocalMatches === "number" && (
                        <span title="Matchs locaux créés">🎯 {u._count.createdLocalMatches}</span>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-600">
                    {new Date(u.createdAt).toLocaleDateString("fr-FR", {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-600">
                    {u.lastLoginAt
                      ? new Date(u.lastLoginAt).toLocaleDateString("fr-FR", {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                        })
                      : <span className="text-gray-400 italic">Jamais</span>}
                  </td>
                  <td className="px-6 py-4" onClick={(e) => e.stopPropagation()}>
                    <div className="flex gap-2 flex-wrap">
                      <div className="flex items-center gap-2 px-2 py-1 border border-gray-200 rounded-lg bg-white">
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="checkbox"
                            checked={getEffectiveRoles(u).includes("user")}
                            onChange={() => {
                              const current = getEffectiveRoles(u);
                              const has = current.includes("user");
                              const next = has
                                ? current.filter((r) => r !== "user")
                                : [...current, "user"];
                              handleRolesChange(u.id, next);
                            }}
                            disabled={actionLoading === u.id}
                          />
                          <span>User</span>
                        </label>
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="checkbox"
                            checked={getEffectiveRoles(u).includes("admin")}
                            onChange={() => {
                              const current = getEffectiveRoles(u);
                              const has = current.includes("admin");
                              const next = has
                                ? current.filter((r) => r !== "admin")
                                : [...current, "admin"];
                              handleRolesChange(u.id, next);
                            }}
                            disabled={actionLoading === u.id}
                          />
                          <span>Admin</span>
                        </label>
                        <label className="flex items-center gap-1 text-xs">
                          <input
                            type="checkbox"
                            checked={getEffectiveRoles(u).includes("moderator")}
                            onChange={() => {
                              const current = getEffectiveRoles(u);
                              const has = current.includes("moderator");
                              const next = has
                                ? current.filter((r) => r !== "moderator")
                                : [...current, "moderator"];
                              handleRolesChange(u.id, next);
                            }}
                            disabled={actionLoading === u.id}
                          />
                          <span>Moderator</span>
                        </label>
                      </div>
                      <button
                        onClick={() => handleValidChange(u.id, !u.valid)}
                        disabled={actionLoading === u.id}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg disabled:opacity-50 transition-colors text-xs font-medium ${
                          u.valid
                            ? "bg-yellow-50 text-yellow-700 hover:bg-yellow-100"
                            : "bg-green-50 text-green-700 hover:bg-green-100"
                        }`}
                        title={u.valid ? "Invalider le compte" : "Valider le compte"}
                      >
                        <span>{u.valid ? "✗" : "✓"}</span>
                        <span>{u.valid ? "Invalider" : "Valider"}</span>
                      </button>
                      <button
                        onClick={() => handleDelete(u.id, u.email)}
                        disabled={actionLoading === u.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-50 text-red-700 rounded-lg hover:bg-red-100 disabled:opacity-50 transition-colors text-xs font-medium"
                        title="Supprimer"
                      >
                        <span>{actionLoading === u.id ? "⏳" : "🗑️"}</span>
                        <span>Supprimer</span>
                      </button>
                      {!u.deletedAt &&
                        !(
                          u.bannedUntil &&
                          new Date(u.bannedUntil).getTime() > Date.now()
                        ) && (
                          <button
                            onClick={() => handleImpersonate(u)}
                            disabled={actionLoading === u.id}
                            data-testid={`impersonate-${u.id}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100 disabled:opacity-50 transition-colors text-xs font-medium"
                            title="Se connecter en tant que cet utilisateur"
                          >
                            <span>🎭</span>
                            <span>Se connecter en tant que</span>
                          </button>
                        )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {pagination && pagination.totalPages > 1 && (
        <div className="flex justify-between items-center bg-white rounded-xl shadow-lg border border-gray-200 p-4">
          <div className="text-sm text-gray-600 font-medium">
            Page {pagination.page} sur {pagination.totalPages}
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Précédent
            </button>
            <button
              onClick={() => setCurrentPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={currentPage === pagination.totalPages}
              className="px-4 py-2 border border-gray-300 rounded-lg text-sm font-medium hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Suivant
            </button>
          </div>
        </div>
      )}

      {/* Modal de détails */}
      {selectedUser && userDetails && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-end sm:items-center justify-center z-50"
          onClick={() => {
            setSelectedUser(null);
            setUserDetails(null);
          }}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-xl shadow-2xl p-4 sm:p-6 max-w-3xl max-h-[95vh] sm:max-h-[90vh] overflow-y-auto w-full sm:mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-heading font-bold text-nuffle-anthracite">
                👤 Détails de l'utilisateur
              </h2>
              <button
                onClick={() => {
                  setSelectedUser(null);
                  setUserDetails(null);
                }}
                className="text-gray-500 hover:text-gray-700 text-2xl leading-none transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="font-semibold mb-2">Informations</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-sm">
                  <div>
                    <span className="text-gray-600">Email:</span>{" "}
                    <span className="font-mono">{userDetails.email}</span>
                  </div>
                  <div>
                    <span className="text-gray-600">Nom:</span> {userDetails.name || "—"}
                  </div>
                  <div>
                    <span className="text-gray-600">Rôle:</span>{" "}
                    {(() => {
                      const roles: string[] | undefined = Array.isArray(userDetails.roles)
                        ? userDetails.roles
                        : userDetails.role
                          ? [userDetails.role]
                          : undefined;
                      const isAdmin = !!roles && roles.includes("admin");
                      return (
                        <span
                          className={`px-2 py-1 rounded text-xs ${
                            isAdmin
                              ? "bg-purple-100 text-purple-700"
                              : "bg-gray-100 text-gray-700"
                          }`}
                        >
                          {roles && roles.length > 0 ? roles.join(", ") : userDetails.role ?? "user"}
                        </span>
                      );
                    })()}
                  </div>
                  <div>
                    <span className="text-gray-600" title="Override manuel — le statut réel est calculé depuis les dons Ko-fi">Supporter (override):</span>{" "}
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={userDetails.patreon || false}
                        onChange={(e) => handlePatreonChange(userDetails.id, e.target.checked)}
                        disabled={actionLoading === userDetails.id}
                        className="rounded"
                      />
                      <span className={`text-xs ${userDetails.patreon ? "text-green-700 font-semibold" : "text-gray-600"}`}>
                        {userDetails.patreon ? "Oui" : "Non"}
                      </span>
                    </label>
                  </div>
                  <div>
                    <span className="text-gray-600">Validé:</span>{" "}
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={userDetails.valid || false}
                        onChange={(e) => handleValidChange(userDetails.id, e.target.checked)}
                        disabled={actionLoading === userDetails.id}
                        className="rounded"
                      />
                      <span className={`text-xs ${userDetails.valid ? "text-green-700 font-semibold" : "text-red-700 font-semibold"}`}>
                        {userDetails.valid ? "Oui" : "Non"}
                      </span>
                    </label>
                  </div>
                  <div>
                    <span className="text-gray-600">Créé le:</span>{" "}
                    {new Date(userDetails.createdAt).toLocaleString("fr-FR")}
                  </div>
                  <div>
                    <span className="text-gray-600">Modifié le:</span>{" "}
                    {new Date(userDetails.updatedAt).toLocaleString("fr-FR")}
                  </div>
                  <div>
                    <span className="text-gray-600">Dernière connexion:</span>{" "}
                    {userDetails.lastLoginAt
                      ? new Date(userDetails.lastLoginAt).toLocaleString("fr-FR")
                      : <span className="text-gray-400 italic">Jamais</span>}
                  </div>
                </div>
              </div>

              {/* Lot P.A.2 — section soft-delete */}
              {userDetails.deletedAt && (
                <div
                  data-testid="user-deletion-section"
                  className="p-4 rounded-lg border bg-red-50 border-red-200"
                >
                  <h3 className="font-semibold mb-2 text-red-800">
                    ⚠ Compte supprime
                  </h3>
                  <div className="space-y-2 text-sm">
                    <div>
                      <span className="text-gray-600">Supprime le :</span>{" "}
                      {new Date(userDetails.deletedAt).toLocaleString("fr-FR")}
                    </div>
                    {userDetails.deletionReason && (
                      <div>
                        <span className="text-gray-600">Raison :</span>{" "}
                        <span data-testid="user-deletion-reason">
                          {userDetails.deletionReason}
                        </span>
                      </div>
                    )}
                    <button
                      onClick={() => handleRestore(userDetails.id)}
                      disabled={actionLoading === userDetails.id}
                      data-testid="btn-restore"
                      className="px-3 py-1.5 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg disabled:opacity-50"
                    >
                      Restaurer le compte
                    </button>
                  </div>
                </div>
              )}

              {/* Lot P.B.4 — section bannissement */}
              {(() => {
                const bannedUntil = userDetails.bannedUntil
                  ? new Date(userDetails.bannedUntil)
                  : null;
                const isCurrentlyBanned =
                  bannedUntil !== null && bannedUntil.getTime() > Date.now();
                const isPermanent =
                  bannedUntil !== null && bannedUntil.getFullYear() > 9000;
                return (
                  <div
                    data-testid="user-ban-section"
                    className={`p-4 rounded-lg border ${
                      isCurrentlyBanned
                        ? "bg-red-50 border-red-200"
                        : "bg-gray-50 border-gray-200"
                    }`}
                  >
                    <h3 className="font-semibold mb-2">Bannissement</h3>
                    {isCurrentlyBanned ? (
                      <div className="space-y-2 text-sm">
                        <div className="font-medium text-red-700">
                          {isPermanent
                            ? "Bannissement permanent"
                            : `Banni jusqu'au ${bannedUntil!.toLocaleString("fr-FR")}`}
                        </div>
                        {userDetails.banReason && (
                          <div>
                            <span className="text-gray-600">Raison :</span>{" "}
                            <span data-testid="user-ban-reason">
                              {userDetails.banReason}
                            </span>
                          </div>
                        )}
                        <button
                          onClick={() => handleUnban(userDetails.id)}
                          disabled={actionLoading === userDetails.id}
                          data-testid="btn-unban"
                          className="px-3 py-1.5 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg disabled:opacity-50"
                        >
                          Lever le bannissement
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2 text-sm">
                        <div className="text-gray-600">
                          Compte actif. Bannir empeche le login (message neutre).
                        </div>
                        <button
                          onClick={() => openBanModal(userDetails)}
                          disabled={actionLoading === userDetails.id}
                          data-testid="btn-ban"
                          className="px-3 py-1.5 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-50"
                        >
                          Bannir cet utilisateur
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Visibilite classement ELO — admin only. */}
              <div
                data-testid="user-leaderboard-section"
                className="p-4 rounded-lg border bg-blue-50 border-blue-200"
              >
                <h3 className="font-semibold mb-2">Classement ELO</h3>
                <div className="space-y-2 text-sm">
                  <div className="text-gray-700">
                    {userDetails.leaderboardStatus === "hidden_admin" ? (
                      <span
                        data-testid="user-leaderboard-status-hidden"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-gray-700 text-gray-100 text-xs font-bold uppercase"
                      >
                        Non classe
                      </span>
                    ) : (
                      <span
                        data-testid="user-leaderboard-status-visible"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-green-100 text-green-800 text-xs font-bold uppercase"
                      >
                        Visible
                      </span>
                    )}
                    <span className="ml-2 text-gray-600">
                      {userDetails.leaderboardStatus === "hidden_admin"
                        ? "Retire du leaderboard public. ELO et historique masques sur le profil coach."
                        : "Apparait dans le leaderboard public et sur son profil coach."}
                    </span>
                  </div>
                  {userDetails.leaderboardStatus === "hidden_admin" &&
                    userDetails.leaderboardStatusReason && (
                      <div>
                        <span className="text-gray-600">Raison :</span>{" "}
                        <span data-testid="user-leaderboard-status-reason">
                          {userDetails.leaderboardStatusReason}
                        </span>
                      </div>
                    )}
                  {userDetails.leaderboardStatusUpdatedAt && (
                    <div className="text-xs text-gray-500">
                      Modifie le{" "}
                      {new Date(
                        userDetails.leaderboardStatusUpdatedAt,
                      ).toLocaleString("fr-FR")}
                    </div>
                  )}
                  <div className="flex gap-2 pt-1">
                    {userDetails.leaderboardStatus === "hidden_admin" ? (
                      <button
                        onClick={() =>
                          handleLeaderboardStatusChange(
                            userDetails.id,
                            "visible",
                            null,
                          )
                        }
                        disabled={actionLoading === userDetails.id}
                        data-testid="btn-leaderboard-show"
                        className="px-3 py-1.5 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-lg disabled:opacity-50"
                      >
                        Reafficher dans le classement
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          const reason = prompt(
                            "Raison du masquage (optionnelle, audit interne) :",
                          );
                          if (reason === null) return;
                          handleLeaderboardStatusChange(
                            userDetails.id,
                            "hidden_admin",
                            reason || null,
                          );
                        }}
                        disabled={actionLoading === userDetails.id}
                        data-testid="btn-leaderboard-hide"
                        className="px-3 py-1.5 text-sm font-medium text-white bg-gray-700 hover:bg-gray-800 rounded-lg disabled:opacity-50"
                      >
                        Masquer du classement
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Lot P.C.2 — Section securite : reset password override admin. */}
              <div
                data-testid="user-security-section"
                className="p-4 rounded-lg border bg-orange-50 border-orange-200"
              >
                <h3 className="font-semibold mb-2">Securite</h3>
                <div className="space-y-2 text-sm">
                  <div className="text-gray-700">
                    Reset administratif : genere un mot de passe temporaire,
                    revoque toutes les sessions, force un changement a la
                    prochaine connexion.
                  </div>
                  <button
                    onClick={() =>
                      openPasswordReset({
                        id: userDetails.id,
                        email: userDetails.email,
                        name: userDetails.name,
                      })
                    }
                    disabled={actionLoading === userDetails.id}
                    data-testid="btn-password-reset"
                    className="px-3 py-1.5 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg disabled:opacity-50"
                  >
                    Reset du mot de passe
                  </button>
                </div>
              </div>

              {/* Lot P.B.1 — lien vers la page wallet admin */}
              <div className="p-4 rounded-lg border bg-pink-50 border-pink-200">
                <h3 className="font-semibold mb-2">Wallet (Crowns)</h3>
                <p className="text-sm text-gray-700 mb-2">
                  Ajustement de solde, refund de paris, historique des
                  transactions. Audit log financier strict.
                </p>
                <a
                  href={`/admin/wallets/${userDetails.id}`}
                  data-testid="link-admin-wallet"
                  className="inline-block px-3 py-1.5 text-sm font-medium text-white bg-pink-600 hover:bg-pink-700 rounded-lg"
                >
                  Ouvrir le wallet
                </a>
              </div>

              {/* Couronnes & thèmes de dés du coach */}
              <div className="p-4 rounded-lg border bg-amber-50 border-amber-200">
                <h3 className="font-semibold mb-2">Couronnes &amp; thèmes de dés</h3>
                <p className="text-sm text-gray-700 mb-2">
                  Solde de Crowns, thèmes de dés acquis (cadeau, retrait,
                  remboursement) et thème choisi par le coach.
                </p>
                <a
                  href={`/admin/coach-cosmetics/${userDetails.id}`}
                  data-testid="link-admin-coach-cosmetics"
                  className="inline-block px-3 py-1.5 text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg"
                >
                  Gérer les cosmétiques
                </a>
                <a href={`/admin/badges?userId=${encodeURIComponent(userDetails.id)}`} className="inline-block px-3 py-1.5 ml-2 text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg">
                  Gérer les badges
                </a>
              </div>

              <div>
                <h3 className="font-semibold mb-2">Statistiques</h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 sm:gap-4 text-sm">
                  <div className="bg-blue-50 p-3 rounded">
                    <div className="text-gray-600">Équipes</div>
                    <div className="text-2xl font-bold">{userDetails._count.teams}</div>
                  </div>
                  <div className="bg-green-50 p-3 rounded">
                    <div className="text-gray-600">Parties</div>
                    <div className="text-2xl font-bold">{userDetails._count.matches}</div>
                  </div>
                  <div className="bg-yellow-50 p-3 rounded">
                    <div className="text-gray-600">Parties créées</div>
                    <div className="text-2xl font-bold">{userDetails._count.createdMatches}</div>
                  </div>
                  <div className="bg-purple-50 p-3 rounded">
                    <div className="text-gray-600">Sélections</div>
                    <div className="text-2xl font-bold">{userDetails._count.teamSelections}</div>
                  </div>
                  {typeof userDetails._count.createdLocalMatches === "number" && (
                    <div className="bg-pink-50 p-3 rounded">
                      <div className="text-gray-600">Matchs locaux créés</div>
                      <div className="text-2xl font-bold">{userDetails._count.createdLocalMatches}</div>
                    </div>
                  )}
                </div>
              </div>

              {userDetails.teams.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2">Équipes ({userDetails.teams.length})</h3>
                  <div className="border rounded overflow-hidden">
                    <table className="min-w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="text-left p-2">Nom</th>
                          <th className="text-left p-2">Roster</th>
                          <th className="text-left p-2">Joueurs</th>
                          <th className="text-left p-2">Créée le</th>
                        </tr>
                      </thead>
                      <tbody>
                        {userDetails.teams.map((team) => (
                          <tr key={team.id} className="odd:bg-white even:bg-gray-50">
                            <td className="p-2">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  loadTeamDetails(team.id);
                                }}
                                className="text-blue-600 hover:text-blue-800 hover:underline font-medium"
                              >
                                {team.name}
                              </button>
                            </td>
                            <td className="p-2">{team.roster}</td>
                            <td className="p-2">{team._count.players}</td>
                            <td className="p-2 text-xs text-gray-600">
                              {new Date(team.createdAt).toLocaleDateString("fr-FR")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {userDetails.createdMatches.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2">
                    Dernières parties créées ({userDetails.createdMatches.length})
                  </h3>
                  <div className="border rounded overflow-hidden">
                    <table className="min-w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="text-left p-2">ID</th>
                          <th className="text-left p-2">Statut</th>
                          <th className="text-left p-2">Créée le</th>
                        </tr>
                      </thead>
                      <tbody>
                        {userDetails.createdMatches.map((match) => (
                          <tr key={match.id} className="odd:bg-white even:bg-gray-50">
                            <td className="p-2 font-mono text-xs">{match.id}</td>
                            <td className="p-2">
                              <span
                                className={`px-2 py-1 rounded text-xs ${
                                  match.status === "finished"
                                    ? "bg-green-100 text-green-700"
                                    : "bg-blue-100 text-blue-700"
                                }`}
                              >
                                {match.status}
                              </span>
                            </td>
                            <td className="p-2 text-xs text-gray-600">
                              {new Date(match.createdAt).toLocaleDateString("fr-FR")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de détails d'équipe */}
      {selectedTeam && teamDetails && (
        <div
          className="fixed inset-0 bg-black bg-opacity-50 flex items-end sm:items-center justify-center z-50"
          onClick={() => {
            setSelectedTeam(null);
            setTeamDetails(null);
          }}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-xl shadow-2xl p-4 sm:p-6 max-w-4xl max-h-[95vh] sm:max-h-[90vh] overflow-y-auto w-full sm:mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-2xl font-heading font-bold text-nuffle-anthracite">
                ⚽ Détails de l'équipe
              </h2>
              <button
                onClick={() => {
                  setSelectedTeam(null);
                  setTeamDetails(null);
                }}
                className="text-gray-500 hover:text-gray-700 text-2xl leading-none transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <h3 className="font-semibold mb-2">Informations générales</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 text-sm">
                  <div>
                    <span className="text-gray-600">Nom:</span>{" "}
                    <span className="font-medium">{teamDetails.name}</span>
                  </div>
                  <div>
                    <span className="text-gray-600">Roster:</span>{" "}
                    <span className="px-2 py-1 rounded text-xs bg-blue-100 text-blue-700">
                      {teamDetails.roster}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-600">Propriétaire:</span>{" "}
                    <span className="font-medium">
                      {teamDetails.owner?.coachName || teamDetails.owner?.name || teamDetails.owner?.email || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-600">Email:</span>{" "}
                    <span className="font-mono text-xs">{teamDetails.owner?.email || "—"}</span>
                  </div>
                  <div>
                    <span className="text-gray-600">Valeur d'équipe:</span>{" "}
                    <span className="font-medium">{formatCurrency(teamDetails.teamValue || teamDetails.currentValue || 0)}</span>
                  </div>
                  <div>
                    <span className="text-gray-600">Trésor:</span>{" "}
                    <span className="font-medium">{formatCurrency(teamDetails.treasury || 0)}</span>
                  </div>
                  <div>
                    <span className="text-gray-600">Budget initial:</span>{" "}
                    <span className="font-medium">{formatCurrency(teamDetails.initialBudget || 0)}</span>
                  </div>
                  <div>
                    <span className="text-gray-600">Créée le:</span>{" "}
                    {new Date(teamDetails.createdAt).toLocaleString("fr-FR")}
                  </div>
                </div>
              </div>

              <div>
                <h3 className="font-semibold mb-2">Équipement</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 text-sm">
                  <div className="bg-blue-50 p-3 rounded">
                    <div className="text-gray-600">Relances</div>
                    <div className="text-2xl font-bold">{teamDetails.rerolls || 0}</div>
                  </div>
                  <div className="bg-green-50 p-3 rounded">
                    <div className="text-gray-600">Pom-pom girls</div>
                    <div className="text-2xl font-bold">{teamDetails.cheerleaders || 0}</div>
                  </div>
                  <div className="bg-yellow-50 p-3 rounded">
                    <div className="text-gray-600">Assistants</div>
                    <div className="text-2xl font-bold">{teamDetails.assistants || 0}</div>
                  </div>
                  <div className="bg-purple-50 p-3 rounded">
                    <div className="text-gray-600">Fans dévoués</div>
                    <div className="text-2xl font-bold">{teamDetails.dedicatedFans ?? 0}</div>
                  </div>
                </div>
                {teamDetails.apothecary && (
                  <div className="mt-2 text-sm text-green-700 font-medium">
                    ✓ Apothicaire disponible
                  </div>
                )}
              </div>

              {teamDetails.players && teamDetails.players.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2">Joueurs ({teamDetails.players.length})</h3>
                  <div className="border rounded overflow-hidden max-h-96 overflow-y-auto">
                    <table className="min-w-full text-sm">
                      <thead className="bg-gray-50 sticky top-0">
                        <tr>
                          <th className="text-left p-2">#</th>
                          <th className="text-left p-2">Nom</th>
                          <th className="text-left p-2">Position</th>
                          <th className="text-left p-2">MA</th>
                          <th className="text-left p-2">ST</th>
                          <th className="text-left p-2">AG</th>
                          <th className="text-left p-2">PA</th>
                          <th className="text-left p-2">AV</th>
                          <th className="text-left p-2">Compétences</th>
                        </tr>
                      </thead>
                      <tbody>
                        {teamDetails.players.map((player: any) => (
                          <tr key={player.id} className="odd:bg-white even:bg-gray-50">
                            <td className="p-2 font-medium">{player.number}</td>
                            <td className="p-2">{player.name}</td>
                            <td className="p-2 text-xs text-gray-600">{player.position}</td>
                            <td className="p-2">{player.ma}</td>
                            <td className="p-2">{player.st}</td>
                            <td className="p-2">{player.ag}</td>
                            <td className="p-2">{player.pa ?? "-"}</td>
                            <td className="p-2">{player.av}</td>
                            <td className="p-2 text-xs text-gray-600">
                              {player.skills || "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {teamDetails.starPlayers && teamDetails.starPlayers.length > 0 && (
                <div>
                  <h3 className="font-semibold mb-2">Star Players ({teamDetails.starPlayers.length})</h3>
                  <div className="border rounded overflow-hidden">
                    <table className="min-w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className="text-left p-2">Slug</th>
                          <th className="text-left p-2">Coût</th>
                          <th className="text-left p-2">Recruté le</th>
                        </tr>
                      </thead>
                      <tbody>
                        {teamDetails.starPlayers.map((sp: any) => (
                          <tr key={sp.id} className="odd:bg-white even:bg-gray-50">
                            <td className="p-2 font-mono text-xs">{sp.starPlayerSlug}</td>
                            <td className="p-2">{formatCurrency(sp.cost)}</td>
                            <td className="p-2 text-xs text-gray-600">
                              {new Date(sp.hiredAt).toLocaleDateString("fr-FR")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Lot P.B.4 — modal de bannissement */}
      <BanUserModal
        open={banModalUser !== null}
        userId={banModalUser?.id ?? null}
        userLabel={
          banModalUser
            ? banModalUser.coachName || banModalUser.email
            : ""
        }
        loading={banLoading}
        onClose={closeBanModal}
        onConfirm={handleBanConfirm}
      />

      {/* Lot P.C.2 — modal admin password reset */}
      <PasswordResetModal
        open={passwordResetUser !== null}
        userId={passwordResetUser?.id ?? null}
        userLabel={passwordResetUser?.label ?? ""}
        tempPassword={passwordResetTempPwd}
        loading={passwordResetLoading}
        onClose={closePasswordReset}
        onConfirm={handlePasswordResetConfirm}
      />
    </div>
  );
}
