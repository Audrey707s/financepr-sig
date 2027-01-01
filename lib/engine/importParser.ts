import ExcelJS from "exceljs";

export type ImportDatasetType = "GL_MOVEMENT" | "TB_CLOSING" | "CF_MOVEMENT";
export type ImportInputMode = "MOVEMENT" | "YTD" | "BALANCE";
export type ImportUnit = "IDR" | "THOUSAND" | "MILLION";

export interface RealisasiParseOptions {
  datasetType?: ImportDatasetType;
  inputMode?: ImportInputMode;
  unit?: ImportUnit;
  cutoffMonth?: number; // optional explicit cutoff for YTD differencing or trailing zero preservation
}

export function parseStrictDatasetType(raw: string | null | undefined): ImportDatasetType | null {
  if (!raw || raw.trim() === "") return "GL_MOVEMENT";
  const upper = raw.trim().toUpperCase();
  if (upper === "GL_MOVEMENT" || upper === "TB_CLOSING" || upper === "CF_MOVEMENT") {
    return upper;
  }
  return null;
}

export function parseStrictInputMode(
  raw: string | null | undefined,
  datasetType: ImportDatasetType = "GL_MOVEMENT"
): ImportInputMode | null {
  if (!raw || raw.trim() === "") {
    return datasetType === "TB_CLOSING" ? "BALANCE" : "MOVEMENT";
  }
  const upper = raw.trim().toUpperCase();
  if (upper === "MOVEMENT" || upper === "YTD" || upper === "BALANCE") {
    return upper;
  }
  return null;
}

export function parseStrictUnit(raw: string | null | undefined): ImportUnit | null {
  if (!raw || raw.trim() === "") return "IDR";
  const upper = raw.trim().toUpperCase();
  if (upper === "IDR" || upper === "THOUSAND" || upper === "MILLION") {
    return upper;
  }
  return null;
}

export interface ParsedRealisasiRow {
  rowNumber: number;
  account_code: string;
  item_name: string;
  cost_group?: string;
  monthly: number[]; // length 12, normalized full Rupiah (MOVEMENT)
}

export interface ParsedBudgetRow {
  rowNumber: number;
  account_code: string;
  item_name: string;
  annual_budget: number; // full Rupiah
}

export interface ImportValidationError {
  rowNumber: number;
  field: string;
  message: string;
}

export interface ImportParseResult {
  valid: boolean;
  rows: ParsedRealisasiRow[];
  errors: ImportValidationError[];
  inputMode?: ImportInputMode;
  unit?: ImportUnit;
  detectedCutoffMonth?: number;
  monthlyTotals?: number[];
}

export interface BudgetImportParseResult {
  valid: boolean;
  rows: ParsedBudgetRow[];
  errors: ImportValidationError[];
}

export const MAX_IMPORT_FILE_BYTES = 15 * 1024 * 1024; // 15 MB safety cap (Blueprint NFR-06)
const GL_8_DIGIT_REGEX = /^[0-9]{8}$/;

/**
 * Neutralizes CSV / Excel formula injection characters (=, +, -, @, tab, CR) on text cells.
 * Keeps genuine numbers untouched; only applied to string fields.
 */
export function sanitizeSpreadsheetText(value: string): string {
  const trimmed = value.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export function getUnitMultiplier(unit: ImportUnit = "IDR"): number {
  if (unit === "MILLION") return 1_000_000;
  if (unit === "THOUSAND") return 1_000;
  return 1;
}

/**
 * Converts cumulative YTD values into monthly movements:
 *   Jan = YTD[0], Month m = YTD[m] - YTD[m-1] for m < effectiveCutoff.
 *   - Supports negative reversals & zero crossings (e.g. 100 -> 0 -> -10 yields [100, -100, -10]).
 *   - When explicit cutoffMonth is provided, preserves trailing explicit zero at cutoffMonth.
 *   - Months after effectiveCutoff remain 0 (never produces phantom negative reversal on blank forecast months).
 */
export function convertYtdToMonthlyMovements(
  ytdMonthly: number[],
  cutoffMonth?: number
): number[] {
  const padded = [...ytdMonthly];
  while (padded.length < 12) padded.push(0);

  let effectiveCutoff =
    cutoffMonth !== undefined && Number.isInteger(cutoffMonth)
      ? Math.max(0, Math.min(12, cutoffMonth))
      : 0;
  if (!effectiveCutoff) {
    for (let m = 11; m >= 0; m--) {
      if (Math.abs(padded[m]) > 1e-9) {
        effectiveCutoff = m + 1;
        break;
      }
    }
  }

  const movement = new Array<number>(12).fill(0);
  for (let m = 0; m < effectiveCutoff; m++) {
    movement[m] = m === 0 ? padded[0] : padded[m] - padded[m - 1];
  }
  return movement;
}

/**
 * Inspects raw XLSX bytes for disallowed macro/VBA payloads (NFR-06 safe import).
 */
export function hasDisallowedMacroPayload(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer);
  // Check PK zip magic header (0x50 0x4B)
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return true;
  }
  const textSample = new TextDecoder("latin1").decode(bytes);
  if (textSample.includes("vbaProject.bin") || textSample.includes("xl/macrosheets")) {
    return true;
  }
  return false;
}

