// src/lib/auth/expireSessionCookies.ts
//
// Expires the better-auth session cookies a browser holds, from a route that
// ends the account outside better-auth's own endpoints (account/delete, T-8946).
//
// WHY: the cookies outlive the account otherwise. Until 2026-12-25 auth.ts also
// kept a session COOKIE CACHE (session_data, 5 min) that getSession answered
// from without reading the sessions table, so /profile went on rendering the
// deleted account and the client re-identified the deleted id to PostHog, which
// re-created the person the route just deleted (T-7505 proof walk, 2026-10-26).
// The cache is off now (T-27403); its cookies are still expired here for
// browsers that hold one. better-auth's own deleteSessionCookie needs an
// endpoint context, so this does the same thing on a NextResponse with
// better-auth's cookie names and attributes (getCookies), never hand-written
// ones.
//
// This clears the cookies of the browser that made the request. Another browser
// of the same account keeps its cookies, and its next request finds no session.
import { auth } from '@/lib/auth/auth'
import { getCookies } from 'better-auth/cookies'
import type { NextRequest, NextResponse } from 'next/server'
import 'server-only'

type BetterAuthCookie = ReturnType<typeof getCookies>['sessionToken']

function expire(
    res: NextResponse,
    name: string,
    attributes: BetterAuthCookie['attributes'],
): void {
    res.cookies.set(name, '', {
        path: attributes.path,
        domain: attributes.domain,
        secure: attributes.secure,
        httpOnly: attributes.httpOnly,
        sameSite: attributes.sameSite.toLowerCase() as
            'lax' | 'strict' | 'none',
        maxAge: 0,
    })
}

export function expireSessionCookies(
    req: NextRequest,
    res: NextResponse,
): void {
    const cookies = getCookies(auth.options)
    for (const cookie of [
        cookies.sessionToken,
        cookies.sessionData,
        cookies.dontRememberToken,
    ]) {
        expire(res, cookie.name, cookie.attributes)
    }
    // A session_data cache too large for one cookie is split into
    // `<name>.0`, `<name>.1`, ...; expire every chunk the browser sent.
    const chunkPrefix = `${cookies.sessionData.name}.`
    for (const { name } of req.cookies.getAll()) {
        if (name.startsWith(chunkPrefix)) {
            expire(res, name, cookies.sessionData.attributes)
        }
    }
}
