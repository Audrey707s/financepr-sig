"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  createColumnHelper,
} from "@tanstack/react-table";
import Link from "next/link";
import {
  Download,
  Save,
  Sparkles,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Lock,
  ArrowRightLeft,
  SlidersHorizontal,
} from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import { SCENARIO_RKAP_2027_ID } from "@/lib/data/seedData";
import { formatMillions, formatRupiah } from "@/lib/utils/format";
import type { LineItem } from "@/lib/types/finance";
import { UnlockFinalButton } from "@/components/UnlockFinalButton";

const columnHelper = createColumnHelper<LineItem>();

export default function RkapPage() {
  const router = useRouter();
  const {
    scenarios,
    activeScenarioId,
    setActiveScenarioId,
    activeScenario,
    activeLineItems,
    activeResult,
    activeEngineInput,
    whatIf,
    setWhatIf,
    commitWhatIfToRkapDraft,
    createOrSyncPrognosaFromFinalRkap,
    toggleWithShl,
    finalizeActiveScenario,
    recordExportLog,
    currentUser,
    canEditActiveScenario,
    canExport,
  } = useFinance();

  React.useEffect(() => {
    if (activeScenario.type !== "RKAP") {
      const rkap = scenarios.find((s) => s.type === "RKAP");
      if (rkap && rkap.id !== activeScenarioId) {
        setActiveScenarioId(rkap.id);
      }
    }
  }, [activeScenario.type, activeScenarioId, scenarios, setActiveScenarioId]);

  const basePrognosa = scenarios.find((s) => s.type === "PROGNOSA");
  const isBaseFinal = basePrognosa?.status === "FINAL";

  const [globalPct, setGlobalPct] = useState<number>(0);
  const [gajiPct, setGajiPct] = useState<number>(3);
  const [keamananPct, setKeamananPct] = useState<number>(3);
  const [pnbpPct, setPnbpPct] = useState<number>(5);
  const [isWhatIfActive, setIsWhatIfActive] = useState(false);
  const [viewSection, setViewSection] = useState<"PL" | "CASH_OUT">("PL");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  const displayedItems = useMemo(
    () =>
      viewSection === "PL"
        ? activeLineItems.filter((i) => i.section !== "CASH_OUT")
        : activeLineItems.filter((i) => i.section === "CASH_OUT"),
    [activeLineItems, viewSection]
  );

  const utangShlM =
    activeResult.neraca.liabilitasLancar.find((l) => l.key === "utang_shl")?.amountMillions ?? 0;

  const applyWhatIfSimulation = () => {
    setIsWhatIfActive(true);
    setWhatIf({
      globalPct: globalPct / 100,
      categoryPct: {
        Gaji: gajiPct / 100,
        Keamanan: keamananPct / 100,
        PNBP: pnbpPct / 100,
      },
    });
    setFeedback({
      ok: true,
      text: "Mode Simulasi What-If aktif — perubahan belum disimpan ke Draft RKAP.",
    });
  };

  const resetWhatIf = () => {
    setIsWhatIfActive(false);
    setGlobalPct(0);
    setWhatIf({});
    setFeedback(null);
  };

  const handleSaveDraft = () => {
    commitWhatIfToRkapDraft();
    setIsWhatIfActive(false);
    setFeedback({ ok: true, text: "Perubahan RKAP berhasil disimpan sebagai Draft." });
  };

  const handleFinalize = async () => {
    const res = await finalizeActiveScenario();
    setFeedback({ ok: res.ok, text: res.message });
  };

  const handlePullToPrognosa = () => {
    const res = createOrSyncPrognosaFromFinalRkap(activeScenario.id);
    setFeedback({ ok: res.ok, text: res.message });
    if (res.ok) {
      router.push("/prognosa");
    }
  };

  const handleExportRkap = async () => {
    if (!canExport) return;
    setExporting(true);
    try {
      const sheets = ["PL", "CF", "Neraca", "RKAP", "TB"];
      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          engineInput: activeEngineInput,
          sheets,
          actorRole: currentUser.role,
          actorName: currentUser.name,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        setFeedback({ ok: false, text: err.error ?? "Gagal export RKAP." });
        return;
      }
      const fileName =
        res.headers.get("X-Export-Filename") ?? `RKAP_${activeScenario.year}.xlsx`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);

      recordExportLog({
        scenario_id: activeScenario.id || SCENARIO_RKAP_2027_ID,
        export_type: "RKAP",
        file_name: fileName,
        sheets_included: sheets,
        created_by_name: currentUser.name,
      });
      setFeedback({ ok: true, text: `File ${fileName} berhasil diunduh.` });
    } finally {
      setExporting(false);
    }
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor("item_name", {
        header: "Pos Anggaran",
        cell: (info) => (
          <div>
            <div className="font-medium text-[#0F241D] text-sm">
              {info.getValue()}
            </div>
            <div className="text-[11px] text-[#5E826E]">
              {info.row.original.category}
              {info.row.original.debit_account && (
                <span className="ml-2 font-mono text-[10.5px] text-[#6D8579]">
                  GL {info.row.original.debit_account}
                </span>
              )}
            </div>
          </div>
        ),
      }),
      columnHelper.accessor("prior_year_amount", {
        header: () => <div className="text-right">Prognosa 2026 (Rp)</div>,
        cell: (info) => (
          <div className="text-right font-mono-num text-sm text-[#476056]">
            {formatRupiah(info.getValue())}
          </div>
        ),
      }),
      columnHelper.display({
        id: "adjustment",
        header: () => <div className="text-center">% Penyesuaian</div>,
        cell: (info) => {
          const row = info.row.original;
          if (row.projection_method === "MODULE") {
            return (
              <div className="text-center">
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#EEF6F3] text-[#0F4C3A]">
                  modul
                </span>
              </div>
            );
          }
          const pct = Math.round((row.projection_factor - 1) * 100);
          return (
            <div className="text-center font-mono-num text-xs text-[#375143]">
              {pct !== 0 ? `+${pct}%` : "manual"}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "rkap_total",
        header: () => <div className="text-right">RKAP 2027 (Rp)</div>,
        cell: (info) => {
          const total = info.row.original.monthly.reduce((s, v) => s + v, 0);
          return (
            <div className="text-right font-mono-num text-sm font-semibold text-[#0B2E24]">
              {formatRupiah(total)}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: "diff",
        header: () => <div className="text-right">Selisih (Rp)</div>,
        cell: (info) => {
          const total = info.row.original.monthly.reduce((s, v) => s + v, 0);
          const diff = total - info.row.original.prior_year_amount;
          return (
            <div
              className={`text-right font-mono-num text-sm font-medium ${
                diff > 0 ? "text-[#0F6B4D]" : diff < 0 ? "text-[#B42318]" : "text-[#6D8579]"
              }`}
            >
              {diff > 0 ? `+${formatRupiah(diff)}` : formatRupiah(diff)}
            </div>
          );
        },
      }),
    ],
    []
  );

  const table = useReactTable({
    data: displayedItems,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0B2E24]">Menu RKAP {activeScenario.year}</h1>
          <p className="text-sm text-[#476056] mt-0.5">
            Baseline Prognosa 2026 (Jan–Des) berdampingan dengan proyeksi 12 bulan penuh RKAP 2027.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/assumptions"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white border border-[#DDE5E1] text-xs font-semibold text-[#2D6A56] hover:bg-[#EEF6F3]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Atur Bunga / SHL / Gaji / Capex
          </Link>
          {canEditActiveScenario && (
            <button
              type="button"
              onClick={() => toggleWithShl(!activeScenario.with_shl)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                activeScenario.with_shl
                  ? "bg-[#E6F5EF] text-[#0F6B4D] border-[#B2DEC9]"
                  : "bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]"
              }`}
            >
              {activeScenario.with_shl ? "Dengan SHL VII" : "Tanpa SHL VII"}
            </button>
          )}
          {canEditActiveScenario && (
            <>
              <button
                type="button"
                onClick={handleSaveDraft}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white border border-[#C6DED4] text-xs font-semibold text-[#0F4C3A] hover:bg-[#EEF6F3]"
              >
                <Save className="w-3.5 h-3.5" />
                Simpan Draft
              </button>
              <button
                type="button"
                onClick={handleFinalize}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#EEF6F3] border border-[#B0D5C8] text-xs font-semibold text-[#0F4C3A] hover:bg-[#D7EAE3]"
              >
                <Lock className="w-3.5 h-3.5" />
                Finalisasi
              </button>
            </>
          )}
          <UnlockFinalButton
            onResult={(res) => setFeedback({ ok: res.ok, text: res.message })}
          />
          <button
            type="button"
            disabled={!canExport || exporting}
            onClick={handleExportRkap}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629] disabled:opacity-50 shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? "Menyusun .xlsx..." : "Export RKAP"}
          </button>
        </div>
      </div>

      {/* Banner: Tarik RKAP Final menjadi Anggaran Awal Tahun Prognosa */}
      {activeScenario.status === "FINAL" ? (
        <div className="rounded-xl bg-[#E6F5EF] border border-[#B2DEC9] px-4 py-3 text-xs text-[#0F4C3A] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0F6B4D]" />
            <span>
              <strong>RKAP {activeScenario.year} sudah FINAL!</strong> Anda dapat langsung menarik seluruh total 12 bulannya sebagai{" "}
              <strong>Anggaran Awal Tahun (Terkunci)</strong> pada skenario <strong>Prognosa {activeScenario.year}</strong>.
            </span>
          </div>
          {(currentUser.role === "ADMIN" || currentUser.role === "ACCOUNTING") &&
            currentUser.is_active && (
              <button
                type="button"
                onClick={handlePullToPrognosa}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C3A] text-white font-semibold hover:bg-[#0A3629] shadow-sm"
              >
                <ArrowRightLeft className="w-3.5 h-3.5" />
                Tarik ke Prognosa {activeScenario.year}
              </button>
            )}
        </div>
      ) : (
        !isBaseFinal && (
          <div className="rounded-xl bg-[#FEF7E6] border border-[#F3D99B] px-4 py-3 text-xs text-[#7A5200] flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong>Perhatian Baseline:</strong> Skenario Prognosa 2026 masih berstatus <strong>Draft</strong>. Sesuai Blueprint 7.2, finalkan Prognosa 2026 terlebih dahulu agar baseline RKAP 2027 terkunci resmi. Setelah RKAP {activeScenario.year} difinalkan, angkanya otomatis dapat ditarik menjadi Anggaran Prognosa {activeScenario.year}.
            </span>
          </div>
        )
      )}

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs flex items-center gap-2 ${
            feedback.ok
              ? "bg-[#E6F5EF] border-[#B2DEC9] text-[#0F6B4D]"
              : "bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]"
          }`}
        >
          {feedback.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* What-If & Percentage Controls */}
      <div className="bg-white rounded-xl border border-[#DDE5E1] p-4 shadow-card flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          {[
            { label: "Kenaikan Global", val: globalPct, set: setGlobalPct },
            { label: "Gaji", val: gajiPct, set: setGajiPct },
            { label: "Keamanan", val: keamananPct, set: setKeamananPct },
            { label: "PNBP", val: pnbpPct, set: setPnbpPct },
          ].map((ctrl) => (
            <div key={ctrl.label} className="flex items-center gap-2">
              <label className="text-xs font-semibold text-[#476056]">{ctrl.label}</label>
              <div className="relative">
                <input
                  type="number"
                  step="0.5"
                  disabled={!canEditActiveScenario}
                  value={ctrl.val}
                  onChange={(e) => ctrl.set(Number(e.target.value))}
                  className="w-20 text-right font-mono-num text-xs font-semibold rounded-lg border border-[#CFDAD4] pl-2 pr-6 py-1.5 text-[#0F241D] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
                />
                <span className="absolute right-2 top-1.5 text-xs text-[#6D8579]">%</span>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!canEditActiveScenario}
            onClick={applyWhatIfSimulation}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2D6A56] text-white text-xs font-semibold hover:bg-[#1D614D] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Simulasi What-If
          </button>
          {(isWhatIfActive || Object.keys(whatIf).length > 0) && (
            <button
              type="button"
              onClick={resetWhatIf}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F0F4F2] text-xs font-semibold text-[#375143] hover:bg-[#E2EAE5]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Live Impact KPI Strip (Jutaan Rupiah) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: "Penjualan Netto", val: activeResult.pl.penjualanNetto },
          { label: "EBITDA RKAP", val: activeResult.pl.ebitda },
          { label: "Beban Bunga SHL", val: activeResult.pl.bebanBunga },
          { label: "Laba Setelah Pajak", val: activeResult.pl.labaSetelahPajak },
          { label: "Kas Akhir Tahun", val: activeResult.cf.yearEndCash },
          { label: "Utang SHL (Neraca)", val: utangShlM },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className={`rounded-xl border p-3.5 shadow-card ${
              isWhatIfActive
                ? "bg-[#F7FBF9] border-[#549D85]"
                : "bg-white border-[#DDE5E1]"
            }`}
          >
            <div className="text-[10.5px] font-semibold text-[#5E826E] uppercase tracking-wide truncate">
              {kpi.label}
            </div>
            <div
              className={`text-xl font-bold font-mono-num mt-1 ${
                kpi.val < 0 ? "text-[#B42318]" : "text-[#0B2E24]"
              }`}
            >
              {formatMillions(kpi.val, 1)}
            </div>
            <div className="text-[10.5px] text-[#6D8579] mt-0.5">Jutaan Rupiah</div>
          </div>
        ))}
      </div>

      {/* Section Switcher: PL & Non-Rutin vs Cash Out & Pendanaan */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="inline-flex rounded-lg bg-[#EEF3F0] p-1 border border-[#DDE5E1]">
          <button
            type="button"
            onClick={() => setViewSection("PL")}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              viewSection === "PL"
                ? "bg-white text-[#0F4C3A] shadow-sm"
                : "text-[#5E826E] hover:text-[#0F4C3A]"
            }`}
          >
            Laba Rugi, Capex &amp; Jamrek ({activeLineItems.filter((i) => i.section !== "CASH_OUT").length})
          </button>
          <button
            type="button"
            onClick={() => setViewSection("CASH_OUT")}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
              viewSection === "CASH_OUT"
                ? "bg-white text-[#0F4C3A] shadow-sm"
                : "text-[#5E826E] hover:text-[#0F4C3A]"
            }`}
          >
            Cash Out &amp; Pendanaan SHL ({activeLineItems.filter((i) => i.section === "CASH_OUT").length})
          </button>
        </div>
        <div className="text-xs text-[#5E826E]">
          Neraca:{" "}
          <strong className={activeResult.isBalanced ? "text-[#0F6B4D]" : "text-[#B42318]"}>
            {activeResult.isBalanced ? "Balanced (Selisih Rp 0)" : `Selisih ${formatMillions(activeResult.balanceDiffMillions, 2)} jt`}
          </strong>
        </div>
      </div>

      {/* Comparison Table */}
      <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} className="bg-[#F5F8F6] border-b border-[#DDE5E1]">
                  {hg.headers.map((header) => (
                    <th
                      key={header.id}
                      className="py-3 px-4 text-xs font-semibold uppercase tracking-wide text-[#375143] text-left"
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[#EDF2EF]">
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-[#FAFDFB]">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="py-3 px-4 align-middle">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
