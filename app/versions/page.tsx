"use client";

import React, { useMemo, useState } from "react";
import {
  History,
  Download,
  GitBranch,
  CheckCircle2,
  ShieldCheck,
  AlertTriangle,
  ArrowLeftRight,
  Plus,
  RefreshCw,
  FileSpreadsheet,
} from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import {
  formatDisplayFromMillions,
  formatPercent,
  getDisplayUnitLabel,
} from "@/lib/utils/format";
import { MONTH_FULL_NAMES, type ScenarioType, type ScenarioVersionRecord } from "@/lib/types/finance";

export default function VersionsPage() {
  const {
    activeScenario,
    activeResult,
    displayUnit,
    scenarioVersions,
    versionsLoading,
    refreshVersions,
    publishImmutableVersion,
    finalizeVersion,
    forkActiveScenario,
    canEditActiveScenario,
    canExport,
  } = useFinance();

  const [filterType, setFilterType] = useState<"ALL" | ScenarioType>("ALL");
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [forkName, setForkName] = useState("");
  const [saving, setSaving] = useState(false);
  const [finalizingId, setFinalizingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [compareLeftId, setCompareLeftId] = useState<string>("");
  const [compareRightId, setCompareRightId] = useState<string>("");

  const filteredVersions = useMemo(() => {
    if (filterType === "ALL") return scenarioVersions;
    return scenarioVersions.filter((v) => v.scenario_type === filterType);
  }, [scenarioVersions, filterType]);

  const leftVer = scenarioVersions.find((v) => v.id === compareLeftId) ?? filteredVersions[0];
  const rightVer = scenarioVersions.find((v) => v.id === compareRightId) ?? filteredVersions[1];

  const handlePublishSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canExport) return;
    setSaving(true);
    setFeedback(null);
    const label =
      snapshotLabel.trim() ||
      `${activeScenario.name} (${
        activeScenario.cutoff_month <= 0
          ? "Cut-off 0"
          : MONTH_FULL_NAMES[activeScenario.cutoff_month - 1]
      })`;
    const res = await publishImmutableVersion(label);
    setFeedback({ ok: res.ok, text: res.message });
    if (res.ok) setSnapshotLabel("");
    setSaving(false);
  };

  const handleFork = (e: React.FormEvent) => {
    e.preventDefault();
    const res = forkActiveScenario(
      forkName.trim() || `${activeScenario.name} — Varian Baru`
    );
    setFeedback({ ok: res.ok, text: res.message });
    if (res.ok) setForkName("");
  };

  const handleFinalizeVersion = async (ver: ScenarioVersionRecord) => {
    setFinalizingId(ver.id);
    setFeedback(null);
    const res = await finalizeVersion(ver.id, `Penetapan Final ${ver.version_code}`);
    setFeedback({ ok: res.ok, text: res.message });
    setFinalizingId(null);
  };

  const handleDownloadVersion = (ver: ScenarioVersionRecord) => {
    window.location.href = `/api/versions/${ver.id}/download`;
  };

  const compareMetrics = useMemo(() => {
    if (!leftVer || !rightVer) return [];
    const L = leftVer.report_summary;
    const R = rightVer.report_summary;
    return [
      { label: "Pendapatan Netto", l: L.penjualanNettoM, r: R.penjualanNettoM },
      { label: "Harga Pokok Penjualan (HPP)", l: L.hppM, r: R.hppM },
      { label: "Laba Kotor", l: L.labaKotorM, r: R.labaKotorM },
      { label: "Beban Usaha", l: L.bebanUsahaM, r: R.bebanUsahaM },
      { label: "Beban Bunga", l: L.bebanBungaM, r: R.bebanBungaM },
      { label: "EBITDA", l: L.ebitdaM, r: R.ebitdaM },
      { label: "Laba Setelah Pajak", l: L.labaSetelahPajakM, r: R.labaSetelahPajakM },
      { label: "Kas Akhir Tahun", l: L.yearEndCashM, r: R.yearEndCashM },
      { label: "Total Pencairan SHL Baru", l: L.totalShlDrawM, r: R.totalShlDrawM },
      { label: "Saldo Utang SHL (Neraca)", l: L.utangShlM, r: R.utangShlM },
      { label: "Total Aset", l: L.totalAsetM, r: R.totalAsetM },
    ];
  }, [leftVer, rightVer]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0B2E24]">
            Riwayat Versi, Arsip Excel & Komparasi Skenario
          </h1>
          <p className="text-sm text-[#476056] mt-0.5">
            Setiap versi yang diproses bersifat <strong>immutable</strong> lengkap dengan arsip workbook Excel 14-sheet formula hidup (SHA-256), fork multi-skenario RKAP, dan penetapan Final atomik.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshVersions()}
          disabled={versionsLoading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#DDE5E1] text-xs font-semibold text-[#0F4C3A] hover:bg-[#F5F8F6]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${versionsLoading ? "animate-spin" : ""}`} />
          Muat Ulang
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs flex items-center gap-2 ${
            feedback.ok
              ? "bg-[#E6F5EF] border-[#B2DEC9] text-[#0F6B4D]"
              : "bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]"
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

      {/* Action Cards: Publish Immutable Version + Fork Scenario Draft */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handlePublishSnapshot}
          className="bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-3"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[#0F4C3A]" />
              <h2 className="text-sm font-bold text-[#0B2E24]">
                Simpan Versi Snapshot + Arsip Excel Formula Hidup
              </h2>
            </div>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#EEF6F3] text-[#0F4C3A]">
              {activeScenario.type} {activeScenario.year}
            </span>
          </div>
          <p className="text-xs text-[#476056]">
            Membekukan input <strong>{activeScenario.name}</strong> saat ini, memvalidasi rekonsiliasi, lalu mengarsipkan file <code className="font-mono">.xlsx</code> 14-sheet formula hidup dengan hash SHA-256.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              placeholder={`Contoh: ${activeScenario.type} ${activeScenario.year} Base v1`}
              className="flex-1 rounded-lg border border-[#C6D6CE] px-3 py-2 text-xs text-[#0F241D] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
            />
            <button
              type="submit"
              disabled={!canExport || saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629] disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              {saving ? "Memproses..." : "Proses & Simpan Versi"}
            </button>
          </div>
          {activeResult.hasBlockers && (
            <div className="text-[11px] text-[#B42318] flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              Skenario aktif memiliki blocker rekonsiliasi — versi masih dapat disimpan sebagai draft terproses, namun belum dapat difinalkan sebelum blocker selesai.
            </div>
          )}
        </form>

        <form
          onSubmit={handleFork}
          className="bg-white rounded-xl border border-[#DDE5E1] p-5 shadow-card space-y-3"
        >
          <div className="flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-[#0F4C3A]" />
            <h2 className="text-sm font-bold text-[#0B2E24]">
              Fork Draft Skenario Baru (Multi-Varian RKAP / Prognosa)
            </h2>
          </div>
          <p className="text-xs text-[#476056]">
            Gandakan <strong>{activeScenario.name}</strong> menjadi draft terpisah (mis. <em>Base</em>, <em>Optimistis</em>, <em>Konservatif</em>) tanpa mengubah skenario asli.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={forkName}
              onChange={(e) => setForkName(e.target.value)}
              placeholder="Contoh: RKAP 2027 — Skenario Optimistis"
              className="flex-1 rounded-lg border border-[#C6D6CE] px-3 py-2 text-xs text-[#0F241D] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]"
            />
            <button
              type="submit"
              disabled={!canEditActiveScenario && activeScenario.status !== "FINAL"}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-[#0F4C3A] text-[#0F4C3A] text-xs font-semibold hover:bg-[#EEF6F3]"
            >
              <GitBranch className="w-3.5 h-3.5" />
              Fork Draft
            </button>
          </div>
        </form>
      </div>

      {/* Immutable Version Archive Table */}
      <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EDF2EF] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-[#0F4C3A]" />
            <h2 className="text-sm font-bold text-[#0B2E24]">
              Arsip Versi Terproses ({filteredVersions.length})
            </h2>
          </div>
          <div className="inline-flex rounded-lg bg-[#F5F8F6] border border-[#DDE5E1] p-0.5 text-xs">
            {(["ALL", "PROGNOSA", "RKAP"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFilterType(t)}
                className={`px-3 py-1 rounded-md font-semibold transition-all ${
                  filterType === t
                    ? "bg-[#0F4C3A] text-white"
                    : "text-[#476056] hover:text-[#0F4C3A]"
                }`}
              >
                {t === "ALL" ? "Semua" : t}
              </button>
            ))}
          </div>
        </div>

        {filteredVersions.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5E826E]">
            Belum ada versi snapshot tersimpan. Klik <strong>Proses & Simpan Versi</strong> di atas untuk membekukan versi pertama lengkap dengan file Excel formula hidup.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                <tr>
                  <th className="py-2.5 px-4 text-left font-semibold">Kode & Label</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Status</th>
                  <th className="py-2.5 px-4 text-right font-semibold">
                    EBITDA ({getDisplayUnitLabel(displayUnit)})
                  </th>
                  <th className="py-2.5 px-4 text-right font-semibold">Laba Bersih</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Kas Akhir</th>
                  <th className="py-2.5 px-4 text-left font-semibold">Artefak Excel</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2EF]">
                {filteredVersions.map((ver) => (
                  <tr key={ver.id} className="hover:bg-[#FAFDFB]">
                    <td className="py-2.5 px-4">
                      <div className="font-mono font-bold text-[#0F4C3A]">{ver.version_code}</div>
                      <div className="text-[#0F241D] font-medium">{ver.label}</div>
                      <div className="text-[10.5px] text-[#5E826E]">
                        {ver.created_by_name} • {new Date(ver.created_at).toLocaleString("id-ID")}
                      </div>
                    </td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                          ver.status === "FINAL"
                            ? "bg-[#E6F5EF] text-[#0F6B4D] border border-[#B2DEC9]"
                            : ver.status === "SUPERSEDED"
                              ? "bg-[#F2F4F7] text-[#475467]"
                              : "bg-[#FEF7E6] text-[#9A6700]"
                        }`}
                      >
                        {ver.status === "FINAL" && <ShieldCheck className="w-3 h-3" />}
                        {ver.status}
                      </span>
                      {ver.report_summary.blockerCount > 0 && (
                        <div className="text-[10px] text-[#B42318] mt-0.5">
                          {ver.report_summary.blockerCount} blocker
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num">
                      {formatDisplayFromMillions(ver.report_summary.ebitdaM, displayUnit)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num">
                      {formatDisplayFromMillions(ver.report_summary.labaSetelahPajakM, displayUnit)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-num">
                      {formatDisplayFromMillions(ver.report_summary.yearEndCashM, displayUnit)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono text-[11px] text-[#0F241D]">
                        {ver.formula_count} formula hidup
                      </div>
                      <div className="font-mono text-[10px] text-[#6D8579]">
                        SHA-256: {ver.artifact_sha256?.slice(0, 12) ?? "-"}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleDownloadVersion(ver)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#EEF6F3] text-[#0F4C3A] font-semibold hover:bg-[#D7EAE3]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        XLSX
                      </button>
                      {canExport && ver.status !== "FINAL" && (
                        <button
                          type="button"
                          disabled={finalizingId === ver.id || ver.report_summary.blockerCount > 0}
                          onClick={() => void handleFinalizeVersion(ver)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0F4C3A] text-white font-semibold hover:bg-[#0A3629] disabled:opacity-40"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          {finalizingId === ver.id ? "..." : "Tetapkan Final"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Side-by-Side Version Comparison (FR-15) */}
      {scenarioVersions.length >= 2 && leftVer && rightVer && (
        <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#EDF2EF] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-[#0F4C3A]" />
              <h2 className="text-sm font-bold text-[#0B2E24]">
                Komparasi Dua Versi ({getDisplayUnitLabel(displayUnit)})
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={leftVer.id}
                onChange={(e) => setCompareLeftId(e.target.value)}
                className="rounded-lg border border-[#C6D6CE] px-2.5 py-1.5 bg-white font-medium"
              >
                {scenarioVersions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.version_code} — {v.label}
                  </option>
                ))}
              </select>
              <span className="text-[#5E826E] font-semibold">vs</span>
              <select
                value={rightVer.id}
                onChange={(e) => setCompareRightId(e.target.value)}
                className="rounded-lg border border-[#C6D6CE] px-2.5 py-1.5 bg-white font-medium"
              >
                {scenarioVersions.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.version_code} — {v.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                <tr>
                  <th className="py-2.5 px-4 text-left font-semibold">Indikator</th>
                  <th className="py-2.5 px-4 text-right font-semibold">{leftVer.version_code}</th>
                  <th className="py-2.5 px-4 text-right font-semibold">{rightVer.version_code}</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Selisih</th>
                  <th className="py-2.5 px-4 text-right font-semibold">Varians (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2EF]">
                {compareMetrics.map((m) => {
                  const diff = m.l - m.r;
                  const pct = Math.abs(m.r) > 1e-9 ? diff / Math.abs(m.r) : null;
                  return (
                    <tr key={m.label} className="hover:bg-[#FAFDFB]">
                      <td className="py-2 px-4 font-medium text-[#0F241D]">{m.label}</td>
                      <td className="py-2 px-4 text-right font-mono-num">
                        {formatDisplayFromMillions(m.l, displayUnit)}
                      </td>
                      <td className="py-2 px-4 text-right font-mono-num">
                        {formatDisplayFromMillions(m.r, displayUnit)}
                      </td>
                      <td
                        className={`py-2 px-4 text-right font-mono-num font-semibold ${
                          diff > 0.005 ? "text-[#0F6B4D]" : diff < -0.005 ? "text-[#B42318]" : "text-[#5E826E]"
                        }`}
                      >
                        {diff > 0 ? "+" : ""}
                        {formatDisplayFromMillions(diff, displayUnit)}
                      </td>
                      <td className="py-2 px-4 text-right font-mono-num text-[#476056]">
                        {formatPercent(pct, 1)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
