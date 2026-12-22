import { randomBytes } from 'node:crypto';
import { escapeHtml } from './public-pages.ts';
import { storeOrigin } from '../src/lib/store-info.ts';
import { brandedEmailActionLink } from '../src/lib/auth-action-link.ts';

type AuthEmailKind = 'verification' | 'password-reset';

export function authEmailSender() {
  return process.env.AUTH_EMAIL_FROM?.trim() || process.env.ORDER_EMAIL_FROM?.trim();
}

export function brandedAuthEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim() && authEmailSender());
}

export function renderAuthEmail(kind: AuthEmailKind, actionUrl: string) {
  const isVerification = kind === 'verification';
  const url = brandedEmailActionLink(actionUrl, isVerification ? 'verifyEmail' : 'resetPassword');
  const action = isVerification ? 'Verify email address' : 'Reset my password';
  const title = isVerification ? 'Verify your email address' : 'Reset your password';
  const description = isVerification
    ? 'Confirm your email address to finish setting up your Thingly account.'
    : 'We received a request to reset the password for your Thingly account. Use the button below to choose a new password.';
  const safetyNote = isVerification
    ? 'If you didn’t create a Thingly account, you can ignore this email.'
    : 'If you didn’t request a reset, you can ignore this email. Your password stays the same.';
  // Distinct subjects keep repeated security requests out of Gmail’s conversation threads.
  const reference = randomBytes(5).toString('hex').toUpperCase();
  return {
    subject: title + ' | Thingly · ' + reference,
    text: `${title}\n\n${description}\n\n${action}: ${url}\n\n${safetyNote}\n\nRequest ${reference} · Thingly · ${storeOrigin}`,
    html: `<!doctype html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f4f4f9;color:#17182c;font-family:Arial,sans-serif">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f9">
    <tr><td align="center" style="padding:24px 12px">
      <table role="presentation" width="480" cellspacing="0" cellpadding="0" style="width:100%;max-width:480px;background:#fff;border-top:4px solid #4f46e5">
        <tr><td style="padding:28px 24px 24px">
          <img src="${storeOrigin}/thingly-invoice-logo.jpeg" width="130" alt="Thingly"
            style="display:block;width:130px;height:auto;margin:0 0 24px">
          <h1 style="font-size:25px;line-height:1.2;margin:0 0 12px">${title}</h1>
          <p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#383c56">${description}</p>
          <a href="${escapeHtml(url)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:bold;font-size:14px;padding:13px 18px;border-radius:6px">${action}</a>
          <p style="margin:24px 0 0;border-top:1px solid #e3e5f1;padding-top:16px;font-size:13px;line-height:1.6;color:#505471">${safetyNote}</p>
          <p style="margin:8px 0 0;font-size:12px;color:#505471">Request ${reference}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`,
  };
}

export async function sendBrandedAuthEmail(kind: AuthEmailKind, email: string, actionUrl: string) {
  const sender = authEmailSender();
  const token = process.env.RESEND_API_KEY?.trim();
  if (!sender || !token) throw new Error('Authentication mail sender is not configured.');
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: sender, to: [email], ...renderAuthEmail(kind, actionUrl) }),
    signal: AbortSignal.timeout(12000),
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Authentication email delivery was rejected.');
}
