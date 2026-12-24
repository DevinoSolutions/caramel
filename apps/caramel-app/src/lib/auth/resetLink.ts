// src/lib/auth/resetLink.ts
//
// The emailed password-reset link ends on /reset-password?token=<single-use
// key>. Everything on a page can read its address (analytics, the edge's own
// page counter, a form's destination), so no page is ever sent under that
// address: src/middleware.ts puts the key in a cookie only the server reads
// and answers with a redirect to the bare /reset-password.
export const RESET_PASSWORD_PATH = '/reset-password'
export const RESET_TOKEN_COOKIE = 'caramel_reset_token'

export const RESET_TOKEN_COOKIE_OPTIONS = {
    httpOnly: true,
    // Lax, not Strict: the link is opened from a mail client, and a Strict
    // cookie is not sent on a redirect chain another site started.
    sameSite: 'lax',
    path: RESET_PASSWORD_PATH,
    // As long as the link itself lasts (better-auth's default: one hour).
    maxAge: 60 * 60,
} as const

/** The key in an emailed reset link, or null for any other address. */
export function resetTokenInLink(url: URL): string | null {
    if (url.pathname !== RESET_PASSWORD_PATH) return null
    return url.searchParams.get('token') || null
}
