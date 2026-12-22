import { NextResponse, type NextRequest } from "next/server";
import {
  createAdminSupabaseClient,
  requireAdminSession,
} from "@/lib/supabase/admin";
import { adminUpdateUserSchema } from "@/lib/auth/schemas";
import {
  getRoleLabel,
  isRoleEmailConfigured,
  sendRoleAssignedEmail,
} from "@/lib/email/roleNotification";

export interface AdminUserNotificationMeta {
  status: "PENDING" | "SENDING" | "SENT" | "FAILED" | "CANCELLED";
  assigned_role?: string;
  error_message?: string | null;
  sent_at?: string | null;
  created_at?: string;
}

export async function GET() {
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

  // Try extended columns (post-migration 0005), fallback cleanly to base columns
  let users: Array<{
    id: string;
    name: string;
    email: string;
    role: string | null;
    is_active: boolean;
    created_at?: string;
    email_verified_at?: string | null;
    role_assigned_at?: string | null;
  }> = [];

  const extRes = await adminClient
    .from("profiles")
    .select("id, name, email, role, is_active, created_at, email_verified_at, role_assigned_at")
    .order("created_at", { ascending: false });

  if (!extRes.error && extRes.data) {
    users = extRes.data;
  } else {
    const baseRes = await adminClient
      .from("profiles")
      .select("id, name, email, role, is_active, created_at")
      .order("created_at", { ascending: false });
    if (baseRes.error) {
      return NextResponse.json({ error: baseRes.error.message }, { status: 500 });
    }
    users = baseRes.data ?? [];
  }

  // Fetch latest notification status per profile (if outbox table exists)
  const notificationsByUser: Record<string, AdminUserNotificationMeta> = {};
  const outboxRes = await adminClient
    .from("account_notification_outbox")
    .select("profile_id, status, assigned_role, error_message, sent_at, created_at")
    .order("created_at", { ascending: false })
    .limit(200);

  if (!outboxRes.error && outboxRes.data) {
    for (const row of outboxRes.data) {
      if (!notificationsByUser[row.profile_id]) {
        notificationsByUser[row.profile_id] = {
          status: row.status,
          assigned_role: row.assigned_role,
          error_message: row.error_message,
          sent_at: row.sent_at,
          created_at: row.created_at,
        };
      }
    }
  }

  return NextResponse.json({
    ok: true,
    users,
    notificationsByUser,
    emailConfigured: isRoleEmailConfigured(),
  });
}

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
    const parsed = adminUpdateUserSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Permintaan tidak valid." },
        { status: 400 }
      );
    }

    const { userId, role, is_active, sendNotification } = parsed.data;

    // 1. Read target profile
    const { data: target, error: targetErr } = await adminClient
      .from("profiles")
      .select("id, name, email, role, is_active")
      .eq("id", userId)
      .maybeSingle();

    if (targetErr || !target) {
      return NextResponse.json({ error: "Pengguna tidak ditemukan." }, { status: 404 });
    }

    const nextRole = role ?? target.role;
    const nextActive =
      is_active !== undefined
        ? is_active
        : role !== undefined
          ? true // Assigning a role automatically activates pending accounts
          : target.is_active;

    // 2. Last Active Admin Guard (AEMS rule)
    if (
      target.role === "ADMIN" &&
      target.is_active &&
      (nextRole !== "ADMIN" || !nextActive)
    ) {
      const { count } = await adminClient
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "ADMIN")
        .eq("is_active", true)
        .neq("id", userId);

      if ((count ?? 0) === 0) {
        return NextResponse.json(
          { error: "Tidak dapat mengubah role atau menonaktifkan Admin aktif terakhir." },
          { status: 409 }
        );
      }
    }

    const nowIso = new Date().toISOString();
    const roleChanged = role !== undefined && (role !== target.role || !target.is_active);

    // 3. Persist profile update (supports both pre- and post-migration 0005 schemas)
    const updatePayload: Record<string, unknown> = {
      role: nextRole,
      is_active: nextActive,
      updated_at: nowIso,
    };
    if (role !== undefined) {
      updatePayload.role_assigned_at = nowIso;
      updatePayload.role_assigned_by = auth.actor.id;
    }

    let updateErr = (
      await adminClient.from("profiles").update(updatePayload).eq("id", userId)
    ).error;

    if (updateErr && updateErr.message.toLowerCase().includes("column")) {
      // Fallback for pre-migration 0005 schema without role_assigned_at / role_assigned_by
      updateErr = (
        await adminClient
          .from("profiles")
          .update({ role: nextRole, is_active: nextActive, updated_at: nowIso })
          .eq("id", userId)
      ).error;
    }

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    // 4. Send email notification post-commit whenever Admin assigns/changes an active role
    let notification: {
      attempted: boolean;
      sent: boolean;
      configured: boolean;
      error?: string;
    } = {
      attempted: false,
      sent: false,
      configured: isRoleEmailConfigured(),
    };

    if (sendNotification && roleChanged && nextRole && nextActive) {
      notification.attempted = true;
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
        request.nextUrl.origin;
      const loginUrl = `${appUrl}/login`;

      // Insert outbox row if table exists
      let outboxId: string | null = null;
      const outboxInsert = await adminClient
        .from("account_notification_outbox")
        .insert({
          profile_id: userId,
          recipient_email: target.email,
          recipient_name: target.name,
          assigned_role: nextRole,
          assigned_by_name: auth.actor.name,
          status: "SENDING",
        })
        .select("id")
        .maybeSingle();

      if (!outboxInsert.error && outboxInsert.data?.id) {
        outboxId = outboxInsert.data.id;
      }

      const sendResult = await sendRoleAssignedEmail({
        recipientEmail: target.email,
        recipientName: target.name,
        assignedRole: nextRole,
        assignedByName: auth.actor.name,
        loginUrl,
      });

      notification = {
        attempted: true,
        sent: sendResult.sent,
        configured: sendResult.configured,
        error: sendResult.error,
      };

      if (outboxId) {
        await adminClient
          .from("account_notification_outbox")
          .update({
            status: sendResult.sent ? "SENT" : "FAILED",
            error_message: sendResult.error ?? null,
            sent_at: sendResult.sent ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", outboxId);
      }
    }

    // 5. Append Audit Log
    await adminClient.from("audit_logs").insert({
      actor_id: auth.actor.id,
      actor_name: auth.actor.name,
      action: role !== undefined ? "Tetapkan Role Pengguna" : "Ubah Status Pengguna",
      object: target.email,
      old_value: { role: target.role, is_active: target.is_active },
      new_value: {
        role: nextRole,
        is_active: nextActive,
        email_notified: notification.sent,
      },
      reason: notification.attempted
        ? notification.sent
          ? `Notifikasi email terkirim ke ${target.email}`
          : `Role tersimpan; email belum terkirim: ${notification.error ?? "SMTP belum dikonfigurasi"}`
        : null,
    });

    const message =
      role !== undefined
        ? notification.sent
          ? `Role ${getRoleLabel(nextRole)} berhasil ditetapkan untuk ${target.name} dan notifikasi email telah dikirim ke ${target.email}.`
          : `Role ${getRoleLabel(nextRole)} berhasil disimpan untuk ${target.name}, tetapi email belum terkirim (${notification.error ?? "SMTP belum dikonfigurasi"}).`
        : `Status pengguna ${target.name} diubah menjadi ${nextActive ? "Aktif" : "Nonaktif"}.`;

    return NextResponse.json({
      ok: true,
      message,
      profile: {
        id: userId,
        name: target.name,
        email: target.email,
        role: nextRole,
        is_active: nextActive,
      },
      notification,
    });
  } catch (err) {
    console.error("Admin users POST error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat menyimpan perubahan pengguna." },
      { status: 500 }
    );
  }
}
