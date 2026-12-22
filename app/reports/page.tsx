"use client";

import React, { useState } from "react";
import { X, CheckCircle2, AlertTriangle, Search } from "lucide-react";
import { useFinance } from "@/components/providers/FinanceProvider";
import { MONTH_NAMES, type StatementLine } from "@/lib/types/finance";
import { formatMillions, formatRupiah } from "@/lib/utils/format";

export default function ReportsPage() {
  const { activeScenario, activeResult, activeLineItems, prog2026Result, rkap2027Result } =
    useFinance();

  const [tab, setTab] = useState<"PL" | "CF" | "NERACA">("PL");
  const [drillLine, setDrillLine] = useState<StatementLine | null>(null);

  const drillSourceItems = drillLine?.sourceItemIds
    ? activeLineItems.filter((li) => drillLine.sourceItemIds?.includes(li.id))
    : [];

  const drillGlRows = drillLine?.glAccounts
    ? activeResult.trialBalance.filter((tb) => drillLine.glAccounts?.includes(tb.account_code))
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0B2E24]">Laporan Keuangan</h1>
          <p className="text-sm text-[#476056] mt-0.5">
            Mode: <strong>{activeScenario.name}</strong> • Seluruh angka disajikan dalam <strong>Jutaan Rupiah</strong> (klik baris untuk drill-down ke pos sumber & akun GL).
          </p>
        </div>

        <div className="inline-flex rounded-lg bg-white border border-[#DDE5E1] p-1">
          {(["PL", "CF", "NERACA"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-4 py-1.5 rounded-md text-xs font-semibold transition-all ${
                tab === t ? "bg-[#0F4C3A] text-white" : "text-[#476056] hover:text-[#0F4C3A]"
              }`}
            >
              {t === "PL" ? "Laba Rugi (PL)" : t === "CF" ? "Arus Kas (CF)" : "Neraca"}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: PROFIT & LOSS */}
      {tab === "PL" && (
        <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-[#0F4C3A] text-white text-xs uppercase">
                <tr>
                  <th className="py-3 px-4 text-left font-semibold">Uraian (Jutaan Rupiah)</th>
                  <th className="py-3 px-4 text-right font-semibold">
                    {activeScenario.type} {activeScenario.year}
                  </th>
                  <th className="py-3 px-4 text-right font-semibold">
                    {activeScenario.type === "PROGNOSA" ? "RKAP 2027" : "Prognosa 2026"}
                  </th>
                  <th className="py-3 px-4 text-center font-semibold">Drill-down</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2EF]">
                {activeResult.pl.lines.map((line) => {
                  const otherLines =
                    activeScenario.type === "PROGNOSA"
                      ? rkap2027Result.pl.lines
                      : prog2026Result.pl.lines;
                  const compVal =
                    otherLines.find((l) => l.key === line.key)?.amountMillions ?? 0;
                  const canDrill =
                    (line.sourceItemIds?.length ?? 0) > 0 || (line.glAccounts?.length ?? 0) > 0;

                  return (
                    <tr
                      key={line.key}
                      onClick={() => canDrill && setDrillLine(line)}
                      className={`${
                        line.isTotal
                          ? "bg-[#D7EAE3]/60 font-bold text-[#0B2E24]"
                          : line.isSubtotal
                            ? "bg-[#F5F8F6] font-semibold text-[#153B2F]"
                            : "hover:bg-[#FAFDFB]"
                      } ${canDrill ? "cursor-pointer" : ""}`}
                    >
                      <td className={`py-2.5 px-4 ${line.indent ? "pl-8" : ""}`}>
                        {line.label}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num ${
                          line.amountMillions < 0 ? "text-[#B42318]" : ""
                        }`}
                      >
                        {formatMillions(line.amountMillions, 2)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono-num text-[#476056] ${
                          compVal < 0 ? "text-[#B42318]/80" : ""
                        }`}
                      >
                        {formatMillions(compVal, 2)}
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        {canDrill && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F4C3A] hover:underline">
                            <Search className="w-3 h-3" /> Detail
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CASH FLOW */}
      {tab === "CF" && (
        <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-[#0F4C3A] text-white uppercase">
                <tr>
                  <th className="py-3 px-3 text-left font-semibold min-w-[210px]">
                    Arus Kas (Jutaan Rp)
                  </th>
                  {MONTH_NAMES.map((m) => (
                    <th key={m} className="py-3 px-2 text-right font-semibold">
                      {m}
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right font-bold">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF2EF]">
                <tr className="bg-[#F5F8F6] font-bold text-[#0F4C3A]">
                  <td colSpan={14} className="py-2 px-3">
                    Cash Flow from Operation
                  </td>
                </tr>
                {[...activeResult.cf.operatingReceipt, ...activeResult.cf.operatingDisbursement].map(
                  (line) => (
                    <tr
                      key={line.key}
                      onClick={() => setDrillLine(line)}
                      className="hover:bg-[#FAFDFB] cursor-pointer"
                    >
                      <td className="py-2 px-3 pl-6 text-[#153B2F]">{line.label}</td>
                      {(line.monthlyMillions ?? []).map((v, i) => (
                        <td
                          key={i}
                          className={`py-2 px-2 text-right font-mono-num ${
                            v < 0 ? "text-[#B42318]" : "text-[#0F241D]"
                          }`}
                        >
                          {formatMillions(v, 1)}
                        </td>
                      ))}
                      <td className="py-2 px-3 text-right font-mono-num font-semibold">
                        {formatMillions(line.amountMillions, 2)}
                      </td>
                    </tr>
                  )
                )}
                <tr className="bg-[#EEF6F3] font-bold">
                  <td className="py-2 px-3">Net Operating Cash Flow</td>
                  {activeResult.cf.totalOperating.map((v, i) => (
                    <td key={i} className="py-2 px-2 text-right font-mono-num">
                      {formatMillions(v, 1)}
                    </td>
                  ))}
                  <td className="py-2 px-3 text-right font-mono-num">
                    {formatMillions(activeResult.cf.annualOperating, 2)}
                  </td>
                </tr>

                <tr className="bg-[#F5F8F6] font-bold text-[#0F4C3A]">
                  <td colSpan={14} className="py-2 px-3">
                    Cash Flow from Investment
                  </td>
                </tr>
                {activeResult.cf.investingLines.map((line) => (
                  <tr
                    key={line.key}
                    onClick={() => setDrillLine(line)}
                    className="hover:bg-[#FAFDFB] cursor-pointer"
                  >
                    <td className="py-2 px-3 pl-6 text-[#153B2F]">{line.label}</td>
                    {(line.monthlyMillions ?? []).map((v, i) => (
                      <td key={i} className="py-2 px-2 text-right font-mono-num text-[#B42318]">
                        {formatMillions(v, 1)}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right font-mono-num font-semibold">
                      {formatMillions(line.amountMillions, 2)}
                    </td>
                  </tr>
                ))}

                <tr className="bg-[#F5F8F6] font-bold text-[#0F4C3A]">
                  <td colSpan={14} className="py-2 px-3">
                    Cash Flow from Financing
                  </td>
                </tr>
                {activeResult.cf.financingLines.map((line) => (
                  <tr
                    key={line.key}
                    onClick={() => setDrillLine(line)}
                    className="hover:bg-[#FAFDFB] cursor-pointer"
                  >
                    <td className="py-2 px-3 pl-6 text-[#153B2F]">{line.label}</td>
                    {(line.monthlyMillions ?? []).map((v, i) => (
                      <td key={i} className="py-2 px-2 text-right font-mono-num text-[#0F6B4D]">
                        {formatMillions(v, 1)}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right font-mono-num font-semibold">
                      {formatMillions(line.amountMillions, 2)}
                    </td>
                  </tr>
                ))}

                <tr className="bg-[#EEF6F3] font-semibold">
                  <td className="py-2 px-3">Surplus (Deficit)</td>
                  {activeResult.cf.surplusDeficit.map((v, i) => (
                    <td
                      key={i}
                      className={`py-2 px-2 text-right font-mono-num ${
                        v < 0 ? "text-[#B42318]" : "text-[#0F6B4D]"
                      }`}
                    >
                      {formatMillions(v, 1)}
                    </td>
                  ))}
                  <td className="py-2 px-3 text-right font-mono-num font-bold">
                    {formatMillions(activeResult.cf.annualSurplusDeficit, 2)}
                  </td>
                </tr>
                <tr className="bg-[#D7EAE3] font-bold text-[#0B2E24]">
                  <td className="py-2.5 px-3">Ending Cash Balance</td>
                  {activeResult.cf.endingBalance.map((v, i) => (
                    <td key={i} className="py-2.5 px-2 text-right font-mono-num">
                      {formatMillions(v, 1)}
                    </td>
                  ))}
                  <td className="py-2.5 px-3 text-right font-mono-num text-[#0F4C3A]">
                    {formatMillions(activeResult.cf.yearEndCash, 2)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: NERACA (BALANCE SHEET) */}
      {tab === "NERACA" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* ASET */}
            <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden">
              <div className="bg-[#0F4C3A] text-white px-4 py-3 text-xs font-bold uppercase tracking-wider">
                ASET (Jutaan Rupiah)
              </div>
              <table className="w-full text-sm">
                <tbody className="divide-y divide-[#EDF2EF]">
                  <tr className="bg-[#F5F8F6] font-bold text-xs text-[#0F4C3A] uppercase">
                    <td colSpan={2} className="py-2 px-4">Aset Lancar</td>
                  </tr>
                  {activeResult.neraca.asetLancar.map((l) => (
                    <tr
                      key={l.key}
                      onClick={() => setDrillLine(l)}
                      className="hover:bg-[#FAFDFB] cursor-pointer"
                    >
                      <td className="py-2 px-4 pl-6">{l.label}</td>
                      <td className="py-2 px-4 text-right font-mono-num">{formatMillions(l.amountMillions, 2)}</td>
                    </tr>
                  ))}
                  <tr className="bg-[#EEF6F3] font-semibold">
                    <td className="py-2 px-4">Jumlah Aset Lancar</td>
                    <td className="py-2 px-4 text-right font-mono-num">{formatMillions(activeResult.neraca.totalAsetLancar, 2)}</td>
                  </tr>

                  <tr className="bg-[#F5F8F6] font-bold text-xs text-[#0F4C3A] uppercase">
                    <td colSpan={2} className="py-2 px-4">Aset Tetap</td>
                  </tr>
                  {activeResult.neraca.asetTetap.map((l) => (
                    <tr
                      key={l.key}
                      onClick={() => setDrillLine(l)}
                      className="hover:bg-[#FAFDFB] cursor-pointer"
                    >
                      <td className="py-2 px-4 pl-6">{l.label}</td>
                      <td className="py-2 px-4 text-right font-mono-num">{formatMillions(l.amountMillions, 2)}</td>
                    </tr>
                  ))}
                  <tr className="bg-[#EEF6F3] font-semibold">
                    <td className="py-2 px-4">Jumlah Aset Tetap</td>
                    <td className="py-2 px-4 text-right font-mono-num">{formatMillions(activeResult.neraca.totalAsetTetap, 2)}</td>
                  </tr>

                  <tr className="bg-[#F5F8F6] font-bold text-xs text-[#0F4C3A] uppercase">
                    <td colSpan={2} className="py-2 px-4">Aset Lain-lain</td>
                  </tr>
                  {activeResult.neraca.asetLainLain.map((l) => (
                    <tr
                      key={l.key}
                      onClick={() => setDrillLine(l)}
                      className="hover:bg-[#FAFDFB] cursor-pointer"
                    >
                      <td className="py-2 px-4 pl-6">{l.label}</td>
                      <td className="py-2 px-4 text-right font-mono-num">{formatMillions(l.amountMillions, 2)}</td>
                    </tr>
                  ))}
                  <tr className="bg-[#EEF6F3] font-semibold">
                    <td className="py-2 px-4">Jumlah Aset Lain-lain</td>
                    <td className="py-2 px-4 text-right font-mono-num">{formatMillions(activeResult.neraca.totalAsetLainLain, 2)}</td>
                  </tr>

                  <tr className="bg-[#D7EAE3] font-bold text-[#0B2E24]">
                    <td className="py-3 px-4">JUMLAH ASET</td>
                    <td className="py-3 px-4 text-right font-mono-num">{formatMillions(activeResult.neraca.totalAset, 2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* LIABILITAS & EKUITAS */}
            <div className="bg-white rounded-xl border border-[#DDE5E1] shadow-card overflow-hidden flex flex-col justify-between">
              <div>
                <div className="bg-[#0F4C3A] text-white px-4 py-3 text-xs font-bold uppercase tracking-wider">
                  LIABILITAS & EKUITAS (Jutaan Rupiah)
                </div>
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-[#EDF2EF]">
                    <tr className="bg-[#F5F8F6] font-bold text-xs text-[#0F4C3A] uppercase">
                      <td colSpan={2} className="py-2 px-4">Liabilitas Lancar</td>
                    </tr>
                    {activeResult.neraca.liabilitasLancar.map((l) => (
                      <tr
                        key={l.key}
                        onClick={() => setDrillLine(l)}
                        className="hover:bg-[#FAFDFB] cursor-pointer"
                      >
                        <td className="py-2 px-4 pl-6">{l.label}</td>
                        <td className="py-2 px-4 text-right font-mono-num">{formatMillions(l.amountMillions, 2)}</td>
                      </tr>
                    ))}
                    <tr className="bg-[#EEF6F3] font-semibold">
                      <td className="py-2 px-4">Jumlah Liabilitas Lancar</td>
                      <td className="py-2 px-4 text-right font-mono-num">{formatMillions(activeResult.neraca.totalLiabilitasLancar, 2)}</td>
                    </tr>

                    <tr className="bg-[#F5F8F6] font-bold text-xs text-[#0F4C3A] uppercase">
                      <td colSpan={2} className="py-2 px-4">Ekuitas</td>
                    </tr>
                    {activeResult.neraca.ekuitas.map((l) => (
                      <tr
                        key={l.key}
                        onClick={() => setDrillLine(l)}
                        className="hover:bg-[#FAFDFB] cursor-pointer"
                      >
                        <td className="py-2 px-4 pl-6">{l.label}</td>
                        <td
                          className={`py-2 px-4 text-right font-mono-num ${
                            l.amountMillions < 0 ? "text-[#B42318]" : ""
                          }`}
                        >
                          {formatMillions(l.amountMillions, 2)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-[#EEF6F3] font-semibold">
                      <td className="py-2 px-4">Jumlah Ekuitas</td>
                      <td className="py-2 px-4 text-right font-mono-num">{formatMillions(activeResult.neraca.totalEkuitas, 2)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div>
                <div className="bg-[#D7EAE3] font-bold text-[#0B2E24] px-4 py-3 flex items-center justify-between text-sm">
                  <span>JUMLAH LIABILITAS & EKUITAS</span>
                  <span className="font-mono-num">
                    {formatMillions(activeResult.neraca.totalLiabilitasDanEkuitas, 2)}
                  </span>
                </div>
                <div
                  className={`px-4 py-3 flex items-center justify-between text-xs font-bold ${
                    activeResult.isBalanced
                      ? "bg-[#E6F5EF] text-[#0F6B4D]"
                      : "bg-[#FEF3F2] text-[#B42318]"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {activeResult.isBalanced ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <AlertTriangle className="w-4 h-4" />
                    )}
                    Selisih Balance (Liabilitas & Ekuitas − Aset)
                  </span>
                  <span className="font-mono-num">
                    {formatMillions(activeResult.balanceDiffMillions, 4)} jt
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Drill-Down Drawer */}
      {drillLine && (
        <div className="fixed inset-0 z-50 bg-black/35 flex justify-end">
          <div className="bg-white w-full max-w-lg h-full shadow-elevated p-6 overflow-y-auto space-y-5">
            <div className="flex items-start justify-between border-b border-[#E8EFEA] pb-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#5E826E]">
                  Drill-Down Sumber Akuntansi
                </div>
                <h3 className="text-lg font-bold text-[#0B2E24] mt-0.5">{drillLine.label}</h3>
                <div className="text-sm font-mono-num font-bold text-[#0F4C3A] mt-1">
                  Rp {formatMillions(drillLine.amountMillions, 2)} juta
                </div>
              </div>
              <button
                onClick={() => setDrillLine(null)}
                className="p-1.5 rounded-lg hover:bg-[#F0F4F2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {drillSourceItems.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#476056] mb-2">
                  Pos Sumber Kertas Kerja ({drillSourceItems.length})
                </h4>
                <div className="divide-y divide-[#EDF2EF] border border-[#E2EAE5] rounded-lg">
                  {drillSourceItems.map((item) => {
                    const tot = item.monthly.reduce((s, v) => s + v, 0);
                    return (
                      <div key={item.id} className="p-3 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-semibold text-[#0F241D]">{item.item_name}</div>
                          <div className="text-[#5E826E] font-mono text-[10.5px]">
                            DR {item.debit_account} / CR {item.credit_account}
                          </div>
                        </div>
                        <div className="font-mono-num font-semibold text-[#0F4C3A]">
                          Rp {formatRupiah(tot)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {drillGlRows.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#476056] mb-2">
                  Akun GL 8-Digit Terkait ({drillGlRows.length})
                </h4>
                <div className="divide-y divide-[#EDF2EF] border border-[#E2EAE5] rounded-lg">
                  {drillGlRows.map((gl) => (
                    <div key={gl.account_code} className="p-3 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-mono font-bold text-[#0F4C3A]">{gl.account_code}</div>
                        <div className="text-[#476056]">{gl.account_name}</div>
                      </div>
                      <div className="font-mono-num font-semibold text-[#0B2E24]">
                        Rp {formatRupiah(gl.closing_balance)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
