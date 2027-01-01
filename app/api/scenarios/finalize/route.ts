import { NextRequest, NextResponse } from "next/server";
import { finalizeScenarioActionSchema } from "@/lib/auth/engineSchemas";
import { runCalculationEngine } from "@/lib/engine/calculationEngine";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { CalculationEngineInput, UserRole } from "@/lib/types/finance";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = finalizeScenarioActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Permintaan tidak valid.",
          code: "INVALID_PAYLOAD",
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const { action, scenarioId, reason, engineInput, actorRole, actorName } = parsed.data;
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
            { error: "Akun Anda belum memiliki role aktif.", code: "FORBIDDEN" },
            { status: 403 }
          );
        }
        effectiveRole = profile.role as UserRole;
        effectiveActorId = profile.id;
        effectiveActorName = profile.name;
      }
    }

    if (action === "FINALIZE") {
      if (effectiveRole !== "ACCOUNTING" && effectiveRole !== "ADMIN") {
        return NextResponse.json(
          {
            error:
              "Akses ditolak: Hanya Accounting atau Admin yang dapat memfinalkan skenario.",
            code: "FORBIDDEN",
          },
          { status: 403 }
        );
      }

      // G20: NEVER allow optional bypass of reconciliation gate on FINALIZE!
      let resolvedInput: CalculationEngineInput | null =
        (engineInput as CalculationEngineInput | undefined) ?? null;

      if (!resolvedInput && isServerSupabaseConfigured()) {
        const supabase = await createServerSupabaseClient();
        if (supabase && /^[0-9a-f-]{36}$/i.test(scenarioId)) {
          const { data: dbRow } = await supabase
            .from("fiscal_scenarios")
            .select("draft_payload")
            .eq("id", scenarioId)
            .maybeSingle();
          if (dbRow?.draft_payload) {
            resolvedInput = dbRow.draft_payload as CalculationEngineInput;
          }
        }
      }

      if (!resolvedInput) {
        return NextResponse.json(
          {
            error:
              "Finalisasi ditolak: data perhitungan skenario (engineInput) wajib tersedia untuk verifikasi kontrol rekonsiliasi.",
            code: "ENGINE_INPUT_REQUIRED",
          },
          { status: 422 }
        );
      }

      const result = runCalculationEngine(resolvedInput);
      const blockers = result.reconciliationIssues.filter((i) => i.severity === "BLOCKER");
      if (blockers.length > 0) {
        const primary = blockers[0];
        return NextResponse.json(
          {
            error: `Finalisasi ditolak (${primary.code}): ${primary.title}. ${primary.recommendedAction}`,
            code: primary.code,
            blockers,
          },
          { status: 422 }
        );
      }

      if (isServerSupabaseConfigured()) {
        const supabase = await createServerSupabaseClient();
        if (supabase) {
          const { error: updErr } = await supabase
            .from("fiscal_scenarios")
            .update({
              status: "FINAL",
              finalized_by: effectiveActorId,
              finalized_at: new Date().toISOString(),
            })
            .eq("id", scenarioId)
            .eq("status", "DRAFT");

          if (updErr) {
            return NextResponse.json({ error: updErr.message, code: "DB_ERROR" }, { status: 400 });
          }

          await supabase.from("audit_logs").insert({
            actor_id: effectiveActorId,
            actor_name: effectiveActorName,
            action: "Finalisasi Skenario",
            object: scenarioId,
            old_value: { status: "DRAFT" },
            new_value: { status: "FINAL" },
          });
        }
      }

      return NextResponse.json({
        status: "FINAL",
        message: "Skenario berhasil difinalkan dan dikunci.",
      });
    }

    // UNLOCK action: ONLY ADMIN, mandatory reason
    if (effectiveRole !== "ADMIN") {
      return NextResponse.json(
        {
          error: "Akses ditolak: Hanya Admin yang dapat membuka kunci skenario Final.",
          code: "FORBIDDEN",
        },
        { status: 403 }
      );
    }

    if (!reason || reason.trim().length < 5) {
      return NextResponse.json(
        {
          error: "Alasan pembukaan kunci wajib diisi (minimal 5 karakter).",
          code: "REASON_REQUIRED",
        },
        { status: 422 }
      );
    }

    if (isServerSupabaseConfigured()) {
      const supabase = await createServerSupabaseClient();
      if (supabase) {
        const { error: updErr } = await supabase
          .from("fiscal_scenarios")
          .update({ status: "DRAFT" })
          .eq("id", scenarioId)
          .eq("status", "FINAL");

        if (updErr) {
          return NextResponse.json({ error: updErr.message, code: "DB_ERROR" }, { status: 400 });
        }

        await supabase.from("audit_logs").insert({
          actor_id: effectiveActorId,
          actor_name: effectiveActorName,
          action: "Buka Kunci Final",
          object: scenarioId,
          old_value: { status: "FINAL" },
          new_value: { status: "DRAFT" },
          reason: reason.trim(),
        });
      }
    }

    return NextResponse.json({
      status: "DRAFT",
      message: "Skenario berhasil dibuka kembali menjadi Draft dan tercatat pada Audit Log.",
    });
  } catch (err) {
    console.error("Finalize/unlock error:", err);
    return NextResponse.json({ error: "Terjadi kesalahan server.", code: "SERVER_ERROR" }, { status: 500 });
  }
}