/**
 * Splits a single CSV line respecting double-quoted fields (e.g. "Pengurusan laporan, amdal").
 */
function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseExcelNumericCell(cellVal: ExcelJS.CellValue): number {
  if (cellVal === null || cellVal === undefined || cellVal === "") return 0;
  if (typeof cellVal === "object" && "result" in cellVal) {
    return Number(cellVal.result ?? 0);
  }
  return Number(cellVal);
}

function computeDetectedCutoffAndTotals(rows: ParsedRealisasiRow[]): {
  detectedCutoffMonth: number;
  monthlyTotals: number[];
} {
  const monthlyTotals = new Array<number>(12).fill(0);
  let detectedCutoffMonth = 0;
  for (const r of rows) {
    for (let m = 0; m < 12; m++) {
      const val = r.monthly[m] ?? 0;
      monthlyTotals[m] += val;
      if (Math.abs(val) > 1e-9 && m + 1 > detectedCutoffMonth) {
        detectedCutoffMonth = m + 1;
      }
    }
  }
  return { detectedCutoffMonth, monthlyTotals };
}

/**
 * Validates and parses monthly matrix CSV text:
 * Header: account_code,item_name,Jan,Feb,Mar,Apr,Mei,Jun,Jul,Agu,Sep,Okt,Nov,Des
 * Supports MOVEMENT (default) and YTD cumulative differencing, plus unit normalization (IDR/THOUSAND/MILLION).
 */
export function parseRealisasiCsv(
  csvText: string,
  options?: RealisasiParseOptions
): ImportParseResult {
  const datasetType: ImportDatasetType = options?.datasetType ?? "GL_MOVEMENT";
  const inputMode: ImportInputMode =
    options?.inputMode ?? (datasetType === "TB_CLOSING" ? "BALANCE" : "MOVEMENT");
  const unit: ImportUnit = options?.unit ?? "IDR";
  const unitMult = getUnitMultiplier(unit);

  if (datasetType === "TB_CLOSING" && inputMode === "YTD") {
    return {
      valid: false,
      rows: [],
      errors: [
        {
          rowNumber: 0,
          field: "inputMode",
          message: "Dataset TB_CLOSING adalah saldo akhir (BALANCE), tidak boleh didiferensiasi sebagai YTD.",
        },
      ],
    };
  }

  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      valid: false,
      rows: [],
      errors: [{ rowNumber: 1, field: "file", message: "File kosong atau hanya berisi header." }],
    };
  }

  const rows: ParsedRealisasiRow[] = [];
  const errors: ImportValidationError[] = [];

  for (let i = 1; i < lines.length; i++) {
    const rowNumber = i + 1;
    const cols = splitCsvLine(lines[i]);

    const accountCode = cols[0] ?? "";
    const itemName = cols[1] ?? "";

    if (!GL_8_DIGIT_REGEX.test(accountCode)) {
      errors.push({
        rowNumber,
        field: "account_code",
        message: `Kode akun GL "${accountCode}" tidak valid. Wajib tepat 8 digit angka.`,
      });
    }

    if (!itemName) {
      errors.push({
        rowNumber,
        field: "item_name",
        message: "Nama pos (item_name) tidak boleh kosong.",
      });
    }

    if (cols.length < 14) {
      errors.push({
        rowNumber,
        field: "columns",
        message: `Jumlah kolom (${cols.length}) kurang dari 14 (account_code, item_name, Jan..Des).`,
      });
      continue;
    }

    const rawMonthly: number[] = [];
    for (let m = 0; m < 12; m++) {
      const raw = cols[2 + m] ?? "0";
      const cleaned = raw === "" || raw === "-" ? "0" : raw.replace(/\s/g, "");
      const num = Number(cleaned);
      if (!Number.isFinite(num)) {
        errors.push({
          rowNumber,
          field: `Bulan ${m + 1}`,
          message: `Nilai "${raw}" pada bulan ${m + 1} bukan angka Rupiah yang valid.`,
        });
        rawMonthly.push(0);
      } else {
        rawMonthly.push(num * unitMult);
      }
    }

    const monthly =
      inputMode === "YTD" && datasetType !== "TB_CLOSING"
        ? convertYtdToMonthlyMovements(rawMonthly, options?.cutoffMonth)
        : rawMonthly;

    rows.push({
      rowNumber,
      account_code: accountCode,
      item_name: sanitizeSpreadsheetText(itemName),
      monthly,
    });
  }

  const { detectedCutoffMonth: autoDetectedCutoff, monthlyTotals } =
    computeDetectedCutoffAndTotals(rows);
  const detectedCutoffMonth =
    options?.cutoffMonth && options.cutoffMonth >= 1 && options.cutoffMonth <= 12
      ? Math.max(autoDetectedCutoff, options.cutoffMonth)
      : autoDetectedCutoff;

  return {
    valid: errors.length === 0,
    rows: errors.length === 0 ? rows : [],
    errors,
    inputMode,
    unit,
    detectedCutoffMonth,
    monthlyTotals,
  };
}

