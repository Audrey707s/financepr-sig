"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Mail, ArrowRight, RefreshCw, AlertCircle, CheckCircle2 } from "lucide-react";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const configured = isSupabaseConfigured();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (searchParams.get("confirmation") === "failed") {
      setError("Tautan konfirmasi email tidak valid atau sudah kedaluwarsa. Silakan kirim ulang email konfirmasi.");
      setNeedsConfirmation(true);
    } else if (searchParams.get("reset") === "success") {
      setInfo("Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru Anda.");
    }
  }, [searchParams]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setNeedsConfirmation(false);

    if (!configured) {
      router.push("/");
      return;
    }

    setLoading(true);
    try {
      const supabase = createClient();
      if (!supabase) {
        router.push("/");
        return;
      }

      const { data, error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });

      if (authErr) {
        const msg = authErr.message.toLowerCase();
        if (msg.includes("email not confirmed")) {
          setNeedsConfirmation(true);
          setError(
            "Email Anda belum dikonfirmasi. Silakan cek inbox/spam atau klik tombol Kirim Ulang Email Konfirmasi di bawah."
          );
        } else if (msg.includes("invalid login credentials")) {
          setError("Email atau kata sandi salah. Periksa kembali data Anda.");
        } else {
          setError(authErr.message);
        }
        return;
      }

      // Check profile approval status (exact AEMS flow: pending users go to /pending-approval)
      if (data.user) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("role, is_active")
          .eq("id", data.user.id)
          .maybeSingle();

        if (!profile || !profile.role || !profile.is_active) {
          router.push("/pending-approval");
          router.refresh();
          return;
        }
      }

      const redirectedFrom = searchParams.get("redirectedFrom");
      const safeTarget =
        redirectedFrom && redirectedFrom.startsWith("/") && !redirectedFrom.startsWith("//")
          ? redirectedFrom
          : "/";
      router.push(safeTarget);
      router.refresh();
    } finally {
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!email.trim() || cooldown > 0) return;
    setResending(true);
    setError(null);
    setInfo(null);
    try {
      const res = await fetch("/api/auth/resend-confirmation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Gagal mengirim ulang email konfirmasi.");
      } else {
        setInfo(json.message);
        setCooldown(60);
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7F6] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#DDE5E1] shadow-elevated max-w-[440px] w-full p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="flex items-center justify-center">
            <img
              src="/logo-financepr-full.png"
              alt="FinancePR - Sistem Prognosa & RKAP"
              className="h-14 w-auto object-contain select-none"
            />
          </div>
          <h1 className="text-xl font-bold text-[#0B2E24] pt-1">Masuk</h1>
          <p className="text-xs text-[#5E826E]">
            Sistem Proyeksi Keuangan Prognosa &amp; RKAP — PT Semen Indonesia Aceh
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#375143] mb-1.5">
              Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="email"
                required
                maxLength={254}
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@perusahaan.co.id"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#CFDAD4] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-[#375143]">
                Kata sandi
              </label>
              <Link
                href="/forgot-password"
                className="text-[11.5px] font-semibold text-[#2D6A56] hover:underline"
              >
                Lupa kata sandi?
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="password"
                required
                maxLength={128}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#CFDAD4] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-[#FEF3F2] border border-[#FECDCA] p-3 text-xs text-[#B42318] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {info && (
            <div className="rounded-lg bg-[#E6F5EF] border border-[#B2DEC9] p-3 text-xs text-[#0F6B4D] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{info}</span>
            </div>
          )}

          {needsConfirmation && (
            <button
              type="button"
              disabled={!email.trim() || cooldown > 0 || resending}
              onClick={handleResendConfirmation}
              className="w-full inline-flex items-center justify-center gap-2 py-2 rounded-lg bg-[#EEF6F3] border border-[#B0D5C8] text-[#0F4C3A] text-xs font-semibold hover:bg-[#D7EAE3] disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${resending ? "animate-spin" : ""}`} />
              {cooldown > 0
                ? `Kirim ulang email konfirmasi (${cooldown}d)`
                : "Kirim ulang email konfirmasi"}
            </button>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A3629] disabled:opacity-50 shadow-sm"
          >
            <span>{loading ? "Memverifikasi..." : "Masuk"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="pt-2 border-t border-[#EDF2EF] text-center space-y-2">
          <p className="text-xs text-[#476056]">
            Belum punya akun?{" "}
            <Link href="/register" className="font-semibold text-[#0F4C3A] hover:underline">
              Daftar akun
            </Link>
          </p>
          <p className="text-[11px] text-[#6D8579] leading-relaxed">
            Akun baru menunggu penetapan role oleh <strong>Admin</strong>. Anda akan menerima notifikasi email setelah role ditetapkan.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7F6] flex items-center justify-center p-4 text-xs text-[#5E826E]">
          Memuat halaman masuk...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
