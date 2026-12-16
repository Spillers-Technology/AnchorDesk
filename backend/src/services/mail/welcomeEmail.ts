import { z } from 'zod';

export const welcomeInput = z.strictObject({
  mode: z.enum(['preview', 'send']),
  expectedEmail: z.email().max(254).describe('Must match the saved staff address.'),
  subject: z.string().max(160).regex(/^[^\x00-\x1f\x7f]+$/).trim().min(1),
  message: z.string().max(3000).trim().min(1),
});

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

export function welcomeEmail(
  user: { displayName: string | null; username: string; authProvider: string },
  input: z.infer<typeof welcomeInput>,
  baseUrl: string,
) {
  const url = URL.parse(baseUrl);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    return null;
  }
  const greeting = `Welcome, ${user.displayName?.trim() || user.username}!`;
  const login = user.authProvider === 'local'
    ? `Sign in with your username ${user.username} and the password you received separately.`
    : 'Sign in with your organization’s single sign-on account.';
  const footer = 'If you weren’t expecting this email, contact your administrator.';
  const link = escapeHtml(url.href);
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#eff5f7;color:#192f43;font:16px/1.55 Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:18px 10px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;table-layout:fixed;text-align:left;background:white;border-radius:14px;overflow-wrap:anywhere">
<tr><td style="padding:18px 24px;background:#102f44;border-top:5px solid #28c4ae;border-radius:14px 14px 0 0;font-size:21px;font-weight:bold;color:#fff">Anchor<span style="color:#68e1ce">Desk</span></td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 14px;font-size:25px;line-height:1.2">${escapeHtml(greeting)}</h1>
<p style="margin:0 0 20px">${escapeHtml(input.message).replace(/\r\n?|\n/g, '<br>')}</p>
<p style="margin:0 0 16px;color:#425667">${escapeHtml(login)}</p>
<a href="${link}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#006d62;color:white;font-weight:bold;text-decoration:none">Open AnchorDesk &#8594;</a>
<p style="font-size:13px;margin:14px 0 0"><a style="color:#006d62;word-break:break-all" href="${link}">${link}</a></p>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #dce7eb;color:#526777;font-size:13px">${footer}</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: input.subject, html, text: [greeting, input.message, login, url.href, footer].join('\n\n') };
}
