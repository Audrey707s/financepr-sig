import ExcelJS from "exceljs";
import type {
  CalculationEngineOutput,
  FiscalScenario,
} from "@/lib/types/finance";
import { MONTH_FULL_NAMES, MONTH_NAMES } from "@/lib/types/finance";

export interface ExportWorkbookOptions {
  scenario: FiscalScenario;
  result: CalculationEngineOutput;
  sheets: string[]; // e.g. ["PL", "CF", "Neraca", "Prog", "TB"]
}

const BRAND_HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF0F4C3A" },
};

const SUBHEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFEAF3F0" },
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFD7EAE3" },
};

const ACTUAL_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFECF6F2" },
};

const PROJECTION_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFFDF8EC" },
};

export function buildExportFileName(scenario: FiscalScenario): string {
  if (scenario.type === "PROGNOSA") {
    const monthName = MONTH_FULL_NAMES[Math.max(0, Math.min(11, scenario.cutoff_month - 1))];
    return `Prognosa_${scenario.year}_CutOff_${monthName}.xlsx`;
  }
  return `RKAP_${scenario.year}.xlsx`;
}

export async function generateFinanceWorkbookBuffer(
  options: ExportWorkbookOptions
): Promise<Buffer> {
  const { scenario, result, sheets } = options;
  const wb = new ExcelJS.Workbook();
  wb.creator = "FinancePR";
  wb.created = new Date();

  const include = (name: string) =>
    sheets.map((s) => s.toUpperCase()).includes(name.toUpperCase());

  // 1. SHEET: PL (Jutaan Rupiah)
  if (include("PL")) {
    const ws = wb.addWorksheet("PL");
    ws.addRow([`LAPORAN LABA RUGI KOMPREHENSIF — ${scenario.name.toUpperCase()}`]);
    ws.addRow([`Tahun ${scenario.year} (Dalam Jutaan Rupiah) | Skenario: ${scenario.with_shl ? "Dengan SHL" : "Tanpa SHL"}`]);
    ws.addRow([]);

    const headerRow = ws.addRow(["Uraian", `${scenario.type} ${scenario.year}`, ...MONTH_NAMES]);
    headerRow.eachCell((cell) => {
      cell.fill = BRAND_HEADER_FILL;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });

    for (const line of result.pl.lines) {
      const vals = [
        line.indent ? `   ${line.label}` : line.label,
        Number(line.amountMillions.toFixed(2)),
        ...(line.monthlyMillions
          ? line.monthlyMillions.map((v) => Number(v.toFixed(2)))
          : Array(12).fill(null)),
      ];
      const row = ws.addRow(vals);
      row.eachCell((cell, colNumber) => {
        if (colNumber >= 2) {
          cell.numFmt = "#,##0.00;(#,##0.00);\"-\"";
        }
        if (line.isTotal) {
          cell.fill = TOTAL_FILL;
          cell.font = { bold: true, size: 10 };
        } else if (line.isSubtotal) {
          cell.fill = SUBHEADER_FILL;
          cell.font = { bold: true, size: 10 };
        }
      });
    }

    ws.getColumn(1).width = 36;
    for (let c = 2; c <= 14; c++) ws.getColumn(c).width = 14;
  }

  // 2. SHEET: CF (Jutaan Rupiah)
  if (include("CF")) {
    const ws = wb.addWorksheet("CF");
    ws.addRow([`PROYEKSI ARUS KAS (CASH FLOW) — ${scenario.name.toUpperCase()}`]);
    ws.addRow([`Tahun ${scenario.year} (Dalam Jutaan Rupiah)`]);
    ws.addRow([]);

    const headerRow = ws.addRow(["Uraian Arus Kas", ...MONTH_NAMES, `Total ${scenario.year}`]);
    headerRow.eachCell((cell) => {
      cell.fill = BRAND_HEADER_FILL;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      cell.alignment = { horizontal: "center" };
    });

    const addCfRow = (label: string, monthly: number[], total: number, style?: "subtotal" | "total") => {
      const row = ws.addRow([
        label,
        ...monthly.map((v) => Number(v.toFixed(2))),
        Number(total.toFixed(2)),
      ]);
      row.eachCell((cell, col) => {
        if (col >= 2) cell.numFmt = "#,##0.00;(#,##0.00);\"-\"";
        if (style === "total") {
          cell.fill = TOTAL_FILL;
          cell.font = { bold: true };
        } else if (style === "subtotal") {
          cell.fill = SUBHEADER_FILL;
          cell.font = { bold: true };
        }
      });
    };

    ws.addRow(["Cash Flow from Operation — Receipt"]).font = { bold: true };
    for (const l of result.cf.operatingReceipt) {
      addCfRow(`   ${l.label}`, l.monthlyMillions ?? Array(12).fill(0), l.amountMillions);
    }
    ws.addRow(["Cash Flow from Operation — Disbursement"]).font = { bold: true };
    for (const l of result.cf.operatingDisbursement) {
      addCfRow(`   ${l.label}`, l.monthlyMillions ?? Array(12).fill(0), l.amountMillions);
    }
    addCfRow("Cash Flow from Operation", result.cf.totalOperating, result.cf.annualOperating, "subtotal");

    ws.addRow([]);
    ws.addRow(["Cash Flow from Investment"]).font = { bold: true };
    for (const l of result.cf.investingLines) {
      addCfRow(`   ${l.label}`, l.monthlyMillions ?? Array(12).fill(0), l.amountMillions);
    }
    addCfRow("Cash Flow from Investment", result.cf.totalInvesting, result.cf.annualInvesting, "subtotal");

    ws.addRow([]);
    ws.addRow(["Cash Flow from Financing"]).font = { bold: true };
    for (const l of result.cf.financingLines) {
      addCfRow(`   ${l.label}`, l.monthlyMillions ?? Array(12).fill(0), l.amountMillions);
    }
    addCfRow("Cash Flow from Financing", result.cf.totalFinancing, result.cf.annualFinancing, "subtotal");

    ws.addRow([]);
    addCfRow("Surplus (Deficit)", result.cf.surplusDeficit, result.cf.annualSurplusDeficit, "subtotal");
    addCfRow("Beginning Balance", result.cf.beginningBalance, result.cf.beginningBalance[0] ?? 0);
    addCfRow("Ending Balance", result.cf.endingBalance, result.cf.yearEndCash, "total");

    ws.getColumn(1).width = 34;
    for (let c = 2; c <= 14; c++) ws.getColumn(c).width = 13;
  }

  // 3. SHEET: Neraca (Jutaan Rupiah)
  if (include("Neraca")) {
    const ws = wb.addWorksheet("Neraca");
    ws.addRow([`PROYEKSI LAPORAN POSISI KEUANGAN (NERACA) — ${scenario.name.toUpperCase()}`]);
    ws.addRow([`Per 31 Desember ${scenario.year} (Dalam Jutaan Rupiah)`]);
    ws.addRow([]);

    const headerRow = ws.addRow(["ASET", `${scenario.type} ${scenario.year}`, "", "LIABILITAS & EKUITAS", `${scenario.type} ${scenario.year}`]);
    headerRow.eachCell((cell, col) => {
      if (col !== 3) {
        cell.fill = BRAND_HEADER_FILL;
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      }
    });

    const leftRows: Array<[string, number | null, boolean?]> = [
      ["Aset Lancar", null, true],
      ...result.neraca.asetLancar.map((l): [string, number, boolean] => [`   ${l.label}`, Number(l.amountMillions.toFixed(2)), false]),
      ["Jumlah Aset Lancar", Number(result.neraca.totalAsetLancar.toFixed(2)), true],
      ["Aset Tetap", null, true],
      ...result.neraca.asetTetap.map((l): [string, number, boolean] => [`   ${l.label}`, Number(l.amountMillions.toFixed(2)), false]),
      ["Jumlah Aset Tetap", Number(result.neraca.totalAsetTetap.toFixed(2)), true],
      ["Aset Lain-lain", null, true],
      ...result.neraca.asetLainLain.map((l): [string, number, boolean] => [`   ${l.label}`, Number(l.amountMillions.toFixed(2)), false]),
      ["Jumlah Aset Lain-lain", Number(result.neraca.totalAsetLainLain.toFixed(2)), true],
      ["JUMLAH ASET", Number(result.neraca.totalAset.toFixed(2)), true],
    ];

    const rightRows: Array<[string, number | null, boolean?]> = [
      ["Liabilitas Lancar", null, true],
      ...result.neraca.liabilitasLancar.map((l): [string, number, boolean] => [`   ${l.label}`, Number(l.amountMillions.toFixed(2)), false]),
      ["Jumlah Liabilitas Lancar", Number(result.neraca.totalLiabilitasLancar.toFixed(2)), true],
      ["Ekuitas", null, true],
      ...result.neraca.ekuitas.map((l): [string, number, boolean] => [`   ${l.label}`, Number(l.amountMillions.toFixed(2)), false]),
      ["Jumlah Ekuitas", Number(result.neraca.totalEkuitas.toFixed(2)), true],
      ["JUMLAH LIABILITAS DAN EKUITAS", Number(result.neraca.totalLiabilitasDanEkuitas.toFixed(2)), true],
      ["Selisih Balance (Liabilitas & Ekuitas - Aset)", Number(result.neraca.balanceDiffMillions.toFixed(4)), true],
    ];

    const maxLen = Math.max(leftRows.length, rightRows.length);
    for (let i = 0; i < maxLen; i++) {
      const L = leftRows[i] ?? ["", null, false];
      const R = rightRows[i] ?? ["", null, false];
      const row = ws.addRow([L[0], L[1], "", R[0], R[1]]);
      row.getCell(2).numFmt = "#,##0.00;(#,##0.00);\"-\"";
      row.getCell(5).numFmt = "#,##0.00;(#,##0.00);\"-\"";
      if (L[2]) {
        row.getCell(1).font = { bold: true };
        row.getCell(2).font = { bold: true };
        if (L[0].startsWith("JUMLAH")) {
          row.getCell(1).fill = TOTAL_FILL;
          row.getCell(2).fill = TOTAL_FILL;
        }
      }
      if (R[2]) {
        row.getCell(4).font = { bold: true };
        row.getCell(5).font = { bold: true };
        if (R[0].startsWith("JUMLAH") || R[0].startsWith("Selisih")) {
          row.getCell(4).fill = TOTAL_FILL;
          row.getCell(5).fill = TOTAL_FILL;
        }
      }
    }

    ws.getColumn(1).width = 36;
    ws.getColumn(2).width = 18;
    ws.getColumn(3).width = 4;
    ws.getColumn(4).width = 38;
    ws.getColumn(5).width = 18;
  }

  // 4. SHEET: Prog or RKAP (Full Rupiah grid)
  const gridSheetName = scenario.type === "PROGNOSA" ? "Prog" : "RKAP";
  if (include(gridSheetName)) {
    const ws = wb.addWorksheet(gridSheetName);
    ws.addRow([`KERTAS KERJA ${scenario.type} ${scenario.year} — SATUAN RUPIAH PENUH`]);
    ws.addRow([`Cut-off: ${MONTH_FULL_NAMES[scenario.cutoff_month - 1]} | Status: ${scenario.status}`]);
    ws.addRow([]);

    const headerRow = ws.addRow([
      "Section",
      "Kategori",
      "Rincian Kebutuhan",
      "Metode",
      "Lag (Bln)",
      "Anggaran",
      ...MONTH_NAMES,
      "Total",
      "GL Debet",
      "GL Kredit",
    ]);
    headerRow.eachCell((cell) => {
      cell.fill = BRAND_HEADER_FILL;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    });

    for (const item of result.calculatedLineItems) {
      const total = item.monthly.reduce((s, v) => s + v, 0);
      const row = ws.addRow([
        item.section,
        item.category,
        item.item_name,
        item.projection_method,
        item.cash_lag_months,
        Math.round(item.annual_budget),
        ...item.monthly.map((v) => Math.round(v)),
        Math.round(total),
        item.debit_account ?? "",
        item.credit_account ?? "",
      ]);

      for (let c = 6; c <= 19; c++) {
        row.getCell(c).numFmt = "#,##0;(#,##0);\"-\"";
      }
      if (scenario.type === "PROGNOSA") {
        for (let m = 0; m < 12; m++) {
          row.getCell(7 + m).fill = m < scenario.cutoff_month ? ACTUAL_FILL : PROJECTION_FILL;
        }
      }
    }

    ws.getColumn(1).width = 16;
    ws.getColumn(2).width = 24;
    ws.getColumn(3).width = 36;
    ws.getColumn(4).width = 18;
    ws.getColumn(5).width = 10;
    for (let c = 6; c <= 19; c++) ws.getColumn(c).width = 16;
    ws.getColumn(20).width = 12;
    ws.getColumn(21).width = 12;
  }

  // 5. SHEET: TB (Trial Balance in Full Rupiah)
  if (include("TB")) {
    const ws = wb.addWorksheet("TB");
    ws.addRow([`TRIAL BALANCE (GL 8 DIGIT) — ${scenario.name.toUpperCase()} — RUPIAH PENUH`]);
    ws.addRow([]);

    const headerRow = ws.addRow([
      "Kode GL",
      "Nama Akun",
      "Tipe",
      "Pos Laporan",
      "Saldo Awal",
      ...MONTH_NAMES,
      "Saldo Akhir",
    ]);
    headerRow.eachCell((cell) => {
      cell.fill = BRAND_HEADER_FILL;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    });

    for (const rowData of result.trialBalance) {
      const row = ws.addRow([
        rowData.account_code,
        rowData.account_name,
        rowData.statement_type,
        rowData.report_line ?? "BELUM TERMAPPING",
        Math.round(rowData.opening_balance),
        ...rowData.monthly_mutations.map((v) => Math.round(v)),
        Math.round(rowData.closing_balance),
      ]);
      for (let c = 5; c <= 18; c++) {
        row.getCell(c).numFmt = "#,##0;(#,##0);\"-\"";
      }
    }

    ws.getColumn(1).width = 12;
    ws.getColumn(2).width = 30;
    ws.getColumn(3).width = 10;
    ws.getColumn(4).width = 28;
    for (let c = 5; c <= 18; c++) ws.getColumn(c).width = 16;
  }

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