/**
 * Validates and parses monthly matrix XLSX buffer using exceljs.
 * Supports:
 * - Standard 14-column FinancePR template (col 1 = GL, col 2 = item_name, col 3..14 = Jan..Des)
 * - Legacy `real upto 8` layout (col 1 = GL, col 2 = Activity RKAP, col 3 = Grouping CS, col 4..11+ = Jan..Des,
 *   automatically skipping summary/control rows like TOTAL without error and preserving duplicate GL 63130011 across distinct activities!)
 */
export async function parseRealisasiXlsx(
  buffer: ArrayBuffer,
  options?: RealisasiParseOptions
): Promise<ImportParseResult> {
  const datasetType: ImportDatasetType = options?.datasetType ?? "GL_MOVEMENT";
  const inputMode: ImportInputMode =
    options?.inputMode ?? (datasetType === "TB_CLOSING" ? "BALANCE" : "MOVEMENT");
  const unit: ImportUnit = options?.unit ?? "IDR";
  const unitMult = getUnitMultiplier(unit);

  if (datasetType === "TB_CLOSING" && inputMode === "YTD") {
    return {
      valid: false,
      rows: [],
      errors: [
        {
          rowNumber: 0,
          field: "inputMode",
          message: "Dataset TB_CLOSING adalah saldo akhir (BALANCE), tidak boleh didiferensiasi sebagai YTD.",
        },
      ],
    };
  }

  if (buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
    return {
      valid: false,
      rows: [],
      errors: [
        {
          rowNumber: 0,
          field: "file",
          message: "Ukuran file melebihi batas aman 15 MB.",
        },
      ],
    };
  }

  if (hasDisallowedMacroPayload(buffer)) {
    return {
      valid: false,
      rows: [],
      errors: [
        {
          rowNumber: 0,
          field: "file",
          message:
            "File XLSX tidak valid atau mengandung macro/VBA yang tidak diizinkan demi keamanan.",
        },
      ],
    };
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  // Prefer legacy `real upto ...` sheet if present, otherwise first worksheet
  const ws =
    wb.worksheets.find((s) => s.name.toLowerCase().includes("real upto")) ??
    wb.worksheets[0];

  if (!ws) {
    return {
      valid: false,
      rows: [],
      errors: [{ rowNumber: 1, field: "sheet", message: "Workbook tidak memiliki worksheet." }],
    };
  }

  // Detect whether col 3 is a Grouping/Cost-Group text column (legacy Real upto 8: A=GL, B=Activity, C=Grouping, D..=Months)
  const headerRow = ws.getRow(1);
  const h3 = String(headerRow.getCell(3).value ?? "").toLowerCase();
  const isLegacyGroupedLayout =
    h3.includes("group") || h3.includes("cs") || h3.includes("kategori");
  const monthStartCol = isLegacyGroupedLayout ? 4 : 3;

  const rows: ParsedRealisasiRow[] = [];
  const errors: ImportValidationError[] = [];

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // skip header
    const accountCode = String(row.getCell(1).value ?? "").trim();
    const itemName = String(row.getCell(2).value ?? "").trim();
    const costGroup = isLegacyGroupedLayout
      ? String(row.getCell(3).value ?? "").trim()
      : undefined;

    if (!accountCode && !itemName) return; // ignore trailing blank rows

    // Skip explicit control/subtotal rows in legacy workbooks (e.g. "TOTAL", "CONTROL", "SELISIH")
    const combinedLabel = `${accountCode} ${itemName}`.toLowerCase();
    if (
      isLegacyGroupedLayout &&
      !GL_8_DIGIT_REGEX.test(accountCode) &&
      (accountCode === "" ||
        combinedLabel.includes("total") ||
        combinedLabel.includes("jumlah") ||
        combinedLabel.includes("selisih") ||
        combinedLabel.includes("kontrol"))
    ) {
      return;
    }

    if (!GL_8_DIGIT_REGEX.test(accountCode)) {
      errors.push({
        rowNumber,
        field: "account_code",
        message: `Kode akun GL "${accountCode}" tidak valid. Wajib tepat 8 digit angka.`,
      });
    }

    if (!itemName) {
      errors.push({
        rowNumber,
        field: "item_name",
        message: "Nama pos (item_name) wajib diisi.",
      });
    }

    const rawMonthly: number[] = [];
    for (let m = 0; m < 12; m++) {
      const num = parseExcelNumericCell(row.getCell(monthStartCol + m).value);

      if (!Number.isFinite(num)) {
        errors.push({
          rowNumber,
          field: `Bulan ${m + 1}`,
          message: `Nilai pada bulan ${m + 1} bukan angka Rupiah penuh yang valid.`,
        });
        rawMonthly.push(0);
      } else {
        rawMonthly.push(num * unitMult);
      }
    }

    const monthly =
      inputMode === "YTD" && datasetType !== "TB_CLOSING"
        ? convertYtdToMonthlyMovements(rawMonthly, options?.cutoffMonth)
        : rawMonthly;

    rows.push({
      rowNumber,
      account_code: accountCode,
      item_name: sanitizeSpreadsheetText(itemName),
      cost_group: costGroup ? sanitizeSpreadsheetText(costGroup) : undefined,
      monthly,
    });
  });

  if (rows.length === 0 && errors.length === 0) {
    errors.push({ rowNumber: 2, field: "file", message: "Tidak ada baris data realisasi ditemukan." });
  }

  const { detectedCutoffMonth: autoDetectedCutoff, monthlyTotals } =
    computeDetectedCutoffAndTotals(rows);
  const detectedCutoffMonth =
    options?.cutoffMonth && options.cutoffMonth >= 1 && options.cutoffMonth <= 12
      ? Math.max(autoDetectedCutoff, options.cutoffMonth)
      : autoDetectedCutoff;

  return {
    valid: errors.length === 0,
    rows: errors.length === 0 ? rows : [],
    errors,
    inputMode,
    unit,
    detectedCutoffMonth,
    monthlyTotals,
  };
}

