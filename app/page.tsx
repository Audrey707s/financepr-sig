"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Wallet,
  Building2,
  Activity,
  FileSpreadsheet,
} from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import { MONTH_FULL_NAMES, MONTH_NAMES } from "@/lib/types/finance";
import {
  formatDisplayFromMillions,
  formatMillions,
  formatPercent,
  formatRupiah,
  getDisplayUnitLabel,
} from "@/lib/utils/format";

export default function DashboardPage() {
  const { activeScenario, activeResult, prog2026Result, rkap2027Result, displayUnit } = useFinance();

  const kpis = [
    {
      label: "Pendapatan Netto",
      value: activeResult.pl.penjualanNetto,
      icon: TrendingUp,
      accent: "text-[#0F4C3A]",
      bg: "bg-[#EEF6F3]",
    },
    {
      label: "Laba Kotor",
      value: activeResult.pl.labaKotor,
      icon: Activity,
      accent: "text-[#1D614D]",
      bg: "bg-[#EEF6F3]",
    },
    {
      label: "EBITDA",
      value: activeResult.pl.ebitda,
      icon: TrendingDown,
      accent: activeResult.pl.ebitda < 0 ? "text-[#B42318]" : "text-[#0F4C3A]",
      bg: activeResult.pl.ebitda < 0 ? "bg-[#FEF3F2]" : "bg-[#EEF6F3]",
    },
    {
      label: "Laba Setelah Pajak",
      value: activeResult.pl.labaSetelahPajak,
      icon: Wallet,
      accent: activeResult.pl.labaSetelahPajak < 0 ? "text-[#B42318]" : "text-[#0F4C3A]",
      bg: activeResult.pl.labaSetelahPajak < 0 ? "bg-[#FEF3F2]" : "bg-[#EEF6F3]",
    },
    {
      label: "Total Aset",
      value: activeResult.neraca.totalAset,
      icon: Building2,
      accent: "text-[#0F4C3A]",
      bg: "bg-[#EEF6F3]",
    },
  ];

  // Monthly Cash Flow Ending Balance / Net Surplus chart data
  const monthlyCashSeries = activeResult.cf.endingBalance;
  const maxAbs = Math.max(...monthlyCashSeries.map((v) => Math.abs(v)), 1);

  const cutoffName = MONTH_FULL_NAMES[activeScenario.cutoff_month - 1];
  const nextMonthName =
    activeScenario.cutoff_month < 12
      ? MONTH_FULL_NAMES[activeScenario.cutoff_month]
      : null;

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0B2E24]">Dashboard Eksekutif</h1>
          <p className="text-sm text-[#476056] mt-0.5">
            Ringkasan kinerja keuangan {activeScenario.name} — seluruh angka dalam jutaan rupiah.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href="/prognosa"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A3629] transition-colors shadow-sm"
          >
            <TrendingUp className="w-4 h-4" />
            <span>Menu PROGNOSA</span>
          </Link>
          <Link
            href="/rkap"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-[#0F4C3A] border border-[#C6DED4] text-sm font-semibold hover:bg-[#EEF6F3] transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>Menu RKAP</span>
          </Link>
        </div>
      </div>

      {/* Status Banner: Cut-off + Unmapped GL + Interest Convergence */}
      <div
        className={`rounded-xl px-4 py-3 border flex flex-wrap items-center justify-between gap-3 text-sm ${
          activeResult.unmappedAccounts.length > 0 || !activeResult.isBalanced
            ? "bg-[#FEF7E6] border-[#F3D99B] text-[#7A5200]"
            : "bg-[#EEF6F3] border-[#C6DED4] text-[#0F4C3A]"
        }`}
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          {activeResult.unmappedAccounts.length > 0 || !activeResult.isBalanced ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span className="font-semibold">
            {activeScenario.type === "PROGNOSA"
              ? `Realisasi s.d. ${cutoffName} ${activeScenario.year}${
                  nextMonthName ? ` | Proyeksi ${nextMonthName}–Desember ${activeScenario.year}` : ""
                }`
              : `Proyeksi Penuh Januari–Desember ${activeScenario.year}`}
          </span>
          <span className="opacity-50">•</span>
          <span>
            {activeResult.unmappedAccounts.length === 0
              ? "Seluruh akun GL 8-digit termapping"
              : `${activeResult.unmappedAccounts.length} akun GL belum dimapping`}
          </span>
          <span className="opacity-50">•</span>
          <span>
            Loop Bunga 360 hari konvergen ({activeResult.interest.iterationsUsed} iterasi, selisih &lt; Rp 1)
          </span>
        </div>
        <Link
          href="/ledger"
          className="text-xs font-semibold underline underline-offset-2 hover:opacity-80"
        >
          Periksa TB & Mapping →
        </Link>
      </div>

      {/* 5 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          const isNeg = kpi.value < 0;
          return (
            <div
              key={kpi.label}
              className="bg-white rounded-xl border border-[#DDE5E1] p-4 shadow-card hover:border-[#B0D5C8] transition-colors"
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-semibold text-[#5E826E] uppercase tracking-wide">
                  {kpi.label}
                </span>
                <div className={`w-8 h-8 rounded-lg ${kpi.bg} flex items-center justify-center`}>
                  <Icon className={`w-4 h-4 ${kpi.accent}`} />
                </div>
              </div>
              <div
                className={`text-2xl font-bold font-mono-num tracking-tight ${
                  isNeg ? "text-[#B42318]" : "text-[#0B2E24]"
                }`}
              >
                {formatMillions(kpi.value, 1)}
              </div>
              <div className="text-[11px] text-[#6D8579] mt-1">Jutaan Rupiah</div>
            </div>
          );
        })}
      </div>

      {/* Main Two-Column Grid: Cash Flow Chart + Scenario Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Monthly Cash Balance Chart */}
        <div className="lg:col-span-7 bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-base font-bold text-[#0B2E24]">
                Saldo Kas Akhir per Bulan ({activeScenario.year})
              </h2>
              <span className="text-xs font-medium text-[#5E826E]">Jutaan Rupiah</span>
            </div>
            <p className="text-xs text-[#6D8579] mb-6">
              Hijau pekat menunjukkan periode Realisasi; hijau lembut/pasir menunjukkan periode Proyeksi.
            </p>

            {/* Bar Chart */}
            <div className="h-56 flex items-end gap-2.5 pt-4 pb-2 px-1 border-b border-[#E8EFEA]">
              {monthlyCashSeries.map((val, idx) => {
                const heightPct = Math.max(4, Math.min(100, (Math.abs(val) / maxAbs) * 100));
                const isActual =
                  activeScenario.type === "PROGNOSA" && idx < activeScenario.cutoff_month;
                const isNegative = val < 0;

                return (
                  <div
                    key={MONTH_NAMES[idx]}
                    className="flex-1 flex flex-col items-center justify-end h-full group"
                  >
                    <div className="text-[10px] font-mono-num text-[#476056] mb-1 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                      {formatMillions(val, 0)}
                    </div>
                    <div
                      style={{ height: `${heightPct}%` }}
                      title={`${MONTH_FULL_NAMES[idx]}: Rp ${formatMillions(val, 2)} jt`}
                      className={`w-full max-w-[36px] rounded-t-md transition-all ${
                        isNegative
                          ? "bg-[#D92D20]/80"
                          : isActual
                            ? "bg-[#0F4C3A] hover:bg-[#0A3629]"
                            : "bg-[#82BAA7] hover:bg-[#549D85]"
                      }`}
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-2.5 pt-2 px-1">
              {MONTH_NAMES.map((m, idx) => {
                const isActual =
                  activeScenario.type === "PROGNOSA" && idx < activeScenario.cutoff_month;
                return (
                  <div
                    key={m}
                    className={`flex-1 text-center text-[11px] font-medium ${
                      isActual ? "text-[#0F4C3A] font-semibold" : "text-[#6D8579]"
                    }`}
                  >
                    {m}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between pt-4 mt-4 border-t border-[#F0F4F2] text-xs text-[#5E826E]">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0F4C3A]" />
                Realisasi
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#82BAA7]" />
                Proyeksi
              </span>
            </div>
            <Link
              href="/reports"
              className="inline-flex items-center gap-1 font-semibold text-[#0F4C3A] hover:underline"
            >
              Lihat Laporan Arus Kas <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* Scenario Comparison Card */}
        <div className="lg:col-span-5 bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card flex flex-col justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0B2E24] mb-1">
              Perbandingan Skenario
            </h2>
            <p className="text-xs text-[#6D8579] mb-4">
              Prognosa 2026 vs RKAP 2027 (dalam jutaan rupiah)
            </p>

            <div className="overflow-hidden rounded-lg border border-[#E2EAE5]">
              <table className="w-full text-sm">
                <thead className="bg-[#F5F8F6] text-xs text-[#476056] uppercase">
                  <tr>
                    <th className="text-left py-2.5 px-3 font-semibold">Pos Utama</th>
                    <th className="text-right py-2.5 px-3 font-semibold">Prog 2026</th>
                    <th className="text-right py-2.5 px-3 font-semibold">RKAP 2027</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2EF]">
                  {[
                    {
                      label: "Penjualan Netto",
                      p: prog2026Result.pl.penjualanNetto,
                      r: rkap2027Result.pl.penjualanNetto,
                    },
                    {
                      label: "Laba Kotor",
                      p: prog2026Result.pl.labaKotor,
                      r: rkap2027Result.pl.labaKotor,
                    },
                    {
                      label: "Beban Usaha",
                      p: prog2026Result.pl.bebanUsaha,
                      r: rkap2027Result.pl.bebanUsaha,
                    },
                    {
                      label: "Beban Bunga (360 hr)",
                      p: prog2026Result.pl.bebanBunga,
                      r: rkap2027Result.pl.bebanBunga,
                    },
                    {
                      label: "EBITDA",
                      p: prog2026Result.pl.ebitda,
                      r: rkap2027Result.pl.ebitda,
                    },
                    {
                      label: "Laba Setelah Pajak",
                      p: prog2026Result.pl.labaSetelahPajak,
                      r: rkap2027Result.pl.labaSetelahPajak,
                      bold: true,
                    },
                  ].map((row) => (
                    <tr key={row.label} className={row.bold ? "bg-[#F5F8F6] font-semibold" : ""}>
                      <td className="py-2.5 px-3 text-[#153B2F]">{row.label}</td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-num ${
                          row.p < 0 ? "text-[#B42318]" : "text-[#0F241D]"
                        }`}
                      >
                        {formatMillions(row.p, 1)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-num ${
                          row.r < 0 ? "text-[#B42318]" : "text-[#0F241D]"
                        }`}
                      >
                        {formatMillions(row.r, 1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-[#F0F4F2] flex items-center justify-between text-xs">
            <span className="text-[#5E826E]">
              Kas Akhir: <strong className="font-mono-num text-[#0F4C3A]">{formatDisplayFromMillions(activeResult.cf.yearEndCash, displayUnit, 2)} ({getDisplayUnitLabel(displayUnit)})</strong>
            </span>
            <Link
              href="/versions"
              className="inline-flex items-center gap-1 font-semibold text-[#0F4C3A] hover:underline"
            >
              Riwayat &amp; Arsip Versi <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Operational KPIs (§7.5) & Blueprint Reconciliation Scorecard (§7) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-3">
          <h2 className="text-sm font-bold text-[#0B2E24]">Rasio Operasional &amp; Margin (§7.5)</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-[#F5F8F6] border border-[#E2EAE5] p-3">
              <div className="text-[#5E826E]">Volume Operasional</div>
              <div className="text-base font-bold font-mono-num text-[#0B2E24] mt-0.5">
                {formatRupiah(activeResult.pl.volumeTon)} ton
              </div>
            </div>
            <div className="rounded-lg bg-[#F5F8F6] border border-[#E2EAE5] p-3">
              <div className="text-[#5E826E]">Weighted ASP</div>
              <div className="text-base font-bold font-mono-num text-[#0B2E24] mt-0.5">
                {activeResult.pl.weightedAspRupiah !== null
                  ? `Rp ${formatRupiah(activeResult.pl.weightedAspRupiah)}/t`
                  : "N/A"}
              </div>
            </div>
            <div className="rounded-lg bg-[#F5F8F6] border border-[#E2EAE5] p-3">
              <div className="text-[#5E826E]">Gross Margin</div>
              <div className="text-base font-bold font-mono-num text-[#0F4C3A] mt-0.5">
                {formatPercent(activeResult.pl.grossMarginPct, 2)}
              </div>
            </div>
            <div className="rounded-lg bg-[#F5F8F6] border border-[#E2EAE5] p-3">
              <div className="text-[#5E826E]">EBITDA Margin</div>
              <div
                className={`text-base font-bold font-mono-num mt-0.5 ${
                  (activeResult.pl.ebitdaMarginPct ?? 0) < 0 ? "text-[#B42318]" : "text-[#0F4C3A]"
                }`}
              >
                {formatPercent(activeResult.pl.ebitdaMarginPct, 2)}
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0B2E24]">
              Kontrol Rekonsiliasi Otomatis (Blueprint Bab 7)
            </h2>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                activeResult.hasBlockers
                  ? "bg-[#FEF3F2] text-[#B42318]"
                  : "bg-[#E6F5EF] text-[#0F6B4D]"
              }`}
            >
              {activeResult.hasBlockers
                ? `${activeResult.reconciliationIssues.filter((i) => i.severity === "BLOCKER").length} Blocker`
                : "0 Blocker • Siap Finalisasi"}
            </span>
          </div>

          {activeResult.reconciliationIssues.length === 0 ? (
            <div className="rounded-lg bg-[#EEF6F3] border border-[#C6DED4] px-3.5 py-3 text-xs text-[#0F4C3A] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Seluruh pemeriksaan rekonsiliasi (A=L+E, TB=0, COA Unik, EBITDA 1x, Kas TB↔CF, &amp; Pokok SHL) bersih tanpa catatan.</span>
            </div>
          ) : (
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {activeResult.reconciliationIssues.map((iss, idx) => (
                <div
                  key={`${iss.code}-${idx}`}
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    iss.severity === "BLOCKER"
                      ? "bg-[#FEF3F2] border-[#FECDCA] text-[#912018]"
                      : "bg-[#FEF7E6] border-[#F3D99B] text-[#7A5200]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span>{iss.title}</span>
                    <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-white/70">
                      {iss.severity}
                    </span>
                  </div>
                  <div className="text-[11px] opacity-90 mt-0.5">{iss.recommendedAction}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
