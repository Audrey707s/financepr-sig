import crypto from "crypto";
import ExcelJS from "exceljs";

export interface WorkbookValidationReport {
  valid: boolean;
  sha256: string;
  sizeBytes: number;
  sheetNames: string[];
  formulaCount: number;
  tbMonthlyFormulaCount: number;
  fundingCfFormulaCount: number;
  overrideAutoFormulaCount: number;
  hasExternalLinks: boolean;
  hasMacros: boolean;
  errorCells: Array<{ sheet: string; address: string; value: string }>;
  reasons: string[];
}

const EXCEL_ERROR_TOKENS = ["#REF!", "#VALUE!", "#NAME?", "#DIV/0!", "#N/A", "#NUM!"];

/**
 * FR-17 / §6.3 Workbook Release Gate Validator:
 * Inspects generated XLSX bytes to prove:
 * 1) Real native Excel formulas are present (not a flat static export)
 * 2) Zero externalLinks & zero VBA macros
 * 3) Zero broken formula errors (#REF!, #VALUE!, #NAME?, #DIV/0!)
 * 4) Deterministic SHA-256 digest for immutable historical archive verification
 */
export async function validateGeneratedWorkbook(
  buffer: Buffer,
  options?: { requireMinFormulas?: number }
): Promise<WorkbookValidationReport> {
  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");
  const sizeBytes = buffer.byteLength;
  const rawLatin1 = buffer.toString("latin1");

  const hasExternalLinks =
    rawLatin1.includes("xl/externalLinks") || rawLatin1.includes("externalLink");
  const hasMacros =
    rawLatin1.includes("vbaProject.bin") || rawLatin1.includes("xl/macrosheets");

  const wb = new ExcelJS.Workbook();
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  await wb.xlsx.load(ab);

  const sheetNames = wb.worksheets.map((ws) => ws.name);
  let formulaCount = 0;
  let tbMonthlyFormulaCount = 0;
  let fundingCfFormulaCount = 0;
  let overrideAutoFormulaCount = 0;
  const errorCells: Array<{ sheet: string; address: string; value: string }> = [];

  for (const ws of wb.worksheets) {
    ws.eachRow((row, rowNum) => {
      row.eachCell((cell, colNum) => {
        const val = cell.value;
        if (val && typeof val === "object" && "formula" in val && typeof val.formula === "string") {
          formulaCount++;
          const fStr = val.formula;
          if (ws.name === "TB" && rowNum >= 5 && colNum >= 6 && colNum <= 17 && fStr.includes("SUMIFS")) {
            tbMonthlyFormulaCount++;
          }
          if (ws.name === "Bunga_Funding" && fStr.includes("CF!")) {
            fundingCfFormulaCount++;
          }
          if (ws.name === "Override" && rowNum >= 4 && colNum >= 5 && colNum <= 16) {
            overrideAutoFormulaCount++;
          }
          if (EXCEL_ERROR_TOKENS.some((tok) => fStr.includes(tok))) {
            errorCells.push({ sheet: ws.name, address: cell.address, value: fStr });
          }
          if ("result" in val && val.result !== undefined && val.result !== null) {
            const resStr = String(val.result);
            if (
              typeof val.result === "object" &&
              "error" in val.result
            ) {
              errorCells.push({
                sheet: ws.name,
                address: cell.address,
                value: String((val.result as { error?: unknown }).error ?? "#ERROR!"),
              });
            } else if (EXCEL_ERROR_TOKENS.some((tok) => resStr === tok)) {
              errorCells.push({ sheet: ws.name, address: cell.address, value: resStr });
            }
          }
        } else if (typeof val === "string") {
          if (EXCEL_ERROR_TOKENS.some((tok) => val === tok)) {
            errorCells.push({ sheet: ws.name, address: cell.address, value: val });
          }
        }
      });
    });
  }

  const reasons: string[] = [];
  const minFormulas = options?.requireMinFormulas ?? 1;
  if (hasExternalLinks) reasons.push("Workbook mengandung externalLinks yang dilarang (D08).");
  if (hasMacros) reasons.push("Workbook mengandung macro/VBA yang dilarang (NFR-06).");
  if (formulaCount < minFormulas) {
    reasons.push(`Jumlah sel formula (${formulaCount}) kurang dari batas minimum (${minFormulas}).`);
  }
  if (errorCells.length > 0) {
    reasons.push(
      `Ditemukan ${errorCells.length} sel error formula (${errorCells
        .slice(0, 5)
        .map((e) => `${e.sheet}!${e.address}=${e.value}`)
        .join(", ")}).`
    );
  }

  return {
    valid: reasons.length === 0,
    sha256,
    sizeBytes,
    sheetNames,
    formulaCount,
    tbMonthlyFormulaCount,
    fundingCfFormulaCount,
    overrideAutoFormulaCount,
    hasExternalLinks,
    hasMacros,
    errorCells,
    reasons,
  };
}