/**
 * Validates and parses annual budget CSV text (3 columns):
 * Header: account_code,item_name,annual_budget
 */
export function parseBudgetCsv(csvText: string): BudgetImportParseResult {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      valid: false,
      rows: [],
      errors: [{ rowNumber: 1, field: "file", message: "File kosong atau hanya berisi header." }],
    };
  }

  const rows: ParsedBudgetRow[] = [];
  const errors: ImportValidationError[] = [];

  for (let i = 1; i < lines.length; i++) {
    const rowNumber = i + 1;
    const cols = splitCsvLine(lines[i]);

    const accountCode = cols[0] ?? "";
    const itemName = cols[1] ?? "";

    if (!GL_8_DIGIT_REGEX.test(accountCode)) {
      errors.push({
        rowNumber,
        field: "account_code",
        message: `Kode akun GL "${accountCode}" tidak valid. Wajib tepat 8 digit angka.`,
      });
    }

    if (!itemName) {
      errors.push({
        rowNumber,
        field: "item_name",
        message: "Nama pos (item_name) tidak boleh kosong.",
      });
    }

    if (cols.length < 3) {
      errors.push({
        rowNumber,
        field: "columns",
        message: `Jumlah kolom (${cols.length}) kurang dari 3 (account_code, item_name, annual_budget).`,
      });
      continue;
    }

    const raw = cols[2] ?? "0";
    const cleaned = raw === "" || raw === "-" ? "0" : raw.replace(/\s/g, "");
    const num = Number(cleaned);
    if (!Number.isFinite(num)) {
      errors.push({
        rowNumber,
        field: "annual_budget",
        message: `Nilai anggaran "${raw}" bukan angka Rupiah penuh yang valid.`,
      });
      continue;
    }

    rows.push({
      rowNumber,
      account_code: accountCode,
      item_name: sanitizeSpreadsheetText(itemName),
      annual_budget: num,
    });
  }

  return {
    valid: errors.length === 0,
    rows: errors.length === 0 ? rows : [],
    errors,
  };
}

