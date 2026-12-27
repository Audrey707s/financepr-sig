import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  MAX_IMPORT_FILE_BYTES,
  parseRealisasiCsv,
  parseRealisasiXlsx,
  type ImportInputMode,
  type ImportUnit,
} from "@/lib/engine/importParser";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { UserRole } from "@/lib/types/finance";

export async function POST(request: NextRequest) {
  try {
    let actorId: string | null = null;
    let actorName = "Pengguna";

    // Server-side RBAC enforcement (FR-01 / NFR-05): only ACCOUNTING & ADMIN can import actuals
    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          return NextResponse.json(
            { valid: false, code: "UNAUTHORIZED", rows: [], errors: [{ rowNumber: 0, field: "auth", message: "Sesi login tidak ditemukan." }] },
            { status: 401 }
          );
        }
        const { data: profile } = await supabase
          .from("profiles")
          .select("id, name, role, is_active")
          .eq("id", user.id)
          .maybeSingle();

        const role = profile?.role as UserRole | null;
        if (!profile || !profile.is_active || (role !== "ACCOUNTING" && role !== "ADMIN")) {
          return NextResponse.json(
            {
              valid: false,
              code: "FORBIDDEN",
              rows: [],
              errors: [{ rowNumber: 0, field: "auth", message: "Hanya Accounting atau Admin yang dapat mengimpor realisasi." }],
            },
            { status: 403 }
          );
        }
        actorId = profile.id;
        actorName = profile.name;
      }
    }

    const formData = await request.formData();
    const file = formData.get("file");
    const rawMode = String(formData.get("inputMode") ?? "MOVEMENT").toUpperCase();
    const rawUnit = String(formData.get("unit") ?? "IDR").toUpperCase();
    const scenarioId = formData.get("scenarioId") ? String(formData.get("scenarioId")) : null;
    const fiscalYear = Number(formData.get("fiscalYear") ?? new Date().getFullYear());

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { valid: false, code: "SOURCE_MISSING", rows: [], errors: [{ rowNumber: 0, field: "file", message: "File tidak ditemukan." }] },
        { status: 400 }
      );
    }

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      return NextResponse.json(
        { valid: false, code: "FILE_TOO_LARGE", rows: [], errors: [{ rowNumber: 0, field: "file", message: "Ukuran file melebihi batas maksimum 15 MB." }] },
        { status: 413 }
      );
    }

    const inputMode: ImportInputMode = rawMode === "YTD" ? "YTD" : "MOVEMENT";
    const unit: ImportUnit =
      rawUnit === "MILLION" ? "MILLION" : rawUnit === "THOUSAND" ? "THOUSAND" : "IDR";

    const nameLower = file.name.toLowerCase();
    const arrayBuffer = await file.arrayBuffer();
    const fileSha256 = crypto.createHash("sha256").update(Buffer.from(arrayBuffer)).digest("hex");

    let result;
    if (nameLower.endsWith(".csv")) {
      const text = new TextDecoder("utf-8").decode(arrayBuffer);
      result = parseRealisasiCsv(text, { inputMode, unit });
    } else if (nameLower.endsWith(".xlsx")) {
      result = await parseRealisasiXlsx(arrayBuffer, { inputMode, unit });
    } else {
      return NextResponse.json(
        {
          valid: false,
          code: "UNSUPPORTED_FORMAT",
          rows: [],
          errors: [
            {
              rowNumber: 0,
              field: "file",
              message: "Format file tidak didukung. Gunakan .xlsx atau .csv (file .xlsm/macro ditolak).",
            },
          ],
        },
        { status: 400 }
      );
    }

    if (!result.valid) {
      return NextResponse.json({ ...result, fileSha256 }, { status: 422 });
    }

    // Record SHA-256 import evidence & detect exact duplicate uploads (FR-03/FR-04)
    let isDuplicate = false;
    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const { data: existing } = await supabase
          .from("actual_imports")
          .select("id, created_at")
          .eq("entity_code", "SIA")
          .eq("dataset_type", "GL_MOVEMENT")
          .eq("fiscal_year", fiscalYear)
          .eq("file_sha256", fileSha256)
          .limit(1)
          .maybeSingle();

        if (existing) {
          isDuplicate = true;
        } else {
          await supabase.from("actual_imports").insert({
            entity_code: "SIA",
            scenario_id: scenarioId,
            dataset_type: "GL_MOVEMENT",
            input_mode: inputMode,
            unit,
            fiscal_year: fiscalYear,
            cutoff_month: Math.max(1, result.detectedCutoffMonth ?? 1),
            file_name: file.name,
            file_sha256: fileSha256,
            file_size_bytes: file.size,
            row_count: result.rows.length,
            status: "PUBLISHED",
            created_by: actorId,
            created_by_name: actorName,
          });
        }
      }
    }

    return NextResponse.json(
      {
        ...result,
        fileSha256,
        isDuplicate,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("Import error:", err);
    return NextResponse.json(
      {
        valid: false,
        code: "IMPORT_FAILED",
        rows: [],
        errors: [{ rowNumber: 0, field: "server", message: "Gagal memproses file impor." }],
      },
      { status: 500 }
    );
  }
}
