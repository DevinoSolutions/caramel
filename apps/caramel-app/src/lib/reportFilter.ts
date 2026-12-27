/**
 * Version 4 final, 27 December 2026, 13:33. New: an address inside another one (`redirect=`, `next=`, `callbackUrl=` …) is
 * cleaned like any address, also encoded, and ids in its path go; so are the page views PostHog writes into a recording.
 * `createAddressCleaner` does it for one address, for every other place that sends one (Google Analytics).
 *
 * Version 3, 27 December 2026.
 * New: an error report or transaction built in an unexpected way still goes out, as error type and place only and with
 * the tag `report_filter`. Version 2 lost some of them, and kept the local variables of others.
 *
 * One cleaner for everything that leaves an app for Sentry or PostHog.
 *
 * No field is looked for by name alone: every text in a report is cleaned, wherever the SDK puts it, so a field that a
 * new SDK version adds is covered too. Built from Resync's filter (cut addresses, drop what signs somebody in) and
 * Videofy's (clean by content, work on a copy).
 *
 * What it does:
 * - addresses end before `?` and `#`
 * - what follows /reset-password/, /invite/ and the like is replaced, also when it is a UUID or a short id
 * - webhook addresses (Slack, Discord, Teams, Zapier …) and private calendar addresses are cut after the host or path
 * - a code of 20 or more characters in a path is replaced, page names stay
 * - a text longer than 16,384 characters (PostHog: 65,536) is cut first
 * - request bodies, cookies and every header that is not on a short list are dropped
 * - values under a name such as `password` or `token` are replaced, and so are keys and passwords inside a sentence
 *
 * What it does NOT do: names, email addresses and somebody's own words stay. An app that must not send those keeps its
 * own filter and runs it BEFORE this one.
 *
 * No imports, so it runs in the browser, on the server, at the edge and in a worker.
 */

const GONE = '[scrubbed]'

/** A slash, plain or encoded once or more. */
const SLASH = '(?:/|%(?:25)*2F)'

/** What follows one of these in an address belongs to one person. Every app adds its own (see apps.md). */
export const COMMON_SECRET_PATHS: readonly string[] = [
    'reset-password',
    'forgot-password',
    'verify-email',
    'confirm-email',
    'confirm-delete',
    'magic-link',
    'invite',
    'invitation',
    'accept-invitation',
    'claim',
    'preferences',
    'unsubscribe',
    'update-subscription',
    'confirm-subscription',
    // An agent's handoff, `/go/<id>`: used once, in 15 of our apps.
    'go',
]

/** Where a visit came from. PostHog needs these; none of them opens anything. */
export const CAMPAIGN_PARAMS: readonly string[] = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    'gclid',
    'gad_source',
    'gbraid',
    'wbraid',
    'fbclid',
    'msclkid',
    'ttclid',
    'twclid',
    'li_fat_id',
]

/** The choice on a price page. PostHog counts these. */
export const PLAN_PARAMS: readonly string[] = [
    'plan',
    'tier',
    'period',
    'cycle',
    'interval',
    'billing',
]

/** Parameters that carry another address: where somebody goes on to after signing in. */
const CARRIES_ADDRESS =
    /^(?:redirect|next|callback|return|continue|goto|destination)(?:[_-]?(?:to|url|uri|path))?$/i
/** `/x`, `https://…`, `https:/x`, also encoded. */
const IS_ADDRESS =
    /^(?:[a-z][a-z\d+.-]{0,30}(?::|%(?:25)*3A))?(?:\/|%(?:25)*2F)/i
