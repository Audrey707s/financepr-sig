import nodemailer from "nodemailer";
import type { UserRole } from "@/lib/types/finance";

export interface RoleNotificationPayload {
  recipientEmail: string;
  recipientName: string;
  assignedRole: UserRole;
  assignedByName: string;
  loginUrl: string;
}

export interface RoleNotificationResult {
  sent: boolean;
  configured: boolean;
  messageId?: string;
  error?: string;
}

const ROLE_LABELS: Record<UserRole, { title: string; summary: string }> = {
  ADMIN: {
    title: "Admin (Akses Penuh)",
    summary:
      "Anda memiliki akses penuh untuk menyusun & memfinalisasi Prognosa/RKAP, membuka kunci skenario Final, mengelola pengguna & role, serta Master COA.",
  },
  ACCOUNTING: {
    title: "Accounting (Penyusun & Finalisasi)",
    summary:
      "Anda dapat mengimpor realisasi bulanan, mengatur anggaran awal tahun & asumsi, menyusun Prognosa/RKAP, mengekspor laporan Excel, serta memfinalisasi skenario.",
  },
  SPECTATOR: {
    title: "Spectator (Lihat Laporan)",
    summary:
      "Anda dapat memantau Dashboard, Proyeksi Prognosa & RKAP, serta meninjau Laporan Keuangan (PL, Cash Flow, Neraca, TB, Detil LR) secara read-only.",
  },
};

export function isRoleEmailConfigured(): boolean {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "").trim();
  return Boolean(user && pass && user.includes("@") && pass.length >= 8);
}

export function getRoleLabel(role: UserRole): string {
  return ROLE_LABELS[role]?.title ?? role;
}

/**
 * Sends a role-assignment notification email using Gmail SMTP (AEMS pattern).
 * Requires GMAIL_USER and GMAIL_APP_PASSWORD (16-char Google App Password) in .env.local.
 */
export async function sendRoleAssignedEmail(
  payload: RoleNotificationPayload
): Promise<RoleNotificationResult> {
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailPass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, "").trim();

  if (!gmailUser || !gmailPass || !gmailUser.includes("@")) {
    return {
      sent: false,
      configured: false,
      error:
        "Konfigurasi email SMTP Gmail (GMAIL_USER & GMAIL_APP_PASSWORD) belum diisi di .env.local.",
    };
  }

  const roleMeta = ROLE_LABELS[payload.assignedRole];
  const timestamp = new Intl.DateTimeFormat("id-ID", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date());

  const subject = `Akses Akun FinancePR Anda Telah Ditetapkan (${payload.assignedRole})`;

  const textBody = [
    `Halo ${payload.recipientName},`,
    "",
    "Akun FinancePR Anda telah disetujui dan ditetapkan rolenya oleh Admin.",
    "",
    `• Email Akun     : ${payload.recipientEmail}`,
    `• Role Ditetapkan: ${roleMeta.title}`,
    `• Ditetapkan Oleh: ${payload.assignedByName}`,
    `• Waktu          : ${timestamp} WIB`,
    "",
    `Hak Akses: ${roleMeta.summary}`,
    "",
    `Silakan masuk ke aplikasi FinancePR menggunakan email dan kata sandi yang sudah Anda daftarkan:`,
    payload.loginUrl,
    "",
    "Terima kasih,",
    "Tim FinancePR — PT Semen Indonesia Aceh",
  ].join("\n");

  const htmlBody = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #0F241D; background: #F5F7F6; padding: 24px;">
      <div style="background: #FFFFFF; border: 1px solid #DDE5E1; border-radius: 14px; overflow: hidden;">
        <div style="background: #0F4C3A; color: #FFFFFF; padding: 20px 24px;">
          <div style="font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; opacity: 0.85;">FinancePR • PT Semen Indonesia Aceh</div>
          <h1 style="margin: 6px 0 0; font-size: 18px; font-weight: 700;">Akses Akun Anda Telah Ditetapkan</h1>
        </div>
        <div style="padding: 24px; font-size: 14px; line-height: 1.6;">
          <p style="margin-top: 0;">Halo <strong>${escapeHtml(payload.recipientName)}</strong>,</p>
          <p>Pendaftaran akun FinancePR Anda telah ditinjau dan disetujui oleh Admin. Berikut rincian akses akun Anda:</p>
          <table style="width: 100%; border-collapse: collapse; margin: 16px 0; background: #F7FBF9; border: 1px solid #DDE5E1; border-radius: 8px;">
            <tr>
              <td style="padding: 10px 14px; color: #5E826E; font-size: 12px; width: 40%;">Email Akun</td>
              <td style="padding: 10px 14px; font-weight: 600;">${escapeHtml(payload.recipientEmail)}</td>
            </tr>
            <tr style="border-top: 1px solid #EDF2EF;">
              <td style="padding: 10px 14px; color: #5E826E; font-size: 12px;">Role Ditetapkan</td>
              <td style="padding: 10px 14px; font-weight: 700; color: #0F4C3A;">${escapeHtml(roleMeta.title)}</td>
            </tr>
            <tr style="border-top: 1px solid #EDF2EF;">
              <td style="padding: 10px 14px; color: #5E826E; font-size: 12px;">Ditetapkan Oleh</td>
              <td style="padding: 10px 14px;">${escapeHtml(payload.assignedByName)}</td>
            </tr>
            <tr style="border-top: 1px solid #EDF2EF;">
              <td style="padding: 10px 14px; color: #5E826E; font-size: 12px;">Waktu</td>
              <td style="padding: 10px 14px;">${escapeHtml(timestamp)} WIB</td>
            </tr>
          </table>
          <p style="font-size: 13px; color: #476056;">${escapeHtml(roleMeta.summary)}</p>
          <div style="margin: 24px 0 8px; text-align: center;">
            <a href="${escapeHtml(payload.loginUrl)}" style="display: inline-block; background: #0F4C3A; color: #FFFFFF; text-decoration: none; font-weight: 600; padding: 11px 24px; border-radius: 8px; font-size: 14px;">
              Masuk ke FinancePR
            </a>
          </div>
          <p style="font-size: 11.5px; color: #6D8579; text-align: center; margin-bottom: 0;">
            Jika tombol di atas tidak berfungsi, salin tautan ini: ${escapeHtml(payload.loginUrl)}
          </p>
        </div>
      </div>
    </div>
  `;

  try {
    const transporter = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: {
        user: gmailUser,
        pass: gmailPass,
      },
    });

    const info = await transporter.sendMail({
      from: `"FinancePR - PT Semen Indonesia Aceh" <${gmailUser}>`,
      to: payload.recipientEmail,
      subject,
      text: textBody,
      html: htmlBody,
    });

    return {
      sent: true,
      configured: true,
      messageId: info.messageId,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal mengirim email SMTP Gmail.";
    return {
      sent: false,
      configured: true,
      error: message,
    };
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
