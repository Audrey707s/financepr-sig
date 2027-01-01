"use client";

import React, { useState } from "react";
import { Download, FileSpreadsheet, ShieldAlert, CheckCircle2, Clock } from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import { MONTH_FULL_NAMES } from "@/lib/types/finance";

export default function ExportPage() {
  const {
    scenarios,
    progEngineInput,
    rkapEngineInput,
    exportLogs,
    recordExportLog,
    currentUser,
    canExport,
  } = useFinance();

  const progScenario = scenarios.find((s) => s.type === "PROGNOSA") ?? scenarios[0];
  const rkapScenario = scenarios.find((s) => s.type === "RKAP") ?? scenarios[1] ?? scenarios[0];

  const [progSheets, setProgSheets] = useState<string[]>(["ALL"]);
  const [rkapSheets, setRkapSheets] = useState<string[]>(["ALL"]);
  const [loadingType, setLoadingType] = useState<"PROGNOSA" | "RKAP" | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const toggleSheet = (
    list: string[],
    setList: React.Dispatch<React.SetStateAction<string[]>>,
    sheet: string
  ) => {
    setList(list.includes(sheet) ? list.filter((s) => s !== sheet) : [...list, sheet]);
  };

  const handleExport = async (type: "PROGNOSA" | "RKAP") => {
    if (!canExport) return;
    const sheets = type === "PROGNOSA" ? progSheets : rkapSheets;
    if (sheets.length === 0) {
      setFeedback({ ok: false, text: "Pilih minimal satu lembar kerja untuk diekspor." });
      return;
    }

    setLoadingType(type);
    setFeedback(null);

    try {
      const targetScenario = type === "PROGNOSA" ? progScenario : rkapScenario;
      const engineInput = type === "PROGNOSA" ? progEngineInput : rkapEngineInput;

      const res = await fetch("/api/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          engineInput,
          sheets,
          actorRole: currentUser.role,
          actorName: currentUser.name,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        setFeedback({ ok: false, text: err.error ?? "Gagal menyusun file Excel." });
        return;
      }

      const defaultName =
        type === "PROGNOSA"
          ? `Prognosa_${targetScenario.year}_CutOff_${targetScenario.cutoff_month <= 0 ? "0" : MONTH_FULL_NAMES[targetScenario.cutoff_month - 1]}.xlsx`
          : `RKAP_${targetScenario.year}.xlsx`;

      const fileName = res.headers.get("X-Export-Filename") ?? defaultName;
      const sha256 = res.headers.get("X-Artifact-SHA256");
      const formulaCount = Number(res.headers.get("X-Artifact-Formula-Count") ?? 0);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);

      recordExportLog({
        scenario_id: targetScenario.id,
        export_type: type,
        file_name: fileName,
        sheets_included: sheets,
        sha256,
        formula_count: formulaCount,
        created_by_name: currentUser.name,
      });

      setFeedback({
        ok: true,
        text: `File ${fileName} berhasil disusun (${formulaCount} sel formula hidup, 0 external links, SHA-256: ${sha256?.slice(0, 12) ?? "-"}).`,
      });
    } finally {
      setLoadingType(null);
    }
  };

  const progFilePreview = `Prognosa_${progScenario.year}_CutOff_${
    progScenario.cutoff_month <= 0
      ? "0"
      : MONTH_FULL_NAMES[progScenario.cutoff_month - 1]
  }.xlsx`;
  const rkapFilePreview = `RKAP_${rkapScenario.year}.xlsx`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0B2E24]">Pusat Export Excel</h1>
        <p className="text-sm text-[#476056] mt-0.5">
          Unduh file workbook <code className="font-mono">.xlsx</code> terpisah untuk PROGNOSA dan RKAP dengan struktur lembar PL, CF, Neraca, Kertas Kerja, dan TB.
        </p>
      </div>

      {!canExport && (
        <div className="rounded-xl bg-[#FEF3F2] border border-[#FECDCA] p-4 text-sm text-[#B42318] flex items-center gap-3">
          <ShieldAlert className="w-5 h-5 shrink-0" />
          <span>
            <strong>Akses Terbatas:</strong> Role <strong>Spectator</strong> hanya dapat melihat laporan dan tidak memiliki izin untuk mengunduh file Excel.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl px-4 py-3 border text-xs flex items-center gap-2 ${
            feedback.ok
              ? "bg-[#E6F5EF] border-[#B2DEC9] text-[#0F6B4D]"
              : "bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]"
          }`}
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Two Separate Export Cards (Blueprint Table 19) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Export PROGNOSA Card */}
        <div className="bg-white rounded-xl border border-[#DDE5E1] p-6 shadow-card space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#EEF6F3] text-[#0F4C3A]">
                PROGNOSA
              </span>
              <h2 className="text-lg font-bold text-[#0B2E24] mt-2">Export File PROGNOSA</h2>
              <p className="text-xs font-mono text-[#5E826E] mt-1">{progFilePreview}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#EEF6F3] flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5 text-[#0F4C3A]" />
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-[#476056] mb-2">Lembar Kerja:</div>
            <div className="flex flex-wrap gap-2">
              {["ALL", "PL", "CF", "Neraca", "Prog", "TB", "Bunga_Funding", "Kontrol"].map((s) => (
                <label
                  key={s}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5F8F6] border border-[#DDE5E1] text-xs font-medium cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={progSheets.includes(s)}
                    onChange={() => toggleSheet(progSheets, setProgSheets, s)}
                    className="accent-[#0F4C3A]"
                  />
                  {s}
                </label>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={!canExport || loadingType !== null}
            onClick={() => handleExport("PROGNOSA")}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A3629] disabled:opacity-50 transition-colors"
          >
            <Download className="w-4 h-4" />
            {loadingType === "PROGNOSA" ? "Menyusun Workbook..." : "Generate dan Unduh Prognosa"}
          </button>
        </div>

        {/* Export RKAP Card */}
        <div className="bg-white rounded-xl border border-[#DDE5E1] p-6 shadow-card space-y-4">
          <div className="flex items-start justify-between">
            <div>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#EEF6F3] text-[#0F4C3A]">
                RKAP
              </span>
              <h2 className="text-lg font-bold text-[#0B2E24] mt-2">Export File RKAP</h2>
              <p className="text-xs font-mono text-[#5E826E] mt-1">{rkapFilePreview}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#EEF6F3] flex items-center justify-center">
              <FileSpreadsheet className="w-5 h-5 text-[#0F4C3A]" />
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-[#476056] mb-2">Lembar Kerja:</div>
            <div className="flex flex-wrap gap-2">
              {["ALL", "PL", "CF", "Neraca", "RKAP", "TB", "Bunga_Funding", "Kontrol"].map((s) => (
                <label
                  key={s}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5F8F6] border border-[#DDE5E1] text-xs font-medium cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={rkapSheets.includes(s)}
                    onChange={() => toggleSheet(rkapSheets, setRkapSheets, s)}
                    className="accent-[#0F4C3A]"
                  />
                  {s}
                </label>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={!canExport || loadingType !== null}
            onClick={() => handleExport("RKAP")}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A3629] disabled:opacity-50 transition-colors"
          >
            <Download className="w-4 h-4" />
            {loadingType === "RKAP" ? "Menyusun Workbook..." : "Generate dan Unduh RKAP"}
          </button>
        </div>
      </div>

      {/* Export History */}
      <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#EDF2EF] flex items-center gap-2">
          <Clock className="w-4 h-4 text-[#0F4C3A]" />
          <h3 className="text-sm font-bold text-[#0B2E24]">Riwayat Export</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
              <tr>
                <th className="py-2.5 px-4 text-left font-semibold">Nama Berkas</th>
                <th className="py-2.5 px-4 text-left font-semibold">Tipe</th>
                <th className="py-2.5 px-4 text-left font-semibold">Lembar</th>
                <th className="py-2.5 px-4 text-left font-semibold">Dibuat Oleh</th>
                <th className="py-2.5 px-4 text-right font-semibold">Waktu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF2EF]">
              {exportLogs.map((log) => (
                <tr key={log.id} className="hover:bg-[#FAFDFB]">
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#0F4C3A]">
                    {log.file_name}
                  </td>
                  <td className="py-2.5 px-4">
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#EEF6F3] text-[#0F4C3A]">
                      {log.export_type}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-[#476056]">
                    {log.sheets_included.join(", ")}
                  </td>
                  <td className="py-2.5 px-4 text-[#0F241D]">{log.created_by_name}</td>
                  <td className="py-2.5 px-4 text-right font-mono-num text-[#5E826E]">
                    {new Date(log.created_at).toLocaleString("id-ID")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
