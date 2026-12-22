"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Mail, ArrowRight, CheckCircle2, AlertCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSent(false);
    const supabase = createClient();
    if (!supabase) {
      setError("Supabase belum dikonfigurasi.");
      return;
    }

    setLoading(true);
    try {
      const origin = window.location.origin;
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        {
          redirectTo: `${origin}/auth/callback?next=/reset-password`,
        }
      );
      if (resetErr) {
        setError(resetErr.message);
      } else {
        setSent(true);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7F6] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#DDE5E1] shadow-elevated max-w-[440px] w-full p-8 space-y-5">
        <div className="text-center space-y-2">
          <div className="flex items-center justify-center">
            <img
              src="/logo-financepr-full.png"
              alt="FinancePR"
              className="h-12 w-auto object-contain select-none"
            />
          </div>
          <h1 className="text-xl font-bold text-[#0B2E24] pt-1">Lupa kata sandi</h1>
          <p className="text-xs text-[#5E826E]">
            Masukkan email yang terdaftar. Kami akan mengirimkan tautan untuk mengatur ulang kata sandi Anda.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#375143] mb-1.5">Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@perusahaan.co.id"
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

          {sent && (
            <div className="rounded-lg bg-[#E6F5EF] border border-[#B2DEC9] p-3 text-xs text-[#0F6B4D] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Tautan reset kata sandi telah dikirim ke <strong>{email}</strong>. Periksa inbox atau folder spam Anda.
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A3629] disabled:opacity-50"
          >
            <span>{loading ? "Mengirim..." : "Kirim tautan reset"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <p className="text-xs text-center text-[#476056]">
          <Link href="/login" className="font-semibold text-[#0F4C3A] hover:underline">
            Kembali ke halaman Masuk
          </Link>
        </p>
      </div>
    </div>
  );
}
