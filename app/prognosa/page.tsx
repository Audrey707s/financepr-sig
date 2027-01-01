"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  createColumnHelper,
} from "@tanstack/react-table";
import {
  Upload,
  Download,
  Lock,
  Unlock,
  CheckCircle2,
  AlertTriangle,
  FileDown,
  X,
  Info,
  WalletCards,
  ArrowRightLeft,
  Search,
} from "lucide-react";
import { useFinance, type RealisasiImportResult } from "@/components/providers/FinanceProvider";
import {
  MONTH_FULL_NAMES,
  MONTH_NAMES,
  type LineItem,
  type ProjectionMethod,
} from "@/lib/types/finance";
import { SCENARIO_PROG_2026_ID } from "@/lib/data/seedData";
import { formatCompactRupiah, formatRupiah } from "@/lib/utils/format";
import {
  generateBudgetCsvTemplate,
  generateRealisasiCsvTemplate,
} from "@/lib/engine/importParser";
import { UnlockFinalButton } from "@/components/UnlockFinalButton";

const columnHelper = createColumnHelper<LineItem>();

const METHOD_LABELS: Record<ProjectionMethod, string> = {
  ACTUAL_PLUS_SPLIT: "Sisa Anggaran / (12-n)",
  FOLLOW_LAST_MONTH: "Ikuti Bulan Terakhir",
  FACTOR_MULTIPLIER: "Realisasi × Faktor",
  MANUAL: "Input Manual",
  MODULE: "Modul Otomatis",
};

type BudgetModalTab = "manual" | "import" | "rkap";

