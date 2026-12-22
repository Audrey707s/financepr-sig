import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runCalculationEngine } from "@/lib/engine/calculationEngine";
import {
  buildExportFileName,
  generateFinanceWorkbookBuffer,
} from "@/lib/export/excelGenerator";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { CalculationEngineInput, UserRole } from "@/lib/types/finance";

const exportRequestSchema = z.object({
  engineInput: z.any(),
  sheets: z.array(z.string()).min(1),
  actorRole: z.enum(["SPECTATOR", "ACCOUNTING", "ADMIN"]).optional(),
  actorName: z.string().optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = exportRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Payload export tidak valid.", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { engineInput, sheets, actorRole, actorName } = parsed.data as {
      engineInput: CalculationEngineInput;
      sheets: string[];
      actorRole?: UserRole;
      actorName?: string;
    };

    // Enforce RBAC on Server: Spectator is strictly forbidden from exporting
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
          return NextResponse.json({ error: "Sesi tidak terautentikasi." }, { status: 401 });
        }
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("id, name, role, is_active")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError) {
          console.error("Export profile lookup error:", profileError);
          return NextResponse.json(
            { error: `Gagal membaca profil akun: ${profileError.message}` },
            { status: 403 }
          );
        }
        if (!profile) {
          return NextResponse.json(
            {
              error:
                "Profil akun belum terdaftar di tabel public.profiles. Pastikan user dibuat setelah migrasi 0001_initial_schema.sql atau sisipkan profil ke public.profiles.",
            },
            { status: 403 }
          );
        }
        if (!profile.is_active) {
          return NextResponse.json({ error: "Akun Anda berstatus nonaktif." }, { status: 403 });
        }
        effectiveRole = profile.role as UserRole;
        effectiveActorId = profile.id;
        effectiveActorName = profile.name;
      }
    }

    if (effectiveRole === "SPECTATOR") {
      return NextResponse.json(
        { error: "Akses ditolak: Role Spectator tidak memiliki izin Export Excel." },
        { status: 403 }
      );
    }

    // Re-run pure calculation engine on the server for integrity
    const result = runCalculationEngine(engineInput);
    const fileName = buildExportFileName(engineInput.scenario);
    const buffer = await generateFinanceWorkbookBuffer({
      scenario: engineInput.scenario,
      result,
      sheets,
    });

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
          sheets_included: sheets,
          created_by: effectiveActorId,
          created_by_name: effectiveActorName,
        });

        await supabase.from("audit_logs").insert({
          actor_id: effectiveActorId,
          actor_name: effectiveActorName,
          action: "Export Excel",
          object: fileName,
          old_value: null,
          new_value: { scenario_id: engineInput.scenario.id, sheets },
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
      },
    });
  } catch (err) {
    console.error("Export error:", err);
    return NextResponse.json(
      { error: "Gagal menyusun file Excel export." },
      { status: 500 }
    );
  }
}
