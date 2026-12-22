import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  requireAdminSession,
} from "@/lib/supabase/admin";
import { adminResendNotificationSchema } from "@/lib/auth/schemas";
import { sendRoleAssignedEmail } from "@/lib/email/roleNotification";
import type { UserRole } from "@/lib/types/finance";

export async function POST(request: NextRequest) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const adminClient = createAdminSupabaseClient();
  if (!adminClient) {
    return NextResponse.json(
      { error: "SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi pada server." },
      { status: 503 }
    );
  }

  try {
    const body = await request.json();
    const parsed = adminResendNotificationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "ID pengguna tidak valid." }, { status: 400 });
    }

    const { data: target, error: targetErr } = await adminClient
      .from("profiles")
      .select("id, name, email, role, is_active")
      .eq("id", parsed.data.userId)
      .maybeSingle();

    if (targetErr || !target) {
      return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
    }
    if (!target.role || !target.is_active) {
      return NextResponse.json(
        { error: "Tetapkan role dan aktifkan pengguna terlebih dahulu sebelum mengirim notifikasi email." },
        { status: 400 }
      );
    }

    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
      request.nextUrl.origin;

    let outboxId: string | null = null;
    const outboxInsert = await adminClient
      .from("account_notification_outbox")
      .insert({
        profile_id: target.id,
        recipient_email: target.email,
        recipient_name: target.name,
        assigned_role: target.role,
        assigned_by_name: auth.actor.name,
        status: "SENDING",
      })
      .select("id")
      .maybeSingle();

    if (!outboxInsert.error && outboxInsert.data?.id) {
      outboxId = outboxInsert.data.id;
    }

    const result = await sendRoleAssignedEmail({
      recipientEmail: target.email,
      recipientName: target.name,
      assignedRole: target.role as UserRole,
      assignedByName: auth.actor.name,
      loginUrl: `${appUrl}/login`,
    });

    if (outboxId) {
      await adminClient
        .from("account_notification_outbox")
        .update({
          status: result.sent ? "SENT" : "FAILED",
          error_message: result.error ?? null,
          sent_at: result.sent ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", outboxId);
    }

    if (!result.sent) {
      return NextResponse.json(
        {
          ok: false,
          configured: result.configured,
          error: result.error ?? "Gagal mengirim email notifikasi.",
        },
        { status: result.configured ? 502 : 503 }
      );
    }

    return NextResponse.json({
      ok: true,
      message: `Notifikasi email berhasil dikirim ulang ke ${target.email}.`,
    });
  } catch (err) {
    console.error("Resend notification error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat mengirim ulang email." },
      { status: 500 }
    );
  }
}
