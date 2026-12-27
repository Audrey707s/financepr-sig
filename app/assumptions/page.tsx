"use client";

import React, { useState } from "react";
import {
  Percent,
  Users,
  Hammer,
  FileClock,
  AlertOctagon,
  History,
  CheckCircle2,
  Plus,
  Trash2,
  RotateCcw,
  AlertTriangle,
} from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import { DEFAULT_FUNDING_POLICY, MONTH_NAMES } from "@/lib/types/finance";
import { formatMillions, formatRupiah } from "@/lib/utils/format";

type TabId = "bunga" | "gaji" | "capex" | "amortisasi" | "dampak";

export default function AssumptionsPage() {
  const {
    activeScenario,
    activeResult,
    loanFacilities,
    loanDrawdowns,
    payrollGroups,
    assetModules,
    assumptions,
    canEditActiveScenario,
    updateLoanFacilityRate,
    updateLoanFacilityPrincipal,
    addLoanFacility,
    deleteLoanFacility,
    updateLoanDrawdown,
    resetLoanFacilitiesToDefault,
    updatePayrollField,
    updateAssetModuleAmount,
    updateAssetModulePercentage,
    updateAssetModuleEconomicImpact,
    toggleWithShl,
    updateFundingPolicy,
    updateOperationalVolume,
  } = useFinance();

  const fundingPolicy = activeScenario.funding_policy ?? DEFAULT_FUNDING_POLICY;

  const [tab, setTab] = useState<TabId>("bunga");
  const [showVersionHistory, setShowVersionHistory] = useState(false);

  // Add Facility inline form state
  const [showAddFac, setShowAddFac] = useState(false);
  const [newFacName, setNewFacName] = useState("");
  const [newFacType, setNewFacType] = useState<"SHL" | "NP">("SHL");
  const [newFacExisting, setNewFacExisting] = useState(false);
  const [newFacPrincipal, setNewFacPrincipal] = useState<number>(5_000_000_000);
  const [newFacRate, setNewFacRate] = useState<number>(6.44);

  const tabs: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "bunga", label: "Bunga SHL & NP", icon: Percent },
    { id: "gaji", label: "Gaji & Pengurus", icon: Users },
    { id: "capex", label: "Capex, Quarry & Jamrek", icon: Hammer },
    { id: "amortisasi", label: "Amortisasi", icon: FileClock },
    { id: "dampak", label: "Dampak SHL", icon: AlertOctagon },
  ];

  const utangShlM =
    activeResult.neraca.liabilitasLancar.find((l) => l.key === "utang_shl")?.amountMillions ?? 0;
  const utangNpM =
    activeResult.neraca.liabilitasLancar.find((l) => l.key === "utang_np")?.amountMillions ?? 0;
  const utangBungaShlM =
    activeResult.neraca.liabilitasLancar.find((l) => l.key === "utang_bunga_shl")?.amountMillions ?? 0;

  const drawdownFacilities = loanFacilities.filter((f) => !f.is_existing);

  const getDrawdownMillions = (facilityId: string, month: number): number => {
    const found = loanDrawdowns.find((d) => d.facility_id === facilityId && d.month === month);
    return found ? found.amount / 1_000_000 : 0;
  };

  const handleAddFacility = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFacName.trim()) return;
    addLoanFacility({
      facility_name: newFacName.trim(),
      facility_type: newFacType,
      is_existing: newFacExisting,
      principal: newFacExisting ? Math.max(0, newFacPrincipal) : 0,
      annual_rate: Math.max(0, newFacRate) / 100,
      day_basis: 360,
      contract_no: null,
    });
    setNewFacName("");
    setShowAddFac(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0B2E24]">Asumsi & Modul Pendukung</h1>
          <p className="text-sm text-[#476056] mt-0.5">
            Skenario Aktif: <strong className="text-[#0F4C3A]">{activeScenario.name}</strong> — setiap perubahan parameter langsung mengalir otomatis ke PL, Cash Flow, Trial Balance &amp; Neraca.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-[#DDE5E1] text-xs">
          <span className="text-[#5E826E]">Versi Asumsi:</span>
          <strong className="text-[#0F4C3A] font-mono-num">v{activeScenario.assumption_version}</strong>
          <button
            type="button"
            onClick={() => setShowVersionHistory((v) => !v)}
            className="ml-2 inline-flex items-center gap-1 text-[#2D6A56] font-semibold hover:underline"
          >
            <History className="w-3.5 h-3.5" />
            Riwayat
          </button>
        </div>
      </div>

      {/* Live Cross-Sheet Impact Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "Beban Bunga (PL)", val: activeResult.pl.bebanBunga, unit: "jt" },
          { label: "Laba Setelah Pajak", val: activeResult.pl.labaSetelahPajak, unit: "jt" },
          { label: "Kas Akhir Tahun (CF)", val: activeResult.cf.yearEndCash, unit: "jt" },
          { label: "Utang SHL (Neraca)", val: utangShlM, unit: "jt" },
          { label: "Utang Bunga / NP", val: utangBungaShlM, sub: `NP: ${formatMillions(utangNpM, 1)} jt`, unit: "jt" },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white rounded-xl border border-[#DDE5E1] px-3.5 py-2.5 shadow-card">
            <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#5E826E] truncate">
              {kpi.label}
            </div>
            <div
              className={`text-base font-bold font-mono-num mt-1 ${
                kpi.val < 0 ? "text-[#B42318]" : "text-[#0B2E24]"
              }`}
            >
              {formatMillions(kpi.val, 1)} <span className="text-[10.5px] font-normal text-[#6D8579]">{kpi.unit}</span>
            </div>
            {kpi.sub && <div className="text-[10px] text-[#5E826E] font-mono-num">{kpi.sub}</div>}
          </div>
        ))}
        <div
          className={`rounded-xl border px-3.5 py-2.5 shadow-card ${
            activeResult.isBalanced
              ? "bg-[#E6F5EF] border-[#B2DEC9]"
              : "bg-[#FEF3F2] border-[#FECDCA]"
          }`}
        >
          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#375143]">
            Validasi Neraca
          </div>
          <div
            className={`text-sm font-bold mt-1 flex items-center gap-1.5 ${
              activeResult.isBalanced ? "text-[#0F6B4D]" : "text-[#B42318]"
            }`}
          >
            {activeResult.isBalanced ? (
              <>
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Balanced (Rp 0)
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 shrink-0" />
                Diff {formatMillions(activeResult.balanceDiffMillions, 2)} jt
              </>
            )}
          </div>
          <div className="text-[10px] text-[#476056] mt-0.5">
            Total Aset: {formatMillions(activeResult.neraca.totalAset, 1)} jt
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-[#DDE5E1]">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                active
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

      {/* TAB 1: BUNGA SHL & NP */}
      {tab === "bunga" && (
        <div className="space-y-4">
          {/* D03 Auto-SHL Cash-Deficit Policy & D05 Operational Volume Driver */}
          <div className="bg-white rounded-xl border border-[#DDE5E1] p-4 shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <div>
                <h2 className="text-sm font-bold text-[#0B2E24]">
                  Kebijakan Pendanaan Auto-SHL (D03) &amp; Driver Volume (D05)
                </h2>
                <p className="text-xs text-[#5E826E]">
                  Aktifkan Auto-SHL agar defisit kas bulanan otomatis mengusulkan pencairan SHL (kelipatan Rp 500 jt, min. kas Rp 0). NP selalu berdasarkan input manual.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#0F4C3A] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEditActiveScenario}
                  checked={fundingPolicy.autoProposeShl}
                  onChange={(e) =>
                    updateFundingPolicy({ autoProposeShl: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#0F4C3A]"
                />
                <span>Aktifkan Usulan SHL Otomatis</span>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg bg-[#F5F8F6] border border-[#E2EAE5] p-3">
                <label className="block text-[11px] font-semibold text-[#476056] mb-1">
                  Minimum Kas Kebijakan (Rp)
                </label>
                <input
                  type="number"
                  min={0}
                  step={50_000_000}
                  disabled={!canEditActiveScenario}
                  value={fundingPolicy.minCashRupiah}
                  onChange={(e) =>
                    updateFundingPolicy({ minCashRupiah: Number(e.target.value) || 0 })
                  }
                  className="w-full rounded-md border border-[#C6D6CE] bg-white px-2.5 py-1.5 font-mono-num text-[#0F241D]"
                />
              </div>
              <div className="rounded-lg bg-[#F5F8F6] border border-[#E2EAE5] p-3">
                <label className="block text-[11px] font-semibold text-[#476056] mb-1">
                  Kelipatan Pencairan SHL (Rp)
                </label>
                <input
                  type="number"
                  min={1_000_000}
                  step={50_000_000}
                  disabled={!canEditActiveScenario}
                  value={fundingPolicy.drawIncrementRupiah}
                  onChange={(e) =>
                    updateFundingPolicy({
                      drawIncrementRupiah: Math.max(1_000_000, Number(e.target.value) || 500_000_000),
                    })
                  }
                  className="w-full rounded-md border border-[#C6D6CE] bg-white px-2.5 py-1.5 font-mono-num text-[#0F241D]"
                />
              </div>
              <div className="rounded-lg bg-[#F5F8F6] border border-[#E2EAE5] p-3">
                <label className="block text-[11px] font-semibold text-[#476056] mb-1">
                  Volume Penjualan Tahunan (Ton)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  disabled={!canEditActiveScenario}
                  value={activeResult.pl.volumeTon}
                  onChange={(e) =>
                    updateOperationalVolume(Number(e.target.value) || 0)
                  }
                  className="w-full rounded-md border border-[#C6D6CE] bg-white px-2.5 py-1.5 font-mono-num text-[#0F241D]"
                />
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
            <div className="p-4 border-b border-[#EDF2EF] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#0B2E24]">
                  Skedul Beban Bunga Pinjaman (Basis 360 Hari)
                </h2>
                <p className="text-xs text-[#5E826E] mt-0.5">
                  Rumus: <code className="font-mono text-[#0F4C3A]">Saldo × Suku Bunga / 360 × Hari Kalender Bulan t / 1.000.000</code>.
                  Hapus fasilitas SHL/NP untuk langsung menghapus beban bunga &amp; utangnya di Neraca.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#E6F5EF] text-[#0F6B4D] text-xs font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Konvergen ({activeResult.interest.iterationsUsed} iterasi)
                </div>
                {canEditActiveScenario && (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowAddFac((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah SHL / NP
                    </button>
                    <button
                      type="button"
                      onClick={resetLoanFacilitiesToDefault}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F0F4F2] text-[#375143] text-xs font-semibold hover:bg-[#E2EAE5]"
                      title="Kembalikan daftar fasilitas pinjaman ke nilai awal"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Default
                    </button>
                  </>
                )}
              </div>
            </div>

            {showAddFac && canEditActiveScenario && (
              <form
                onSubmit={handleAddFacility}
                className="p-4 bg-[#F7FBF9] border-b border-[#DDE5E1] flex flex-wrap items-end gap-3 text-xs"
              >
                <div>
                  <label className="block text-[11px] font-semibold text-[#476056] mb-1">Nama Fasilitas</label>
                  <input
                    type="text"
                    required
                    placeholder="mis. SHL VIII"
                    value={newFacName}
                    onChange={(e) => setNewFacName(e.target.value)}
                    className="w-40 rounded-lg border border-[#CFDAD4] px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#476056] mb-1">Jenis</label>
                  <select
                    value={newFacType}
                    onChange={(e) => setNewFacType(e.target.value as "SHL" | "NP")}
                    className="rounded-lg border border-[#CFDAD4] px-2.5 py-1.5 bg-white"
                  >
                    <option value="SHL">SHL (Utang SHL)</option>
                    <option value="NP">NP (Utang NP)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#476056] mb-1">Skema Pokok</label>
                  <select
                    value={newFacExisting ? "existing" : "drawdown"}
                    onChange={(e) => setNewFacExisting(e.target.value === "existing")}
                    className="rounded-lg border border-[#CFDAD4] px-2.5 py-1.5 bg-white"
                  >
                    <option value="drawdown">Pencairan Bulanan (CF)</option>
                    <option value="existing">Saldo Existing (Awal Tahun)</option>
                  </select>
                </div>
                {newFacExisting && (
                  <div>
                    <label className="block text-[11px] font-semibold text-[#476056] mb-1">Nilai Pokok (Rp)</label>
                    <input
                      type="number"
                      min={0}
                      step={100_000_000}
                      value={newFacPrincipal}
                      onChange={(e) => setNewFacPrincipal(Number(e.target.value))}
                      className="w-40 text-right font-mono-num rounded-lg border border-[#CFDAD4] px-2.5 py-1.5 bg-white"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-semibold text-[#476056] mb-1">Suku Bunga (%)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={newFacRate}
                    onChange={(e) => setNewFacRate(Number(e.target.value))}
                    className="w-24 text-right font-mono-num rounded-lg border border-[#CFDAD4] px-2.5 py-1.5 bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-[#0F4C3A] text-white font-semibold hover:bg-[#0A3629]"
                >
                  Simpan Fasilitas
                </button>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                  <tr>
                    <th className="py-2.5 px-3 text-left font-semibold">Fasilitas</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Nilai Pokok (Rp)</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Suku Bunga</th>
                    {MONTH_NAMES.map((m) => (
                      <th key={m} className="py-2.5 px-2 text-right font-semibold">
                        {m}
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-right font-bold">Total (jt)</th>
                    {canEditActiveScenario && (
                      <th className="py-2.5 px-2 text-center font-semibold">Aksi</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2EF]">
                  {activeResult.interest.facilities.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canEditActiveScenario ? 17 : 16}
                        className="py-8 px-4 text-center text-[#5E826E]"
                      >
                        Tidak ada fasilitas pinjaman aktif — Beban Bunga = Rp 0 dan Utang SHL = Rp 0. Klik <strong>Tambah SHL / NP</strong> atau <strong>Reset Default</strong> untuk menambahkan kembali.
                      </td>
                    </tr>
                  ) : (
                    activeResult.interest.facilities.map((fac) => {
                      const orig = loanFacilities.find((f) => f.id === fac.facility_id);
                      const isExisting = orig?.is_existing ?? true;
                      return (
                        <tr key={fac.facility_id} className="hover:bg-[#FAFDFB]">
                          <td className="py-2.5 px-3 font-semibold text-[#0F241D] whitespace-nowrap">
                            <div>{fac.facility_name}</div>
                            <span
                              className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-semibold ${
                                fac.facility_type === "SHL"
                                  ? "bg-[#EEF6F3] text-[#0F4C3A]"
                                  : "bg-[#FEF7E6] text-[#7A5200]"
                              }`}
                            >
                              {fac.facility_type} • {isExisting ? "Existing" : "Pencairan CF"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num text-[#476056]">
                            {isExisting && canEditActiveScenario ? (
                              <input
                                type="number"
                                min={0}
                                step={100_000_000}
                                aria-label={`Pokok ${fac.facility_name}`}
                                value={Math.round(orig?.principal ?? fac.principal)}
                                onChange={(e) =>
                                  updateLoanFacilityPrincipal(fac.facility_id, Number(e.target.value))
                                }
                                className="w-36 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-2 py-0.5 bg-white"
                              />
                            ) : (
                              <span>{formatRupiah(fac.principal)}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              aria-label={`Suku Bunga ${fac.facility_name}`}
                              disabled={!canEditActiveScenario}
                              value={Number(((orig?.annual_rate ?? fac.annual_rate) * 100).toFixed(2))}
                              onChange={(e) =>
                                updateLoanFacilityRate(fac.facility_id, Number(e.target.value) / 100)
                              }
                              className="w-16 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-1.5 py-0.5 disabled:bg-[#F5F8F6]"
                            />
                            <span className="ml-1 text-[#5E826E]">%</span>
                          </td>
                          {fac.monthlyInterestMillions.map((val, idx) => (
                            <td key={idx} className="py-2.5 px-2 text-right font-mono-num text-[#153B2F]">
                              {formatMillions(val, 2)}
                            </td>
                          ))}
                          <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#0F4C3A]">
                            {formatMillions(fac.totalInterestMillions, 2)}
                          </td>
                          {canEditActiveScenario && (
                            <td className="py-2.5 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => deleteLoanFacility(fac.facility_id)}
                                title={`Hapus ${fac.facility_name} (hilangkan bunga & utangnya)`}
                                aria-label={`Hapus ${fac.facility_name}`}
                                className="p-1.5 rounded-lg text-[#B42318] hover:bg-[#FEF3F2] transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                  <tr className="bg-[#EAF3F0] font-bold text-[#0B2E24]">
                    <td colSpan={3} className="py-2.5 px-3">
                      Total Beban Bunga (Jutaan Rupiah)
                    </td>
                    {activeResult.interest.monthlyTotalMillions.map((v, i) => (
                      <td key={i} className="py-2.5 px-2 text-right font-mono-num">
                        {formatMillions(v, 2)}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#0F4C3A]">
                      {formatMillions(activeResult.interest.totalInterestMillions, 2)}
                    </td>
                    {canEditActiveScenario && <td />}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Skedul Pencairan (Drawdown) Pinjaman Baru Bulanan (Jutaan Rp) */}
          {drawdownFacilities.length > 0 && (
            <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
              <div className="p-4 border-b border-[#EDF2EF]">
                <h3 className="text-sm font-bold text-[#0B2E24]">
                  Skedul Pencairan (Drawdown) Pinjaman Baru — Dalam Jutaan Rupiah
                </h3>
                <p className="text-xs text-[#5E826E] mt-0.5">
                  Tersambung langsung dengan baris <code className="font-mono text-[#0F4C3A]">Drawdown (SHL/NP)</code> di Cash Flow, akumulasi pokok bunga, serta Utang SHL / Utang NP di Neraca.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                    <tr>
                      <th className="py-2.5 px-3 text-left font-semibold">Fasilitas Pencairan</th>
                      {MONTH_NAMES.map((m) => (
                        <th key={m} className="py-2.5 px-2 text-right font-semibold">
                          {m}
                        </th>
                      ))}
                      <th className="py-2.5 px-3 text-right font-bold">Total (jt)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF2EF]">
                    {drawdownFacilities.map((fac) => {
                      const vals = Array.from({ length: 12 }, (_, idx) =>
                        getDrawdownMillions(fac.id, idx + 1)
                      );
                      const totalM = vals.reduce((s, v) => s + v, 0);
                      let running = 0;
                      const accum = vals.map((v) => {
                        running += v;
                        return running;
                      });
                      const isShlBlocked = !activeScenario.with_shl && fac.facility_type === "SHL";
                      return (
                        <React.Fragment key={fac.id}>
                          <tr className="hover:bg-[#FAFDFB]">
                            <td className="py-2.5 px-3 font-semibold text-[#0F241D] whitespace-nowrap">
                              {fac.facility_name}
                              {isShlBlocked && (
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-[#FEF3F2] text-[#B42318] text-[9.5px]">
                                  Nonaktif (Tanpa SHL)
                                </span>
                              )}
                            </td>
                            {vals.map((valM, idx) => (
                              <td key={idx} className="py-2 px-1 text-right">
                                <input
                                  type="number"
                                  min={0}
                                  step={100}
                                  disabled={!canEditActiveScenario}
                                  value={Number(valM.toFixed(2))}
                                  onChange={(e) =>
                                    updateLoanDrawdown(
                                      fac.id,
                                      idx + 1,
                                      Number(e.target.value) * 1_000_000
                                    )
                                  }
                                  className="w-16 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-1 py-0.5 disabled:bg-[#F5F8F6]"
                                />
                              </td>
                            ))}
                            <td className="py-2.5 px-3 text-right font-mono-num font-bold text-[#0F4C3A]">
                              {formatMillions(totalM, 1)}
                            </td>
                          </tr>
                          <tr className="bg-[#FAFDFB] text-[11px] text-[#5E826E]">
                            <td className="py-1.5 px-3 italic">Akumulasi saldo {fac.facility_type} baru</td>
                            {accum.map((a, idx) => (
                              <td key={idx} className="py-1.5 px-2 text-right font-mono-num">
                                {formatMillions(a, 0)}
                              </td>
                            ))}
                            <td className="py-1.5 px-3 text-right font-mono-num font-semibold">
                              {formatMillions(accum[11] ?? 0, 1)}
                            </td>
                          </tr>
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: GAJI & PENGURUS */}
      {tab === "gaji" && (
        <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
          <div className="p-4 border-b border-[#EDF2EF]">
            <h2 className="text-sm font-bold text-[#0B2E24]">
              Modul Gaji, Honorarium Pengurus, PTKP, PPh Progresif &amp; Jamsostek (6%)
            </h2>
            <p className="text-xs text-[#5E826E] mt-0.5">
              Mengikuti rumus sheet <code className="font-mono text-[#0F4C3A]">Gaji</code>: PPh progresif (5% s.d. Rp 60 jt, 15% di atas Rp 60 jt), Tunjangan Pajak Pengurus = Penghasilan × Tarif, THR (Februari), dan Jamsostek 6%. Perubahan otomatis memperbarui RKAP, Cash Flow, TB &amp; Neraca.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                <tr>
                  <th className="py-2.5 px-3 text-left font-semibold">Kelompok</th>
                  <th className="py-2.5 px-3 text-left font-semibold">Jabatan</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Gaji Pokok (Rp)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Tunjangan (Rp)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Tarif PPh</th>
                  <th className="py-2.5 px-3 text-right font-semibold">PKP (Rp)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Tunj. Pajak / Bln</th>
                  <th className="py-2.5 px-3 text-right font-semibold">Jamsostek (6%)</th>
                  <th className="py-2.5 px-3 text-right font-semibold">THR (Feb)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2EF]">
                {activeResult.supportModules.payroll.rows.map((r, idx) => {
                  const orig = payrollGroups[idx];
                  return (
                    <tr key={`${r.group_name}-${r.role_name}`} className="hover:bg-[#FAFDFB]">
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#EEF6F3] text-[#0F4C3A]">
                          {r.group_name}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#0F241D]">{r.role_name}</td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEditActiveScenario || !orig}
                          value={Math.round(orig?.base_salary ?? r.monthlyIncome)}
                          onChange={(e) =>
                            orig && updatePayrollField(orig.id, "base_salary", Number(e.target.value))
                          }
                          className="w-28 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-2 py-1 disabled:bg-[#F5F8F6]"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <input
                          type="number"
                          min={0}
                          disabled={!canEditActiveScenario || !orig}
                          value={Math.round(orig?.allowance ?? 0)}
                          onChange={(e) =>
                            orig && updatePayrollField(orig.id, "allowance", Number(e.target.value))
                          }
                          className="w-24 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-2 py-1 disabled:bg-[#F5F8F6]"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <input
                          type="number"
                          min={0}
                          max={35}
                          step={1}
                          disabled={!canEditActiveScenario || !orig || r.group_name === "KEAMANAN"}
                          value={Number(((orig?.tax_rate ?? 0) * 100).toFixed(1))}
                          onChange={(e) =>
                            orig && updatePayrollField(orig.id, "tax_rate", Number(e.target.value) / 100)
                          }
                          className="w-14 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-1.5 py-1 disabled:bg-[#F5F8F6]"
                        />
                        <span className="ml-1 text-[#5E826E]">%</span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{formatRupiah(r.pkp)}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-[#0F4C3A]">
                        {formatRupiah(r.monthlyTaxAllowance)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#476056]">
                        {formatRupiah(r.monthlyJamsostek)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#476056]">
                        {formatRupiah(r.thr)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CAPEX, QUARRY & JAMREK */}
      {tab === "capex" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#0B2E24]">Quarry Infrastruktur (Penyusutan 50 Tahun / 12 Bln)</h2>
              <p className="text-xs text-[#5E826E] mt-0.5">
                Capex dicicil 5 bulan (Feb–Jun), Cash Out lag 1 bulan (Mar–Jul), dan disusutkan mulai Jul–Des (<code className="font-mono">Capex / 50 / 12</code>) ke HPP &amp; Akumulasi Penyusutan.
              </p>
            </div>
            {assetModules
              .filter((m) => m.module_type === "QUARRY_INFRA" || m.module_type === "CAPEX")
              .map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 py-2 border-b border-[#EDF2EF]">
                  <div>
                    <div className="text-sm font-medium text-[#0F241D]">{m.item_name}</div>
                    <div className="text-xs text-[#5E826E]">
                      {m.module_type === "QUARRY_INFRA" ? "Umur ekonomis: 600 bulan (50 tahun)" : "Capex"}
                    </div>
                  </div>
                  <input
                    type="number"
                    min={0}
                    step={500_000_000}
                    disabled={!canEditActiveScenario}
                    value={Math.round(m.amount)}
                    onChange={(e) => updateAssetModuleAmount(m.id, Number(e.target.value))}
                    className="w-40 text-right font-mono-num text-xs rounded-lg border border-[#CFDAD4] px-2.5 py-1.5"
                  />
                </div>
              ))}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg bg-[#F5F8F6] p-3 text-xs border border-[#E2EAE5]">
                <div className="text-[#5E826E]">Capex Quarry / Bln (Feb–Jun)</div>
                <div className="font-mono-num font-bold text-[#0B2E24] mt-1">
                  Rp {formatRupiah(activeResult.supportModules.quarryInfra.totalCapex / 5)}
                </div>
              </div>
              <div className="rounded-lg bg-[#EEF6F3] p-3 text-xs border border-[#B0D5C8]">
                <div className="font-semibold text-[#0F4C3A]">Penyusutan Quarry / Bln (Jul–Des)</div>
                <div className="font-mono-num font-bold text-[#0F4C3A] mt-1">
                  Rp {formatRupiah(activeResult.supportModules.quarryInfra.monthlyDepreciation)}
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-4">
            <div>
              <h2 className="text-sm font-bold text-[#0B2E24]">Jaminan Reklamasi &amp; Pasca Tambang (Jamrek)</h2>
              <p className="text-xs text-[#5E826E] mt-0.5">
                Penempatan Limestone (Jul) &amp; Siltstone (Agu) = <code className="font-mono">Nilai Dasar × Persentase</code> → mengalir ke Cash Flow (Investasi) &amp; Deposito Dibatasi (Neraca).
              </p>
            </div>
            {assetModules
              .filter((m) => m.module_type === "JAMREK")
              .map((m) => (
                <div key={m.id} className="space-y-2 py-2.5 border-b border-[#EDF2EF]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-medium text-[#0F241D]">{m.item_name}</div>
                    <div className="font-mono-num text-xs font-bold text-[#0F4C3A]">
                      Rp {formatRupiah(m.amount * m.percentage)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#5E826E]">Nilai Dasar (Rp):</span>
                      <input
                        type="number"
                        min={0}
                        step={10_000_000}
                        disabled={!canEditActiveScenario}
                        value={Math.round(m.amount)}
                        onChange={(e) => updateAssetModuleAmount(m.id, Number(e.target.value))}
                        className="w-36 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-2 py-1"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[#5E826E]">Persen:</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        disabled={!canEditActiveScenario}
                        value={Number((m.percentage * 100).toFixed(2))}
                        onChange={(e) =>
                          updateAssetModulePercentage(m.id, Number(e.target.value) / 100)
                        }
                        className="w-16 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-1.5 py-1"
                      />
                      <span className="text-[#5E826E]">%</span>
                    </div>
                  </div>
                </div>
              ))}
            <div className="rounded-lg bg-[#EEF6F3] p-3 flex items-center justify-between text-xs border border-[#B0D5C8]">
              <span className="font-semibold text-[#0F4C3A]">Total Penempatan Jamrek Tahunan</span>
              <span className="font-mono-num font-bold text-[#0F4C3A]">
                Rp {formatRupiah(activeResult.supportModules.jamrek.totalAnnual)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: AMORTISASI */}
      {tab === "amortisasi" && (
        <div className="bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-4 max-w-3xl">
          <h2 className="text-sm font-bold text-[#0B2E24]">
            Amortisasi Sertifikat Tanah (240 Bulan) &amp; Penyusutan IUP
          </h2>
          {assetModules
            .filter((m) => m.module_type === "AMORTISASI_SERTIFIKAT" || m.module_type === "PENYUSUTAN_IUP")
            .map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-4 py-2.5 border-b border-[#EDF2EF]">
                <div>
                  <div className="text-sm font-medium text-[#0F241D]">{m.item_name}</div>
                  <div className="text-xs text-[#5E826E]">
                    {m.module_type === "AMORTISASI_SERTIFIKAT"
                      ? `Dibagi ${m.useful_life_months} bulan`
                      : "Beban bulanan tetap"}
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  disabled={!canEditActiveScenario}
                  value={Math.round(m.amount)}
                  onChange={(e) => updateAssetModuleAmount(m.id, Number(e.target.value))}
                  className="w-40 text-right font-mono-num text-xs rounded-lg border border-[#CFDAD4] px-2.5 py-1.5"
                />
              </div>
            ))}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
            <div className="rounded-lg bg-[#F5F8F6] p-3 border border-[#E2EAE5]">
              <div className="text-[11px] text-[#5E826E]">Amortisasi Sertifikat / Bln</div>
              <div className="font-mono-num font-bold text-[#0B2E24] mt-1">
                Rp {formatRupiah(activeResult.supportModules.amortisasi.sertifikatMonthly)}
              </div>
            </div>
            <div className="rounded-lg bg-[#F5F8F6] p-3 border border-[#E2EAE5]">
              <div className="text-[11px] text-[#5E826E]">Penyusutan IUP / Bln</div>
              <div className="font-mono-num font-bold text-[#0B2E24] mt-1">
                Rp {formatRupiah(activeResult.supportModules.amortisasi.iupMonthly)}
              </div>
            </div>
            <div className="rounded-lg bg-[#EEF6F3] p-3 border border-[#B0D5C8]">
              <div className="text-[11px] font-semibold text-[#0F4C3A]">Total Gabungan / Bln</div>
              <div className="font-mono-num font-bold text-[#0F4C3A] mt-1">
                Rp {formatRupiah(activeResult.supportModules.amortisasi.totalMonthly)}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: DAMPAK SHL */}
      {tab === "dampak" && (
        <div className="bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#0B2E24]">
                Skenario Tanpa SHL — Dampak Ekonomis &amp; Impairment Aset
              </h2>
              <p className="text-xs text-[#5E826E] mt-0.5">
                Saat Tanpa SHL aktif, pencairan SHL baru dihapus dari CF dan dampak ekonomis otomatis ditambahkan ke Impairment Desember pada PL &amp; Akm. Peny Impairment di Neraca.
              </p>
            </div>
            <button
              type="button"
              disabled={!canEditActiveScenario}
              onClick={() => toggleWithShl(!activeScenario.with_shl)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                !activeScenario.with_shl
                  ? "bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]"
                  : "bg-[#E6F5EF] text-[#0F6B4D] border-[#B2DEC9]"
              }`}
            >
              Status Aktif: {activeScenario.with_shl ? "Dengan SHL" : "Tanpa SHL (Impairment Aktif)"}
            </button>
          </div>

          <table className="w-full text-sm border-collapse">
            <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-xs text-[#375143] uppercase">
              <tr>
                <th className="py-2.5 px-4 text-left">Keterangan</th>
                <th className="py-2.5 px-4 text-right">Nilai Transaksi Batal (Rp)</th>
                <th className="py-2.5 px-4 text-right">Dampak Ekonomis / Impairment (Rp)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2EF]">
              {assetModules
                .filter((m) => m.module_type === "DAMPAK_SHL")
                .map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-4 font-medium text-[#0F241D]">{m.item_name}</td>
                    <td className="py-2.5 px-4 text-right">
                      <input
                        type="number"
                        min={0}
                        step={10_000_000}
                        disabled={!canEditActiveScenario}
                        value={Math.round(m.amount)}
                        onChange={(e) => updateAssetModuleAmount(m.id, Number(e.target.value))}
                        className="w-40 text-right font-mono-num text-xs rounded border border-[#CFDAD4] px-2 py-1"
                      />
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <input
                        type="number"
                        min={0}
                        step={100_000_000}
                        disabled={!canEditActiveScenario}
                        value={Math.round(m.economic_impact)}
                        onChange={(e) =>
                          updateAssetModuleEconomicImpact(m.id, Number(e.target.value))
                        }
                        className="w-44 text-right font-mono-num text-xs font-semibold text-[#B42318] rounded border border-[#CFDAD4] px-2 py-1"
                      />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Version History Drawer/Card */}
      {showVersionHistory && (
        <div className="bg-white rounded-xl border border-[#DDE5E1] p-4 shadow-card">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#476056] mb-3">
            Parameter Asumsi Tersimpan (v{activeScenario.assumption_version})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {assumptions.map((a) => (
              <div key={a.id} className="rounded-lg bg-[#F5F8F6] p-3 border border-[#E2EAE5] text-xs">
                <div className="text-[#5E826E]">{a.label}</div>
                <div className="font-mono-num font-bold text-[#0F4C3A] text-sm mt-0.5">
                  {a.value} {a.unit}
                </div>
                <div className="text-[10.5px] text-[#6D8579] mt-1">
                  v{a.version} • {a.updated_by_name}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
