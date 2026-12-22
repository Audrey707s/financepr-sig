"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, ArrowRight, AlertCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Kata sandi baru minimal 8 karakter.");
      return;
    }
    if (password !== confirmation) {
      setError("Konfirmasi kata sandi tidak sama.");
      return;
    }

    const supabase = createClient();
    if (!supabase) return;

    setLoading(true);
    try {
      const { error: updErr } = await supabase.auth.updateUser({ password });
      if (updErr) {
        setError(updErr.message);
      } else {
        await supabase.auth.signOut();
        router.push("/login?reset=success");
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
          <h1 className="text-xl font-bold text-[#0B2E24] pt-1">Atur ulang kata sandi</h1>
          <p className="text-xs text-[#5E826E]">
            Masukkan kata sandi baru minimal 8 karakter untuk akun FinancePR Anda.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#375143] mb-1">Kata sandi baru</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#CFDAD4] focus:outline-none focus:ring-2 focus:ring-[#0F4C3A]/20"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#375143] mb-1">Ulangi kata sandi baru</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6D8579] absolute left-3 top-2.5" />
              <input
                type="password"
                required
                minLength={8}
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder="Ketik ulang kata sandi baru"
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

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A3629] disabled:opacity-50"
          >
            <span>{loading ? "Menyimpan..." : "Simpan kata sandi baru"}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
