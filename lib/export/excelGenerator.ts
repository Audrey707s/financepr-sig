import ExcelJS from "exceljs";
import {
  DEFAULT_FUNDING_POLICY,
  ENGINE_VERSION,
  MONTH_FULL_NAMES,
  MONTH_NAMES,
  type CalculationEngineInput,
  type CalculationEngineOutput,
  type FiscalScenario,
} from "@/lib/types/finance";
import { getDaysInMonth } from "@/lib/engine/calculationEngine";
import { sanitizeSpreadsheetText } from "@/lib/engine/importParser";

export interface ExportWorkbookOptions {
  scenario: FiscalScenario;
  result: CalculationEngineOutput;
  sheets: string[]; // e.g. ["PL", "CF", "Neraca", "Prog", "TB"] or ["ALL"]
  engineInput?: CalculationEngineInput;
  versionCode?: string;
  inputHash?: string;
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

const INPUT_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFFFFBEB" },
};

const NUM_FMT_MILLIONS = '#,##0.00;(#,##0.00);"-"';
const NUM_FMT_RUPIAH = '#,##0;(#,##0);"-"';
const NUM_FMT_PCT = '0.00%;(0.00%);"0.00%"';

function colLetter(colNum: number): string {
  let n = colNum;
  let str = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    str = String.fromCharCode(65 + rem) + str;
    n = Math.floor((n - 1) / 26);
  }
  return str;
}

function safeLabel(val: string | null | undefined): string {
  return sanitizeSpreadsheetText(val ?? "");
}

function styleHeaderRow(row: ExcelJS.Row) {
  row.eachCell((cell) => {
    cell.fill = BRAND_HEADER_FILL;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  });
}

export function buildExportFileName(scenario: FiscalScenario, versionCode?: string): string {
  if (versionCode) {
    const clean = versionCode.replace(/[^A-Za-z0-9_-]/g, "_");
    return `SIA_${clean}.xlsx`;
  }
  if (scenario.type === "PROGNOSA") {
    const monthName =
      scenario.cutoff_month <= 0
        ? "CutOff0"
        : MONTH_FULL_NAMES[Math.max(0, Math.min(11, scenario.cutoff_month - 1))];
    return `SIA_Prognosa_${scenario.year}_CutOff_${monthName}.xlsx`;
  }
  return `SIA_RKAP_${scenario.year}.xlsx`;
}

/**
 * Self-Contained Live-Formula Excel Workbook Emitter (Microsoft Excel 2016+ Compatible).
 *
 * Guarantees:
 * - ZERO externalLinks, ZERO VBA macros, ZERO #REF!
 * - Auto-recalculation enabled on open (`calcProperties.fullCalcOnLoad = true`)
 * - Deterministic metadata timestamps derived from scenario state
 * - True end-to-end live Excel 2016 formula DAG:
 *   Input_Asumsi / Capex_DA_Jamrek / Bunga_Funding -> Override -> Prog/RKAP -> Detil_LR / PL / CF / TB (SUMIFS) -> Neraca -> Kontrol
 */
