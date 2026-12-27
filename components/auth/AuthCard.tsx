import type { ReactNode } from "react";

export const authInputClass =
  "mt-1.5 block min-h-11 w-full rounded-lg border border-[#CFDAD4] bg-white px-3.5 py-2.5 text-sm font-normal text-[#0F241D] outline-none transition focus:border-[#0F4C3A] focus:ring-2 focus:ring-[#0F4C3A]/15 disabled:opacity-60";

export const authButtonClass =
  "min-h-11 w-full rounded-xl bg-[#0F4C3A] px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#0A3629] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F4C3A] disabled:cursor-not-allowed disabled:opacity-60";

export const authLinkClass =
  "font-medium text-[#0F4C3A] underline underline-offset-4 hover:text-[#0A3629]";

export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh w-full items-center justify-center bg-white px-4 py-16 text-[#0F241D] sm:px-8 sm:py-10">
      <section
        className="mx-auto w-full max-w-[440px] rounded-2xl border border-[#DDE5E1] bg-white px-6 py-8 shadow-[0_10px_35px_-4px_rgba(15,76,58,0.10)] sm:px-9 sm:py-9"
        aria-labelledby="auth-title"
      >
        <header>
          <div className="mb-4 flex justify-center">
            <img
              src="/logo-financepr-full.png"
              alt="FinancePR"
              className="h-14 w-auto object-contain select-none"
            />
          </div>
          <h1
            id="auth-title"
            className="mb-6 text-center text-[22px] font-bold leading-[1.5] tracking-tight text-[#0B2E24]"
          >
            {title}
          </h1>
        </header>
        {children}
      </section>
    </main>
  );
}
