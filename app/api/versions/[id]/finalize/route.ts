import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  createServerSupabaseClient,
  isServerSupabaseConfigured,
} from "@/lib/supabase/server";
import type { ReconciliationIssue, UserRole } from "@/lib/types/finance";

const finalizeVersionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

/**
 * POST /api/versions/[id]/finalize — Atomic Single Final Pointer per (Entity, Year, Type) (D07 / FR-18)
 * - Blocks if data_coverage === PARTIAL_LR_ONLY or any BLOCKER reconciliation issue exists
 * - Marks previous FINAL version as SUPERSEDED without deleting its immutable snapshot/artifact
 * - Atomically updates public.final_scenario_pointers
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
      return NextResponse.json({ error: "ID versi tidak valid.", code: "INVALID_ID" }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = finalizeVersionSchema.safeParse(body);
    const reason = parsed.success ? parsed.data.reason ?? null : null;

    if (!isServerSupabaseConfigured()) {
      return NextResponse.json(
        { status: "FINAL", message: "Versi ditetapkan sebagai Final (mode lokal)." },
        { status: 200 }
      );
    }

    const supabase = await createServerSupabaseClient();
    if (!supabase) {
      return NextResponse.json({ error: "Supabase tidak tersedia.", code: "NOT_CONFIGURED" }, { status: 503 });
    }

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sesi tidak terautentikasi.", code: "UNAUTHORIZED" }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("id, name, role, is_active")
      .eq("id", user.id)
      .maybeSingle();

    const role = profile?.role as UserRole | null;
    if (!profile || !profile.is_active || (role !== "ACCOUNTING" && role !== "ADMIN")) {
      return NextResponse.json(
        { error: "Akses ditolak: Hanya Accounting atau Admin yang dapat menetapkan versi Final.", code: "FORBIDDEN" },
        { status: 403 }
      );
    }

    const { data: targetVer, error: verErr } = await supabase
      .from("scenario_versions")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (verErr || !targetVer) {
      return NextResponse.json({ error: "Versi tidak ditemukan.", code: "NOT_FOUND" }, { status: 404 });
    }

    // D02 / §4.1: Partial versions CANNOT be finalized
    if (targetVer.data_coverage === "PARTIAL_LR_ONLY") {
      return NextResponse.json(
        {
          error: "Versi berstatus PARSIAL (LR saja) tidak dapat ditetapkan sebagai Final. Lengkapi TB & CF aktual terlebih dahulu.",
          code: "PARTIAL_ACTUAL_COVERAGE",
        },
        { status: 422 }
      );
    }

    // FR-18: Blockers prohibit finalization
    const issues = (targetVer.reconciliation_issues ?? []) as ReconciliationIssue[];
    const blockers = issues.filter((i) => i.severity === "BLOCKER");
    if (blockers.length > 0) {
      return NextResponse.json(
        {
          error: `Finalisasi ditolak (${blockers[0].code}): ${blockers[0].title}`,
          code: blockers[0].code,
          blockers,
        },
        { status: 422 }
      );
    }

    // Check existing final pointer for this (entity, year, scenario_type)
    const { data: currentPointer } = await supabase
      .from("final_scenario_pointers")
      .select("active_version_id")
      .eq("entity_code", targetVer.entity_code)
      .eq("fiscal_year", targetVer.fiscal_year)
      .eq("scenario_type", targetVer.scenario_type)
      .maybeSingle();

    const prevFinalId =
      currentPointer?.active_version_id && currentPointer.active_version_id !== id
        ? currentPointer.active_version_id
        : null;

    // 1. Mark previous FINAL version as SUPERSEDED (immutable archive preserved!)
    if (prevFinalId) {
      await supabase
        .from("scenario_versions")
        .update({ status: "SUPERSEDED" })
        .eq("id", prevFinalId);
    }

    // 2. Mark target version as FINAL
    const nowIso = new Date().toISOString();
    const { error: markErr } = await supabase
      .from("scenario_versions")
      .update({
        status: "FINAL",
        approved_by: profile.id,
        approved_by_name: profile.name,
        approved_at: nowIso,
      })
      .eq("id", id);

    if (markErr) {
      return NextResponse.json({ error: markErr.message, code: "DB_ERROR" }, { status: 400 });
    }

    // 3. Upsert atomic final_scenario_pointers (UNIQUE entity_code, fiscal_year, scenario_type)
    const { error: ptrErr } = await supabase
      .from("final_scenario_pointers")
      .upsert(
        {
          entity_code: targetVer.entity_code,
          fiscal_year: targetVer.fiscal_year,
          scenario_type: targetVer.scenario_type,
          active_version_id: id,
          previous_version_id: prevFinalId,
          approved_by: profile.id,
          approved_by_name: profile.name,
          reason,
          updated_at: nowIso,
        },
        { onConflict: "entity_code,fiscal_year,scenario_type" }
      );

    if (ptrErr) {
      return NextResponse.json({ error: ptrErr.message, code: "DB_ERROR" }, { status: 400 });
    }

    await supabase.from("audit_logs").insert({
      actor_id: profile.id,
      actor_name: profile.name,
      action: "Tetapkan Versi Final (Atomik)",
      object: targetVer.version_code,
      old_value: { previous_final_version_id: prevFinalId },
      new_value: { active_version_id: id, status: "FINAL" },
      reason,
    });

    return NextResponse.json(
      {
        status: "FINAL",
        activeVersionId: id,
        supersededVersionId: prevFinalId,
        message: `Versi ${targetVer.version_code} ditetapkan sebagai Final aktif${prevFinalId ? " (versi Final sebelumnya diarsipkan sebagai SUPERSEDED)" : ""}.`,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error("POST /api/versions/[id]/finalize error:", err);
    return NextResponse.json({ error: "Gagal memfinalkan versi.", code: "SERVER_ERROR" }, { status: 500 });
  }
}