export async function generateFinanceWorkbookBuffer(
  options: ExportWorkbookOptions
): Promise<Buffer> {
  const { scenario, result, sheets, engineInput, versionCode, inputHash } = options;
  const wb = new ExcelJS.Workbook();
  const deterministicDate = scenario.updated_at
    ? new Date(scenario.updated_at)
    : new Date(`${scenario.year}-01-01T00:00:00.000Z`);
  wb.creator = "FinancePR — SIA Financial Planning";
  wb.created = deterministicDate;
  wb.modified = deterministicDate;
  wb.calcProperties = { fullCalcOnLoad: true };

  const upperSheets = sheets.map((s) => s.toUpperCase());
  const includeAll =
    upperSheets.includes("ALL") ||
    upperSheets.includes("FULL") ||
    upperSheets.length >= 5;
  const include = (name: string) =>
    includeAll || upperSheets.includes(name.toUpperCase());

  const gridSheetName = scenario.type === "PROGNOSA" ? "Prog" : "RKAP";
  const policy = scenario.funding_policy ?? DEFAULT_FUNDING_POLICY;
  const plItems = result.calculatedLineItems.filter((li) => li.section !== "CASH_OUT");
  const allItems = result.calculatedLineItems;

  // =========================================================================
  // 1. SHEET: INDEX_Metadata (Provenance & Instructions)
  // =========================================================================
  if (include("INDEX_Metadata") || includeAll) {
    const ws = wb.addWorksheet("INDEX_Metadata");
    ws.addRow(["SIA FINANCIAL PLANNING — KERTAS KERJA FORMULA HIDUP (SELF-CONTAINED)"]);
    ws.getRow(1).font = { bold: true, size: 13, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);

    const h = ws.addRow(["Atribut", "Nilai"]);
    styleHeaderRow(h);

    const metaRows: Array<[string, string | number]> = [
      ["Entitas", scenario.entity_code ?? "SIA"],
      ["Kode Versi", versionCode ?? `${scenario.type}-${scenario.year}-CutOff${scenario.cutoff_month}`],
      ["Nama Skenario", safeLabel(scenario.name)],
      ["Tipe / Tahun", `${scenario.type} / ${scenario.year}`],
      ["Bulan Cut-off Realisasi", scenario.cutoff_month <= 0 ? "0 (Belum Ada Realisasi Aktual)" : `${scenario.cutoff_month} (${MONTH_FULL_NAMES[scenario.cutoff_month - 1]})`],
      ["Skenario Pendanaan", scenario.with_shl ? "Dengan SHL" : "Tanpa SHL"],
      ["Status Skenario", scenario.status],
      ["Cakupan Data Aktual", result.dataCoverage === "FULL" ? "LENGKAP (LR + TB + CF)" : "PARSIAL (LR SAJA)"],
      ["Engine Version", ENGINE_VERSION],
      ["Input Hash (SHA-256)", inputHash ?? "runtime-export"],
      ["Auto-SHL Policy", policy.autoProposeShl ? `Aktif (Min Kas Rp ${policy.minCashRupiah}, Kelipatan Rp ${policy.drawIncrementRupiah})` : "Jadwal Manual/Fixed"],
      ["Kompatibilitas Excel", "Microsoft Excel 2016+ (Formula Native, 0 External Links, 0 Macro)"],
      ["Satuan Basis Kalkulasi", "Rupiah Penuh pada Kertas Kerja/Override/TB; Jutaan Rupiah (/1.000.000) pada PL/CF/Neraca"],
      ["Waktu Pembuatan (WIB)", new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeStyle: "medium", timeZone: "Asia/Jakarta" }).format(deterministicDate)],
    ];
    for (const [k, v] of metaRows) {
      const r = ws.addRow([k, v]);
      r.getCell(1).font = { bold: true };
    }
    ws.getColumn(1).width = 30;
    ws.getColumn(2).width = 64;
  }

  // =========================================================================
  // 2. SHEET: Input_Asumsi (Editable Drivers & Calendar Days — Referenced by Formulas)
  // =========================================================================
  // Row anchors in Input_Asumsi:
  //   C4 = Volume Penjualan (Ton)
  //   C5 = Cut-off Month (0..12; 0 for RKAP or Prognosa without actuals)
  //   C6 = Minimum Kas Kebijakan (Rp)
  //   C7 = Kelipatan Drawdown SHL (Rp)
  //   C8 = Basis Hari Bunga (360)
  //   C9 = Kas Awal Tahun (Rp)
  //   C10 = Limit Fasilitas SHL Baru (Rp, 0 = Tanpa Batas)
  //   Row 13: Calendar days per month in cols C..N (Jan..Des)
  const newShlFacility = (engineInput?.loanFacilities ?? []).find(
    (f) => f.facility_type === "SHL" && !f.is_existing
  );
  const shlLimitRupiah = newShlFacility?.limit_amount ?? 0;
  let inputDaysRow = 13;
  const inputAsumsiSheet = wb.addWorksheet("Input_Asumsi");
  {
    const ws = inputAsumsiSheet;
    ws.addRow(["PARAMETER & ASUMSI UTAMA (SEL KUNING DAPAT DIEDIT UNTUK SIMULASI OFFLINE)"]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);
    const hdr = ws.addRow(["Kode", "Parameter", "Nilai", "Satuan", "Keterangan"]);
    styleHeaderRow(hdr);

    const paramRows: Array<[string, string, number, string, string]> = [
      ["VOL_TON", "Volume Penjualan Tahunan", result.pl.volumeTon, "Ton", "Driver volume operasional (RKAP 60.000 ton)"],
      ["CUTOFF_M", "Batas Bulan Realisasi Terkunci", scenario.type === "PROGNOSA" ? Math.max(0, Math.min(12, scenario.cutoff_month)) : 0, "Bulan", "0 untuk RKAP atau Prognosa tanpa aktual; 1-12 untuk cut-off aktual"],
      ["MIN_CASH", "Minimum Kas Kebijakan", policy.minCashRupiah, "Rp", "Default Rp 0; memicu usulan SHL otomatis bila kas < min"],
      ["SHL_INC", "Kelipatan Pencairan SHL", policy.drawIncrementRupiah, "Rp", "Pembulatan ke atas kelipatan Rp 500.000.000"],
      ["DAY_BASIS", "Basis Hari Bunga ACT/360", 360, "Hari", "Konvensi perhitungan bunga pinjaman"],
      ["BEG_CASH", "Saldo Kas Awal Tahun", Math.round((result.cf.beginningBalance[0] ?? 0) * 1_000_000), "Rp", "Saldo kas awal periode sesuai definisi CF"],
      ["SHL_LIMIT", "Limit Fasilitas SHL Baru", Math.round(shlLimitRupiah), "Rp", "0 = tanpa batas; jika > 0 membatasi penarikan SHL baru"],
    ];

    for (const p of paramRows) {
      const r = ws.addRow(p);
      r.getCell(3).fill = INPUT_FILL;
      r.getCell(3).numFmt = NUM_FMT_RUPIAH;
    }

    ws.addRow([]);
    const calHdr = ws.addRow(["Kalender", `Jumlah Hari ${scenario.year}`, ...MONTH_NAMES]);
    styleHeaderRow(calHdr);
    const daysValues = Array.from({ length: 12 }, (_, idx) => getDaysInMonth(scenario.year, idx + 1));
    const daysRow = ws.addRow(["DAYS", "ACT/360 Calendar Days", ...daysValues]);
    inputDaysRow = daysRow.number;
    daysRow.getCell(1).font = { bold: true };
    for (let c = 3; c <= 14; c++) {
      daysRow.getCell(c).numFmt = "0";
      daysRow.getCell(c).alignment = { horizontal: "center" };
    }

    ws.getColumn(1).width = 14;
    ws.getColumn(2).width = 34;
    ws.getColumn(3).width = 20;
    ws.getColumn(4).width = 14;
    ws.getColumn(5).width = 48;
  }

  // =========================================================================
  // 3. SHEET: Mapping (Canonical Unique COA)
  // =========================================================================
  if (include("Mapping") || includeAll) {
    const ws = wb.addWorksheet("Mapping");
    ws.addRow(["MASTER COA KANONIK (UNIK 8-DIGIT)"]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);
    const hdr = ws.addRow(["Kode GL", "Nama Akun", "Tipe Laporan", "Pos Laporan Keuangan", "Saldo Normal"]);
    styleHeaderRow(hdr);

    const coaSource = engineInput?.coaAccounts ?? result.trialBalance.map((t) => ({
      account_code: t.account_code,
      account_name: t.account_name,
      statement_type: t.statement_type,
      report_line: t.report_line,
      normal_balance: "DEBIT" as const,
    }));

    for (const acc of coaSource) {
      ws.addRow([
        acc.account_code,
        safeLabel(acc.account_name),
        acc.statement_type,
        safeLabel(acc.report_line ?? "BELUM TERMAPPING"),
        acc.normal_balance,
      ]);
    }
    ws.getColumn(1).width = 14;
    ws.getColumn(2).width = 34;
    ws.getColumn(3).width = 14;
    ws.getColumn(4).width = 32;
    ws.getColumn(5).width = 14;
  }

  // =========================================================================
  // 4. SHEET: Override (D06 Explicit Override Formula Grid)
  // Layout:
  //   Col A: Item ID
  //   Col B: GL Debet
  //   Col C: Nama Pos
  //   Col D: Metode
  //   Cols E..P (5..16): Auto Value Jan..Des (Full Rp)
  //   Cols Q..AB (17..28): Manual Override Jan..Des (blank = Auto; 0 = Explicit Zero Override!)
  //   Cols AC..AN (29..40): Effective Jan..Des = IF(m<=Input_Asumsi!$C$5, Auto, IF(ISNUMBER(Override), Override, Auto))
  //   Col AO (41): Total Effective = SUM(AC{r}:AN{r})
  // =========================================================================
  // Precompute grid row numbers so Override Auto formulas can reference Prog/RKAP Anggaran ($G$r) without circularity
  const gridRowByItemId = new Map<string, number>();
  allItems.forEach((item, idx) => {
    gridRowByItemId.set(item.id, 5 + idx);
  });

  const overrideRowByItemId = new Map<string, number>();
  const interestOverrideRows: number[] = [];
  const assetModulesCount = (engineInput?.assetModules ?? []).length;
  const assetEndRow = 3 + assetModulesCount;
  const effectiveCutoff =
    scenario.type === "PROGNOSA" ? Math.max(0, Math.min(12, scenario.cutoff_month)) : 0;

  {
    const ws = wb.addWorksheet("Override");
    ws.addRow(["GRID OVERRIDE (ACTUAL LOCKED > MANUAL OVERRIDE [0 VALID] > AUTO FORMULA)"]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow(["Petunjuk: Isi kolom Override (kuning) untuk mengganti proyeksi bulan terbuka. Kosongkan untuk kembali ke Auto; angka 0 valid sebagai override nol."]);
    const hdr = ws.addRow([
      "Item ID",
      "GL",
      "Rincian Pos",
      "Metode",
      ...MONTH_NAMES.map((m) => `Auto ${m}`),
      ...MONTH_NAMES.map((m) => `Override ${m}`),
      ...MONTH_NAMES.map((m) => `Efektif ${m}`),
      "Total Efektif",
    ]);
    styleHeaderRow(hdr);

    plItems.forEach((item, idx) => {
      const rNum = 4 + idx;
      overrideRowByItemId.set(item.id, rNum);
      const gridRow = gridRowByItemId.get(item.id);
      if (item.projection_method === "MODULE" && item.module_ref === "INTEREST_SHL") {
        interestOverrideRows.push(rNum);
      }

      const autoArr = item.auto_monthly ?? item.monthly;
      const ovArr = item.manual_overrides ?? new Array(12).fill(null);

      const row = ws.getRow(rNum);
      row.getCell(1).value = safeLabel(item.id);
      row.getCell(2).value = item.debit_account ?? "";
      row.getCell(3).value = safeLabel(item.item_name);
      row.getCell(4).value = item.projection_method;

      for (let m = 0; m < 12; m++) {
        const autoCol = 5 + m;
        const ovCol = 17 + m;
        const effCol = 29 + m;

        const autoVal = Number((autoArr[m] ?? 0).toFixed(2));
        const ovVal = ovArr[m];
        const effVal = Number((item.monthly[m] ?? 0).toFixed(2));

        // G22: Live Auto Excel 2016 formulas for unlocked forecast months
        let autoFormula: string | null = null;
        if (m >= effectiveCutoff) {
          if (
            scenario.type === "PROGNOSA" &&
            item.projection_method === "ACTUAL_PLUS_SPLIT" &&
            effectiveCutoff < 12 &&
            gridRow !== undefined
          ) {
            const actualSumExpr =
              effectiveCutoff > 0
                ? `SUM($E${rNum}:${colLetter(4 + effectiveCutoff)}${rNum})`
                : "0";
            autoFormula = `ROUND(MAX(0,'${gridSheetName}'!$G${gridRow}-${actualSumExpr})/(12-Input_Asumsi!$C$5),${item.rounding_digits ?? -4})`;
          } else if (
            scenario.type === "PROGNOSA" &&
            item.projection_method === "FOLLOW_LAST_MONTH" &&
            m > 0
          ) {
            autoFormula = `${colLetter(autoCol - 1)}${rNum}`;
          } else if (
            scenario.type === "PROGNOSA" &&
            item.projection_method === "FACTOR_MULTIPLIER" &&
            effectiveCutoff > 0
          ) {
            autoFormula = `ROUND(${colLetter(4 + effectiveCutoff)}${rNum}*${item.projection_factor || 1},0)`;
          } else if (
            item.projection_method === "MODULE" &&
            item.module_ref === "AMORTISASI" &&
            assetModulesCount > 0 &&
            (include("Capex_DA_Jamrek") || includeAll)
          ) {
            autoFormula = `SUMIF(Capex_DA_Jamrek!$A$4:$A$${assetEndRow},"AMORTISASI_SERTIFIKAT",Capex_DA_Jamrek!$G$4:$G$${assetEndRow})+SUMIF(Capex_DA_Jamrek!$A$4:$A$${assetEndRow},"PENYUSUTAN_IUP",Capex_DA_Jamrek!$G$4:$G$${assetEndRow})`;
          } else if (
            item.projection_method === "MODULE" &&
            item.module_ref === "QUARRY_DEP" &&
            m >= 6 &&
            assetModulesCount > 0 &&
            (include("Capex_DA_Jamrek") || includeAll)
          ) {
            autoFormula = `SUMIF(Capex_DA_Jamrek!$A$4:$A$${assetEndRow},"QUARRY_INFRA",Capex_DA_Jamrek!$G$4:$G$${assetEndRow})`;
          }
        }

        row.getCell(autoCol).value = autoFormula
          ? { formula: autoFormula, result: autoVal }
          : autoVal;
        row.getCell(autoCol).numFmt = NUM_FMT_RUPIAH;

        if (ovVal !== null && ovVal !== undefined && Number.isFinite(ovVal)) {
          row.getCell(ovCol).value = Number(ovVal.toFixed(2));
        } else {
          row.getCell(ovCol).value = null;
        }
        row.getCell(ovCol).fill = INPUT_FILL;
        row.getCell(ovCol).numFmt = NUM_FMT_RUPIAH;

        const autoRef = `${colLetter(autoCol)}${rNum}`;
        const ovRef = `${colLetter(ovCol)}${rNum}`;
        row.getCell(effCol).value = {
          formula: `IF(${m + 1}<=Input_Asumsi!$C$5,${autoRef},IF(ISNUMBER(${ovRef}),${ovRef},${autoRef}))`,
          result: effVal,
        };
        row.getCell(effCol).numFmt = NUM_FMT_RUPIAH;
      }

      const totalEff = item.monthly.reduce((s, v) => s + (v ?? 0), 0);
      row.getCell(41).value = {
        formula: `SUM(AC${rNum}:AN${rNum})`,
        result: Number(totalEff.toFixed(2)),
      };
      row.getCell(41).numFmt = NUM_FMT_RUPIAH;
      row.getCell(41).font = { bold: true };
      row.commit();
    });

    ws.getColumn(1).width = 12;
    ws.getColumn(2).width = 12;
    ws.getColumn(3).width = 34;
    ws.getColumn(4).width = 18;
    for (let c = 5; c <= 41; c++) ws.getColumn(c).width = 15;
  }

  // =========================================================================
  // 5. SHEET: Prog or RKAP (Main Working Paper in Full Rupiah — Live Links to Override)
  // Layout:
  //   Col A: Section
  //   Col B: Kategori
  //   Col C: LR Category (key for Detil_LR SUMIFS)
  //   Col D: CF Category (key for CF SUMIFS)
  //   Col E: Rincian Kebutuhan
  //   Col F: Metode
  //   Col G: Anggaran (Rp)
  //   Cols H..S (8..19): Jan..Des (Full Rp — PL rows live-linked to Override!)
  //   Col T (20): Total = SUM(H{r}:S{r})
  //   Col U (21): GL Debet
  //   Col V (22): GL Kredit
  // =========================================================================
  const gridLastRow = 4 + allItems.length;
  {
    const ws = wb.addWorksheet(gridSheetName);
    ws.addRow([`KERTAS KERJA ${scenario.type} ${scenario.year} — SATUAN RUPIAH PENUH (FORMULA HIDUP)`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([`Cut-off: ${scenario.cutoff_month <= 0 ? "Cut-off 0 (Belum Ada Realisasi)" : MONTH_FULL_NAMES[scenario.cutoff_month - 1]} | Status: ${scenario.status} | Skenario: ${scenario.with_shl ? "Dengan SHL" : "Tanpa SHL"}`]);
    ws.addRow([]);

    const headerRow = ws.addRow([
      "Section",
      "Kategori",
      "Kategori LR",
      "Kategori CF",
      "Rincian Kebutuhan",
      "Metode",
      "Anggaran",
      ...MONTH_NAMES,
      "Total",
      "GL Debet",
      "GL Kredit",
    ]);
    styleHeaderRow(headerRow);

    allItems.forEach((item, idx) => {
      const rNum = 5 + idx;
      const row = ws.getRow(rNum);
      row.getCell(1).value = item.section;
      row.getCell(2).value = safeLabel(item.category);
      row.getCell(3).value = safeLabel(item.lr_category ?? "");
      row.getCell(4).value = safeLabel(item.cf_category ?? "");
      row.getCell(5).value = safeLabel(item.item_name);
      row.getCell(6).value = item.projection_method;
      row.getCell(7).value = Math.round(item.annual_budget);
      row.getCell(7).numFmt = NUM_FMT_RUPIAH;

      const ovRow = overrideRowByItemId.get(item.id);
      for (let m = 0; m < 12; m++) {
        const col = 8 + m;
        const val = Number((item.monthly[m] ?? 0).toFixed(2));
        if (ovRow !== undefined) {
          const effColLetter = colLetter(29 + m);
          row.getCell(col).value = {
            formula: `Override!${effColLetter}${ovRow}`,
            result: val,
          };
        } else {
          row.getCell(col).value = val;
        }
        row.getCell(col).numFmt = NUM_FMT_RUPIAH;
        if (scenario.type === "PROGNOSA") {
          row.getCell(col).fill = m < scenario.cutoff_month ? ACTUAL_FILL : PROJECTION_FILL;
        }
      }

      const totalVal = item.monthly.reduce((s, v) => s + (v ?? 0), 0);
      row.getCell(20).value = {
        formula: `SUM(H${rNum}:S${rNum})`,
        result: Number(totalVal.toFixed(2)),
      };
      row.getCell(20).numFmt = NUM_FMT_RUPIAH;
      row.getCell(20).font = { bold: true };
      row.getCell(21).value = item.debit_account ?? "";
      row.getCell(22).value = item.credit_account ?? "";
      row.commit();
    });

    ws.getColumn(1).width = 16;
    ws.getColumn(2).width = 22;
    ws.getColumn(3).width = 28;
    ws.getColumn(4).width = 24;
    ws.getColumn(5).width = 36;
    ws.getColumn(6).width = 18;
    for (let c = 7; c <= 20; c++) ws.getColumn(c).width = 16;
    ws.getColumn(21).width = 12;
    ws.getColumn(22).width = 12;
  }

  // =========================================================================
  // 6. SHEET: Gaji (Payroll Support Schedule with Live Formulas)
  // =========================================================================
  if (include("Gaji") || includeAll) {
    const ws = wb.addWorksheet("Gaji");
    ws.addRow([`SKEDUL GAJI, PPH 21, JAMSOSTEK & THR — ${safeLabel(scenario.name).toUpperCase()}`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);
    const hdr = ws.addRow([
      "Kelompok",
      "Jabatan / Posisi",
      "Gaji Pokok",
      "Tunjangan",
      "Penghasilan / Bln",
      "Bln / Thn",
      "Penghasilan / Thn",
      "PTKP",
      "PKP",
      "Tarif Pajak",
      "Est. PPh / Bln",
      "Tarif Jamsostek",
      "Jamsostek / Bln",
      "THR",
    ]);
    styleHeaderRow(hdr);

    const payrollGroups = engineInput?.payrollGroups ?? [];
    payrollGroups.forEach((pg, idx) => {
      const rNum = 4 + idx;
      const calcRow = result.supportModules.payroll.rows[idx];
      const row = ws.getRow(rNum);
      row.getCell(1).value = pg.group_name;
      row.getCell(2).value = safeLabel(pg.role_name);
      row.getCell(3).value = pg.base_salary;
      row.getCell(3).fill = INPUT_FILL;
      row.getCell(4).value = pg.allowance;
      row.getCell(4).fill = INPUT_FILL;
      row.getCell(5).value = { formula: `C${rNum}+D${rNum}`, result: calcRow?.monthlyIncome ?? pg.base_salary + pg.allowance };
      row.getCell(6).value = pg.months_per_year;
      row.getCell(7).value = { formula: `C${rNum}*F${rNum}`, result: calcRow?.annualIncome ?? pg.base_salary * pg.months_per_year };
      row.getCell(8).value = pg.ptkp;
      row.getCell(9).value = { formula: `MAX(0,G${rNum}-H${rNum})`, result: calcRow?.pkp ?? 0 };
      row.getCell(10).value = pg.tax_rate;
      row.getCell(10).numFmt = NUM_FMT_PCT;
      row.getCell(11).value = {
        formula: `IF(AND(I${rNum}>60000000,J${rNum}>0.05),((I${rNum}-60000000)*J${rNum}+3000000)/12,IF(I${rNum}>0,I${rNum}*J${rNum}/12,0))`,
        result: calcRow?.monthlyPph ?? 0,
      };
      row.getCell(12).value = pg.jamsostek_rate;
      row.getCell(12).numFmt = NUM_FMT_PCT;
      row.getCell(13).value = {
        formula: `IF(OR(A${rNum}="KARYAWAN",A${rNum}="MARKETING"),C${rNum}*L${rNum},0)`,
        result: calcRow?.monthlyJamsostek ?? 0,
      };
      row.getCell(14).value = {
        formula: `E${rNum}*${pg.thr_multiplier}`,
        result: calcRow?.thr ?? 0,
      };

      for (const c of [3, 4, 5, 7, 8, 9, 11, 13, 14]) {
        row.getCell(c).numFmt = NUM_FMT_RUPIAH;
      }
      row.commit();
    });

    if (payrollGroups.length > 0) {
      const totR = 4 + payrollGroups.length;
      const totRow = ws.getRow(totR);
      totRow.getCell(1).value = "TOTAL";
      for (const c of [3, 4, 5, 7, 11, 13, 14]) {
        const col = colLetter(c);
        totRow.getCell(c).value = { formula: `SUM(${col}4:${col}${totR - 1})` };
        totRow.getCell(c).numFmt = NUM_FMT_RUPIAH;
      }
      totRow.eachCell((cell) => {
        cell.fill = TOTAL_FILL;
        cell.font = { bold: true };
      });
      totRow.commit();
    }

    ws.getColumn(1).width = 14;
    ws.getColumn(2).width = 24;
    for (let c = 3; c <= 14; c++) ws.getColumn(c).width = 16;
  }

  // =========================================================================
  // 7. SHEET: Capex_DA_Jamrek (Live Asset, Depreciation, Amortization & Jamrek)
  // =========================================================================
  if (include("Capex_DA_Jamrek") || includeAll) {
    const ws = wb.addWorksheet("Capex_DA_Jamrek");
    ws.addRow([`SKEDUL CAPEX, AMORTISASI, PENYUSUTAN QUARRY & JAMREK — ${scenario.year}`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);
    const hdr = ws.addRow([
      "Tipe Modul",
      "Komoditas",
      "Nama Item",
      "Nilai Dasar (Rp)",
      "Umur (Bln)",
      "Persentase",
      "Dampak / Bulanan (Rp)",
      "Total Tahunan (Rp)",
    ]);
    styleHeaderRow(hdr);

    const mods = engineInput?.assetModules ?? [];
    mods.forEach((mod, idx) => {
      const rNum = 4 + idx;
      const row = ws.getRow(rNum);
      row.getCell(1).value = mod.module_type;
      row.getCell(2).value = safeLabel(mod.commodity ?? "-");
      row.getCell(3).value = safeLabel(mod.item_name);
      row.getCell(4).value = mod.amount;
      row.getCell(4).fill = INPUT_FILL;
      row.getCell(4).numFmt = NUM_FMT_RUPIAH;
      row.getCell(5).value = mod.useful_life_months;
      row.getCell(6).value = mod.percentage;
      row.getCell(6).numFmt = NUM_FMT_PCT;

      if (mod.module_type === "AMORTISASI_SERTIFIKAT" || mod.module_type === "QUARRY_INFRA") {
        const life = mod.useful_life_months > 0 ? mod.useful_life_months : 240;
        const monthly = mod.amount / life;
        row.getCell(7).value = { formula: `IF(E${rNum}>0,D${rNum}/E${rNum},0)`, result: monthly };
        row.getCell(8).value = {
          formula: mod.module_type === "QUARRY_INFRA" ? `G${rNum}*6` : `G${rNum}*12`,
          result: mod.module_type === "QUARRY_INFRA" ? monthly * 6 : monthly * 12,
        };
      } else if (mod.module_type === "PENYUSUTAN_IUP") {
        row.getCell(7).value = { formula: `D${rNum}`, result: mod.amount };
        row.getCell(8).value = { formula: `G${rNum}*12`, result: mod.amount * 12 };
      } else if (mod.module_type === "JAMREK") {
        row.getCell(7).value = 0;
        row.getCell(8).value = { formula: `D${rNum}*F${rNum}`, result: mod.amount * mod.percentage };
      } else if (mod.module_type === "DAMPAK_SHL") {
        row.getCell(7).value = mod.economic_impact;
        row.getCell(8).value = { formula: `G${rNum}`, result: mod.economic_impact };
      } else {
        row.getCell(7).value = 0;
        row.getCell(8).value = { formula: `D${rNum}`, result: mod.amount };
      }
      row.getCell(7).numFmt = NUM_FMT_RUPIAH;
      row.getCell(8).numFmt = NUM_FMT_RUPIAH;
      row.commit();
    });

    ws.getColumn(1).width = 24;
    ws.getColumn(2).width = 16;
    ws.getColumn(3).width = 34;
    for (let c = 4; c <= 8; c++) ws.getColumn(c).width = 18;
  }

  // =========================================================================
  // 8. SHEET: Detil_LR (Live SUMIFS referencing Prog/RKAP by lr_category)
  // Layout:
  //   Col A: Kategori LR
  //   Cols B..M (2..13): Jan..Des = SUMIFS('Prog'!H$5:H$N, 'Prog'!$C$5:$C$N, $A{r})
  //   Col N (14): Total = SUM(B{r}:M{r})
  // =========================================================================
  const detilLrRowByCat = new Map<string, number>();
  let detilLrEbitdaRow = 0;
  {
    const ws = wb.addWorksheet("Detil_LR");
    ws.addRow([`DETIL LABA RUGI BULANAN — ${safeLabel(scenario.name).toUpperCase()} (RUPIAH PENUH)`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);
    const hdr = ws.addRow(["Kategori Detil LR", ...MONTH_NAMES, `Total ${scenario.year}`]);
    styleHeaderRow(hdr);

    // Ensure all canonical LR categories exist so PL formulas never break
    const canonicalCats = [
      "Domestik",
      "Ekspor",
      "Bahan Baku HPP",
      "Jasa Tambang HPP",
      "Retribusi HPP",
      "Deplesi HPP",
      "Reklamasi HPP",
      "Penyusutan & Amortisasi HPP",
      "Selisih Persediaan HPP",
      "Energi Listrik",
      "Tenaga Kerja",
      "Pemeliharaan",
      "Deplesi, Penyusutan & Amortisasi",
      "Urusan Umum dan Administrasi Kantor",
      "Pajak & Asuransi",
      "Tenaga Kerja Pasar",
      "Urusan Umum Pasar",
      "Beban Bunga",
      "Pendapatan Lain-lain",
      "Pendapatan Bunga",
      "Selisih Kurs",
      "PPh Badan",
    ];
    const allCats = Array.from(
      new Set([...canonicalCats, ...result.detilLR.map((d) => d.category)])
    );

    const detilLookup = new Map(result.detilLR.map((d) => [d.category, d]));

    allCats.forEach((cat, idx) => {
      const rNum = 4 + idx;
      detilLrRowByCat.set(cat, rNum);
      const existing = detilLookup.get(cat);
      const row = ws.getRow(rNum);
      row.getCell(1).value = cat;

      for (let m = 0; m < 12; m++) {
        const gridCol = colLetter(8 + m);
        const val = Number((existing?.monthly[m] ?? 0).toFixed(2));
        row.getCell(2 + m).value = {
          formula: `SUMIFS('${gridSheetName}'!${gridCol}$5:${gridCol}$${gridLastRow},'${gridSheetName}'!$C$5:$C$${gridLastRow},$A${rNum})`,
          result: val,
        };
        row.getCell(2 + m).numFmt = NUM_FMT_RUPIAH;
      }

      row.getCell(14).value = {
        formula: `SUM(B${rNum}:M${rNum})`,
        result: Number((existing?.total ?? 0).toFixed(2)),
      };
      row.getCell(14).numFmt = NUM_FMT_RUPIAH;
      row.getCell(14).font = { bold: true };
      row.commit();
    });

    // Canonical EBITDA parity row in Detil_LR (linked directly to PL EBITDA * 1_000_000 — §7.5 single source)
    detilLrEbitdaRow = 4 + allCats.length + 1;
    const ebRow = ws.getRow(detilLrEbitdaRow);
    ebRow.getCell(1).value = "EBITDA (Kanonik = Laba Usaha Sebelum Bunga + D&A 1x)";
    ebRow.getCell(1).font = { bold: true };
    ebRow.getCell(14).value = {
      formula: `PL!B20*1000000`,
      result: Number((result.pl.ebitda * 1_000_000).toFixed(2)),
    };
    ebRow.getCell(14).numFmt = NUM_FMT_RUPIAH;
    ebRow.eachCell((c) => {
      c.fill = TOTAL_FILL;
      c.font = { bold: true };
    });
    ebRow.commit();

    ws.getColumn(1).width = 38;
    for (let c = 2; c <= 14; c++) ws.getColumn(c).width = 16;
  }

  // =========================================================================
  // 9. SHEET: PL (Live Formulas referencing Detil_LR / 1,000,000 — Jutaan Rupiah)
  // Exact row map:
  //   Row 5 : Penjualan Netto
  //   Row 6 : HPP
  //   Row 7 : Laba Kotor (=5-6)
  //   Row 8 : Beban Adm & Umum
  //   Row 9 : Beban Pemasaran
  //   Row 10: Jumlah Beban Usaha (=8+9)
  //   Row 11: Laba Usaha Sebelum Bunga (=7-10)
  //   Row 12: Beban Bunga
  //   Row 13: Laba Usaha Setelah Bunga (=11-12)
  //   Row 14: Pendapatan (Beban) Lain-lain
  //   Row 15: Pendapatan Bunga
  //   Row 16: Selisih Kurs
  //   Row 17: Laba Sebelum Pajak (=13+14+15+16)
  //   Row 18: PPh Badan
  //   Row 19: Laba Setelah Pajak (=17-18)
  //   Row 20: EBITDA (=11+21) -- wait: put Penyusutan at 20, EBITDA at 21 -> adjust Detil_LR ref!
  // Let's keep Row 19 = Laba Setelah Pajak, Row 20 = Penyusutan & Amortisasi, Row 21 = EBITDA!
  // =========================================================================
  let plEbitdaRow = 21;
  {
    const ws = wb.addWorksheet("PL");
    ws.addRow([`LAPORAN LABA RUGI KOMPREHENSIF — ${safeLabel(scenario.name).toUpperCase()}`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([`Tahun ${scenario.year} (Dalam Jutaan Rupiah) | Skenario: ${scenario.with_shl ? "Dengan SHL" : "Tanpa SHL"}`]);
    ws.addRow([]);

    const headerRow = ws.addRow(["Uraian", `${scenario.type} ${scenario.year}`, ...MONTH_NAMES]);
    styleHeaderRow(headerRow);

    const catSumFormula = (cats: string[], colIdx: number, negate = false) => {
      const col = colLetter(colIdx);
      const terms = cats
        .map((c) => detilLrRowByCat.get(c))
        .filter((r): r is number => r !== undefined)
        .map((r) => `Detil_LR!${col}${r}`);
      if (terms.length === 0) return "0";
      const expr = `(${terms.join("+")})/1000000`;
      return negate ? `-(${expr})` : expr;
    };

    const hppCats = Array.from(detilLrRowByCat.keys()).filter(
      (c) => c.endsWith("HPP") || c === "Selisih Persediaan" || c === "Selisih Persediaan HPP"
    );
    const admCats = [
      "Energi Listrik",
      "Tenaga Kerja",
      "Pemeliharaan",
      "Deplesi, Penyusutan & Amortisasi",
      "Urusan Umum dan Administrasi Kantor",
      "Pajak & Asuransi",
    ];
    const mktCats = Array.from(detilLrRowByCat.keys()).filter(
      (c) => c.endsWith("Pasar") || c.includes("Pemasaran")
    );
    const depCats = Array.from(detilLrRowByCat.keys()).filter((c) =>
      c.includes("Penyusutan & Amortisasi")
    );

    const setPlRow = (
      rNum: number,
      label: string,
      buildMonthFormula: (detilColIdx: number, plCol: string) => string,
      annualResult: number,
      monthlyResults: number[] | undefined,
      style?: "subtotal" | "total"
    ) => {
      const row = ws.getRow(rNum);
      row.getCell(1).value = label;
      row.getCell(2).value = {
        formula: `SUM(C${rNum}:N${rNum})`,
        result: Number(annualResult.toFixed(4)),
      };
      row.getCell(2).numFmt = NUM_FMT_MILLIONS;
      for (let m = 0; m < 12; m++) {
        const plCol = colLetter(3 + m);
        row.getCell(3 + m).value = {
          formula: buildMonthFormula(2 + m, plCol),
          result: Number((monthlyResults?.[m] ?? 0).toFixed(4)),
        };
        row.getCell(3 + m).numFmt = NUM_FMT_MILLIONS;
      }
      if (style === "total") {
        row.eachCell((c) => {
          c.fill = TOTAL_FILL;
          c.font = { bold: true };
        });
      } else if (style === "subtotal") {
        row.eachCell((c) => {
          c.fill = SUBHEADER_FILL;
          c.font = { bold: true };
        });
      }
      row.commit();
    };

    const getLineMonthly = (key: string) =>
      result.pl.lines.find((l) => l.key === key)?.monthlyMillions;

    setPlRow(5, "Hasil Penjualan Netto", (dc) => catSumFormula(["Domestik", "Ekspor"], dc), result.pl.penjualanNetto, getLineMonthly("penjualan_netto"));
    setPlRow(6, "Harga Pokok Penjualan", (dc) => catSumFormula(hppCats, dc), result.pl.hpp, getLineMonthly("hpp"));
    setPlRow(7, "Laba Kotor", (_, pc) => `${pc}5-${pc}6`, result.pl.labaKotor, undefined, "subtotal");
    setPlRow(8, "   Beban Administrasi & Umum", (dc) => catSumFormula(admCats, dc), result.pl.lines.find((l) => l.key === "adm_umum")?.amountMillions ?? 0, getLineMonthly("adm_umum"));
    setPlRow(9, "   Beban Pemasaran / Penjualan", (dc) => catSumFormula(mktCats, dc), result.pl.lines.find((l) => l.key === "pemasaran")?.amountMillions ?? 0, getLineMonthly("pemasaran"));
    setPlRow(10, "Jumlah Beban Usaha", (_, pc) => `${pc}8+${pc}9`, result.pl.bebanUsaha, undefined, "subtotal");
    setPlRow(11, "Laba Usaha Sebelum Bunga", (_, pc) => `${pc}7-${pc}10`, result.pl.labaUsahaSebelumBunga, undefined, "subtotal");
    setPlRow(12, "Beban Bunga", (dc) => catSumFormula(["Beban Bunga"], dc), result.pl.bebanBunga, getLineMonthly("beban_bunga"));
    setPlRow(13, "Laba Usaha Setelah Bunga", (_, pc) => `${pc}11-${pc}12`, result.pl.labaUsahaSetelahBunga, undefined, "subtotal");
    setPlRow(14, "Pendapatan (Beban) Lain-lain", (dc) => catSumFormula(["Pendapatan Lain-lain"], dc, true), result.pl.pendapatanBebanLain, getLineMonthly("lain_lain"));
    setPlRow(15, "Pendapatan Bunga", (dc) => catSumFormula(["Pendapatan Bunga"], dc, true), result.pl.pendapatanBunga, getLineMonthly("pendapatan_bunga"));
    setPlRow(16, "Selisih Kurs", (dc) => catSumFormula(["Selisih Kurs"], dc, true), result.pl.selisihKurs, undefined);
    setPlRow(17, "Laba Sebelum Pajak", (_, pc) => `${pc}13+${pc}14+${pc}15+${pc}16`, result.pl.labaSebelumPajak, undefined, "subtotal");
    setPlRow(18, "PPh Badan", (dc) => catSumFormula(["PPh Badan"], dc), result.pl.pphBadan, undefined);
    setPlRow(19, "Laba Setelah Pajak", (_, pc) => `${pc}17-${pc}18`, result.pl.labaSetelahPajak, undefined, "total");
    setPlRow(20, "Penyusutan & Amortisasi", (dc) => catSumFormula(depCats, dc), result.pl.penyusutan, getLineMonthly("penyusutan"));
    setPlRow(21, "EBITDA", (_, pc) => `${pc}11+${pc}20`, result.pl.ebitda, undefined, "total");
    plEbitdaRow = 21;

    // Update Detil_LR canonical EBITDA formula to exact PL!B21
    const detilWs = wb.getWorksheet("Detil_LR");
    if (detilWs && detilLrEbitdaRow > 0) {
      detilWs.getRow(detilLrEbitdaRow).getCell(14).value = {
        formula: `PL!B${plEbitdaRow}*1000000`,
        result: Number((result.pl.ebitda * 1_000_000).toFixed(2)),
      };
    }

    // Operational KPI & Margin Block (§7.5 corrected formulas — N/A when denominator = 0)
    ws.addRow([]);
    const volRow = ws.getRow(23);
    volRow.getCell(1).value = "Volume Penjualan (Ton)";
    volRow.getCell(2).value = { formula: "Input_Asumsi!C4", result: result.pl.volumeTon };
    volRow.getCell(2).numFmt = NUM_FMT_RUPIAH;

    const aspRow = ws.getRow(24);
    aspRow.getCell(1).value = "Weighted ASP (Rp/Ton)";
    aspRow.getCell(2).value = {
      formula: 'IF(B23=0,"N/A",(B5*1000000)/B23)',
      result: result.pl.weightedAspRupiah ?? "N/A",
    };
    aspRow.getCell(2).numFmt = NUM_FMT_RUPIAH;

    const gmRow = ws.getRow(25);
    gmRow.getCell(1).value = "Gross Margin (%)";
    gmRow.getCell(2).value = {
      formula: 'IF(B5=0,"N/A",B7/B5)',
      result: result.pl.grossMarginPct ?? "N/A",
    };
    gmRow.getCell(2).numFmt = NUM_FMT_PCT;

    const emRow = ws.getRow(26);
    emRow.getCell(1).value = "EBITDA Margin (%)";
    emRow.getCell(2).value = {
      formula: 'IF(B5=0,"N/A",B21/B5)',
      result: result.pl.ebitdaMarginPct ?? "N/A",
    };
    emRow.getCell(2).numFmt = NUM_FMT_PCT;

    ws.getColumn(1).width = 36;
    for (let c = 2; c <= 14; c++) ws.getColumn(c).width = 14;
  }

  // =========================================================================
  // 10. SHEET: CF (Cash Flow — Live SUMIFS from Prog/RKAP / 1,000,000)
  // =========================================================================
  let cfOpRow = 0;
  let cfInvRow = 0;
  let cfShlRow = 0;
  let cfNpRow = 0;
  let cfIntPayRow = 0;
  let cfFinRow = 0;
  let cfEndRow = 0;
  {
    const ws = wb.addWorksheet("CF");
    ws.addRow([`PROYEKSI ARUS KAS (CASH FLOW) — ${safeLabel(scenario.name).toUpperCase()}`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([`Tahun ${scenario.year} (Dalam Jutaan Rupiah)`]);
    ws.addRow([]);

    const headerRow = ws.addRow(["Uraian Arus Kas", ...MONTH_NAMES, `Total ${scenario.year}`]);
    styleHeaderRow(headerRow);

    let rCursor = 5;
    const addCfCategoryRow = (
      label: string,
      cfCatKey: string,
      sign: 1 | -1,
      monthlyM: number[],
      totalM: number
    ) => {
      const rNum = rCursor++;
      const row = ws.getRow(rNum);
      row.getCell(1).value = `   ${label}`;
      for (let m = 0; m < 12; m++) {
        const gCol = colLetter(8 + m);
        const rawFormula = `SUMIFS('${gridSheetName}'!${gCol}$5:${gCol}$${gridLastRow},'${gridSheetName}'!$D$5:$D$${gridLastRow},"${cfCatKey}")/1000000`;
        row.getCell(2 + m).value = {
          formula: sign === -1 ? `-(${rawFormula})` : rawFormula,
          result: Number((monthlyM[m] ?? 0).toFixed(4)),
        };
        row.getCell(2 + m).numFmt = NUM_FMT_MILLIONS;
      }
      row.getCell(14).value = {
        formula: `SUM(B${rNum}:M${rNum})`,
        result: Number(totalM.toFixed(4)),
      };
      row.getCell(14).numFmt = NUM_FMT_MILLIONS;
      row.commit();
      return rNum;
    };

    const addSectionHeader = (title: string) => {
      const r = ws.getRow(rCursor++);
      r.getCell(1).value = title;
      r.getCell(1).font = { bold: true };
      r.commit();
    };

    addSectionHeader("Cash Flow from Operation — Receipt");
    const opStart = rCursor;
    addCfCategoryRow("Payment from Customer", "Payment from Customer", 1, result.cf.operatingReceipt[0]?.monthlyMillions ?? [], result.cf.operatingReceipt[0]?.amountMillions ?? 0);
    addCfCategoryRow("Others Income", "Others Income", -1, result.cf.operatingReceipt[1]?.monthlyMillions ?? [], result.cf.operatingReceipt[1]?.amountMillions ?? 0);
    addSectionHeader("Cash Flow from Operation — Disbursement");
    const disStart = rCursor;
    addCfCategoryRow("Payment to Suppliers", "Payment to Suppliers", -1, result.cf.operatingDisbursement[0]?.monthlyMillions ?? [], result.cf.operatingDisbursement[0]?.amountMillions ?? 0);
    addCfCategoryRow("Payment to Employees", "Payment to Employees", -1, result.cf.operatingDisbursement[1]?.monthlyMillions ?? [], result.cf.operatingDisbursement[1]?.amountMillions ?? 0);
    addCfCategoryRow("Payment of Tax", "Payment of Tax", -1, result.cf.operatingDisbursement[2]?.monthlyMillions ?? [], result.cf.operatingDisbursement[2]?.amountMillions ?? 0);
    addCfCategoryRow("Payment of Electricity", "Payment of Electricity", -1, result.cf.operatingDisbursement[3]?.monthlyMillions ?? [], result.cf.operatingDisbursement[3]?.amountMillions ?? 0);
    const opEnd = addCfCategoryRow("Others Payment", "Others payment", -1, result.cf.operatingDisbursement[4]?.monthlyMillions ?? [], result.cf.operatingDisbursement[4]?.amountMillions ?? 0);

    cfOpRow = rCursor++;
    {
      const row = ws.getRow(cfOpRow);
      row.getCell(1).value = "Cash Flow from Operation";
      for (let m = 0; m < 12; m++) {
        const c = colLetter(2 + m);
        row.getCell(2 + m).value = {
          formula: `SUM(${c}${opStart}:${c}${opStart + 1})+SUM(${c}${disStart}:${c}${opEnd})`,
          result: Number((result.cf.totalOperating[m] ?? 0).toFixed(4)),
        };
        row.getCell(2 + m).numFmt = NUM_FMT_MILLIONS;
      }
      row.getCell(14).value = { formula: `SUM(B${cfOpRow}:M${cfOpRow})`, result: Number(result.cf.annualOperating.toFixed(4)) };
      row.getCell(14).numFmt = NUM_FMT_MILLIONS;
      row.eachCell((c) => { c.fill = SUBHEADER_FILL; c.font = { bold: true }; });
      row.commit();
    }

    rCursor++;
    addSectionHeader("Cash Flow from Investment");
    const invStart = rCursor;
    addCfCategoryRow("Payment of Capex", "Payment of Capex", -1, result.cf.investingLines[0]?.monthlyMillions ?? [], result.cf.investingLines[0]?.amountMillions ?? 0);
    const invEnd = addCfCategoryRow("Placement of Jamrek", "Placement of Jamrek", -1, result.cf.investingLines[1]?.monthlyMillions ?? [], result.cf.investingLines[1]?.amountMillions ?? 0);

    cfInvRow = rCursor++;
    {
      const row = ws.getRow(cfInvRow);
      row.getCell(1).value = "Cash Flow from Investment";
      for (let m = 0; m < 12; m++) {
        const c = colLetter(2 + m);
        row.getCell(2 + m).value = {
          formula: `SUM(${c}${invStart}:${c}${invEnd})`,
          result: Number((result.cf.totalInvesting[m] ?? 0).toFixed(4)),
        };
        row.getCell(2 + m).numFmt = NUM_FMT_MILLIONS;
      }
      row.getCell(14).value = { formula: `SUM(B${cfInvRow}:M${cfInvRow})`, result: Number(result.cf.annualInvesting.toFixed(4)) };
      row.getCell(14).numFmt = NUM_FMT_MILLIONS;
      row.eachCell((c) => { c.fill = SUBHEADER_FILL; c.font = { bold: true }; });
      row.commit();
    }

    rCursor++;
    addSectionHeader("Cash Flow from Financing");
    const finStart = rCursor;
    cfShlRow = addCfCategoryRow("Drawdown (SHL)", "Drawdown (SHL)", 1, result.cf.financingLines[0]?.monthlyMillions ?? [], result.cf.financingLines[0]?.amountMillions ?? 0);
    cfNpRow = addCfCategoryRow("Drawdown (NP)", "Drawdown (NP)", 1, result.cf.financingLines[1]?.monthlyMillions ?? [], result.cf.financingLines[1]?.amountMillions ?? 0);
    cfIntPayRow = addCfCategoryRow("Interest and Fin. Charges", "Interest and Fin. Charges", -1, result.cf.financingLines[2]?.monthlyMillions ?? [], result.cf.financingLines[2]?.amountMillions ?? 0);
    const finEnd = cfIntPayRow;

    cfFinRow = rCursor++;
    {
      const row = ws.getRow(cfFinRow);
      row.getCell(1).value = "Cash Flow from Financing";
      for (let m = 0; m < 12; m++) {
        const c = colLetter(2 + m);
        row.getCell(2 + m).value = {
          formula: `SUM(${c}${finStart}:${c}${finEnd})`,
          result: Number((result.cf.totalFinancing[m] ?? 0).toFixed(4)),
        };
        row.getCell(2 + m).numFmt = NUM_FMT_MILLIONS;
      }
      row.getCell(14).value = { formula: `SUM(B${cfFinRow}:M${cfFinRow})`, result: Number(result.cf.annualFinancing.toFixed(4)) };
      row.getCell(14).numFmt = NUM_FMT_MILLIONS;
      row.eachCell((c) => { c.fill = SUBHEADER_FILL; c.font = { bold: true }; });
      row.commit();
    }

    rCursor++;
    const surpRow = rCursor++;
    {
      const row = ws.getRow(surpRow);
      row.getCell(1).value = "Surplus (Deficit)";
      for (let m = 0; m < 12; m++) {
        const c = colLetter(2 + m);
        row.getCell(2 + m).value = {
          formula: `${c}${cfOpRow}+${c}${cfInvRow}+${c}${cfFinRow}`,
          result: Number((result.cf.surplusDeficit[m] ?? 0).toFixed(4)),
        };
        row.getCell(2 + m).numFmt = NUM_FMT_MILLIONS;
      }
      row.getCell(14).value = { formula: `SUM(B${surpRow}:M${surpRow})`, result: Number(result.cf.annualSurplusDeficit.toFixed(4)) };
      row.getCell(14).numFmt = NUM_FMT_MILLIONS;
      row.eachCell((c) => { c.fill = SUBHEADER_FILL; c.font = { bold: true }; });
      row.commit();
    }

    const begRow = rCursor++;
    cfEndRow = rCursor++;
    {
      const bRow = ws.getRow(begRow);
      const eRow = ws.getRow(cfEndRow);
      bRow.getCell(1).value = "Beginning Balance";
      eRow.getCell(1).value = "Ending Balance";

      for (let m = 0; m < 12; m++) {
        const c = colLetter(2 + m);
        const prevC = colLetter(1 + m);
        bRow.getCell(2 + m).value =
          m === 0
            ? { formula: "Input_Asumsi!C9/1000000", result: Number((result.cf.beginningBalance[0] ?? 0).toFixed(4)) }
            : { formula: `${prevC}${cfEndRow}`, result: Number((result.cf.beginningBalance[m] ?? 0).toFixed(4)) };
        bRow.getCell(2 + m).numFmt = NUM_FMT_MILLIONS;

        eRow.getCell(2 + m).value = {
          formula: `${c}${begRow}+${c}${surpRow}`,
          result: Number((result.cf.endingBalance[m] ?? 0).toFixed(4)),
        };
        eRow.getCell(2 + m).numFmt = NUM_FMT_MILLIONS;
      }

      bRow.getCell(14).value = { formula: `B${begRow}`, result: Number((result.cf.beginningBalance[0] ?? 0).toFixed(4)) };
      bRow.getCell(14).numFmt = NUM_FMT_MILLIONS;
      eRow.getCell(14).value = { formula: `M${cfEndRow}`, result: Number(result.cf.yearEndCash.toFixed(4)) };
      eRow.getCell(14).numFmt = NUM_FMT_MILLIONS;
      eRow.eachCell((c) => { c.fill = TOTAL_FILL; c.font = { bold: true }; });

      bRow.commit();
      eRow.commit();
    }

    ws.getColumn(1).width = 34;
    for (let c = 2; c <= 14; c++) ws.getColumn(c).width = 14;
  }

  // =========================================================================
  // 11. SHEET: Bunga_Funding (Live CF-Linked Auto-SHL Ceiling + Limit + Manual Override + ACT/360)
  // =========================================================================
  if (include("Bunga_Funding") || includeAll) {
    const ws = wb.addWorksheet("Bunga_Funding");
    ws.addRow([`SKEDUL PENDANAAN AUTO-SHL & BUNGA ACT/360 PER FASILITAS — ${scenario.year}`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);

    // Part A: Live Auto-SHL Deficit Proposal linked directly to CF sheet rows (G23)
    const aHdr = ws.addRow(["Simulasi Usulan SHL Otomatis (Rp Penuh)", ...MONTH_NAMES, "Total"]);
    styleHeaderRow(aHdr);

    const rowBeg = 4;
    const rowCfoCfi = 5;
    const rowCashBefore = 6;
    const rowRemCap = 7;
    const rowAutoShl = 8;
    const rowManualShl = 9;
    const rowEffShl = 10;
    const rowEndSim = 11;

    ws.getRow(rowBeg).getCell(1).value = "Kas Awal Bulan";
    ws.getRow(rowCfoCfi).getCell(1).value = "CFO + CFI + Financing Lain (Non-SHL, Live dari CF)";
    ws.getRow(rowCashBefore).getCell(1).value = "Kas Sebelum Pencairan SHL Baru";
    ws.getRow(rowRemCap).getCell(1).value = "Sisa Limit Fasilitas SHL Baru (0 = Tanpa Batas)";
    ws.getRow(rowAutoShl).getCell(1).value = "Usulan Pencairan SHL Otomatis (Kelipatan Rp 500 Jt)";
    ws.getRow(rowManualShl).getCell(1).value = "Override Manual Pencairan SHL (Kosong = Auto, 0 = Nol)";
    ws.getRow(rowEffShl).getCell(1).value = "Pencairan SHL Efektif";
    ws.getRow(rowEndSim).getCell(1).value = "Kas Akhir Simulasi Pendanaan";

    const manualShlByMonth = new Map<number, number>();
    if (newShlFacility) {
      for (const dd of engineInput?.loanDrawdowns ?? []) {
        if (dd.facility_id === newShlFacility.id && dd.is_manual_override) {
          manualShlByMonth.set(dd.month, Math.max(0, dd.amount));
        }
      }
    }

    let cumEffDrawnCache = 0;
    for (let m = 0; m < 12; m++) {
      const col = colLetter(2 + m);
      const prevCol = colLetter(1 + m);
      const begVal = (result.cf.beginningBalance[m] ?? 0) * 1_000_000;
      const cashBeforeVal = (result.cf.cashBeforeNewShl[m] ?? 0) * 1_000_000;
      const nonShlNetVal = cashBeforeVal - begVal;
      const autoShlVal = (result.cf.autoProposedShl[m] ?? 0) * 1_000_000;
      const effShlVal = (result.cf.effectiveShlDraw[m] ?? 0) * 1_000_000;
      const remCapVal = shlLimitRupiah > 0 ? Math.max(0, shlLimitRupiah - cumEffDrawnCache) : 0;

      ws.getRow(rowBeg).getCell(2 + m).value =
        m === 0
          ? { formula: "Input_Asumsi!C9", result: Math.round(begVal) }
          : { formula: `${prevCol}${rowEndSim}`, result: Math.round(begVal) };
      // G23: Live formula referencing CF sheet (no static cached non-SHL cash!)
      ws.getRow(rowCfoCfi).getCell(2 + m).value = {
        formula: `(CF!${col}${cfOpRow}+CF!${col}${cfInvRow}+CF!${col}${cfNpRow}+CF!${col}${cfIntPayRow})*1000000`,
        result: Math.round(nonShlNetVal),
      };
      ws.getRow(rowCashBefore).getCell(2 + m).value = {
        formula: `${col}${rowBeg}+${col}${rowCfoCfi}`,
        result: Math.round(cashBeforeVal),
      };
      ws.getRow(rowRemCap).getCell(2 + m).value =
        m === 0
          ? { formula: "Input_Asumsi!$C$10", result: Math.round(remCapVal) }
          : {
              formula: `IF(Input_Asumsi!$C$10>0,MAX(0,Input_Asumsi!$C$10-SUM($B$${rowEffShl}:${prevCol}$${rowEffShl})),0)`,
              result: Math.round(remCapVal),
            };
      ws.getRow(rowAutoShl).getCell(2 + m).value = {
        formula: `IF(${m + 1}<=Input_Asumsi!$C$5,0,IF(${col}${rowCashBefore}<Input_Asumsi!$C$6,IF(Input_Asumsi!$C$10>0,MIN(CEILING(Input_Asumsi!$C$6-${col}${rowCashBefore},Input_Asumsi!$C$7),FLOOR(${col}${rowRemCap},Input_Asumsi!$C$7)),CEILING(Input_Asumsi!$C$6-${col}${rowCashBefore},Input_Asumsi!$C$7)),0))`,
        result: Math.round(autoShlVal),
      };

      const manualOverrideVal = manualShlByMonth.get(m + 1);
      ws.getRow(rowManualShl).getCell(2 + m).value =
        manualOverrideVal !== undefined ? Math.round(manualOverrideVal) : null;
      ws.getRow(rowManualShl).getCell(2 + m).fill = INPUT_FILL;

      ws.getRow(rowEffShl).getCell(2 + m).value = {
        formula: `IF(ISNUMBER(${col}${rowManualShl}),${col}${rowManualShl},${col}${rowAutoShl})`,
        result: Math.round(effShlVal),
      };
      ws.getRow(rowEndSim).getCell(2 + m).value = {
        formula: `${col}${rowCashBefore}+${col}${rowEffShl}`,
        result: Math.round(cashBeforeVal + effShlVal),
      };

      cumEffDrawnCache += effShlVal;
      for (const rr of [
        rowBeg,
        rowCfoCfi,
        rowCashBefore,
        rowRemCap,
        rowAutoShl,
        rowManualShl,
        rowEffShl,
        rowEndSim,
      ]) {
        ws.getRow(rr).getCell(2 + m).numFmt = NUM_FMT_RUPIAH;
      }
    }

    ws.getRow(rowAutoShl).getCell(14).value = {
      formula: `SUM(B${rowAutoShl}:M${rowAutoShl})`,
      result: Math.round(result.cf.autoProposedShl.reduce((s, v) => s + v * 1_000_000, 0)),
    };
    ws.getRow(rowAutoShl).getCell(14).numFmt = NUM_FMT_RUPIAH;
    ws.getRow(rowEffShl).getCell(14).value = {
      formula: `SUM(B${rowEffShl}:M${rowEffShl})`,
      result: Math.round(result.cf.effectiveShlDraw.reduce((s, v) => s + v * 1_000_000, 0)),
    };
    ws.getRow(rowEffShl).getCell(14).numFmt = NUM_FMT_RUPIAH;
    ws.getRow(rowAutoShl).eachCell((c) => { c.fill = SUBHEADER_FILL; c.font = { bold: true }; });
    ws.getRow(rowEffShl).eachCell((c) => { c.fill = SUBHEADER_FILL; c.font = { bold: true }; });
    ws.getRow(rowEndSim).eachCell((c) => { c.fill = TOTAL_FILL; c.font = { bold: true }; });

    // Part B: Per-Facility ACT/360 Interest Schedule
    let rCur = 14;
    const fHdr = ws.getRow(rCur++);
    fHdr.values = [
      "Fasilitas Pinjaman",
      "Tipe",
      "Tarif/Thn",
      ...MONTH_NAMES.map((m) => `Bunga ${m}`),
      "Total Bunga (Rp)",
    ];
    styleHeaderRow(fHdr);
    fHdr.commit();

    const intStartRow = rCur;
    for (const fac of result.interest.facilities) {
      const balRowNum = rCur++;
      const intRowNum = rCur++;
      const isNewShl = Boolean(newShlFacility && fac.facility_id === newShlFacility.id);

      const bRow = ws.getRow(balRowNum);
      bRow.getCell(1).value = `${safeLabel(fac.facility_name)} — Saldo Pokok`;
      bRow.getCell(2).value = fac.facility_type;
      bRow.getCell(3).value = fac.annual_rate;
      bRow.getCell(3).numFmt = NUM_FMT_PCT;
      bRow.getCell(3).fill = INPUT_FILL;
      for (let m = 0; m < 12; m++) {
        const cachedBal = Math.round(fac.monthlyBalanceRupiah[m] ?? 0);
        if (isNewShl) {
          // G23: Link new SHL cumulative balance live to Part A effective SHL draws (or CF Drawdown SHL)
          const cfCol = colLetter(2 + m);
          bRow.getCell(4 + m).value = policy.autoProposeShl
            ? { formula: `SUM($B$${rowEffShl}:${cfCol}$${rowEffShl})`, result: cachedBal }
            : { formula: `SUM(CF!$B$${cfShlRow}:CF!${cfCol}$${cfShlRow})*1000000`, result: cachedBal };
        } else {
          bRow.getCell(4 + m).value = cachedBal;
        }
        bRow.getCell(4 + m).numFmt = NUM_FMT_RUPIAH;
      }
      bRow.commit();

      const iRow = ws.getRow(intRowNum);
      iRow.getCell(1).value = `${safeLabel(fac.facility_name)} — Beban Bunga ACT/360`;
      iRow.getCell(2).value = fac.facility_type;
      iRow.getCell(3).value = { formula: `C${balRowNum}`, result: fac.annual_rate };
      iRow.getCell(3).numFmt = NUM_FMT_PCT;
      for (let m = 0; m < 12; m++) {
        const balCol = colLetter(4 + m);
        const daysCol = colLetter(3 + m);
        iRow.getCell(4 + m).value = {
          formula: `(${balCol}${balRowNum}*$C${intRowNum}*Input_Asumsi!${daysCol}$${inputDaysRow})/Input_Asumsi!$C$8`,
          result: Number((fac.monthlyInterestRupiah[m] ?? 0).toFixed(2)),
        };
        iRow.getCell(4 + m).numFmt = NUM_FMT_RUPIAH;
      }
      iRow.getCell(16).value = {
        formula: `SUM(D${intRowNum}:O${intRowNum})`,
        result: Number(fac.totalInterestRupiah.toFixed(2)),
      };
      iRow.getCell(16).numFmt = NUM_FMT_RUPIAH;
      iRow.getCell(16).font = { bold: true };
      iRow.commit();
    }

    const totIntRowNum = rCur;
    const totIntRow = ws.getRow(totIntRowNum);
    totIntRow.getCell(1).value = "TOTAL BEBAN BUNGA SELURUH FASILITAS (Rp)";
    for (let m = 0; m < 12; m++) {
      const col = colLetter(4 + m);
      totIntRow.getCell(4 + m).value = {
        formula: `SUMIF($A$${intStartRow}:$A$${rCur - 1},"*Beban Bunga ACT/360",${col}$${intStartRow}:${col}$${rCur - 1})`,
        result: Number((result.interest.monthlyTotalRupiah[m] ?? 0).toFixed(2)),
      };
      totIntRow.getCell(4 + m).numFmt = NUM_FMT_RUPIAH;
    }
    totIntRow.getCell(16).value = {
      formula: `SUM(D${totIntRowNum}:O${totIntRowNum})`,
      result: Number(result.interest.totalInterestRupiah.toFixed(2)),
    };
    totIntRow.getCell(16).numFmt = NUM_FMT_RUPIAH;
    totIntRow.eachCell((c) => { c.fill = TOTAL_FILL; c.font = { bold: true }; });
    totIntRow.commit();

    // Backfill Override INTEREST_SHL Auto cells to reference Bunga_Funding total interest live (G22)
    const overrideWs = wb.getWorksheet("Override");
    if (overrideWs && interestOverrideRows.length > 0) {
      for (const ovRowNum of interestOverrideRows) {
        const ovRow = overrideWs.getRow(ovRowNum);
        for (let m = effectiveCutoff; m < 12; m++) {
          const bfCol = colLetter(4 + m);
          const autoCell = ovRow.getCell(5 + m);
          const cachedVal =
            typeof autoCell.value === "number"
              ? autoCell.value
              : Number((result.interest.monthlyTotalRupiah[m] ?? 0).toFixed(2));
          autoCell.value = {
            formula: `Bunga_Funding!${bfCol}$${totIntRowNum}`,
            result: cachedVal,
          };
        }
      }
    }

    ws.getColumn(1).width = 46;
    ws.getColumn(2).width = 10;
    ws.getColumn(3).width = 12;
    for (let c = 4; c <= 16; c++) ws.getColumn(c).width = 16;
  }

  // =========================================================================
  // 12. SHEET: TB (Trial Balance in Full Rupiah — Live Closing Balance Formulas)
  // Layout:
  //   Col A: Kode GL
  //   Col B: Nama Akun
  //   Col C: Tipe (PL / NERACA)
  //   Col D: Pos Laporan (key for Neraca SUMIFS)
  //   Col E: Saldo Awal
  //   Cols F..Q (6..17): Jan..Des Mutations
  //   Col R (18): Saldo Akhir = E{r}+SUM(F{r}:Q{r})
  // =========================================================================
  const tbStartRow = 5;
  const tbLastRow = tbStartRow + result.trialBalance.length - 1;
  const tbTotalRow = tbLastRow + 1;
  {
    const ws = wb.addWorksheet("TB");
    ws.addRow([`TRIAL BALANCE (GL 8 DIGIT UNIK) — ${safeLabel(scenario.name).toUpperCase()} — RUPIAH PENUH`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);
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
    styleHeaderRow(headerRow);

    result.trialBalance.forEach((rowData, idx) => {
      const rNum = tbStartRow + idx;
      const row = ws.getRow(rNum);
      row.getCell(1).value = rowData.account_code;
      row.getCell(2).value = safeLabel(rowData.account_name);
      row.getCell(3).value = rowData.statement_type;
      row.getCell(4).value = safeLabel(rowData.report_line ?? "BELUM TERMAPPING");
      row.getCell(5).value = Number(rowData.opening_balance.toFixed(2));
      row.getCell(5).numFmt = NUM_FMT_RUPIAH;

      // G22: Live SUMIFS formulas linking TB monthly mutations directly to Prog/RKAP Debet (Col U) & Kredit (Col V)
      const shlPrincipalAdj = rowData.source_items
        .filter((s) => s.item_id === "shl-principal-adj")
        .reduce((acc, s) => acc + s.total, 0);

      for (let m = 0; m < 12; m++) {
        const gCol = colLetter(8 + m);
        const cachedMut = Number((rowData.monthly_mutations[m] ?? 0).toFixed(2));
        const baseSumifs = `SUMIFS('${gridSheetName}'!${gCol}$5:${gCol}$${gridLastRow},'${gridSheetName}'!$U$5:$U$${gridLastRow},$A${rNum})-SUMIFS('${gridSheetName}'!${gCol}$5:${gCol}$${gridLastRow},'${gridSheetName}'!$V$5:$V$${gridLastRow},$A${rNum})`;
        const adjSuffix = m === 0 && Math.abs(shlPrincipalAdj) > 0.01 ? `+(${Number(shlPrincipalAdj.toFixed(2))})` : "";
        const monthFormula = `IF(${m + 1}<=Input_Asumsi!$C$5,0,${baseSumifs})${adjSuffix}`;
        row.getCell(6 + m).value = {
          formula: monthFormula,
          result: cachedMut,
        };
        row.getCell(6 + m).numFmt = NUM_FMT_RUPIAH;
      }

      row.getCell(18).value = {
        formula: `E${rNum}+SUM(F${rNum}:Q${rNum})`,
        result: Number(rowData.closing_balance.toFixed(2)),
      };
      row.getCell(18).numFmt = NUM_FMT_RUPIAH;
      row.getCell(18).font = { bold: true };
      row.commit();
    });

    const totRow = ws.getRow(tbTotalRow);
    totRow.getCell(1).value = "CHECK";
    totRow.getCell(2).value = "TOTAL DEBET - KREDIT (WAJIB = 0)";
    for (let c = 5; c <= 18; c++) {
      const col = colLetter(c);
      totRow.getCell(c).value = {
        formula: `SUM(${col}${tbStartRow}:${col}${tbLastRow})`,
        result: 0,
      };
      totRow.getCell(c).numFmt = NUM_FMT_RUPIAH;
    }
    totRow.eachCell((c) => { c.fill = TOTAL_FILL; c.font = { bold: true }; });
    totRow.commit();

    ws.getColumn(1).width = 12;
    ws.getColumn(2).width = 30;
    ws.getColumn(3).width = 10;
    ws.getColumn(4).width = 32;
    for (let c = 5; c <= 18; c++) ws.getColumn(c).width = 16;
  }

  // =========================================================================
  // 13. SHEET: Neraca (Live SUMIFS referencing TB!R5:R{last} / 1,000,000)
  // =========================================================================
  let neracaKasRow = 0;
  let neracaDiffRow = 0;
  {
    const ws = wb.addWorksheet("Neraca");
    ws.addRow([`PROYEKSI LAPORAN POSISI KEUANGAN (NERACA) — ${safeLabel(scenario.name).toUpperCase()}`]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([`Per 31 Desember ${scenario.year} (Dalam Jutaan Rupiah — Formula Live dari TB)`]);
    ws.addRow([]);

    const headerRow = ws.addRow(["ASET", `${scenario.type} ${scenario.year}`, "", "LIABILITAS & EKUITAS", `${scenario.type} ${scenario.year}`]);
    headerRow.eachCell((cell, col) => {
      if (col !== 3) {
        cell.fill = BRAND_HEADER_FILL;
        cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      }
    });

    const tbSumLine = (reportLine: string, negate = false) => {
      const f = `SUMIFS(TB!$R$${tbStartRow}:$R$${tbLastRow},TB!$D$${tbStartRow}:$D$${tbLastRow},"${reportLine}")/1000000`;
      return negate ? `-(${f})` : f;
    };

    type NeracaCellSpec = { label: string; formula?: string; result?: number | null; bold?: boolean; total?: boolean; isKas?: boolean; isDiff?: boolean };

    const leftSpecs: NeracaCellSpec[] = [
      { label: "Aset Lancar", bold: true },
      { label: "   Kas dan Bank", formula: tbSumLine("Kas dan Bank"), result: result.neraca.asetLancar[0]?.amountMillions ?? 0, isKas: true },
      { label: "   Piutang Usaha - Bersih", formula: tbSumLine("Piutang Usaha - Bersih"), result: result.neraca.asetLancar[1]?.amountMillions ?? 0 },
      { label: "   Persediaan", formula: tbSumLine("Persediaan"), result: result.neraca.asetLancar[2]?.amountMillions ?? 0 },
      { label: "   Pajak Dibayar Di Muka", formula: tbSumLine("Pajak Dibayar Di muka"), result: result.neraca.asetLancar[3]?.amountMillions ?? 0 },
      { label: "   Uang Muka", formula: tbSumLine("Uang muka"), result: result.neraca.asetLancar[4]?.amountMillions ?? 0 },
      { label: "Jumlah Aset Lancar", formula: "SUM(B6:B10)", result: result.neraca.totalAsetLancar, bold: true },
      { label: "Aset Tetap", bold: true },
      { label: "   Tanah", formula: tbSumLine("Tanah"), result: result.neraca.asetTetap[0]?.amountMillions ?? 0 },
      { label: "   Bangunan", formula: tbSumLine("Bangunan"), result: result.neraca.asetTetap[1]?.amountMillions ?? 0 },
      { label: "   Alat - Alat Berat & Kendaraan", formula: tbSumLine("Alat - Alat Berat & Kendaraan"), result: result.neraca.asetTetap[2]?.amountMillions ?? 0 },
      { label: "   Peralatan dan Perlengkapan", formula: tbSumLine("Peralatan dan perlengkapan"), result: result.neraca.asetTetap[3]?.amountMillions ?? 0 },
      { label: "   Akumulasi Penyusutan", formula: tbSumLine("Akumulasi Penyusutan"), result: result.neraca.asetTetap[4]?.amountMillions ?? 0 },
      { label: "Jumlah Aset Tetap", formula: "SUM(B13:B17)", result: result.neraca.totalAsetTetap, bold: true },
      { label: "Aset Lain-lain", bold: true },
      { label: "   Deposito yg Dibatasi Penggunaannya", formula: tbSumLine("Deposito yg dibatasi penggunaannya"), result: result.neraca.asetLainLain[0]?.amountMillions ?? 0 },
      { label: "   Pekerjaan Dalam Pelaksanaan", formula: tbSumLine("Pekerjaan Dalam Pelaksanaan"), result: result.neraca.asetLainLain[1]?.amountMillions ?? 0 },
      { label: "   Akm. Peny Impairment", formula: tbSumLine("Akm. Peny impairment"), result: result.neraca.asetLainLain[2]?.amountMillions ?? 0 },
      { label: "   Beban Ditangguhkan", formula: tbSumLine("Beban Ditangguhkan"), result: result.neraca.asetLainLain[3]?.amountMillions ?? 0 },
      { label: "Jumlah Aset Lain-lain", formula: "SUM(B20:B23)", result: result.neraca.totalAsetLainLain, bold: true },
      { label: "JUMLAH ASET", formula: "B11+B18+B24", result: result.neraca.totalAset, bold: true, total: true },
    ];

    const rightSpecs: NeracaCellSpec[] = [
      { label: "Liabilitas Lancar", bold: true },
      { label: "   Utang Usaha", formula: tbSumLine("Utang Usaha", true), result: result.neraca.liabilitasLancar[0]?.amountMillions ?? 0 },
      { label: "   Biaya Yang Masih Harus Dibayar", formula: tbSumLine("Biaya Yang Masih Harus Dibayar", true), result: result.neraca.liabilitasLancar[1]?.amountMillions ?? 0 },
      { label: "   Utang Pajak", formula: tbSumLine("Utang Pajak", true), result: result.neraca.liabilitasLancar[2]?.amountMillions ?? 0 },
      { label: "   Utang Bunga SHL", formula: tbSumLine("Utang bunga SHL", true), result: result.neraca.liabilitasLancar[3]?.amountMillions ?? 0 },
      { label: "   Utang SHL", formula: tbSumLine("Utang SHL", true), result: result.neraca.liabilitasLancar[4]?.amountMillions ?? 0 },
      { label: "   Utang Lain-lain", formula: tbSumLine("Utang Lain - Lain", true), result: result.neraca.liabilitasLancar[5]?.amountMillions ?? 0 },
      { label: "   Utang NP", formula: tbSumLine("Utang NP", true), result: result.neraca.liabilitasLancar[6]?.amountMillions ?? 0 },
      { label: "Jumlah Liabilitas Lancar", formula: "SUM(E6:E12)", result: result.neraca.totalLiabilitasLancar, bold: true },
      { label: "Ekuitas", bold: true },
      { label: "   Modal Disetor", formula: tbSumLine("Modal Disetor", true), result: result.neraca.ekuitas[0]?.amountMillions ?? 0 },
      { label: "   Saldo Laba Tahun Lalu", formula: tbSumLine("Saldo Laba tahun lalu", true), result: result.neraca.ekuitas[1]?.amountMillions ?? 0 },
      { label: "   Saldo Laba Tahun Jalan", formula: `-SUMIFS(TB!$R$${tbStartRow}:$R$${tbLastRow},TB!$C$${tbStartRow}:$C$${tbLastRow},"PL")/1000000`, result: result.neraca.ekuitas[2]?.amountMillions ?? 0 },
      { label: "Jumlah Ekuitas", formula: "SUM(E15:E17)", result: result.neraca.totalEkuitas, bold: true },
      { label: "JUMLAH LIABILITAS DAN EKUITAS", formula: "E13+E18", result: result.neraca.totalLiabilitasDanEkuitas, bold: true, total: true },
      { label: "Selisih Balance (Liabilitas & Ekuitas - Aset)", formula: "E19-B25", result: result.neraca.balanceDiffMillions, bold: true, total: true, isDiff: true },
    ];

    const maxLen = Math.max(leftSpecs.length, rightSpecs.length);
    for (let i = 0; i < maxLen; i++) {
      const rNum = 5 + i;
      const L = leftSpecs[i];
      const R = rightSpecs[i];
      const row = ws.getRow(rNum);

      if (L) {
        if (L.isKas) neracaKasRow = rNum;
        row.getCell(1).value = L.label;
        if (L.formula) {
          row.getCell(2).value = { formula: L.formula, result: Number((L.result ?? 0).toFixed(4)) };
          row.getCell(2).numFmt = NUM_FMT_MILLIONS;
        }
        if (L.bold) {
          row.getCell(1).font = { bold: true };
          row.getCell(2).font = { bold: true };
        }
        if (L.total) {
          row.getCell(1).fill = TOTAL_FILL;
          row.getCell(2).fill = TOTAL_FILL;
        }
      }

      if (R) {
        if (R.isDiff) neracaDiffRow = rNum;
        row.getCell(4).value = R.label;
        if (R.formula) {
          row.getCell(5).value = { formula: R.formula, result: Number((R.result ?? 0).toFixed(4)) };
          row.getCell(5).numFmt = NUM_FMT_MILLIONS;
        }
        if (R.bold) {
          row.getCell(4).font = { bold: true };
          row.getCell(5).font = { bold: true };
        }
        if (R.total) {
          row.getCell(4).fill = TOTAL_FILL;
          row.getCell(5).fill = TOTAL_FILL;
        }
      }
      row.commit();
    }

    ws.getColumn(1).width = 38;
    ws.getColumn(2).width = 18;
    ws.getColumn(3).width = 4;
    ws.getColumn(4).width = 40;
    ws.getColumn(5).width = 18;
  }

  // =========================================================================
  // 14. SHEET: Kontrol (Automated Live QA & Reconciliation Checks)
  // =========================================================================
  if (include("Kontrol") || includeAll) {
    const ws = wb.addWorksheet("Kontrol");
    ws.addRow(["KONTROL KUALITAS & REKONSILIASI OTOMATIS (FORMULA HIDUP)"]);
    ws.getRow(1).font = { bold: true, size: 12, color: { argb: "FF0F4C3A" } };
    ws.addRow([]);

    const hdr = ws.addRow(["Kode Kontrol", "Deskripsi Pemeriksaan", "Nilai Selisih", "Status Formula", "Tindakan"]);
    styleHeaderRow(hdr);

    const checks: Array<[string, string, string, number, string, string]> = [
      [
        "CHK_TB_BALANCE",
        "Trial Balance Debet = Kredit (Rp Penuh)",
        `TB!R${tbTotalRow}`,
        0,
        `IF(ABS(C4)<1,"OK","PERIKSA")`,
        "Pastikan seluruh jurnal debet/kredit seimbang",
      ],
      [
        "CHK_BS_BALANCE",
        "Persamaan Neraca Aset = Liabilitas + Ekuitas (Rp Juta)",
        `Neraca!E${neracaDiffRow}`,
        Number(result.neraca.balanceDiffMillions.toFixed(4)),
        `IF(ABS(C5)<0.001,"OK","PERIKSA")`,
        "Selisih Neraca harus 0 tanpa jurnal plug",
      ],
      [
        "CHK_EBITDA_PARITY",
        "Kesamaan EBITDA PL vs Detil LR (Rp Juta)",
        `PL!B${plEbitdaRow}-(Detil_LR!N${detilLrEbitdaRow}/1000000)`,
        0,
        `IF(ABS(C6)<0.001,"OK","PERIKSA")`,
        "EBITDA hanya dihitung satu kali dari node tunggal",
      ],
      [
        "CHK_CASH_BRIDGE",
        "Bridge Kas TB (Neraca) vs Kas Akhir CF (Rp Juta)",
        `Neraca!B${neracaKasRow}-CF!N${cfEndRow}`,
        Number(result.cf.cashTbCfGapMillions.toFixed(4)),
        `IF(ABS(C7)<0.01,"OK","BRIDGE PERLU REVIEW")`,
        "Verifikasi saldo awal kas/deposito 11135127 jika berbeda",
      ],
    ];

    checks.forEach((chk, idx) => {
      const rNum = 4 + idx;
      const row = ws.getRow(rNum);
      row.getCell(1).value = chk[0];
      row.getCell(2).value = chk[1];
      row.getCell(3).value = { formula: chk[2], result: chk[3] };
      row.getCell(3).numFmt = NUM_FMT_MILLIONS;
      row.getCell(4).value = { formula: chk[4], result: Math.abs(chk[3]) < 0.01 ? "OK" : "PERIKSA" };
      row.getCell(4).font = { bold: true };
      row.getCell(5).value = chk[5];
      row.commit();
    });

    if (result.reconciliationIssues.length > 0) {
      ws.addRow([]);
      const iHdr = ws.addRow(["Issue Code", "Severity", "Judul", "Sumber", "Tindakan Rekomendasi"]);
      styleHeaderRow(iHdr);
      for (const iss of result.reconciliationIssues) {
        ws.addRow([
          iss.code,
          iss.severity,
          safeLabel(iss.title),
          safeLabel(iss.source),
          safeLabel(iss.recommendedAction),
        ]);
      }
    }

    ws.getColumn(1).width = 24;
    ws.getColumn(2).width = 44;
    ws.getColumn(3).width = 18;
    ws.getColumn(4).width = 22;
    ws.getColumn(5).width = 48;
  }

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
