"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  User,
  Mail,
  Lock,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (password !== confirmation) {
      setError("Konfirmasi kata sandi tidak sama.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
          confirmation,
        }),
      });
      const json = await res.json();

      if (!res.ok) {
        if (res.status === 429) setCooldown(60);
        setError(json.error ?? "Pendaftaran gagal. Periksa kembali data Anda.");
        return;
      }

      setSuccess(json.message);
      setCooldown(60);

      if (json.redirectTo) {
        setTimeout(() => {
          router.push(json.redirectTo);
          router.refresh();
        }, 1200);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!email.trim() || cooldown > 0) return;
    setResending(true);
    setError(null);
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
        setSuccess(json.message);
        setCooldown(60);
      }
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7F6] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#DDE5E1] shadow-elevated max-w-[440px] w-full p-8 space-y-5">
        <div className="text-center space-y-2">
          <div className="flex items-center justify-center">
            <img
              src="/logo-financepr-full.png"
              alt="FinancePR - Sistem Prognosa & RKAP"
              className="h-14 w-auto object-contain select-none"
            />
          </div>
          <h1 className="text-xl font-bold text-[#0B2E24] pt-1">Daftar akun</h1>
          <p className="text-xs text-[#5E826E]">
            Daftarkan akun FinancePR Anda. Role akses akan ditetapkan oleh Admin dan notifikasi dikirim ke email Anda.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-[#375143] mb-1">
              Nama
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama lengkap Anda"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#CFDAD4] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#375143] mb-1">
              Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@perusahaan.co.id"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#CFDAD4] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#375143] mb-1">
              Kata sandi
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#CFDAD4] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#375143] mb-1">
              Ulangi kata sandi
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="password"
                required
                minLength={8}
                maxLength={128}
                autoComplete="new-password"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder="Ketik ulang kata sandi"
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

          {success && (
            <div className="rounded-lg bg-[#E6F5EF] border border-[#B2DEC9] p-3 text-xs text-[#0F6B4D] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A3629] disabled:opacity-50 shadow-sm"
          >
            <span>{loading ? "Mendaftarkan..." : "Daftar"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="pt-2 border-t border-[#EDF2EF] space-y-2.5 text-center">
          <button
            type="button"
            disabled={!email.trim() || cooldown > 0 || resending}
            onClick={handleResendConfirmation}
            className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#F5F8F6] border border-[#DDE5E1] text-xs font-semibold text-[#375143] hover:bg-[#EEF6F3] disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${resending ? "animate-spin" : ""}`} />
            {cooldown > 0
              ? `Kirim ulang email konfirmasi (${cooldown}d)`
              : "Kirim ulang email konfirmasi"}
          </button>

          <p className="text-xs text-[#476056]">
            Sudah punya akun?{" "}
            <Link href="/login" className="font-semibold text-[#0F4C3A] hover:underline">
              Masuk
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
