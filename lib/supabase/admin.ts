import { createClient } from "@supabase/supabase-js";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export function isServiceRoleConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return Boolean(
    url &&
      serviceKey &&
      !url.includes("YOUR_FINANCEPR_SIG") &&
      !serviceKey.includes("YOUR_SERVICE_ROLE")
  );
}

/**
 * Server-only Supabase client with Service Role key (bypasses RLS).
 * NEVER import or expose in client components.
 */
export function createAdminSupabaseClient() {
  if (!isServiceRoleConfigured()) return null;
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}

export interface VerifiedAdminActor {
  id: string;
  name: string;
  email: string;
  role: "ADMIN";
}

/**
 * Strictly verifies the current HTTP request comes from a signed-in active ADMIN.
 */
export async function requireAdminSession(): Promise<
  { ok: true; actor: VerifiedAdminActor } | { ok: false; status: number; error: string }
> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      error: "Supabase belum dikonfigurasi pada server.",
    };
  }

  const {
    data: { user },
    error: authErr,
  } = await supabase.auth.getUser();

  if (authErr || !user) {
    return { ok: false, status: 401, error: "Sesi login tidak ditemukan. Silakan masuk terlebih dahulu." };
  }

  const reader = createAdminSupabaseClient() ?? supabase;
  const { data: profile, error: profErr } = await reader
    .from("profiles")
    .select("id, name, email, role, is_active")
    .eq("id", user.id)
    .maybeSingle();

  if (profErr || !profile) {
    return { ok: false, status: 403, error: "Profil pengguna tidak ditemukan." };
  }

  if (profile.role !== "ADMIN" || !profile.is_active) {
    return {
      ok: false,
      status: 403,
      error: "Akses ditolak. Hanya pengguna dengan role Admin aktif yang dapat mengelola role pengguna.",
    };
  }

  return {
    ok: true,
    actor: {
      id: profile.id,
      name: profile.name || profile.email,
      email: profile.email,
      role: "ADMIN",
    },
  };
}