const HOST =
    /^(?:[a-z][a-z\d+.-]{0,30}(?::|%(?:25)*3A))?(?:(?:\/|%(?:25)*2F){2}[^/%?#]*)?/i
/** An address inside an address inside … : what lies deeper is dropped. */
const DEEPEST = 3

/** Headers that help to understand a report and sign nobody in. Every other header is dropped. */
const KEPT_HEADERS: ReadonlySet<string> = new Set([
    'user-agent',
    'content-type',
    'accept',
    'host',
    'referer',
    'x-request-id',
])

/** Names whose value is a secret. Numbers and yes/no under such a name stay (`output_tokens: 12`). */
const SECRET_KEY =
    /pass(?:word|wd|phrase|code)|secret|token(?!s$|iz)|api[_-]?key|access[_-]?key|private[_-]?key|authorization|cookie|credential(?!_?kind)|backup[_-]?code|(?:^|[._-])t?otp(?:$|[._-]|code)/i

/** The text of a request or an answer, in breadcrumbs and in timing data. Its size stays. */
const BODY_KEY =
    /^body$|(?:request|response)[._-]?body(?:[._-](?:data|content|text|string))?$/i

/** A header as a field of its own, in timing data: `http.request.header.x_own`. The short list counts here too. */
const HEADER_KEY = /^http\.(?:request|response)\.header\.(.+)$/i
const isDroppedHeader = (key: string): boolean => {
    const name = HEADER_KEY.exec(key)?.[1]
    return (
        name !== undefined &&
        !KEPT_HEADERS.has(name.toLowerCase().replace(/_/g, '-'))
    )
}

/** The part after `?` or `#`, written as a field of its own. */
const QUERY_KEY = /^(?:http|url)\.(?:query|fragment)$|^query_string$/i

/** Addresses that let whoever has them post into a channel or start a workflow. Everything after the host goes. */
const WEBHOOK_HOSTS = [
    String.raw`hooks\.slack\.com`,
    String.raw`hooks\.slack-gov\.com`,
    String.raw`discord(?:app)?\.com${SLASH}api(?:${SLASH}v\d{1,3})?${SLASH}webhooks`,
    String.raw`webhook\.office\.com`,
    String.raw`outlook\.office(?:365)?\.com${SLASH}webhook`,
    String.raw`logic\.azure\.com(?::\d{1,5})?`,
    String.raw`chat\.googleapis\.com`,
    String.raw`api\.telegram\.org`,
    String.raw`hooks\.zapier\.com`,
    String.raw`hook\.(?:[a-z]{2}\d\.)?make\.com`,
    String.raw`hook\.integromat\.com`,
    String.raw`maker\.ifttt\.com`,
    String.raw`hooks\.airtable\.com`,
    String.raw`events\.pagerduty\.com${SLASH}integration`,
    String.raw`alert\.victorops\.com`,
    String.raw`open\.(?:larksuite\.com|feishu\.cn)`,
    String.raw`webhook\.site`,
    // A private calendar: whoever has the address reads it. Google's holds an email address too.
    String.raw`calendar${SLASH}ical`,
    String.raw`owa${SLASH}calendar`,
    String.raw`caldav\.icloud\.com`,
]
const WEBHOOK = new RegExp(
    `((?:${WEBHOOK_HOSTS.join('|')})${SLASH})(?!\\[)[^\\s"'<>?#\\\\]+`,
    'gi',
)

/** Part of a name that says its value is a secret. */
const SECRET_NAME =
    /password|passwd|passphrase|passcode|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|signature|credential(?!_?kind)|cookie|authorization|backup[_-]?code|otp$/i
const isSecretName = (name: string): boolean =>
    SECRET_NAME.test(name.slice(-80))

/** Parameters that open something only inside an address; elsewhere these are ordinary words. */
const LINK_PARAM =
    /^(?:(?:auth_|user_|device_)?code|state|nonce|key|sig|ticket|code_verifier|x-(?:amz|goog)-[\w-]+)$/i

/**
 * The steps for secrets inside a sentence. Each has to take time in proportion to the length of the text, whatever the
 * text is: a visitor chooses it. So a run of characters is taken WHOLE and then looked at, and every other repeat has
 * an upper limit. `filter.test.ts` measures each with hostile texts; a new step needs its text there.
 */
const SENTENCE_STEPS: readonly ((text: string) => string)[] = [
    text => text.replace(WEBHOOK, `$1${GONE}`),
    // postgres://user:password@host
    text => text.replace(/(:\/\/[^\s/:@]{0,200}:)[^\s/@]+@/g, `$1${GONE}@`),
    // newPassword=…, access_token=…
    text =>
        text.replace(
            /([\w-]+)(=[^&#\s"'<>,;]+)?/g,
            (all: string, name: string, value?: string) =>
                value !== undefined && isSecretName(name)
                    ? `${name}=${GONE}`
                    : all,
        ),
    // cookie: a=b, x-api-key: abc: a header written as a line
    text =>
        text.replace(
            /\b((?:set-)?cookie|(?:proxy-)?authorization|x-[\w-]{0,40}(?:key|token|secret|auth)[\w-]{0,20})(\s{0,3}:\s{0,3})(?!["'\\\s[{])[^\r\n"']+/gi,
            `$1$2${GONE}`,
        ),
    // "newPassword":"…", {\"apiKey\":\"…\"}, { token: '…' }
    withoutQuotedSecrets,
    // "code":"493817", otp: 493817; "code":"P2002" and "code":404 stay
    text =>
        text.replace(
            /\b((?:code|t?otp|t?otp_?code|verification_?code)\\{0,4}["']?\s{0,3}[:=]\s{0,3}\\{0,4}["']?)\d{6,8}(?!\d)/gi,
            `$1${GONE}`,
        ),
    // login?next=%2Freset%3Ftoken%3D…: a parameter of an address inside another one, encoded up to six times
    text =>
        text.replace(
            /(%(?:25){0,5}(?:3F|26|23)([\w-]{1,80})%(?:25){0,5}3D)(?:(?!%(?:25){0,5}(?:26|23))[^&#\s"'<>])+/gi,
            (all: string, before: string, name: string) =>
                isSecretName(name) || LINK_PARAM.test(name)
                    ? before + GONE
                    : all,
        ),
    // ?code=…, or a query on its own; "error code: P2002" stays
    text =>
        text.replace(
            /(^|[?&#])((?:auth_|user_|device_)?code|state|nonce|key|sig|ticket|otp|code_verifier|x-(?:amz|goog)-[\w-]{1,40})=[^&#\s"'<>]+/gi,
            `$1$2=${GONE}`,
        ),
    text =>
        text.replace(
            /\b(Bearer|Basic)\s{1,20}(?=\S{0,400}\d)[\w.~+/=-]{8,}/gi,
            `$1 ${GONE}`,
        ),
    text =>
        text.includes('eyJ') ? text.replace(/[\w.-]+/g, withoutJwt) : text,
    text =>
        text.replace(
            /\b(?:sk-[\w-]{16,}|[rs]k_(?:live|test)_\w{10,}|whsec_[\w+/=]{16,}|gh[opsu]_\w{20,}|github_pat_\w{20,}|xox[abprs]-[\w-]{10,}|AIza[\w-]{30,}|AKIA[A-Z0-9]{16})/g,
            GONE,
        ),
]

/** A name and the quote its value starts with. The run is taken whole, so a long one costs its length. */
const QUOTED = /[\w-]+(?:\\{0,4}["']?\s{0,20}:\s{0,20}(\\{0,4})(["']))?/g

/** Replaces the value up to ITS closing quote, not up to an escaped one inside it. */
function withoutQuotedSecrets(text: string): string {
    if (!text.includes(':')) return text
    const next = new RegExp(QUOTED)
    let out = ''
    let done = 0
    for (let found = next.exec(text); found !== null; found = next.exec(text)) {
        const quote = found[2]
        if (quote === undefined || !isSecretName(/^[\w-]+/.exec(found[0])![0]))
            continue
        const depth = found[1]!.length
        const start = next.lastIndex
        let slashes = 0
        let end = start
        for (; end < text.length; end++) {
            if (text[end] === '\\') slashes++
            else if (text[end] === quote && slashes <= depth) break
            else slashes = 0
        }
        out += text.slice(done, start) + GONE
        done = Math.max(start, end - (end < text.length ? slashes : 0))
        next.lastIndex = done
    }
    return done === 0 ? text : out + text.slice(done)
}

/** `eyJ….….…`, also right after `x-` or `token_`. One pass over the parts between the dots. */
function withoutJwt(run: string): string {
    if (!run.includes('eyJ')) return run
    const parts = run.split('.')
    const out: string[] = []
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i]!
        const start = part.indexOf('eyJ')
        if (
            start < 0 ||
            part.length - start < 11 ||
            (parts[i + 1]?.length ?? 0) < 8
        ) {
            out.push(part)
            continue
        }
        out.push(part.slice(0, start) + GONE)
        i += parts[i + 2] === undefined ? 1 : 2
    }
    return out.join('.')
}

/** What may stand before a cut: behind any other character half a secret could stay. */
const CUT_AFTER = new Set([
    ' ',
    '\n',
    '\t',
    '/',
    '?',
    '#',
    '&',
    '=',
    '"',
    "'",
    '<',
    '>',
    ',',
    ';',
])

/** A text that is too long ends at the last whole piece, so no half secret is left that nothing recognises. */
function shorten(text: string, longest: number): string {
    if (text.length <= longest) return text
    let end = longest
    while (end > 0 && !CUT_AFTER.has(text[end - 1]!)) end--
    return `${text.slice(0, end)}[cut]`
}

const SOURCE_FILE =
    /\.(?:[cm]?[jt]sx?|css|map|json|html|py|vue|svelte)(?::\d+)*$/i
/** Stays readable in an ordinary address. One that opens something belongs in `secretPaths`. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
/** 20 or more characters without a break. */
const LONG_SEGMENT = new RegExp(
    `(${SLASH})([\\w-]{20,})(?=[/%\\s"'<>)]|$)`,
    'gi',
)

/**
 * A code and not a name. From 32 characters: letters and digits, no plain words joined by `-`. From 20: large and small
 * letters that change so often that no words come out (`V1StGXR8_Z5jdHi6B-myT`, but not `ReleaseNotes-iOS17-2026`).
 * Measured: none of 1,100 real file and folder names of eight of our apps, and all but 1 to 2 of 100 random codes.
 */
export function isCode(part: string): boolean {
    if (UUID.test(part)) return false
    if (
        part.length >= 32 &&
        /\d/.test(part) &&
        /[a-z]/i.test(part) &&
        (/[A-Z]/.test(part) || !part.includes('-'))
    )
        return true
    if (!/[A-Z]/.test(part) || !/[a-z]/.test(part)) return false
    const pieces = part.match(/[A-Z]?[a-z]+|[A-Z]+|\d+/g)!
    return pieces.join('').length / pieces.length < 3
}

/** An address to go on to names one person's chat or link: `/inbox/cm4x…`. There every id goes, not only a long code. */
const isId = (part: string): boolean =>
    /^[\w.~-]+$/.test(part) &&
    (/^\d+$/.test(part) ||
        part.length >= 20 ||
        (part.length >= 6 &&
            (/\d/.test(part) || (/[a-z]/.test(part) && /[A-Z]/.test(part)))))

function withoutIds(address: string): string {
    const host = HOST.exec(address)![0]
    const path = address.slice(host.length)
    return (
        host +
        path.replace(
            /(\/|%(?:25)*2F)([^/%?&#\s"'<>]+)/gi,
            (all: string, slash: string, part: string) =>
                isId(part) ? slash + GONE : all,
        )
    )
}

/** `next=%2Finbox%2F…`, wherever it stands. The name is taken whole, so a long one costs its length. */
const withoutInnerIds = (text: string): string =>
    text.replace(
        /([\w-]+)(?:(=|%(?:25)*3D)((?:[a-z][a-z\d+.-]{0,30}(?::|%(?:25)*3A))?(?:\/|%(?:25)*2F)[^\s"'<>&#?]*))?/gi,
        (all: string, name: string, equals?: string, address?: string) =>
            address !== undefined &&
            CARRIES_ADDRESS.test(name.replace(/^(?:25)*(?:3F|26|23)/i, ''))
                ? name + equals! + withoutIds(address)
                : all,
    )

export interface FilterOptions {
    /** This app's own secret paths, on top of the common ones: `['s', 'lectures/shared']`. */
    secretPaths?: readonly string[]
    /** Parameters that may stay in an address. None for Sentry. */
    keepParams?: readonly string[]
    /** Longer texts are cut to this many characters BEFORE anything looks at them. */
    maxLength?: number
}

/** Cleans one text: its addresses first, then what is left in the sentence. */
export function createTextCleaner(
    options: FilterOptions = {},
): (text: string) => string {
    return cleaners(options).text
}

/**
 * Address in, clean address out: for every place that sends an address on its own (Google Analytics, a tag, a page view).
 * Campaign and plan parameters stay. PostHog's filter and the error filter use the same rules (the error filter keeps no parameter).
 */
export function createAddressCleaner(
    options: FilterOptions = {},
): (address: string) => string {
    return cleaners({
        maxLength: 65_536,
        ...options,
        keepParams: options.keepParams ?? [...CAMPAIGN_PARAMS, ...PLAN_PARAMS],
    }).address
}

function cleaners(options: FilterOptions): {
    text: (text: string) => string
    address: (address: string) => string
} {
    const longest = options.maxLength ?? 16_384
    const keep = new Set(
        (options.keepParams ?? []).map(name => name.toLowerCase()),
    )
    const words = [...COMMON_SECRET_PATHS, ...(options.secretPaths ?? [])]
        .map(path =>
            path
                .split('/')
                .filter(Boolean)
                .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
                .join(SLASH),
        )
        // The longer path first: `preferences/confirm` before `preferences`.
        .sort((a, b) => b.length - a.length)
    // A parameter that may stay ends the secret: `/invite/…&plan=pro`.
    const names = [...keep]
        .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('|')
    const nextPart =
        keep.size === 0
            ? '[^]{0}(?!)'
            : `(?:&|%(?:25)*(?:26|3F))(?:${names})(?:=|%(?:25)*3D)`
    // `[token]`, `:token` and `{token}` are the name of a route, not a token.
    const afterWord = new RegExp(
        `(${SLASH}(?:${words.join('|')})${SLASH})(?![[:{(])((?:(?!${nextPart})[^\\s"'<>?#\\\\])+)`,
        'gi',
    )

    /** An address ends before its first `?` or `#`, plain or encoded. Only an address: `what?` and `#general` are words. */
    function cutAddress(part: string, isAddress = false): string {
        const marks = /(\/|%(?:25)*2F)|[?#]|%(?:25)*(?:3F|23)/gi
        let inPath = isAddress
        for (
            let mark = marks.exec(part);
            mark !== null;
            mark = marks.exec(part)
        ) {
            if (mark[1] !== undefined) inPath = true
            else if (
                inPath &&
                (mark[0].length > 1 || mark.index < part.length - 1)
            ) {
                return (
                    part.slice(0, mark.index) +
                    (keep.size === 0 ? '' : keptParams(part.slice(mark.index)))
                )
            }
        }
        return part
    }

    /**
     * The parameters that may stay, also those of an address inside this one: `?redirect=%2Fbuy%3Fplan%3Dpro%26token%3D…`
     * becomes `?redirect=%2Fbuy%3Fplan%3Dpro`. An address that carries none of them goes as a whole. One pass, and nothing
     * is decoded, so a text that was cut off or encoded wrongly cannot fail here.
     */
    function keptParams(query: string): string {
        /** One entry per address that is open: how often it is encoded, and what is still to be written for it. */
        const open: { level: number; pending: string; any: boolean }[] = [
            { level: 0, pending: '', any: false },
        ]
        // `redirect=%2Fbuy%3Fplan%3Dpro&…` on its own: the address stands inside a list of parameters.
        if (query.startsWith('%')) {
            open[0]!.any = true
            open.push({ level: 1, pending: '', any: false })
        }
        let out = ''
        let skipFrom = -1
        /** The level of the ordinary value written last: its own `%26` belongs to it (`utm_campaign=R%26D`). */
        let lastValue = -1
        for (const [piece, mark = ''] of query.matchAll(
            /([?&#]|%(?:25)*(?:3F|26|23))(?:(?![?&#]|%(?:25)*(?:3F|26|23))[^])*/gi,
        )) {
            const level = mark.length === 1 ? 0 : (mark.length - 1) / 2
            const kind =
                mark.length === 1
                    ? mark
                    : { '3F': '?', '26': '&', '23': '#' }[
                          mark.slice(-2).toUpperCase()
                      ]!
            const pair = /^([\w.-]{1,80})((?:=|%(?:25)*3D))([^]*)$/i.exec(
                piece.slice(mark.length),
            )
            if (pair === null && lastValue >= 0 && level > lastValue) {
                out += piece
                continue
            }
            lastValue = -1
            // Behind a `#` everything goes, up to the next part of an address further out.
            if (skipFrom >= 0 && (level >= skipFrom || kind !== '&')) continue
            skipFrom = kind === '#' ? level : -1
            if (kind === '#') continue
            if (kind === '&')
                while (open.length > 1 && open[open.length - 1]!.level > level)
                    open.pop()

            if (pair === null) continue
            const [, name = '', equals = '', found = ''] = pair
            const kept = keep.has(name.toLowerCase())
            const carries = IS_ADDRESS.test(found)
            const value = carries ? withoutIds(found) : found
            if (!kept && !(carries && CARRIES_ADDRESS.test(name))) continue

            const address = open[open.length - 1]!
            const encoded = '%' + '25'.repeat(Math.max(level - 1, 0))
            const start =
                level === 0
                    ? address.any
                        ? '&'
                        : '?'
                    : encoded + (address.any ? '26' : '3F')
            const text = start + name + equals + value
            if (kept) {
                for (const outer of open) {
                    out += outer.pending
                    outer.pending = ''
                    outer.any = true
                }
                out += text
                if (!carries) lastValue = level
            }
            if (carries) {
                if (open.length > DEEPEST) skipFrom = level + 1
                else
                    open.push({
                        level: level + 1,
                        pending: kept ? '' : text,
                        any: false,
                    })
            }
        }
        return out
    }

    const clean = (text: string, isAddress: boolean): string => {
        let out = shorten(text, longest)
        // One address as a whole: a `'` in it does not end it.
        if (isAddress || (IS_ADDRESS.test(out) && !/\s/.test(out)))
            out = cutAddress(out, isAddress)
        // Piece by piece and not with one expression, so a long text costs no more than its length.
        if (/[?#]|3F|23/i.test(out))
            out = out.replace(/[^\s"'<>`\\]+/g, part => cutAddress(part))
        if (/\/|2F/i.test(out)) {
            out = out.replace(
                afterWord,
                (all: string, before: string, rest: string) =>
                    SOURCE_FILE.test(rest) ? all : before + GONE,
            )
            out = out.replace(
                LONG_SEGMENT,
                (all: string, slash: string, part: string) =>
                    isCode(part) ? slash + GONE : all,
            )
        }
        if (/=|3D/i.test(out)) out = withoutInnerIds(out)
        for (const step of SENTENCE_STEPS) out = step(out)
        return out
    }
    return {
        text: text => clean(text, false),
        address: address =>
            typeof address === 'string' ? clean(address, true) : '',
    }
}

type Fields = Record<string, unknown>

// By tag and not by prototype: the edge runtime's objects have another `Object`.
const isFields = (value: unknown): value is Fields =>
    Object.prototype.toString.call(value) === '[object Object]'

/** Version 11 writes an attribute as `{ value, type }`; that shape has to stay. */
const isAttribute = (value: unknown): value is Fields =>
    isFields(value) && 'value' in value && typeof value['type'] === 'string'

function blank(value: unknown): unknown {
    if (
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null ||
        value === undefined
    )
        return value
    if (isAttribute(value)) return { ...value, value: blank(value['value']) }
    return Array.isArray(value) ? [GONE] : GONE
}

/** A cleaned copy. A copy, because the SDK shares some of these objects with its next event. */
function cleanCopy(
    value: unknown,
    text: (value: string) => string,
    byName: boolean,
    seen = new WeakMap<object, unknown>(),
): unknown {
    if (typeof value === 'string') return text(value)
    if (typeof value !== 'object' || value === null) return value
    if (seen.has(value)) return seen.get(value)
    if (Array.isArray(value)) {
        const copy: unknown[] = []
        seen.set(value, copy)
        for (const item of value) copy.push(cleanCopy(item, text, byName, seen))
        return copy
    }
    if (!isFields(value)) return value
    const copy: Fields = {}
    seen.set(value, copy)
    for (const [key, item] of Object.entries(value)) {
        if (
            byName &&
            (QUERY_KEY.test(key) ||
                (BODY_KEY.test(key) && typeof item !== 'number') ||
                isDroppedHeader(key))
        )
            continue
        copy[key] =
            byName && SECRET_KEY.test(key)
                ? blank(item)
                : cleanCopy(item, text, byName, seen)
    }
    return copy
}

function cleanRequest(request: Fields): Fields {
    const headers = isFields(request['headers']) ? request['headers'] : {}
    return {
        ...(request['method'] === undefined
            ? {}
            : { method: request['method'] }),
        ...(request['url'] === undefined ? {} : { url: request['url'] }),
        headers: Object.fromEntries(
            Object.entries(headers).filter(([name]) =>
                KEPT_HEADERS.has(name.toLowerCase()),
            ),
        ),
    }
}

let said = false
/** One fixed line, once: a line per report could itself become a report. */
function sayOnce(): void {
    if (said) return
    said = true
    console.error('[reports] a report could not be cleaned and was not sent')
}

/** Reading must not fail here: an odd report can hold a getter that throws. */
function read(holder: unknown, key: string): unknown {
    try {
        return isFields(holder) ? holder[key] : undefined
    } catch {
        return undefined
    }
}

/** `{ values: [{ … }] }`, and where an entry has frames, they are a list of objects. */
function isWellBuilt(holder: unknown): boolean {
    if (holder === undefined || holder === null) return true
    if (!isFields(holder)) return false
    const values = holder['values']
    if (values === undefined) return Object.keys(holder).length === 0
    return (
        Array.isArray(values) &&
        values.every(entry => {
            if (!isFields(entry)) return false
            const stacktrace = entry['stacktrace']
            if (stacktrace === undefined || stacktrace === null) return true
            if (!isFields(stacktrace)) return false
            const frames = stacktrace['frames']
            return (
                frames === undefined ||
                (Array.isArray(frames) && frames.every(isFields))
            )
        })
    )
}

const ERROR_NAME = /^[\w.$<>]{1,120}$/
const FUNCTION_NAME = /^[\w.$<>#()[\] ]{1,120}$/
const HEX_ID = /^[0-9a-f-]{16,36}$/i

/** What is left of a report that cannot be cleaned as a whole: which error, and where in the code. Never a message. */
function typeAndPlace(
    source: unknown,
    text: (value: string) => string,
): Fields {
    const isId = (value: unknown): value is string =>
        typeof value === 'string' && HEX_ID.test(value)
    const file = (value: unknown): string | undefined => {
        const clean = typeof value === 'string' ? text(value) : ''
        return SOURCE_FILE.test(clean) ? clean : undefined
    }
    const place = (frame: unknown): Fields => {
        const out: Fields = {}
        for (const key of ['filename', 'abs_path']) {
            const clean = file(read(frame, key))
            if (clean !== undefined) out[key] = clean
        }
        const name = read(frame, 'function')
        if (typeof name === 'string' && FUNCTION_NAME.test(name))
            out['function'] = text(name)
        for (const key of ['lineno', 'colno', 'in_app']) {
            const value = read(frame, key)
            if (typeof value === 'number' || typeof value === 'boolean')
                out[key] = value
        }
        return out
    }

    const out: Fields = { tags: { report_filter: 'type_and_place_only' } }
    for (const key of ['level', 'platform', 'environment', 'release', 'type']) {
        const value = read(source, key)
        if (typeof value === 'string') out[key] = text(value)
    }
    if (isId(read(source, 'event_id')))
        out['event_id'] = read(source, 'event_id')
    for (const key of ['timestamp', 'start_timestamp'])
        if (typeof read(source, key) === 'number') out[key] = read(source, key)

    if (out['type'] === 'transaction') {
        const trace = read(read(source, 'contexts'), 'trace')
        const ids = ['trace_id', 'span_id'].filter(key =>
            isId(read(trace, key)),
        )
        out['contexts'] = {
            trace: Object.fromEntries(ids.map(key => [key, read(trace, key)])),
        }
        out['spans'] = []
        return out
    }

    // Without these the place stays a line in a minified file.
    const images = read(read(source, 'debug_meta'), 'images')
    const known = (Array.isArray(images) ? images : []).flatMap(
        (image: unknown) => {
            const code_file = file(read(image, 'code_file'))
            const debug_id = read(image, 'debug_id')
            return code_file !== undefined && isId(debug_id)
                ? [{ type: 'sourcemap', code_file, debug_id }]
                : []
        },
    )
    if (known.length > 0) out['debug_meta'] = { images: known }

    const exception = read(source, 'exception')
    const values = read(exception, 'values') ?? exception
    const errors = (Array.isArray(values) ? values : [values])
        .filter(isFields)
        .map(entry => {
            const name = read(entry, 'type')
            const frames = read(read(entry, 'stacktrace'), 'frames')
            const places = (Array.isArray(frames) ? frames : [])
                .map(place)
                .filter(found => Object.keys(found).length > 0)
            return {
                type:
                    typeof name === 'string' && ERROR_NAME.test(name)
                        ? text(name)
                        : 'UnknownError',
                value: GONE,
                ...(places.length > 0
                    ? { stacktrace: { frames: places } }
                    : {}),
            }
        })
    out['exception'] = {
        values:
            errors.length > 0
                ? errors
                : [{ type: 'UnknownError', value: GONE }],
    }
    return out
}

export interface ReportFilter {
    /** For a text an app builds itself, such as a tag. */
    text: (value: string) => string
    beforeSend: <T>(event: T) => T | null
    beforeSendTransaction: <T>(event: T) => T | null
    beforeSendSpan: <T>(span: T) => T
    beforeBreadcrumb: <T>(breadcrumb: T) => T | null
    beforeSendLog: <T>(log: T) => T | null
    /** For `Sentry.addEventProcessor`: a session recording's list of addresses never reaches `beforeSend`. */
    replayProcessor: <T>(event: T) => T | null
    /** For `replayIntegration`: page changes, clicks and loaded files inside a recording. */
    beforeAddRecordingEvent: <T>(event: T) => T | null
    /** For `Sentry.getClient()?.on('createDsc', …)`: the envelope's own header names the request too (seen on 10.63). */
    cleanTraceName: (header: { transaction?: string }) => void
}

export function createSentryFilter(
    options: Omit<FilterOptions, 'keepParams'> = {},
): ReportFilter {
    const text = createTextCleaner(options)

    function event<T>(input: T): T | null {
        try {
            // The SDK's own notes for sending, live objects among them. It removes them before the event leaves.
            const { sdkProcessingMetadata, request, ...rest } = input as Fields
            if (
                !isWellBuilt(rest['exception']) ||
                !isWellBuilt(rest['threads'])
            )
                return reduced(input)
            const out = cleanCopy(rest, text, true) as Fields
            if (isFields(request))
                out['request'] = cleanCopy(cleanRequest(request), text, true)
            for (const holder of [out['exception'], out['threads']] as (
                | { values?: { stacktrace?: { frames?: Fields[] } | null }[] }
                | null
                | undefined
            )[]) {
                for (const value of holder?.values ?? [])
                    for (const frame of value.stacktrace?.frames ?? [])
                        delete frame['vars']
            }
            if (sdkProcessingMetadata !== undefined)
                out['sdkProcessingMetadata'] = sdkProcessingMetadata
            return out as T
        } catch {
            return reduced(input)
        }
    }

    /** A recording has neither an error type nor a place, so there is nothing of it to send. */
    function reduced<T>(input: T): T | null {
        try {
            if (read(input, 'type') !== 'replay_event') {
                const out = typeAndPlace(input, text)
                const notes = read(input, 'sdkProcessingMetadata')
                if (notes !== undefined) out['sdkProcessingMetadata'] = notes
                return out as T
            }
        } catch {
            // Falls through to the line below.
        }
        sayOnce()
        return null
    }

    function part<T>(input: T): T | null {
        try {
            return cleanCopy(input, text, true) as T
        } catch {
            sayOnce()
            return null
        }
    }

    return {
        text,
        beforeSend: event,
        beforeSendTransaction: event,
        // The SDK sends a span as it was when this function gives nothing back, so it gives back an empty one.
        beforeSendSpan: <T>(span: T): T => {
            const clean = part(span)
            if (clean !== null) return clean
            const {
                description: _d,
                name: _n,
                data: _a,
                attributes: _b,
                links: _l,
                ...rest
            } = span as Fields
            const empty =
                'attributes' in (span as Fields)
                    ? { name: GONE, attributes: {} }
                    : { description: GONE, data: {} }
            return { ...rest, ...empty } as T
        },
        beforeBreadcrumb: part,
        beforeSendLog: part,
        beforeAddRecordingEvent: part,
        replayProcessor: <T>(input: T): T | null =>
            (input as Fields)['type'] === 'replay_event' ? event(input) : input,
        cleanTraceName: header => {
            if (typeof header.transaction === 'string')
                header.transaction = text(header.transaction)
        },
    }
}

/** Joins two lists that ended up under the same address; otherwise the later one stays. */
function cleanAddressKeys(
    fields: Fields,
    text: (value: string) => string,
): Fields {
    const out: Fields = {}
    for (const [key, value] of Object.entries(fields)) {
        const address = text(key)
        const there = out[address]
        out[address] =
            Array.isArray(there) && Array.isArray(value)
                ? [...there, ...value]
                : value
    }
    return out
}

/** The addresses in a session recording: the page (type 4), PostHog's own notes such as page views (5), the requests (6). Its pictures and texts are not touched. */
function cleanRecording(
    data: unknown,
    text: (value: string) => string,
): unknown {
    if (!Array.isArray(data)) return data
    return data.map((item: unknown) => {
        if (!isFields(item) || !isFields(item['data'])) return item
        const inner = item['data']
        if (typeof inner['href'] === 'string')
            return { ...item, data: { ...inner, href: text(inner['href']) } }
        if (item['type'] === 5)
            return { ...item, data: cleanCopy(inner, text, false) }
        if (
            item['type'] === 6 &&
            String(inner['plugin']).startsWith('rrweb/network')
        )
            return { ...item, data: cleanCopy(inner, text, true) }
        return item
    })
}

/**
 * PostHog's `before_send`, in the browser and in posthog-node. Addresses only: names of fields are not judged, because
 * PostHog's own `token` is the project's public key and without it nothing arrives. Campaign and plan parameters stay.
 */
export function createPosthogFilter(
    options: FilterOptions = {},
): <T>(event: T) => T | null {
    const all = {
        maxLength: 65_536,
        ...options,
        keepParams: options.keepParams ?? [...CAMPAIGN_PARAMS, ...PLAN_PARAMS],
    }
    const { text } = cleaners(all)
    return <T>(input: T): T | null => {
        if (!isFields(input)) return input
        try {
            const properties: Fields = isFields(input['properties'])
                ? input['properties']
                : {}
            const {
                $snapshot_data: recording,
                $heatmap_data: heatmap,
                ...plain
            } = properties
            const { properties: _properties, ...rest } = input as Fields
            return {
                ...(cleanCopy(rest, text, false) as Fields),
                ...(isFields(input['properties'])
                    ? {
                          properties: {
                              ...(cleanCopy(plain, text, false) as Fields),
                              ...(recording === undefined
                                  ? {}
                                  : {
                                        $snapshot_data: cleanRecording(
                                            recording,
                                            text,
                                        ),
                                    }),
                              ...(heatmap === undefined
                                  ? {}
                                  : {
                                        $heatmap_data: isFields(heatmap)
                                            ? cleanAddressKeys(heatmap, text)
                                            : heatmap,
                                    }),
                          },
                      }
                    : {}),
            } as T
        } catch {
            sayOnce()
            return null
        }
    }
}
