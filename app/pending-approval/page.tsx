"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, ShieldAlert, RefreshCw, LogOut, MailCheck } from "lucide-react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

interface PendingProfileState {
  name: string;
  email: string;
  role: string | null;
  is_active: boolean;
}

export default function PendingApprovalPage() {
  const router = useRouter();
  const configured = isSupabaseConfigured();
  const [profile, setProfile] = useState<PendingProfileState | null>(null);
  const [checking, setChecking] = useState(true);
  const [signingOut, setSigningOut] = useState(false);

  const checkStatus = useCallback(async () => {
    if (!configured) {
      router.push("/");
      return;
    }
    const supabase = createClient();
    if (!supabase) return;

    setChecking(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        router.push("/login");
        return;
      }

      const { data: prof } = await supabase
        .from("profiles")
        .select("name, email, role, is_active")
        .eq("id", user.id)
        .maybeSingle();

      if (prof && prof.role && prof.is_active) {
        router.push("/");
        router.refresh();
        return;
      }

      setProfile({
        name:
          prof?.name ||
          (user.user_metadata?.full_name as string) ||
          (user.user_metadata?.name as string) ||
          user.email?.split("@")[0] ||
          "Pengguna",
        email: prof?.email || user.email || "",
        role: prof?.role ?? null,
        is_active: prof?.is_active ?? false,
      });
    } finally {
      setChecking(false);
    }
  }, [configured, router]);

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  const handleSignOut = async () => {
    setSigningOut(true);
    const supabase = createClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    router.push("/login");
    router.refresh();
  };

  const isDeactivated = profile !== null && profile.role !== null && !profile.is_active;

  return (
    <div className="min-h-screen bg-[#F5F7F6] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#DDE5E1] shadow-elevated max-w-[460px] w-full p-8 space-y-6 text-center">
        <div className="flex items-center justify-center">
          <img
            src="/logo-financepr-full.png"
            alt="FinancePR - Sistem Prognosa & RKAP"
            className="h-12 w-auto object-contain select-none"
          />
        </div>

        <div className="flex justify-center">
          {isDeactivated ? (
            <div className="w-14 h-14 rounded-full bg-[#FEF3F2] border border-[#FECDCA] flex items-center justify-center">
              <ShieldAlert className="w-7 h-7 text-[#B42318]" />
            </div>
          ) : (
            <div className="w-14 h-14 rounded-full bg-[#FEF7E6] border border-[#F3D99B] flex items-center justify-center">
              <Clock className="w-7 h-7 text-[#9A6700]" />
            </div>
          )}
        </div>

        <div className="space-y-2">
          <h1 className="text-xl font-bold text-[#0B2E24]">
            {isDeactivated ? "Akun Dinonaktifkan" : "Menunggu Persetujuan Admin"}
          </h1>
          {profile && (
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F5F8F6] border border-[#DDE5E1] text-xs font-medium text-[#375143]">
              <span>{profile.name}</span>
              <span className="text-[#8DA397]">•</span>
              <span className="font-mono text-[11px]">{profile.email}</span>
            </div>
          )}
          <p className="text-sm text-[#476056] leading-relaxed pt-1">
            {isDeactivated
              ? "Akun Anda saat ini berstatus nonaktif atau menunggu aktivasi ulang oleh Admin. Silakan hubungi Admin FinancePR untuk mengaktifkan kembali akses Anda."
              : "Akun Anda telah berhasil terdaftar. Saat ini akun menunggu penetapan role (Spectator / Accounting / Admin) oleh Admin. Setelah disetujui, Anda akan menerima notifikasi email dan dapat masuk menggunakan email dan kata sandi yang sudah didaftarkan."}
          </p>
        </div>

        {!isDeactivated && (
          <div className="rounded-xl bg-[#EEF6F3] border border-[#C6DED4] p-3.5 text-left text-xs text-[#0F4C3A] flex items-start gap-2.5">
            <MailCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#0F6B4D]" />
            <span>
              <strong>Notifikasi Email Otomatis:</strong> Begitu Admin menetapkan role Anda di panel Administrasi, sistem akan langsung mengirimkan pemberitahuan ke alamat email Anda.
            </span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
          <button
            type="button"
            disabled={checking}
            onClick={checkStatus}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#0F4C3A] text-white text-xs font-semibold hover:bg-[#0A3629] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`} />
            {checking ? "Memeriksa..." : "Periksa Status"}
          </button>
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#F0F4F2] border border-[#DDE5E1] text-[#375143] text-xs font-semibold hover:bg-[#E2EAE5] disabled:opacity-50"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>
      </div>
    </div>
  );
}
