"use client";

import React, { useMemo, useState } from "react";
import { Search, AlertTriangle, CheckCircle2 } from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import { MONTH_NAMES } from "@/lib/types/finance";
import { formatCompactRupiah, formatRupiah } from "@/lib/utils/format";

export default function LedgerPage() {
  const { activeScenario, activeResult } = useFinance();
  const [viewTab, setViewTab] = useState<"TB" | "DETIL_LR">("TB");
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<"ALL" | "NERACA" | "PL" | "UNMAPPED">("ALL");

  const filteredTB = useMemo(() => {
    return activeResult.trialBalance.filter((row) => {
      if (filterType === "NERACA" && row.statement_type !== "NERACA") return false;
      if (filterType === "PL" && row.statement_type !== "PL") return false;
      if (filterType === "UNMAPPED" && !row.is_unmapped) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          row.account_code.includes(q) ||
          row.account_name.toLowerCase().includes(q) ||
          (row.report_line ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeResult.trialBalance, filterType, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0B2E24]">Trial Balance & Detil Laba Rugi</h1>
          <p className="text-sm text-[#476056] mt-0.5">
            Akun GL 8-digit hasil posting otomatis Debet & Kredit ({activeScenario.name}, satuan Rupiah penuh).
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-white border border-[#DDE5E1] p-1">
          <button
            type="button"
            onClick={() => setViewTab("TB")}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
              viewTab === "TB" ? "bg-[#0F4C3A] text-white" : "text-[#476056] hover:text-[#0F4C3A]"
            }`}
          >
            Trial Balance (GL 8-Digit)
          </button>
          <button
            type="button"
            onClick={() => setViewTab("DETIL_LR")}
            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
              viewTab === "DETIL_LR" ? "bg-[#0F4C3A] text-white" : "text-[#476056] hover:text-[#0F4C3A]"
            }`}
          >
            Detil Laba Rugi
          </button>
        </div>
      </div>

      {viewTab === "TB" ? (
        <>
          {/* Filter Bar */}
          <div className="bg-white rounded-xl border border-[#DDE5E1] p-4 shadow-card flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative min-w-[260px] flex-1 max-w-md">
                <Search className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari kode GL 8-digit, nama akun, atau pos laporan..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#CFDAD4] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
                />
              </div>

              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as typeof filterType)}
                className="text-xs font-semibold text-[#153B2F] bg-[#F5F8F6] border border-[#CFDAD4] rounded-lg px-3 py-2"
              >
                <option value="ALL">Semua Kategori ({activeResult.trialBalance.length})</option>
                <option value="NERACA">Akun Neraca</option>
                <option value="PL">Akun Laba Rugi</option>
                <option value="UNMAPPED">
                  Akun Belum Termapping ({activeResult.unmappedAccounts.length})
                </option>
              </select>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${
                activeResult.unmappedAccounts.length === 0
                  ? "bg-[#E6F5EF] text-[#0F6B4D]"
                  : "bg-[#FEF7E6] text-[#9A6700]"
              }`}
            >
              {activeResult.unmappedAccounts.length === 0 ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Semua Akun GL Termapping
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {activeResult.unmappedAccounts.length} Akun Belum Termapping
                </>
              )}
            </div>
          </div>

          {/* TB Table */}
          <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                  <tr>
                    <th className="py-2.5 px-3 text-left font-semibold">Akun GL 8-Digit</th>
                    <th className="py-2.5 px-3 text-left font-semibold">Pos Laporan</th>
                    <th className="py-2.5 px-3 text-right font-semibold">Saldo Awal (Rp)</th>
                    <th className="py-2.5 px-2.5 text-right font-semibold">Sep</th>
                    <th className="py-2.5 px-2.5 text-right font-semibold">Okt</th>
                    <th className="py-2.5 px-2.5 text-right font-semibold">Nov</th>
                    <th className="py-2.5 px-2.5 text-right font-semibold">Des</th>
                    <th className="py-2.5 px-3 text-right font-bold">Saldo Akhir (Rp)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF2EF]">
                  {filteredTB.map((row) => (
                    <tr
                      key={row.account_code}
                      className={`hover:bg-[#FAFDFB] ${row.is_unmapped ? "bg-[#FFF9EB]" : ""}`}
                    >
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono font-semibold text-[#0F4C3A] mr-2">
                          {row.account_code}
                        </span>
                        <span className="text-[#0F241D]">{row.account_name}</span>
                      </td>
                      <td className="py-2.5 px-3">
                        {row.report_line ? (
                          <span className="text-[#476056]">{row.report_line}</span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-[#FEF3F2] text-[#B42318]">
                            Belum Termapping
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#476056]">
                        {formatRupiah(row.opening_balance)}
                      </td>
                      {[8, 9, 10, 11].map((mIdx) => (
                        <td key={mIdx} className="py-2.5 px-2.5 text-right font-mono-num text-[#375143]">
                          {formatCompactRupiah(row.monthly_mutations[mIdx] ?? 0)}
                        </td>
                      ))}
                      <td
                        className={`py-2.5 px-3 text-right font-mono-num font-bold ${
                          row.closing_balance < 0 ? "text-[#B42318]" : "text-[#0B2E24]"
                        }`}
                      >
                        {formatRupiah(row.closing_balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* DETIL LR TAB */
        <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#F5F8F6] border-b border-[#DDE5E1] text-[#375143] uppercase">
                <tr>
                  <th className="py-2.5 px-4 text-left font-semibold">Kategori Detil LR</th>
                  {MONTH_NAMES.map((m) => (
                    <th key={m} className="py-2.5 px-2 text-right font-semibold">
                      {m}
                    </th>
                  ))}
                  <th className="py-2.5 px-4 text-right font-bold">Total (Rp)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2EF]">
                {activeResult.detilLR.map((row) => (
                  <tr key={row.category} className="hover:bg-[#FAFDFB]">
                    <td className="py-2.5 px-4 font-semibold text-[#0F241D] whitespace-nowrap">
                      {row.category}
                    </td>
                    {row.monthly.map((v, idx) => (
                      <td key={idx} className="py-2.5 px-2 text-right font-mono-num text-[#375143]">
                        {formatCompactRupiah(v)}
                      </td>
                    ))}
                    <td className="py-2.5 px-4 text-right font-mono-num font-bold text-[#0F4C3A]">
                      {formatRupiah(row.total)}
                    </td>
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
