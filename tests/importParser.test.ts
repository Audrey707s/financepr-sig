import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import {
  generateBudgetCsvTemplate,
  generateRealisasiCsvTemplate,
  parseBudgetCsv,
  parseBudgetXlsx,
  parseRealisasiCsv,
} from "@/lib/engine/importParser";

describe("Realisasi Monthly Matrix Import Parser", () => {
  it("parses valid CSV template cleanly", () => {
    const csv = generateRealisasiCsvTemplate();
    const res = parseRealisasiCsv(csv);
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
    expect(res.rows.length).toBe(3);
    expect(res.rows[0].account_code).toBe("62210001");
    expect(res.rows[0].monthly[0]).toBe(260500);
  });

  it("rejects batch when GL account code is not 8 digits or value is non-numeric", () => {
    const badCsv = [
      "account_code,item_name,Jan,Feb,Mar,Apr,Mei,Jun,Jul,Agu,Sep,Okt,Nov,Des",
      "6221,Biaya Listrik,260500,abc,0,0,0,0,0,0,0,0,0,0",
    ].join("\n");

    const res = parseRealisasiCsv(badCsv);
    expect(res.valid).toBe(false);
    expect(res.rows).toHaveLength(0);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });
});

describe("Annual Budget (3-Column) Import Parser", () => {
  it("parses valid 3-column budget CSV including quoted item_name with commas", () => {
    const csv = generateBudgetCsvTemplate([
      { debit_account: "67510001", item_name: "Biaya Internet", annual_budget: 6_540_000 },
      {
        debit_account: "64220009",
        item_name: "Pengurusan laporan explorasi, amdal, RR, RPT",
        annual_budget: 200_000_000,
      },
    ]);
    const res = parseBudgetCsv(csv);
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0].annual_budget).toBe(6_540_000);
    expect(res.rows[1].item_name).toBe("Pengurusan laporan explorasi, amdal, RR, RPT");
    expect(res.rows[1].annual_budget).toBe(200_000_000);
  });

  it("rejects invalid budget CSV rows atomically", () => {
    const badCsv = [
      "account_code,item_name,annual_budget",
      "1234,Biaya Internet,bukan_angka",
    ].join("\n");
    const res = parseBudgetCsv(badCsv);
    expect(res.valid).toBe(false);
    expect(res.rows).toHaveLength(0);
    expect(res.errors.length).toBeGreaterThanOrEqual(2);
  });

  it("parses valid 3-column budget XLSX cleanly", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Anggaran_2026");
    ws.addRow(["account_code", "item_name", "annual_budget"]);
    ws.addRow(["67510001", "Biaya Internet", 6_540_000]);
    ws.addRow(["67710002", "Sewa kantor", 76_800_000]);
    const buf = (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    const res = await parseBudgetXlsx(buf);
    expect(res.valid).toBe(true);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[1].annual_budget).toBe(76_800_000);
  });
});
