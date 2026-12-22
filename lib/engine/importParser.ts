import ExcelJS from "exceljs";

export interface ParsedRealisasiRow {
  rowNumber: number;
  account_code: string;
  item_name: string;
  monthly: number[]; // length 12, full Rupiah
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
}

export interface BudgetImportParseResult {
  valid: boolean;
  rows: ParsedBudgetRow[];
  errors: ImportValidationError[];
}

const GL_8_DIGIT_REGEX = /^[0-9]{8}$/;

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

/**
 * Validates and parses monthly matrix CSV text:
 * Header: account_code,item_name,Jan,Feb,Mar,Apr,Mei,Jun,Jul,Agu,Sep,Okt,Nov,Des
 */
export function parseRealisasiCsv(csvText: string): ImportParseResult {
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

    const monthly: number[] = [];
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
        monthly.push(0);
      } else {
        monthly.push(num);
      }
    }

    rows.push({ rowNumber, account_code: accountCode, item_name: itemName, monthly });
  }

  return {
    valid: errors.length === 0,
    rows: errors.length === 0 ? rows : [],
    errors,
  };
}

/**
 * Validates and parses monthly matrix XLSX buffer using exceljs.
 */
export async function parseRealisasiXlsx(buffer: ArrayBuffer): Promise<ImportParseResult> {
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

  const rows: ParsedRealisasiRow[] = [];
  const errors: ImportValidationError[] = [];

  ws.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return; // skip header
    const accountCode = String(row.getCell(1).value ?? "").trim();
    const itemName = String(row.getCell(2).value ?? "").trim();

    if (!accountCode && !itemName) return; // ignore trailing blank rows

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

    const monthly: number[] = [];
    for (let m = 0; m < 12; m++) {
      const num = parseExcelNumericCell(row.getCell(3 + m).value);

      if (!Number.isFinite(num)) {
        errors.push({
          rowNumber,
          field: `Bulan ${m + 1}`,
          message: `Nilai pada bulan ${m + 1} bukan angka Rupiah penuh yang valid.`,
        });
        monthly.push(0);
      } else {
        monthly.push(num);
      }
    }

    rows.push({ rowNumber, account_code: accountCode, item_name: itemName, monthly });
  });

  if (rows.length === 0 && errors.length === 0) {
    errors.push({ rowNumber: 2, field: "file", message: "Tidak ada baris data realisasi ditemukan." });
  }

  return {
    valid: errors.length === 0,
    rows: errors.length === 0 ? rows : [],
    errors,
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
      item_name: itemName,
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
      item_name: itemName,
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
  const escapeCsv = (val: string) =>
    val.includes(",") || val.includes('"') ? `"${val.replace(/"/g, '""')}"` : val;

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
