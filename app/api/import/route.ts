import { NextRequest, NextResponse } from "next/server";
import {
  parseRealisasiCsv,
  parseRealisasiXlsx,
} from "@/lib/engine/importParser";

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { valid: false, rows: [], errors: [{ rowNumber: 0, field: "file", message: "File tidak ditemukan." }] },
        { status: 400 }
      );
    }

    const nameLower = file.name.toLowerCase();
    let result;

    if (nameLower.endsWith(".csv")) {
      const text = await file.text();
      result = parseRealisasiCsv(text);
    } else if (nameLower.endsWith(".xlsx")) {
      const arrayBuffer = await file.arrayBuffer();
      result = await parseRealisasiXlsx(arrayBuffer);
    } else {
      return NextResponse.json(
        {
          valid: false,
          rows: [],
          errors: [
            {
              rowNumber: 0,
              field: "file",
              message: "Format file tidak didukung. Gunakan .xlsx atau .csv.",
            },
          ],
        },
        { status: 400 }
      );
    }

    if (!result.valid) {
      return NextResponse.json(result, { status: 422 });
    }

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    console.error("Import error:", err);
    return NextResponse.json(
      {
        valid: false,
        rows: [],
        errors: [{ rowNumber: 0, field: "server", message: "Gagal memproses file impor." }],
      },
      { status: 500 }
    );
  }
}
