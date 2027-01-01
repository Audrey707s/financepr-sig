import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { calculationEngineInputSchema } from "@/lib/auth/engineSchemas";
import { runCalculationEngine } from "@/lib/engine/calculationEngine";
import {
  buildExportFileName,
  generateFinanceWorkbookBuffer,
} from "@/lib/export/excelGenerator";
import { validateGeneratedWorkbook } from "@/lib/export/workbookValidator";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { CalculationEngineInput, UserRole } from "@/lib/types/finance";

const exportRequestSchema = z.object({
  engineInput: calculationEngineInputSchema,
  sheets: z.array(z.string()).min(1),
  versionCode: z.string().optional(),
  actorRole: z.enum(["SPECTATOR", "ACCOUNTING", "ADMIN"]).optional(),
  actorName: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = exportRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Payload export tidak valid.", code: "INVALID_PAYLOAD", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { engineInput, sheets, versionCode, actorRole, actorName } = parsed.data as {
      engineInput: CalculationEngineInput;
      sheets: string[];
      versionCode?: string;
      actorRole?: UserRole;
      actorName?: string;
    };

    // Enforce RBAC on Server: Spectator is strictly forbidden from generating/exporting ad-hoc drafts
    let effectiveRole: UserRole = actorRole ?? "SPECTATOR";
    let effectiveActorId: string | null = null;
    let effectiveActorName = actorName ?? "Pengguna";

    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          return NextResponse.json({ error: "Sesi tidak terautentikasi.", code: "UNAUTHORIZED" }, { status: 401 });
        }
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("id, name, role, is_active")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError || !profile || !profile.is_active || !profile.role) {
          return NextResponse.json(
            { error: "Profil akun tidak aktif atau belum memiliki role.", code: "FORBIDDEN" },
            { status: 403 }
          );
        }
        effectiveRole = profile.role as UserRole;
        effectiveActorId = profile.id;
        effectiveActorName = profile.name;
      }
    }

    if (effectiveRole === "SPECTATOR") {
      return NextResponse.json(
        { error: "Akses ditolak: Role Spectator tidak memiliki izin Export Excel.", code: "FORBIDDEN" },
        { status: 403 }
      );
    }

    // Re-run pure calculation engine on the server for integrity
    const inputHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(engineInput))
      .digest("hex");
    const result = runCalculationEngine(engineInput);
    const fileName = buildExportFileName(engineInput.scenario, versionCode);

    const buffer = await generateFinanceWorkbookBuffer({
      scenario: engineInput.scenario,
      result,
      sheets,
      engineInput,
      versionCode,
      inputHash,
    });

    // FR-17 Release Gate: verify native formulas, zero external links, zero macros, zero #REF!
    const qa = await validateGeneratedWorkbook(buffer, { requireMinFormulas: 10 });
    if (!qa.valid) {
      return NextResponse.json(
        {
          error: `Validasi workbook gagal: ${qa.reasons.join(" ")}`,
          code: "ARTIFACT_VALIDATION_FAILED",
          validation: qa,
        },
        { status: 422 }
      );
    }

    // Archive privately to Supabase Storage & log to export_logs + audit_logs
    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const storagePath = `${engineInput.scenario.year}/${Date.now()}_${fileName}`;
        await supabase.storage
          .from("exports")
          .upload(storagePath, buffer, {
            contentType:
              "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            upsert: true,
          });

        await supabase.from("export_logs").insert({
          scenario_id: engineInput.scenario.id,
          export_type: engineInput.scenario.type,
          file_name: fileName,
          storage_path: storagePath,
          sheets_included: qa.sheetNames,
          created_by: effectiveActorId,
          created_by_name: effectiveActorName,
        });

        await supabase.from("audit_logs").insert({
          actor_id: effectiveActorId,
          actor_name: effectiveActorName,
          action: "Export Excel Formula Hidup",
          object: fileName,
          old_value: null,
          new_value: {
            scenario_id: engineInput.scenario.id,
            sheets: qa.sheetNames,
            formula_count: qa.formulaCount,
            sha256: qa.sha256,
          },
        });
      }
    }

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "X-Export-Filename": fileName,
        "X-Artifact-SHA256": qa.sha256,
        "X-Artifact-Formula-Count": String(qa.formulaCount),
      },
    });
  } catch (err) {
    console.error("Export error:", err);
    return NextResponse.json(
      { error: "Gagal menyusun file Excel export.", code: "EXPORT_FAILED" },
      { status: 500 }
    );
  }
}
