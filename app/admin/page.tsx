"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ShieldAlert,
  Users,
  BookMarked,
  FileClock,
  Unlock,
  Plus,
  CheckCircle2,
  AlertTriangle,
  Mail,
  Clock,
  RefreshCw,
  Send,
} from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import type { CoaAccount, UserProfile, UserRole } from "@/lib/types/finance";

interface NotificationMeta {
  status: "PENDING" | "SENDING" | "SENT" | "FAILED" | "CANCELLED";
  assigned_role?: string;
  error_message?: string | null;
  sent_at?: string | null;
  created_at?: string;
}

const ROLE_LABELS: Record<UserRole, string> = {
  SPECTATOR: "Spectator (Lihat Saja)",
  ACCOUNTING: "Accounting (Susun & Final)",
  ADMIN: "Admin (Akses Penuh)",
};

export default function AdminPage() {
  const {
    supabaseConnected,
    isAdmin,
    profiles,
    updateUserRole,
    toggleUserActive,
    refreshSupabaseData,
    coaAccounts,
    addOrUpdateCoa,
    scenarios,
    unlockScenario,
    auditLogs,
  } = useFinance();

  const [tab, setTab] = useState<"users" | "coa" | "audit">("users");
  const [userFilter, setUserFilter] = useState<"all" | "pending">("all");
  const [managedUsers, setManagedUsers] = useState<UserProfile[]>(profiles);
  const [notificationsByUser, setNotificationsByUser] = useState<Record<string, NotificationMeta>>({});
  const [emailConfigured, setEmailConfigured] = useState<boolean | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Pending inline role confirmation (AEMS pattern: select role -> click "Simpan & Kirim Email")
  const [pendingRoleDraft, setPendingRoleDraft] = useState<Record<string, UserRole | "">>({});
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [resendingUserId, setResendingUserId] = useState<string | null>(null);

  const [unlockTargetId, setUnlockTargetId] = useState<string | null>(null);
  const [unlockReason, setUnlockReason] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [newCoa, setNewCoa] = useState<CoaAccount>({
    account_code: "",
    account_name: "",
    statement_type: "PL",
    report_line: "Administrasi & Umum",
    normal_balance: "DEBIT",
  });

  const fetchAdminUsers = useCallback(async () => {
    if (!supabaseConnected || !isAdmin) {
      setManagedUsers(profiles);
      return;
    }
    setLoadingUsers(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (json.ok && Array.isArray(json.users)) {
        setManagedUsers(json.users as UserProfile[]);
        setNotificationsByUser(json.notificationsByUser ?? {});
        setEmailConfigured(Boolean(json.emailConfigured));
      }
    } finally {
      setLoadingUsers(false);
    }
  }, [supabaseConnected, isAdmin, profiles]);

  useEffect(() => {
    if (!supabaseConnected) {
      setManagedUsers(profiles);
    } else if (isAdmin) {
      fetchAdminUsers();
    }
  }, [supabaseConnected, isAdmin, profiles, fetchAdminUsers]);

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-xl border border-[#FECDCA] p-8 text-center max-w-lg mx-auto mt-10 space-y-3">
        <ShieldAlert className="w-10 h-10 text-[#B42318] mx-auto" />
        <h1 className="text-lg font-bold text-[#0B2E24]">Akses Administrasi Ditolak</h1>
        <p className="text-sm text-[#476056]">
          Menu Administrasi (penetapan role pengguna, notifikasi email, master COA, buka kunci Final, dan Audit Log) hanya dapat diakses oleh role <strong>Admin</strong>.
        </p>
      </div>
    );
  }

  const isUserPending = (u: UserProfile) => !u.role || !u.is_active;
  const pendingUsersCount = managedUsers.filter(isUserPending).length;
  const displayedUsers =
    userFilter === "pending"
      ? managedUsers.filter(isUserPending)
      : managedUsers;

  const handleSaveRole = async (user: UserProfile) => {
    const selectedRole = pendingRoleDraft[user.id];
    if (!selectedRole) return;

    if (!supabaseConnected) {
      updateUserRole(user.id, selectedRole);
      setPendingRoleDraft((prev) => {
        const next = { ...prev };
        delete next[user.id];
        return next;
      });
      setFeedback({
        ok: true,
        text: `Role ${ROLE_LABELS[selectedRole]} ditetapkan untuk ${user.name} (Mode Pratinjau Lokal).`,
      });
      return;
    }

    setSavingUserId(user.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.id,
          role: selectedRole,
          is_active: true,
          sendNotification: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error ?? "Gagal menetapkan role pengguna." });
        return;
      }
      setFeedback({
        ok: Boolean(json.notification?.sent || !json.notification?.attempted),
        text: json.message,
      });
      setPendingRoleDraft((prev) => {
        const next = { ...prev };
        delete next[user.id];
        return next;
      });
      await fetchAdminUsers();
      await refreshSupabaseData();
    } finally {
      setSavingUserId(null);
    }
  };

  const handleToggleActive = async (user: UserProfile) => {
    if (!supabaseConnected) {
      toggleUserActive(user.id);
      return;
    }
    setSavingUserId(user.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: user.id,
          is_active: !user.is_active,
          sendNotification: false,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error ?? "Gagal mengubah status pengguna." });
        return;
      }
      setFeedback({ ok: true, text: json.message });
      await fetchAdminUsers();
      await refreshSupabaseData();
    } finally {
      setSavingUserId(null);
    }
  };

  const handleResendEmail = async (user: UserProfile) => {
    setResendingUserId(user.id);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/users/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ ok: false, text: json.error ?? "Gagal mengirim ulang notifikasi email." });
      } else {
        setFeedback({ ok: true, text: json.message });
      }
      await fetchAdminUsers();
    } finally {
      setResendingUserId(null);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockTargetId) return;
    const res = await unlockScenario(unlockTargetId, unlockReason);
    setFeedback({ ok: res.ok, text: res.message });
    if (res.ok) {
      setUnlockTargetId(null);
      setUnlockReason("");
    }
  };

  const handleAddCoa = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[0-9]{8}$/.test(newCoa.account_code)) {
      setFeedback({ ok: false, text: "Kode akun GL wajib tepat 8 digit angka." });
      return;
    }
    if (!newCoa.account_name.trim()) {
      setFeedback({ ok: false, text: "Nama akun wajib diisi." });
      return;
    }
    addOrUpdateCoa(newCoa);
    setFeedback({ ok: true, text: `Akun GL ${newCoa.account_code} berhasil disimpan.` });
    setNewCoa({
      account_code: "",
      account_name: "",
      statement_type: "PL",
      report_line: "Administrasi & Umum",
      normal_balance: "DEBIT",
    });
  };

  const finalScenarios = scenarios.filter((s) => s.status === "FINAL");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-[#0B2E24]">Administrasi Sistem</h1>
        <p className="text-sm text-[#476056] mt-0.5">
          Penetapan role pengguna (khusus Admin) beserta notifikasi email otomatis, pembukaan kunci skenario Final, Master COA 8-digit, dan Audit Log.
        </p>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs flex items-center gap-2 ${
            feedback.ok
              ? "bg-[#E6F5EF] border-[#B2DEC9] text-[#0F6B4D]"
              : "bg-[#FEF7E6] border-[#F3D99B] text-[#7A5200]"
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1.5 border-b border-[#DDE5E1]">
        {[
          {
            id: "users" as const,
            label:
              pendingUsersCount > 0
                ? `Pengguna & Role (${pendingUsersCount} Menunggu)`
                : "Pengguna & Kunci Skenario",
            icon: Users,
          },
          { id: "coa" as const, label: `Master COA (${coaAccounts.length})`, icon: BookMarked },
          { id: "audit" as const, label: `Audit Log (${auditLogs.length})`, icon: FileClock },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                tab === t.id
                  ? "border-[#0F4C3A] text-[#0F4C3A] bg-[#EEF6F3]/60 rounded-t-lg"
                  : "border-transparent text-[#5E826E] hover:text-[#0F4C3A]"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: USERS & UNLOCK FINAL */}
      {tab === "users" && (
        <div className="space-y-5">
          {supabaseConnected && emailConfigured === false && (
            <div className="rounded-xl bg-[#FEF7E6] border border-[#F3D99B] px-4 py-3 text-xs text-[#7A5200] flex items-start gap-2.5">
              <Mail className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Konfigurasi Email Notifikasi Belum Diisi (SMTP Gmail):</strong> Penetapan role tetap tersimpan ke database, namun agar email pemberitahuan otomatis terkirim ke pengguna (seperti AEMS), tambahkan{" "}
                <code className="font-mono bg-white/70 px-1 rounded">GMAIL_USER</code> dan{" "}
                <code className="font-mono bg-white/70 px-1 rounded">GMAIL_APP_PASSWORD</code> (16 digit App Password Gmail) di file{" "}
                <code className="font-mono bg-white/70 px-1 rounded">.env.local</code> lalu restart server.
              </div>
            </div>
          )}

          <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#EDF2EF] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setUserFilter("all")}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    userFilter === "all"
                      ? "bg-[#0F4C3A] text-white"
                      : "bg-[#F0F4F2] text-[#375143] hover:bg-[#E2EAE5]"
                  }`}
                >
                  Semua Pengguna ({managedUsers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setUserFilter("pending")}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    userFilter === "pending"
                      ? "bg-[#9A6700] text-white"
                      : "bg-[#FEF7E6] text-[#9A6700] border border-[#F3D99B] hover:bg-[#FDECC4]"
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  Menunggu Penetapan ({pendingUsersCount})
                </button>
              </div>
              {supabaseConnected && (
                <button
                  type="button"
                  disabled={loadingUsers}
                  onClick={fetchAdminUsers}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5F8F6] border border-[#DDE5E1] text-xs font-semibold text-[#375143] hover:bg-[#EEF6F3]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingUsers ? "animate-spin" : ""}`} />
                  Muat Ulang
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                  <tr>
                    <th className="py-2.5 px-4 text-left">Nama &amp; Email</th>
                    <th className="py-2.5 px-4 text-left">Role Akses (Hanya Admin)</th>
                    <th className="py-2.5 px-4 text-left">Status Akun</th>
                    <th className="py-2.5 px-4 text-left">Notifikasi Email</th>
                    <th className="py-2.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2EF]">
                  {displayedUsers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[#5E826E]">
                        {userFilter === "pending"
                          ? "Tidak ada akun baru yang menunggu penetapan role."
                          : "Belum ada pengguna terdaftar."}
                      </td>
                    </tr>
                  ) : (
                    displayedUsers.map((u) => {
                      const pending = isUserPending(u);
                      const draftRole = pendingRoleDraft[u.id];
                      const currentRoleValue = draftRole ?? (u.role ?? "");
                      const hasUnsavedChange =
                        Boolean(draftRole) && (draftRole !== u.role || !u.is_active);
                      const notif = notificationsByUser[u.id];

                      return (
                        <React.Fragment key={u.id}>
                          <tr className="hover:bg-[#FAFDFB]">
                            <td className="py-2.5 px-4">
                              <div className="font-semibold text-[#0F241D]">{u.name}</div>
                              <div className="text-[11px] text-[#5E826E] font-mono">{u.email}</div>
                            </td>
                            <td className="py-2.5 px-4">
                              <select
                                value={currentRoleValue}
                                disabled={savingUserId === u.id}
                                onChange={(e) => {
                                  const next = e.target.value as UserRole | "";
                                  setPendingRoleDraft((prev) => ({ ...prev, [u.id]: next }));
                                }}
                                className="rounded-md border border-[#CFDAD4] px-2.5 py-1.5 text-xs font-semibold text-[#0F4C3A] bg-white"
                              >
                                <option value="">— Pilih Role —</option>
                                <option value="SPECTATOR">Spectator (Lihat Saja)</option>
                                <option value="ACCOUNTING">Accounting (Susun &amp; Final)</option>
                                <option value="ADMIN">Admin (Akses Penuh)</option>
                              </select>
                            </td>
                            <td className="py-2.5 px-4">
                              {pending ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#FEF7E6] text-[#9A6700] border border-[#F3D99B]">
                                  <Clock className="w-3 h-3" />
                                  Menunggu Role
                                </span>
                              ) : u.is_active ? (
                                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#E6F5EF] text-[#0F6B4D]">
                                  Aktif
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#FEF3F2] text-[#B42318]">
                                  Nonaktif
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-4">
                              {notif ? (
                                <div className="space-y-0.5">
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                                      notif.status === "SENT"
                                        ? "bg-[#E6F5EF] text-[#0F6B4D]"
                                        : notif.status === "FAILED"
                                          ? "bg-[#FEF3F2] text-[#B42318]"
                                          : "bg-[#FEF7E6] text-[#9A6700]"
                                    }`}
                                  >
                                    <Mail className="w-3 h-3" />
                                    {notif.status === "SENT"
                                      ? "Terkirim"
                                      : notif.status === "FAILED"
                                        ? "Gagal Kirim"
                                        : notif.status}
                                  </span>
                                  {notif.error_message && (
                                    <div className="text-[10px] text-[#B42318] max-w-[200px] truncate" title={notif.error_message}>
                                      {notif.error_message}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[#8DA397]">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-3">
                              {supabaseConnected && u.role && u.is_active && (
                                <button
                                  type="button"
                                  disabled={resendingUserId === u.id}
                                  onClick={() => handleResendEmail(u)}
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F4C3A] hover:underline disabled:opacity-50"
                                >
                                  <Send className="w-3 h-3" />
                                  {resendingUserId === u.id ? "Mengirim..." : "Kirim Ulang Email"}
                                </button>
                              )}
                              {u.role && (
                                <button
                                  type="button"
                                  disabled={savingUserId === u.id}
                                  onClick={() => handleToggleActive(u)}
                                  className="text-xs font-semibold text-[#476056] hover:underline disabled:opacity-50"
                                >
                                  {u.is_active ? "Nonaktifkan" : "Aktifkan"}
                                </button>
                              )}
                            </td>
                          </tr>

                          {/* Inline Confirmation Bar (AEMS pattern) */}
                          {hasUnsavedChange && draftRole && (
                            <tr className="bg-[#EEF6F3]/80">
                              <td colSpan={5} className="py-2.5 px-4">
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="text-xs text-[#0F4C3A]">
                                    Tetapkan <strong>{ROLE_LABELS[draftRole]}</strong> untuk{" "}
                                    <strong>{u.name}</strong> ({u.email}) dan kirim notifikasi email otomatis?
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={savingUserId === u.id}
                                      onClick={() => handleSaveRole(u)}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629] disabled:opacity-50"
                                    >
                                      <Send className="w-3.5 h-3.5" />
                                      {savingUserId === u.id
                                        ? "Menyimpan & Mengirim..."
                                        : "Simpan & Beri Tahu Pengguna"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPendingRoleDraft((prev) => {
                                          const next = { ...prev };
                                          delete next[u.id];
                                          return next;
                                        })
                                      }
                                      className="px-3 py-1.5 rounded-lg bg-white border border-[#CFDAD4] text-xs font-semibold text-[#375143] hover:bg-[#F5F8F6]"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Unlock Final Scenarios */}
          <div className="bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-3">
            <h2 className="text-sm font-bold text-[#0B2E24]">Buka Kunci Skenario Final (Admin Only)</h2>
            {finalScenarios.length === 0 ? (
              <p className="text-xs text-[#5E826E]">
                Saat ini belum ada skenario berstatus Final yang terkunci.
              </p>
            ) : (
              <div className="space-y-2">
                {finalScenarios.map((sc) => (
                  <div
                    key={sc.id}
                    className="flex items-center justify-between p-3 rounded-lg bg-[#F5F8F6] border border-[#DDE5E1]"
                  >
                    <div>
                      <div className="text-sm font-semibold text-[#0F241D]">{sc.name}</div>
                      <div className="text-xs text-[#5E826E]">Status: FINAL (Terkunci)</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setUnlockTargetId(sc.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FEF7E6] border border-[#F3D99B] text-xs font-semibold text-[#9A6700] hover:bg-[#FDECC4]"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      Buka Kunci ke Draft
                    </button>
                  </div>
                ))}
              </div>
            )}

            {unlockTargetId && (
              <form onSubmit={handleUnlockSubmit} className="pt-3 border-t border-[#EDF2EF] space-y-2.5">
                <label className="block text-xs font-semibold text-[#0F241D]">
                  Alasan Pembukaan Kunci (Wajib dicatat pada Audit Log):
                </label>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={unlockReason}
                  onChange={(e) => setUnlockReason(e.target.value)}
                  placeholder="Contoh: Revisi realisasi bulan Agustus sesuai koreksi audit..."
                  className="w-full text-xs rounded-lg border border-[#CFDAD4] px-3 py-2"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="px-4 py-1.5 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold"
                  >
                    Konfirmasi Buka Kunci
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnlockTargetId(null)}
                    className="px-3 py-1.5 rounded-lg bg-[#F0F4F2] text-xs font-semibold text-[#375143]"
                  >
                    Batal
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MASTER COA */}
      {tab === "coa" && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddCoa}
            className="bg-white rounded-xl border border-[#DDE5E1] p-4 shadow-card grid grid-cols-1 md:grid-cols-6 gap-3 items-end"
          >
            <div>
              <label className="block text-[11px] font-semibold text-[#476056] mb-1">
                Kode GL (8 Digit)
              </label>
              <input
                type="text"
                maxLength={8}
                value={newCoa.account_code}
                onChange={(e) => setNewCoa({ ...newCoa, account_code: e.target.value })}
                placeholder="63110001"
                className="w-full font-mono text-xs rounded-lg border border-[#CFDAD4] px-2.5 py-2"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-semibold text-[#476056] mb-1">Nama Akun</label>
              <input
                type="text"
                value={newCoa.account_name}
                onChange={(e) => setNewCoa({ ...newCoa, account_name: e.target.value })}
                placeholder="SALARY SGG"
                className="w-full text-xs rounded-lg border border-[#CFDAD4] px-2.5 py-2"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#476056] mb-1">Laporan</label>
              <select
                value={newCoa.statement_type}
                onChange={(e) =>
                  setNewCoa({ ...newCoa, statement_type: e.target.value as "PL" | "NERACA" })
                }
                className="w-full text-xs rounded-lg border border-[#CFDAD4] px-2.5 py-2"
              >
                <option value="PL">PL</option>
                <option value="NERACA">NERACA</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#476056] mb-1">Pos Mapping</label>
              <input
                type="text"
                value={newCoa.report_line ?? ""}
                onChange={(e) => setNewCoa({ ...newCoa, report_line: e.target.value })}
                className="w-full text-xs rounded-lg border border-[#CFDAD4] px-2.5 py-2"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629]"
            >
              <Plus className="w-3.5 h-3.5" />
              Simpan COA
            </button>
          </form>

          <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
            <div className="max-h-[480px] overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase sticky top-0">
                  <tr>
                    <th className="py-2.5 px-4 text-left">Kode GL</th>
                    <th className="py-2.5 px-4 text-left">Nama Akun</th>
                    <th className="py-2.5 px-4 text-left">Tipe</th>
                    <th className="py-2.5 px-4 text-left">Pos Laporan</th>
                    <th className="py-2.5 px-4 text-left">Saldo Normal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2EF]">
                  {coaAccounts.map((acc) => (
                    <tr key={acc.account_code} className="hover:bg-[#FAFDFB]">
                      <td className="py-2 px-4 font-mono font-bold text-[#0F4C3A]">{acc.account_code}</td>
                      <td className="py-2 px-4 text-[#0F241D]">{acc.account_name}</td>
                      <td className="py-2 px-4">{acc.statement_type}</td>
                      <td className="py-2 px-4 text-[#476056]">{acc.report_line ?? "-"}</td>
                      <td className="py-2 px-4 font-mono text-[11px]">{acc.normal_balance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: AUDIT LOG */}
      {tab === "audit" && (
        <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                <tr>
                  <th className="py-2.5 px-4 text-left">Waktu</th>
                  <th className="py-2.5 px-4 text-left">Aktor</th>
                  <th className="py-2.5 px-4 text-left">Aksi</th>
                  <th className="py-2.5 px-4 text-left">Objek</th>
                  <th className="py-2.5 px-4 text-left">Catatan / Alasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2EF]">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#FAFDFB]">
                    <td className="py-2.5 px-4 font-mono text-[11px] text-[#5E826E] whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString("id-ID")}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-[#0F241D]">{log.actor_name}</td>
                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 rounded bg-[#EEF6F3] text-[#0F4C3A] font-semibold">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-[#375143]">{log.object}</td>
                    <td className="py-2.5 px-4 text-[#5E826E]">{log.reason ?? "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
