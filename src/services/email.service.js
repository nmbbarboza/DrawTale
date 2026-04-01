'use strict'

const { Resend } = require('resend')

const ACCENT = '#6C3FC5'

/**
 * Ensures a display name "Drawtale" when EMAIL_FROM is a bare address.
 * @param {string | undefined} raw
 * @returns {string | null}
 */
function resolveEmailFrom(raw) {
  if (!raw || !String(raw).trim()) return null
  const s = String(raw).trim()
  if (/<[^>]+>/.test(s)) return s
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return `Drawtale <${s}>`
  return s
}

/**
 * @param {string} username
 * @param {string} code
 */
function buildVerificationHtml(username, code) {
  const safeName = String(username || 'there').replace(/</g, '&lt;')
  const safeCode = String(code).replace(/</g, '&lt;')
  return `<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Verifica a tua conta</title>
</head>
<body style="margin:0;padding:0;background:#0f0f12;font-family:system-ui,Segoe UI,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0f0f12;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:480px;background:#1a1a21;border-radius:16px;overflow:hidden;border:1px solid #2a2a33;box-shadow:0 8px 32px rgba(0,0,0,0.45);">
          <tr>
            <td style="padding:28px 28px 8px;text-align:center;">
              <p style="margin:0;font-size:13px;letter-spacing:0.12em;text-transform:uppercase;color:${ACCENT};">Drawtale</p>
              <h1 style="margin:12px 0 0;font-size:22px;font-weight:600;color:#f4f4f5;">Olá, ${safeName}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 28px 24px;text-align:center;color:#a1a1aa;font-size:15px;line-height:1.55;">
              Usa o código abaixo para verificares a tua conta. Expira em <strong style="color:#e4e4e7;">15 minutos</strong>.
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:0 28px 28px;">
              <div style="display:inline-block;padding:20px 36px;border-radius:12px;background:linear-gradient(145deg, #252530 0%, #1a1a22 100%);border:2px solid ${ACCENT};box-shadow:0 0 24px rgba(108,63,197,0.25);">
                <span style="font-size:36px;font-weight:700;letter-spacing:0.35em;color:#fafafa;font-variant-numeric:tabular-nums;">${safeCode}</span>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 28px;text-align:center;font-size:12px;color:#71717a;line-height:1.5;">
              Se não criaste conta na Drawtale, ignora este email.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

/**
 * @param {string} to
 * @param {string} username
 * @param {string} code
 * @returns {Promise<{ sent: boolean }>}
 */
async function sendVerificationEmail(to, username, code) {
  const apiKey = process.env.RESEND_API_KEY
  const from = resolveEmailFrom(process.env.EMAIL_FROM)

  if (!apiKey || !from) {
    console.warn(
      '[email] RESEND_API_KEY ou EMAIL_FROM em falta; código de verificação:',
      code,
      '→',
      to,
    )
    return { sent: false }
  }

  const resend = new Resend(apiKey)
  const { error } = await resend.emails.send({
    from,
    to,
    subject: 'Verifica a tua conta Drawtale',
    html: buildVerificationHtml(username, code),
  })

  if (error) {
    const err = new Error(
      typeof error === 'object' && error && 'message' in error
        ? String(error.message)
        : 'Failed to send email',
    )
    err.statusCode = 502
    throw err
  }

  return { sent: true }
}

module.exports = {
  sendVerificationEmail,
}
