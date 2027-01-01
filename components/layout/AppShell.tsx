"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  TrendingUp,
  FileSpreadsheet,
  SlidersHorizontal,
  BookOpen,
  BarChart3,
  Download,
  History,
  ShieldCheck,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Database,
  LogOut,
} from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import { MONTH_FULL_NAMES, type UserRole } from "@/lib/types/finance";
import { formatMillions } from "@/lib/utils/format";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard, adminOnly: false },
  { href: "/prognosa", label: "Prognosa", icon: TrendingUp, adminOnly: false },
  { href: "/rkap", label: "RKAP", icon: FileSpreadsheet, adminOnly: false },
  { href: "/assumptions", label: "Asumsi", icon: SlidersHorizontal, adminOnly: false },
  { href: "/ledger", label: "TB & Detil LR", icon: BookOpen, adminOnly: false },
  { href: "/reports", label: "Laporan", icon: BarChart3, adminOnly: false },
  { href: "/versions", label: "Versi & Arsip", icon: History, adminOnly: false },
  { href: "/export", label: "Export", icon: Download, adminOnly: false },
  { href: "/admin", label: "Administrasi", icon: ShieldCheck, adminOnly: true },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    supabaseConnected,
    profileMissing,
    profileErrorDetail,
    currentUser,
    setCurrentUserRole,
    signOut,
    scenarios,
    activeScenario,
    setActiveScenarioId,
    activeResult,
    displayUnit,
    setDisplayUnit,
    toggleWithShl,
    canEditActiveScenario,
    isAdmin,
  } = useFinance();

  // Standalone auth pages without sidebar shell
  const isStandaloneAuth =
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/pending-approval" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname.startsWith("/auth");
  if (isStandaloneAuth) {
    return <>{children}</>;
  }

  const cutoffLabel =
    activeScenario.type === "PROGNOSA"
      ? activeScenario.cutoff_month <= 0
        ? "Belum Ada Realisasi (Cut-off 0)"
        : `Realisasi s.d. ${MONTH_FULL_NAMES[activeScenario.cutoff_month - 1]}`
      : "Proyeksi 12 Bulan";

  return (
    <div className="min-h-screen flex bg-[#F5F7F6] text-[#0F241D]">
      {/* Sidebar — Deep Credible Finance Green / Clean Ivory Contrast */}
      <aside className="w-64 shrink-0 bg-white border-r border-[#DDE5E1] flex flex-col justify-between sticky top-0 h-screen">
        <div>
          {/* Brand Lockup */}
          <div className="px-5 h-16 flex items-center border-b border-[#E8EFEA]">
            <Link href="/" className="flex items-center">
              <img
                src="/logo-financepr-full.png"
                alt="FinancePR - Sistem Prognosa & RKAP"
                className="h-11 w-auto object-contain select-none"
              />
            </Link>
          </div>

          {/* Primary Navigation */}
          <nav className="p-3 space-y-1">
            <div className="px-3 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-[#6D8579]">
              Menu Utama
            </div>
            {NAV_ITEMS.map((item) => {
              if (item.adminOnly && !isAdmin) return null;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13.5px] font-medium transition-all ${
                    active
                      ? "bg-[#EAF3F0] text-[#0F4C3A] font-semibold shadow-[inset_3px_0_0_#0F4C3A]"
                      : "text-[#3D564C] hover:bg-[#F3F7F5] hover:text-[#0F4C3A]"
                  }`}
                >
                  <Icon
                    className={`w-[18px] h-[18px] ${
                      active ? "text-[#0F4C3A]" : "text-[#6D8579]"
                    }`}
                  />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {/* Skenario SHL Switcher */}
          <div className="px-3 mt-4">
            <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#6D8579]">
              Skenario Pendanaan
            </div>
            <div className="bg-[#F5F8F6] border border-[#E2EAE5] rounded-xl p-1.5 space-y-1">
              <button
                type="button"
                disabled={!canEditActiveScenario}
                onClick={() => toggleWithShl(true)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-all flex items-center justify-between ${
                  activeScenario.with_shl
                    ? "bg-[#0F4C3A] text-white shadow-sm"
                    : "text-[#476056] hover:bg-white"
                } ${!canEditActiveScenario ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                <span>Dengan SHL</span>
                {activeScenario.with_shl && (
                  <span className="w-2 h-2 rounded-full bg-emerald-300" />
                )}
              </button>
              <button
                type="button"
                disabled={!canEditActiveScenario}
                onClick={() => toggleWithShl(false)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-all flex items-center justify-between ${
                  !activeScenario.with_shl
                    ? "bg-[#0F4C3A] text-white shadow-sm"
                    : "text-[#476056] hover:bg-white"
                } ${!canEditActiveScenario ? "opacity-60 cursor-not-allowed" : ""}`}
              >
                <span>Tanpa SHL</span>
                {!activeScenario.with_shl && (
                  <span className="w-2 h-2 rounded-full bg-amber-300" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Footer DB & Role Switcher (Preview) */}
        <div className="p-3 border-t border-[#E8EFEA] space-y-2.5 bg-[#FAFCFB]">
          <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-white border border-[#DDE5E1] text-[11.5px]">
            <Database
              className={`w-3.5 h-3.5 shrink-0 ${
                supabaseConnected ? "text-emerald-600" : "text-amber-600"
              }`}
            />
            <div className="truncate">
              <div className="font-semibold text-[#153B2F] leading-tight">
                {supabaseConnected ? "Supabase financepr-sig" : "Target: financepr-sig"}
              </div>
              <div className="text-[10.5px] text-[#5E826E]">
                {supabaseConnected ? "RLS & Storage Aktif" : "Mode Pratinjau Lokal"}
              </div>
            </div>
          </div>

          {!supabaseConnected && (
            <div className="px-1">
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#6D8579] mb-1">
                Simulasi Role (R.02)
              </label>
              <select
                value={currentUser.role ?? "SPECTATOR"}
                onChange={(e) => setCurrentUserRole(e.target.value as UserRole)}
                className="w-full text-xs rounded-lg border border-[#CFDAD4] bg-white px-2.5 py-1.5 text-[#0F241D] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
              >
                <option value="ADMIN">Admin (Akses Penuh)</option>
                <option value="ACCOUNTING">Accounting (Susun & Final)</option>
                <option value="SPECTATOR">Spectator (Lihat Saja)</option>
              </select>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Executive Header */}
        <header className="h-16 bg-white/95 backdrop-blur border-b border-[#DDE5E1] px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#5E826E]">
                Skenario
              </span>
              <select
                value={activeScenario.id}
                onChange={(e) => setActiveScenarioId(e.target.value)}
                className="text-sm font-semibold text-[#0F4C3A] bg-[#EEF6F3] border border-[#C6DED4] rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
              >
                {scenarios.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name} ({sc.year})
                  </option>
                ))}
              </select>
            </div>

            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-[#F0F4F2] text-[#375143] border border-[#DDE5E1]">
              {cutoffLabel}
            </span>

            {activeScenario.status === "FINAL" ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#E6F2EE] text-[#0F4C3A] border border-[#B0D5C8]">
                <Lock className="w-3.5 h-3.5" />
                Final (Terkunci)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-[#FEF7E6] text-[#9A6700] border border-[#F3D99B]">
                Draft
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {/* Global Display Unit Switcher (Rp / Ribu / Juta — Blueprint §8) */}
            <div className="hidden md:inline-flex items-center rounded-lg bg-[#F5F8F6] border border-[#DDE5E1] p-0.5 text-[11px]">
              {(
                [
                  { id: "IDR", label: "Rp" },
                  { id: "THOUSAND", label: "Ribu" },
                  { id: "MILLION", label: "Juta" },
                ] as const
              ).map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setDisplayUnit(u.id)}
                  className={`px-2 py-1 rounded-md font-semibold transition-colors ${
                    displayUnit === u.id
                      ? "bg-[#0F4C3A] text-white"
                      : "text-[#476056] hover:text-[#0F4C3A]"
                  }`}
                >
                  {u.label}
                </button>
              ))}
            </div>

            {/* Balance Sheet Validation Pill */}
            <Link
              href="/reports"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                activeResult.isBalanced
                  ? "bg-[#E6F5EF] text-[#0F6B4D] border-[#B2DEC9] hover:bg-[#D7EFE5]"
                  : "bg-[#FEF3F2] text-[#B42318] border-[#FECDCA] hover:bg-[#FEE4E2]"
              }`}
            >
              {activeResult.isBalanced ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Balance: Selisih 0</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span className="font-mono-num">
                    Selisih: {formatMillions(activeResult.balanceDiffMillions)} jt
                  </span>
                </>
              )}
            </Link>

            {/* User Profile Pill */}
            <div className="flex items-center gap-2.5 pl-3 border-l border-[#E2EAE5]">
              <div className="w-8 h-8 rounded-full bg-[#0F4C3A] text-white text-xs font-bold flex items-center justify-center uppercase">
                {(currentUser.name || "U")
                  .split(" ")
                  .filter(Boolean)
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join("")}
              </div>
              <div className="hidden sm:block leading-tight">
                <div className="text-xs font-semibold text-[#0F241D]">
                  {currentUser.name}
                </div>
                <div className="text-[11px] font-medium text-[#5E826E]">
                  {currentUser.role === "ADMIN"
                    ? "Admin"
                    : currentUser.role === "ACCOUNTING"
                      ? "Accounting"
                      : "Spectator"}
                </div>
              </div>
              {supabaseConnected && (
                <button
                  type="button"
                  onClick={() => signOut()}
                  title="Keluar"
                  className="ml-1 p-1.5 rounded-lg text-[#5E826E] hover:text-[#B42318] hover:bg-[#FEF3F2] transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Page Container */}
        <main className="flex-1 p-6 max-w-[1600px] w-full mx-auto">
          {supabaseConnected && profileMissing && (
            <div className="mb-5 rounded-xl bg-[#FEF7E6] border border-[#F3D99B] px-4 py-3 text-xs text-[#9A6700] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <strong>Profil belum ditemukan di tabel <code>public.profiles</code></strong> untuk akun{" "}
                <span className="font-mono">{currentUser.email}</span>.{" "}
                {profileErrorDetail ? (
                  <span className="font-mono text-[#B42318]">({profileErrorDetail})</span>
                ) : (
                  "Jalankan query sync profil di SQL Editor Supabase agar hak akses Admin/Accounting dan Export Excel aktif."
                )}
              </div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
