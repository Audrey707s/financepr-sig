import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  MAX_IMPORT_FILE_BYTES,
  parseBudgetCsv,
  parseBudgetXlsx,
} from "@/lib/engine/importParser";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { UserRole } from "@/lib/types/finance";

export async function POST(request: NextRequest) {
  try {
    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          return NextResponse.json(
            { valid: false, rows: [], errors: [{ rowNumber: 0, field: "auth", message: "Sesi login tidak ditemukan." }] },
            { status: 401 }
          );
        }
        const { data: profile } = await supabase
          .from("profiles")
          .select("id, role, is_active")
          .eq("id", user.id)
          .maybeSingle();

        const role = profile?.role as UserRole | null;
        if (!profile || !profile.is_active || (role !== "ACCOUNTING" && role !== "ADMIN")) {
          return NextResponse.json(
            { valid: false, rows: [], errors: [{ rowNumber: 0, field: "auth", message: "Hanya Accounting atau Admin yang dapat mengimpor anggaran." }] },
            { status: 403 }
          );
        }
      }
    }

    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        {
          valid: false,
          rows: [],
          errors: [{ rowNumber: 0, field: "file", message: "File anggaran tidak ditemukan." }],
        },
        { status: 400 }
      );
    }

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      return NextResponse.json(
        {
          valid: false,
          rows: [],
          errors: [{ rowNumber: 0, field: "file", message: "Ukuran file melebihi batas 15 MB." }],
        },
        { status: 413 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const fileSha256 = crypto.createHash("sha256").update(Buffer.from(arrayBuffer)).digest("hex");
    const nameLower = file.name.toLowerCase();
    let result;

    if (nameLower.endsWith(".csv")) {
      const text = new TextDecoder("utf-8").decode(arrayBuffer);
      result = parseBudgetCsv(text);
    } else if (nameLower.endsWith(".xlsx")) {
      result = await parseBudgetXlsx(arrayBuffer);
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
      return NextResponse.json({ ...result, fileSha256 }, { status: 422 });
    }

    return NextResponse.json({ ...result, fileSha256 }, { status: 200 });
  } catch (err) {
    console.error("Budget import error:", err);
    return NextResponse.json(
      {
        valid: false,
        rows: [],
        errors: [{ rowNumber: 0, field: "server", message: "Gagal memproses file impor anggaran." }],
      },
      { status: 500 }
    );
  }
}