export default function PrognosaPage() {
  const {
    scenarios,
    activeScenarioId,
    setActiveScenarioId,
    activeScenario,
    activeLineItems,
    activeResult,
    activeEngineInput,
    currentUser,
    canEditActiveScenario,
    canExport,
    isBudgetLocked,
    lockedActualThroughMonth,
    toggleBudgetLock,
    updateCutoffMonth,
    updateLineItemCell,
    updateLineItemAnnualBudget,
    updateLineItemMethod,
    applyImportedRealisasi,
    applyImportedBudgets,
    createOrSyncPrognosaFromFinalRkap,
    finalizeActiveScenario,
    recordExportLog,
  } = useFinance();

  // Ensure a Prognosa scenario is active when viewing this page
  React.useEffect(() => {
    if (activeScenario.type !== "PROGNOSA") {
      const prog = scenarios.find((s) => s.type === "PROGNOSA");
      if (prog && prog.id !== activeScenarioId) {
        setActiveScenarioId(prog.id);
      }
    }
  }, [activeScenario.type, activeScenarioId, scenarios, setActiveScenarioId]);

  const [sectionTab, setSectionTab] = useState<"PL" | "CASH_OUT">("PL");
  const [editingCell, setEditingCell] = useState<{ id: string; month: number } | null>(null);
  const [editValue, setEditValue] = useState<string>("");

  const [showImportModal, setShowImportModal] = useState(false);
  const [importErrors, setImportErrors] = useState<Array<{ rowNumber: number; field: string; message: string }>>([]);
  const [importResult, setImportResult] = useState<RealisasiImportResult | null>(null);

  // Separate Modal for Annual Budget (Anggaran Awal Tahun) + Lock + Pull from Final RKAP
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [budgetModalTab, setBudgetModalTab] = useState<BudgetModalTab>("manual");
  const [budgetSearch, setBudgetSearch] = useState("");
  const [budgetImportErrors, setBudgetImportErrors] = useState<
    Array<{ rowNumber: number; field: string; message: string }>
  >([]);
  const [budgetImportSuccess, setBudgetImportSuccess] = useState<string | null>(null);
  const [rkapSyncMessage, setRkapSyncMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const [statusFeedback, setStatusFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [exporting, setExporting] = useState(false);

  const filteredItems = useMemo(() => {
    return activeLineItems.filter((item) =>
      sectionTab === "PL" ? item.section !== "CASH_OUT" : item.section === "CASH_OUT"
    );
  }, [activeLineItems, sectionTab]);

  const plBudgetItems = useMemo(() => {
    const q = budgetSearch.trim().toLowerCase();
    return activeLineItems.filter((item) => {
      if (item.section === "CASH_OUT") return false;
      if (!q) return true;
      return (
        item.item_name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.debit_account ?? "").includes(q)
      );
    });
  }, [activeLineItems, budgetSearch]);

  const totalAnnualBudget = useMemo(
    () =>
      activeLineItems
        .filter((i) => i.section !== "CASH_OUT")
        .reduce((sum, i) => sum + (i.annual_budget ?? 0), 0),
    [activeLineItems]
  );

  const rkapScenarios = useMemo(
    () => scenarios.filter((s) => s.type === "RKAP"),
    [scenarios]
  );

  const commitCellEdit = () => {
    if (!editingCell) return;
    const numeric = Number(editValue.replace(/[^0-9.-]/g, ""));
    if (Number.isFinite(numeric)) {
      updateLineItemCell(editingCell.id, editingCell.month, numeric);
    }
    setEditingCell(null);
  };

  const handleDownloadTemplate = () => {
    const csv = generateRealisasiCsvTemplate();
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Template_Realisasi_Prognosa_${activeScenario.year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadBudgetTemplate = () => {
    const plItems = activeLineItems.filter((i) => i.section !== "CASH_OUT");
    const csv = generateBudgetCsvTemplate(plItems);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Template_Anggaran_Awal_Tahun_${activeScenario.year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportErrors([]);
    setImportResult(null);

    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("/api/import", { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok || !data.valid) {
      setImportErrors(data.errors ?? [{ rowNumber: 0, field: "file", message: "Gagal validasi file." }]);
      e.target.value = "";
      return;
    }

    const result = applyImportedRealisasi(data.rows);
    setImportResult(result);
    if (result.ok) {
      setStatusFeedback({ ok: true, text: result.message });
    }
    e.target.value = "";
  };

  const handleBudgetFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBudgetImportErrors([]);
    setBudgetImportSuccess(null);

    if (isBudgetLocked) {
      setBudgetImportErrors([
        {
          rowNumber: 0,
          field: "lock",
          message: "Anggaran sedang terkunci. Buka kunci anggaran terlebih dahulu untuk mengimpor.",
        },
      ]);
      e.target.value = "";
      return;
    }

    const formData = new FormData();
    formData.append("file", file);

    const res = await fetch("/api/import-budget", { method: "POST", body: formData });
    const data = await res.json();
    if (!res.ok || !data.valid) {
      setBudgetImportErrors(
        data.errors ?? [{ rowNumber: 0, field: "file", message: "Gagal validasi file anggaran." }]
      );
      e.target.value = "";
      return;
    }

    const { updatedCount } = applyImportedBudgets(data.rows);
    setBudgetImportSuccess(
      `Berhasil memvalidasi ${data.rows.length} baris dan memperbarui Anggaran (Rp) pada ${updatedCount} pos. Anda dapat mengunci kembali Anggaran agar aman.`
    );
    e.target.value = "";
  };

  const handlePullFromFinalRkap = (rkapId: string) => {
    const res = createOrSyncPrognosaFromFinalRkap(rkapId);
    setRkapSyncMessage({ ok: res.ok, text: res.message });
    if (res.ok) {
      setStatusFeedback({ ok: true, text: res.message });
    }
  };

  const handleFinalize = async () => {
    const res = await finalizeActiveScenario();
    setStatusFeedback({ ok: res.ok, text: res.message });
  };

  const handleExportPrognosa = async () => {
    if (!canExport) return;
    setExporting(true);
    try {
      const sheets = ["PL", "CF", "Neraca", "Prog", "TB"];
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
        setStatusFeedback({ ok: false, text: err.error ?? "Gagal export." });
        return;
      }
      const fileName =
        res.headers.get("X-Export-Filename") ??
        `Prognosa_${activeScenario.year}_CutOff_${activeScenario.cutoff_month <= 0 ? "0" : MONTH_FULL_NAMES[activeScenario.cutoff_month - 1]}.xlsx`;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);

      recordExportLog({
        scenario_id: activeScenario.id || SCENARIO_PROG_2026_ID,
        export_type: "PROGNOSA",
        file_name: fileName,
        sheets_included: sheets,
        created_by_name: currentUser.name,
      });
      setStatusFeedback({ ok: true, text: `File ${fileName} berhasil diunduh.` });
    } finally {
      setExporting(false);
    }
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor("item_name", {
        header: "Rincian Kebutuhan",
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="min-w-[210px]">
              <div className="font-medium text-[#0F241D] text-xs leading-snug">
                {row.item_name}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-[10.5px] text-[#5E826E]">
                <span>{row.category}</span>
                {row.cash_lag_months > 0 && (
                  <span className="px-1.5 py-0.2 rounded bg-[#EEF6F3] text-[#0F4C3A] font-semibold">
                    Lag {row.cash_lag_months} bln
                  </span>
                )}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("projection_method", {
        header: "Metode Proyeksi",
        cell: (info) => {
          const row = info.row.original;
          return (
            <select
              disabled={!canEditActiveScenario || row.projection_method === "MODULE"}
              value={row.projection_method}
              onChange={(e) =>
                updateLineItemMethod(row.id, e.target.value as ProjectionMethod)
              }
              className="text-[11px] rounded-md border border-[#D2DFD6] bg-white px-2 py-1 text-[#153B2F] disabled:opacity-60 disabled:bg-[#F5F8F6] focus:outline-none focus:ring-1 focus:ring-[#0F4C3A]"
            >
              {Object.entries(METHOD_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          );
        },
      }),
      columnHelper.accessor("annual_budget", {
        header: () => (
          <div className="inline-flex items-center gap-1">
            <span>Anggaran (Rp)</span>
            {isBudgetLocked ? (
              <Lock className="w-3 h-3 text-[#0F4C3A]" />
            ) : (
              <Unlock className="w-3 h-3 text-[#9A6700]" />
            )}
          </div>
        ),
        cell: (info) => (
          <span className="font-mono-num text-xs text-[#476056]">
            {formatRupiah(info.getValue())}
          </span>
        ),
      }),
      ...MONTH_NAMES.map((mName, mIdx) =>
        columnHelper.display({
          id: `m_${mIdx}`,
          header: () => {
            const isActual = mIdx < activeScenario.cutoff_month;
            const isLockedMonth = mIdx < lockedActualThroughMonth;
            return (
              <div className="text-right">
                <div className="font-semibold inline-flex items-center justify-end gap-1">
                  <span>{mName}</span>
                  {isLockedMonth && <Lock className="w-2.5 h-2.5 text-[#0F4C3A]" />}
                </div>
                <div
                  className={`text-[9.5px] font-semibold uppercase ${
                    isLockedMonth
                      ? "text-[#0F4C3A]"
                      : isActual
                        ? "text-[#0F6B4D]"
                        : "text-[#9A6700]"
                  }`}
                >
                  {isLockedMonth ? "Terkunci" : isActual ? "Real Baru" : "Proy"}
                </div>
              </div>
            );
          },
          cell: (info) => {
            const row = info.row.original;
            const val = row.monthly[mIdx] ?? 0;
            const isActual = mIdx < activeScenario.cutoff_month;
            const isLockedMonth = mIdx < lockedActualThroughMonth;
            const isEditing =
              editingCell?.id === row.id && editingCell?.month === mIdx;
            const canEditThisCell =
              canEditActiveScenario &&
              !isLockedMonth &&
              (isActual || row.projection_method === "MANUAL");

            if (isEditing) {
              return (
                <input
                  autoFocus
                  type="text"
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  onBlur={commitCellEdit}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitCellEdit();
                    if (e.key === "Escape") setEditingCell(null);
                  }}
                  className="w-24 text-right font-mono-num text-xs px-1.5 py-1 rounded border border-[#0F4C3A] bg-white focus:outline-none"
                />
              );
            }

            return (
              <div
                onClick={() => {
                  if (!canEditThisCell) return;
                  setEditingCell({ id: row.id, month: mIdx });
                  setEditValue(String(Math.round(val)));
                }}
                title={
                  isLockedMonth
                    ? `Rp ${formatRupiah(val)} (Terkunci — sudah diimpor)`
                    : canEditThisCell
                      ? `Rp ${formatRupiah(val)} (Klik untuk edit)`
                      : `Rp ${formatRupiah(val)}`
                }
                className={`text-right font-mono-num text-xs py-1 px-1.5 rounded transition-colors ${
                  canEditThisCell ? "cursor-pointer hover:bg-white/80" : "cursor-default"
                } ${val < 0 ? "text-[#B42318]" : "text-[#0F241D]"}`}
              >
                {formatCompactRupiah(val)}
              </div>
            );
          },
        })
      ),
      columnHelper.display({
        id: "total",
        header: () => <div className="text-right font-bold">Total</div>,
        cell: (info) => {
          const total = info.row.original.monthly.reduce((s, v) => s + v, 0);
          return (
            <div className="text-right font-mono-num text-xs font-bold text-[#0B2E24] whitespace-nowrap">
              {formatCompactRupiah(total)}
            </div>
          );
        },
      }),
    ],
    [
      activeScenario.cutoff_month,
      lockedActualThroughMonth,
      canEditActiveScenario,
      isBudgetLocked,
      editingCell,
      editValue,
      updateLineItemMethod,
    ]
  );

  const table = useReactTable({
    data: filteredItems,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const remainingMonths = 12 - activeScenario.cutoff_month;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold text-[#0B2E24]">
              Menu PROGNOSA {activeScenario.year}
            </h1>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                isBudgetLocked
                  ? "bg-[#E6F5EF] text-[#0F6B4D] border-[#B2DEC9]"
                  : "bg-[#FEF7E6] text-[#9A6700] border-[#F3D99B]"
              }`}
            >
              {isBudgetLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              {isBudgetLocked ? "Anggaran Terkunci" : "Anggaran Terbuka"}
            </span>
            {lockedActualThroughMonth > 0 && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#EEF6F3] text-[#0F4C3A] border border-[#C6DED4]">
                <Lock className="w-3 h-3" />
                Realisasi Terkunci s.d. {MONTH_FULL_NAMES[lockedActualThroughMonth - 1]}
              </span>
            )}
          </div>
          <p className="text-sm text-[#476056] mt-0.5">
            Kolom hijau = Realisasi terkunci (1..{activeScenario.cutoff_month}); kolom pasir = Proyeksi dinamis ({remainingMonths} sisa bulan).
            {activeScenario.budget_source_label && (
              <span className="ml-2 text-xs text-[#2D6A56] font-medium">
                • Sumber Anggaran: {activeScenario.budget_source_label}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canEditActiveScenario && (
            <button
              type="button"
              onClick={handleFinalize}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#EEF6F3] text-[#0F4C3A] border border-[#B0D5C8] text-xs font-semibold hover:bg-[#D7EAE3] transition-colors"
            >
              <Lock className="w-3.5 h-3.5" />
              Finalisasi Skenario
            </button>
          )}
          <UnlockFinalButton
            onResult={(res) => setStatusFeedback({ ok: res.ok, text: res.message })}
          />
          <button
            type="button"
            disabled={!canExport || exporting}
            onClick={handleExportPrognosa}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629] disabled:opacity-50 transition-colors shadow-sm"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? "Menyusun .xlsx..." : "Export Prognosa"}
          </button>
        </div>
      </div>

      {/* Feedback alert */}
      {statusFeedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-sm flex items-center justify-between ${
            statusFeedback.ok
              ? "bg-[#E6F5EF] border-[#B2DEC9] text-[#0F6B4D]"
              : "bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]"
          }`}
        >
          <div className="flex items-center gap-2">
            {statusFeedback.ok ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
            <span>{statusFeedback.text}</span>
          </div>
          <button onClick={() => setStatusFeedback(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="bg-white rounded-xl border border-[#DDE5E1] p-4 shadow-card flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <label className="text-xs font-semibold text-[#476056]">Bulan Cut-off:</label>
            <select
              disabled={!canEditActiveScenario}
              value={activeScenario.cutoff_month}
              onChange={(e) => updateCutoffMonth(Number(e.target.value))}
              className="text-sm font-semibold text-[#0F4C3A] bg-[#EEF6F3] border border-[#C6DED4] rounded-lg px-3 py-1.5 disabled:opacity-60"
            >
              <option value={0}>0 — Belum Ada Realisasi</option>
              {MONTH_FULL_NAMES.map((name, idx) => (
                <option key={name} value={idx + 1}>
                  {idx + 1} — {name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={!canEditActiveScenario}
            onClick={() => {
              setImportErrors([]);
              setImportResult(null);
              setShowImportModal(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-white border border-[#CFDAD4] text-xs font-semibold text-[#153B2F] hover:bg-[#F5F8F6] disabled:opacity-50"
          >
            <Upload className="w-3.5 h-3.5 text-[#0F4C3A]" />
            Impor Realisasi (.xlsx / .csv)
          </button>

          <button
            type="button"
            onClick={() => {
              setBudgetImportErrors([]);
              setBudgetImportSuccess(null);
              setRkapSyncMessage(null);
              setShowBudgetModal(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-[#EEF6F3] border border-[#B0D5C8] text-xs font-semibold text-[#0F4C3A] hover:bg-[#DFEFE9] transition-colors"
          >
            <WalletCards className="w-3.5 h-3.5" />
            Anggaran Awal Tahun
            {isBudgetLocked ? (
              <Lock className="w-3 h-3 text-[#0F6B4D]" />
            ) : (
              <Unlock className="w-3 h-3 text-[#9A6700]" />
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[#2D6A56] hover:bg-[#EEF6F3]"
          >
            <FileDown className="w-3.5 h-3.5" />
            Template Realisasi
          </button>
        </div>

        {/* Block Toggle: Laba Rugi vs Cash Out */}
        <div className="inline-flex rounded-lg bg-[#F0F4F2] p-1 border border-[#DDE5E1]">
          <button
            type="button"
            onClick={() => setSectionTab("PL")}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
              sectionTab === "PL"
                ? "bg-white text-[#0F4C3A] shadow-sm"
                : "text-[#5E826E] hover:text-[#0F4C3A]"
            }`}
          >
            Blok Laba Rugi (Accrual)
          </button>
          <button
            type="button"
            onClick={() => setSectionTab("CASH_OUT")}
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${
              sectionTab === "CASH_OUT"
                ? "bg-white text-[#0F4C3A] shadow-sm"
                : "text-[#5E826E] hover:text-[#0F4C3A]"
            }`}
          >
            Blok Cash Out & Pendanaan
          </button>
        </div>
      </div>

      {/* Excel-Style TanStack Table Grid */}
      <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} className="border-b border-[#DDE5E1] bg-[#F5F8F6]">
                  {hg.headers.map((header) => {
                    const isMonthCol = header.id.startsWith("m_");
                    const mIdx = isMonthCol ? Number(header.id.split("_")[1]) : -1;
                    const isActual = isMonthCol && mIdx < activeScenario.cutoff_month;
                    return (
                      <th
                        key={header.id}
                        className={`py-2.5 px-2.5 text-[11px] font-semibold uppercase tracking-wide text-[#375143] whitespace-nowrap ${
                          isMonthCol
                            ? isActual
                              ? "bg-[#E6F4EE]"
                              : "bg-[#FDF5E2]"
                            : ""
                        }`}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-[#EDF2EF]">
              {table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-[#FAFDFB] transition-colors">
                  {row.getVisibleCells().map((cell) => {
                    const colId = cell.column.id;
                    const isMonthCol = colId.startsWith("m_");
                    const mIdx = isMonthCol ? Number(colId.split("_")[1]) : -1;
                    const isActual = isMonthCol && mIdx < activeScenario.cutoff_month;
                    return (
                      <td
                        key={cell.id}
                        className={`py-2 px-2.5 align-middle ${
                          isMonthCol
                            ? isActual
                              ? "bg-[#F3FAF7]"
                              : "bg-[#FFFDF7]"
                            : ""
                        }`}
                      >
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 bg-[#FAFCFB] border-t border-[#E8EFEA] flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E826E]">
          <div className="flex items-center gap-2">
            <Info className="w-3.5 h-3.5 text-[#0F4C3A]" />
            <span>
              Rumus <strong>Sisa Anggaran / (12 - n)</strong>: <code className="font-mono text-[#0F4C3A]">ROUND((Anggaran - SUM(1..{activeScenario.cutoff_month})) / {remainingMonths || 1}, -4)</code> (kelipatan Rp 10.000).
            </span>
          </div>
          <div className="font-mono-num">
            Total Pos: <strong>{filteredItems.length}</strong> | Laba Setelah Pajak:{" "}
            <strong className={activeResult.pl.labaSetelahPajak < 0 ? "text-[#B42318]" : "text-[#0F4C3A]"}>
              Rp {activeResult.pl.labaSetelahPajak.toFixed(2)} jt
            </strong>
          </div>
        </div>
      </div>

      {/* Modal 1: Impor Realisasi Bulanan (Progressive Append Lock) */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#DDE5E1] shadow-elevated max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-[#0B2E24]">Impor Realisasi Bulanan</h3>
                <p className="text-xs text-[#5E826E] mt-0.5">
                  Format matriks bulanan: <code className="font-mono">account_code (8 digit), item_name, Jan..Des</code> dalam Rupiah penuh. Tidak mengubah Anggaran maupun bulan yang sudah terkunci.
                </p>
              </div>
              <button
                onClick={() => setShowImportModal(false)}
                className="p-1 rounded-lg hover:bg-[#F0F4F2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Progressive Lock Status Box */}
            <div className="rounded-xl bg-[#F5F8F6] border border-[#DDE5E1] p-3.5 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[#476056]">Bulan Terkunci Permanen:</span>
                <span className="inline-flex items-center gap-1 font-bold text-[#0F4C3A]">
                  <Lock className="w-3 h-3" />
                  {lockedActualThroughMonth > 0
                    ? `Jan – ${MONTH_FULL_NAMES[lockedActualThroughMonth - 1]} (Bulan 1..${lockedActualThroughMonth})`
                    : "Belum ada"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#476056]">Bulan Target Impor Baru:</span>
                <span className="font-bold text-[#0F6B4D]">
                  {activeScenario.cutoff_month > lockedActualThroughMonth
                    ? lockedActualThroughMonth + 1 === activeScenario.cutoff_month
                      ? `${MONTH_FULL_NAMES[activeScenario.cutoff_month - 1]} (Bulan ${activeScenario.cutoff_month})`
                      : `${MONTH_FULL_NAMES[lockedActualThroughMonth]} – ${MONTH_FULL_NAMES[activeScenario.cutoff_month - 1]} (Bulan ${lockedActualThroughMonth + 1}..${activeScenario.cutoff_month})`
                    : "Tidak ada (Cut-off masih di bulan terkunci)"}
                </span>
              </div>
              <p className="text-[11px] text-[#5E826E] pt-1 border-t border-[#E4ECE7]">
                Angka pada bulan terkunci di file upload <strong>otomatis diabaikan</strong> — hanya bulan baru yang ditambahkan, lalu ikut dikunci permanen.
              </p>
            </div>

            {activeScenario.cutoff_month <= lockedActualThroughMonth &&
              lockedActualThroughMonth < 12 && (
                <div className="rounded-xl bg-[#FEF7E6] border border-[#F3D99B] p-3 text-xs text-[#7A5200] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Cut-off saat ini masih di{" "}
                    <strong>
                      {activeScenario.cutoff_month <= 0
                        ? "0 (Belum Ada Realisasi)"
                        : MONTH_FULL_NAMES[activeScenario.cutoff_month - 1]}
                    </strong>{" "}
                    {activeScenario.cutoff_month <= 0
                      ? "(majukan ke Januari untuk impor)"
                      : "(sudah terkunci)"}
                    .
                  </span>
                  <button
                    type="button"
                    onClick={() => updateCutoffMonth(lockedActualThroughMonth + 1)}
                    className="px-3 py-1.5 rounded-lg bg-[#0F4C3A] text-white font-semibold hover:bg-[#0A3629]"
                  >
                    Majukan Cut-off ke {lockedActualThroughMonth + 1} —{" "}
                    {MONTH_FULL_NAMES[lockedActualThroughMonth]}
                  </button>
                </div>
              )}

            <div className="border-2 border-dashed border-[#C6DED4] rounded-xl p-6 text-center bg-[#F7FBF9]">
              <Upload className="w-8 h-8 text-[#0F4C3A] mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#153B2F]">
                Pilih file .xlsx atau .csv realisasi
              </p>
              <p className="text-xs text-[#5E826E] mt-1 mb-4">
                Sistem memvalidasi akun GL 8-digit, 12 bulan, dan satuan Rupiah penuh secara atomik.
              </p>
              <input
                type="file"
                accept=".csv,.xlsx"
                disabled={activeScenario.cutoff_month <= lockedActualThroughMonth}
                onChange={handleFileUpload}
                className="block w-full text-xs text-[#476056] disabled:opacity-50 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#0F4C3A] file:text-white hover:file:bg-[#0A3629]"
              />
            </div>

            {importResult && (
              <div
                className={`rounded-lg p-3 text-xs border space-y-2 ${
                  importResult.ok
                    ? "bg-[#E6F5EF] border-[#B2DEC9] text-[#0F6B4D]"
                    : "bg-[#FEF7E6] border-[#F3D99B] text-[#7A5200]"
                }`}
              >
                <div className="font-semibold">{importResult.message}</div>
                {importResult.ignoredSamples.length > 0 && (
                  <div className="bg-white/80 rounded-md p-2.5 border border-[#C6DED4] text-[11px] text-[#375143] space-y-1">
                    <div className="font-bold text-[#0F4C3A]">
                      Bukti Perlindungan Bulan Terkunci (diabaikan meski beda di file):
                    </div>
                    {importResult.ignoredSamples.map((s, idx) => (
                      <div key={idx}>
                        • <strong>{s.item_name}</strong> ({MONTH_NAMES[s.month - 1]}): tetap{" "}
                        <span className="font-mono font-semibold text-[#0F4C3A]">
                          Rp {formatRupiah(s.existingVal)}
                        </span>{" "}
                        (nilai file Rp {formatRupiah(s.fileVal)} diabaikan)
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {importErrors.length > 0 && (
              <div className="rounded-lg bg-[#FEF3F2] border border-[#FECDCA] p-3 text-xs text-[#B42318] max-h-40 overflow-y-auto space-y-1">
                <div className="font-bold">Transaksi dibatalkan — ditemukan {importErrors.length} kesalahan:</div>
                {importErrors.map((err, i) => (
                  <div key={i}>
                    • Baris {err.rowNumber} ({err.field}): {err.message}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="text-xs font-semibold text-[#0F4C3A] hover:underline"
              >
                Unduh Template CSV
              </button>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-4 py-2 rounded-lg bg-[#F0F4F2] text-xs font-semibold text-[#153B2F] hover:bg-[#E2EAE5]"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Setup & Impor Anggaran Awal Tahun (Terpisah + Lock + Tarik dari RKAP Final) */}
      {showBudgetModal && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#DDE5E1] shadow-elevated max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-[#E8EFEA] flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-bold text-[#0B2E24]">
                  Anggaran Awal Tahun (RKAP {activeScenario.year})
                </h3>
                <p className="text-xs text-[#5E826E] mt-0.5">
                  Ditetapkan 1× di awal tahun sebagai pagu tetap (terpisah dari Impor Realisasi bulanan).
                </p>
              </div>
              <button
                onClick={() => setShowBudgetModal(false)}
                className="p-1.5 rounded-lg hover:bg-[#F0F4F2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Lock Governance Banner */}
            <div
              className={`px-6 py-3 border-b flex flex-wrap items-center justify-between gap-3 text-xs ${
                isBudgetLocked
                  ? "bg-[#F3FAF7] border-[#D7EAE3] text-[#0F4C3A]"
                  : "bg-[#FEF7E6] border-[#F3D99B] text-[#7A5200]"
              }`}
            >
              <div className="flex items-center gap-2">
                {isBudgetLocked ? (
                  <Lock className="w-4 h-4 shrink-0" />
                ) : (
                  <Unlock className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {isBudgetLocked ? (
                    <>
                      <strong>Status: Anggaran Terkunci.</strong> Pagu tahunan aman dari perubahan tidak disengaja saat impor realisasi rutin.
                    </>
                  ) : (
                    <>
                      <strong>Status: Anggaran Terbuka untuk Edit / Impor.</strong> Kunci kembali setelah selesai menetapkan pagu awal tahun.
                    </>
                  )}
                </span>
              </div>
              {canEditActiveScenario && (
                <button
                  type="button"
                  onClick={() => toggleBudgetLock(!isBudgetLocked)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors ${
                    isBudgetLocked
                      ? "bg-white border border-[#B0D5C8] text-[#0F4C3A] hover:bg-[#EEF6F3]"
                      : "bg-[#0F4C3A] text-white hover:bg-[#0A3629]"
                  }`}
                >
                  {isBudgetLocked ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      Buka Kunci Anggaran
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Kunci Anggaran
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Tabs */}
            <div className="px-6 pt-3 border-b border-[#E8EFEA] flex flex-wrap gap-1.5 bg-[#FAFCFB]">
              {[
                { id: "manual" as const, label: "Input / Edit Manual", icon: WalletCards },
                { id: "import" as const, label: "Impor Anggaran (3 Kolom)", icon: Upload },
                { id: "rkap" as const, label: "Tarik dari RKAP Final", icon: ArrowRightLeft },
              ].map((t) => {
                const Icon = t.icon;
                const active = budgetModalTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBudgetModalTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors rounded-t-lg ${
                      active
                        ? "border-[#0F4C3A] text-[#0F4C3A] bg-white"
                        : "border-transparent text-[#5E826E] hover:text-[#0F4C3A]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Tab Content */}
            <div className="p-6 overflow-y-auto flex-1 space-y-4">
              {/* TAB 1: MANUAL INPUT */}
              {budgetModalTab === "manual" && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="relative flex-1 min-w-[220px]">
                      <Search className="w-3.5 h-3.5 text-[#6D8579] absolute left-3 top-2.5" />
                      <input
                        type="text"
                        placeholder="Cari pos anggaran atau kode GL..."
                        value={budgetSearch}
                        onChange={(e) => setBudgetSearch(e.target.value)}
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#CFDAD4] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
                      />
                    </div>
                    <div className="text-xs text-[#476056]">
                      Total Anggaran Tahunan:{" "}
                      <strong className="font-mono-num text-[#0F4C3A]">
                        Rp {formatRupiah(totalAnnualBudget)}
                      </strong>
                    </div>
                  </div>

                  <div className="border border-[#DDE5E1] rounded-xl overflow-hidden">
                    <table className="w-full text-xs border-collapse">
                      <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                        <tr>
                          <th className="py-2 px-3 text-left">GL</th>
                          <th className="py-2 px-3 text-left">Pos Anggaran</th>
                          <th className="py-2 px-3 text-left">Metode</th>
                          <th className="py-2 px-3 text-right">Anggaran Tahunan (Rp)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EDF2EF]">
                        {plBudgetItems.map((item) => (
                          <tr key={item.id} className="hover:bg-[#FAFDFB]">
                            <td className="py-2 px-3 font-mono text-[11px] text-[#5E826E]">
                              {item.debit_account ?? "-"}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-medium text-[#0F241D]">{item.item_name}</div>
                              <div className="text-[10.5px] text-[#6D8579]">{item.category}</div>
                            </td>
                            <td className="py-2 px-3 text-[11px] text-[#476056]">
                              {METHOD_LABELS[item.projection_method]}
                            </td>
                            <td className="py-2 px-3 text-right">
                              <input
                                type="number"
                                step="10000"
                                disabled={!canEditActiveScenario || isBudgetLocked}
                                value={Math.round(item.annual_budget)}
                                onChange={(e) => {
                                  const num = Number(e.target.value);
                                  if (Number.isFinite(num)) {
                                    updateLineItemAnnualBudget(item.id, num);
                                  }
                                }}
                                className="w-36 text-right font-mono-num text-xs rounded-md border border-[#CFDAD4] px-2 py-1 text-[#0F241D] bg-white disabled:bg-[#F5F8F6] disabled:text-[#5E826E] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {/* TAB 2: IMPORT 3-COLUMN BUDGET */}
              {budgetModalTab === "import" && (
                <div className="space-y-4">
                  <div className="border-2 border-dashed border-[#C6DED4] rounded-xl p-6 text-center bg-[#F7FBF9]">
                    <Upload className="w-8 h-8 text-[#0F4C3A] mx-auto mb-2" />
                    <p className="text-sm font-semibold text-[#153B2F]">
                      Upload file Anggaran Awal Tahun (.xlsx atau .csv)
                    </p>
                    <p className="text-xs text-[#5E826E] mt-1 mb-4">
                      Format khusus <strong>3 kolom</strong>:{" "}
                      <code className="font-mono text-[#0F4C3A]">
                        account_code, item_name, annual_budget
                      </code>{" "}
                      dalam Rupiah penuh. Tidak mengubah realisasi bulanan.
                    </p>
                    <input
                      type="file"
                      accept=".csv,.xlsx"
                      disabled={!canEditActiveScenario || isBudgetLocked}
                      onChange={handleBudgetFileUpload}
                      className="block w-full text-xs text-[#476056] disabled:opacity-50 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#0F4C3A] file:text-white hover:file:bg-[#0A3629]"
                    />
                    {isBudgetLocked && (
                      <p className="text-[11px] text-[#9A6700] mt-3 font-medium">
                        Klik <strong>Buka Kunci Anggaran</strong> pada bilah atas terlebih dahulu untuk mengaktifkan upload.
                      </p>
                    )}
                  </div>

                  {budgetImportSuccess && (
                    <div className="rounded-lg bg-[#E6F5EF] border border-[#B2DEC9] p-3 text-xs text-[#0F6B4D] flex items-center justify-between gap-3">
                      <span>{budgetImportSuccess}</span>
                      {!isBudgetLocked && canEditActiveScenario && (
                        <button
                          type="button"
                          onClick={() => toggleBudgetLock(true)}
                          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0F4C3A] text-white font-semibold hover:bg-[#0A3629]"
                        >
                          <Lock className="w-3 h-3" />
                          Kunci Sekarang
                        </button>
                      )}
                    </div>
                  )}

                  {budgetImportErrors.length > 0 && (
                    <div className="rounded-lg bg-[#FEF3F2] border border-[#FECDCA] p-3 text-xs text-[#B42318] max-h-40 overflow-y-auto space-y-1">
                      <div className="font-bold">
                        Impor anggaran dibatalkan — ditemukan {budgetImportErrors.length} kesalahan:
                      </div>
                      {budgetImportErrors.map((err, i) => (
                        <div key={i}>
                          • Baris {err.rowNumber} ({err.field}): {err.message}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={handleDownloadBudgetTemplate}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F4C3A] hover:underline"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Unduh Template Anggaran (.csv — terisi pos saat ini)
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 3: TARIK OTOMATIS DARI RKAP FINAL */}
              {budgetModalTab === "rkap" && (
                <div className="space-y-4">
                  <div className="rounded-xl bg-[#F5F8F6] border border-[#DDE5E1] p-4 text-xs text-[#375143] space-y-1">
                    <div className="font-bold text-[#0B2E24]">
                      Tarik Otomatis Anggaran dari RKAP Final (Tahun Berikutnya)
                    </div>
                    <p>
                      Begitu skenario <strong>RKAP</strong> difinalisasi di Menu RKAP, seluruh total 12 bulannya dapat langsung ditarik menjadi kolom{" "}
                      <strong>Anggaran (Rp)</strong> yang terkunci pada skenario <strong>Prognosa</strong> tahun tersebut — tanpa input ulang manual.
                    </p>
                  </div>

                  {rkapSyncMessage && (
                    <div
                      className={`rounded-lg p-3 border text-xs flex items-center gap-2 ${
                        rkapSyncMessage.ok
                          ? "bg-[#E6F5EF] border-[#B2DEC9] text-[#0F6B4D]"
                          : "bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]"
                      }`}
                    >
                      {rkapSyncMessage.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                      )}
                      <span>{rkapSyncMessage.text}</span>
                    </div>
                  )}

                  <div className="divide-y divide-[#EDF2EF] border border-[#DDE5E1] rounded-xl overflow-hidden">
                    {rkapScenarios.map((rkap) => {
                      const isFinal = rkap.status === "FINAL";
                      const existingTarget = scenarios.find(
                        (s) => s.type === "PROGNOSA" && s.year === rkap.year
                      );
                      return (
                        <div
                          key={rkap.id}
                          className="p-4 flex flex-wrap items-center justify-between gap-3 bg-white"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-[#0B2E24]">
                                {rkap.name}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                                  isFinal
                                    ? "bg-[#E6F5EF] text-[#0F6B4D]"
                                    : "bg-[#FEF7E6] text-[#9A6700]"
                                }`}
                              >
                                {isFinal ? "FINAL (Siap Ditarik)" : "DRAFT (Belum Final)"}
                              </span>
                            </div>
                            <p className="text-xs text-[#5E826E] mt-0.5">
                              {existingTarget
                                ? `Target sudah ada: ${existingTarget.name} (akan menyinkronkan ulang Anggaran & menguncinya).`
                                : `Akan membuat & membuka skenario baru: Prognosa ${rkap.year} (Baseline RKAP ${rkap.year}).`}
                            </p>
                          </div>

                          {isFinal ? (
                            <button
                              type="button"
                              onClick={() => {
                                handlePullFromFinalRkap(rkap.id);
                                setShowBudgetModal(false);
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629] shadow-sm"
                            >
                              <ArrowRightLeft className="w-3.5 h-3.5" />
                              Tarik ke Prognosa {rkap.year}
                            </button>
                          ) : (
                            <Link
                              href="/rkap"
                              onClick={() => setShowBudgetModal(false)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#EEF6F3] text-[#0F4C3A] border border-[#B0D5C8] text-xs font-semibold hover:bg-[#D7EAE3]"
                            >
                              Buka & Finalisasi RKAP {rkap.year}
                            </Link>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 border-t border-[#E8EFEA] bg-[#FAFCFB] flex items-center justify-between text-xs text-[#5E826E]">
              <span>
                Perubahan Anggaran otomatis menghitung ulang pos bertipe{" "}
                <strong className="text-[#0F4C3A]">Sisa Anggaran / (12-n)</strong>.
              </span>
              <button
                type="button"
                onClick={() => setShowBudgetModal(false)}
                className="px-4 py-2 rounded-lg bg-[#0F4C3A] text-white font-semibold hover:bg-[#0A3629]"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