/**
 * Validates and parses annual budget XLSX buffer (3 columns):
 * Header: account_code, item_name, annual_budget
 */
export async function parseBudgetXlsx(buffer: ArrayBuffer): Promise<BudgetImportParseResult> {
  if (buffer.byteLength > MAX_IMPORT_FILE_BYTES) {
    return {
      valid: false,
      rows: [],
      errors: [{ rowNumber: 0, field: "file", message: "Ukuran file melebihi batas aman 15 MB." }],
    };
  }
  if (hasDisallowedMacroPayload(buffer)) {
    return {
      valid: false,
      rows: [],
      errors: [
        {
          rowNumber: 0,
          field: "file",
          message: "File XLSX tidak valid atau mengandung macro/VBA yang tidak diizinkan.",
        },
      ],
    };
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) {
    return {
      valid: false,
      rows: [],
      errors: [{ rowNumber: 1, field: "sheet", message: "Workbook tidak memiliki worksheet." }],
    };
  }

  const rows: ParsedBudgetRow[] = [];
  const errors: ImportValidationError[] = [];

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // skip header
    const accountCode = String(row.getCell(1).value ?? "").trim();
    const itemName = String(row.getCell(2).value ?? "").trim();

    if (!accountCode && !itemName) return;

    if (!GL_8_DIGIT_REGEX.test(accountCode)) {
      errors.push({
        rowNumber,
        field: "account_code",
        message: `Kode akun GL "${accountCode}" tidak valid. Wajib tepat 8 digit angka.`,
      });
    }

    if (!itemName) {
      errors.push({
        rowNumber,
        field: "item_name",
        message: "Nama pos (item_name) wajib diisi.",
      });
    }

    const num = parseExcelNumericCell(row.getCell(3).value);
    if (!Number.isFinite(num)) {
      errors.push({
        rowNumber,
        field: "annual_budget",
        message: "Nilai annual_budget bukan angka Rupiah penuh yang valid.",
      });
      return;
    }

    rows.push({
      rowNumber,
      account_code: accountCode,
      item_name: sanitizeSpreadsheetText(itemName),
      annual_budget: num,
    });
  });

  if (rows.length === 0 && errors.length === 0) {
    errors.push({ rowNumber: 2, field: "file", message: "Tidak ada baris data anggaran ditemukan." });
  }

  return {
    valid: errors.length === 0,
    rows: errors.length === 0 ? rows : [],
    errors,
  };
}

/**
 * Generates downloadable CSV template for monthly matrix import (Rupiah penuh).
 */
export function generateRealisasiCsvTemplate(): string {
  const header = "account_code,item_name,Jan,Feb,Mar,Apr,Mei,Jun,Jul,Agu,Sep,Okt,Nov,Des";
  const sampleRows = [
    "62210001,Biaya Listrik,260500,260500,102000,260500,260500,207000,207000,216000,0,0,0,0",
    "67510001,Biaya Internet,514853,530250,511617,530250,530250,440734,0,0,0,0,0,0",
    "67710002,Sewa kantor,6400000,6400000,6400000,6400000,6400000,6400000,6400000,6400000,0,0,0,0",
  ];
  return [header, ...sampleRows].join("\n");
}

/**
 * Generates downloadable CSV template for Annual Budget (Anggaran Awal Tahun) import (3 columns, Rupiah penuh).
 */
export function generateBudgetCsvTemplate(
  items?: Array<{ debit_account: string | null; item_name: string; annual_budget: number }>
): string {
  const header = "account_code,item_name,annual_budget";
  const escapeCsv = (val: string) => {
    const safe = sanitizeSpreadsheetText(val);
    return safe.includes(",") || safe.includes('"') ? `"${safe.replace(/"/g, '""')}"` : safe;
  };

  if (items && items.length > 0) {
    const rows = items
      .filter((i) => i.debit_account && /^[0-9]{8}$/.test(i.debit_account))
      .map((i) => `${i.debit_account},${escapeCsv(i.item_name)},${Math.round(i.annual_budget)}`);
    return [header, ...rows].join("\n");
  }

  const sampleRows = [
    "62210001,Biaya Listrik,6000000",
    "67510001,Biaya Internet,6540000",
    "65410001,Pemakaian oli,5400000",
    "64230009,Jasa Audit Umum Lainnya,120000000",
    "67710002,Sewa kantor,76800000",
  ];
  return [header, ...sampleRows].join("\n");
}
