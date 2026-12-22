import type { Metadata } from "next";
import "./globals.css";
import { FinanceProvider } from "@/components/providers/FinanceProvider";
import { AppShell } from "@/components/layout/AppShell";

export const metadata: Metadata = {
  title: "FinancePR — Sistem Penyusunan Prognosa & RKAP",
  description:
    "Aplikasi web akuntansi dan keuangan untuk penyusunan Prognosa, RKAP, Trial Balance, Laba Rugi, Arus Kas, dan Neraca secara dinamis.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="antialiased">
        <FinanceProvider>
          <AppShell>{children}</AppShell>
        </FinanceProvider>
      </body>
    </html>
  );
}
