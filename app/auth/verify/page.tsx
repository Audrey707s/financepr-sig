"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { MailCheck, ArrowRight } from "lucide-react";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const tokenHash = searchParams.get("token_hash") ?? "";
  const type = searchParams.get("type") ?? "signup";

  return (
    <div className="min-h-screen bg-[#F5F7F6] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-[#DDE5E1] shadow-elevated max-w-[440px] w-full p-8 space-y-5 text-center">
        <div className="flex items-center justify-center">
          <img
            src="/logo-financepr-full.png"
            alt="FinancePR"
            className="h-12 w-auto object-contain select-none"
          />
        </div>
        <div className="w-14 h-14 mx-auto rounded-full bg-[#E6F5EF] border border-[#B2DEC9] flex items-center justify-center">
          <MailCheck className="w-7 h-7 text-[#0F6B4D]" />
        </div>
        <div className="space-y-1.5">
          <h1 className="text-xl font-bold text-[#0B2E24]">Konfirmasi Email Anda</h1>
          <p className="text-xs text-[#476056]">
            Klik tombol di bawah ini untuk menyelesaikan verifikasi email akun FinancePR Anda.
          </p>
        </div>

        <form action="/auth/confirm" method="POST">
          <input type="hidden" name="token_hash" value={tokenHash} />
          <input type="hidden" name="type" value={type} />
          <button
            type="submit"
            disabled={!tokenHash}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#0F4C3A] text-white text-sm font-semibold hover:bg-[#0A3629] disabled:opacity-50"
          >
            <span>Konfirmasi email saya</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F7F6] flex items-center justify-center p-4 text-xs text-[#5E826E]">
          Memuat verifikasi email...
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
