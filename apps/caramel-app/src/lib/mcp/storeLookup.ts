// src/lib/mcp/storeLookup.ts
//
// From what a person calls a store to the store Caramel lists, and what to
// offer when it lists no code for it. People ask an assistant for "Nike", not
// for "nike.com", and "no codes" must not be the end of the conversation.
import {
    findKnownStoreByName,
    isKnownStore,
    listStoreOptions,
} from '@/lib/couponsRepo'
import { McpDenialError, type DenialNext } from '@/lib/mcp/denial'
import { resolveStoreDomain } from '@/lib/storeDomain'
import { parse } from 'tldts'

/** The store's domain, from a domain, a web address or a plain store name. */
export async function storeDomainOrRefuse(store: string): Promise<string> {
    const domain =
        resolveStoreDomain(store) ?? (await findKnownStoreByName(store))
    if (domain) return domain
    throw new McpDenialError({
        code: 'VALIDATION_ERROR',
        details: `store: "${store}" is not a store domain (e.g. nike.com), and no store Caramel lists has exactly that name.`,
        next:
            store.length >= 2
                ? {
                      tool: 'search_stores',
                      args: { query: store.slice(0, 100) },
                  }
                : undefined,
    })
}

type NoCodes = {
    message: string
    /** The same store name under another ending that does have codes. */
    sameNameStores: string[]
    next?: DenialNext
}

const SAME_NAME_LIMIT = 5

/** nike.com for nike.co.uk: listed stores with this very name, another ending. */
async function sameNameStores(domain: string): Promise<string[]> {
    const name = parse(domain).domainWithoutSuffix
    if (!name) return []
    const rows = await listStoreOptions(name, 50)
    const domains = rows
        .map(row => (row.site ? resolveStoreDomain(row.site) : null))
        .filter((site): site is string => site !== null && site !== domain)
        .filter(site => parse(site).domainWithoutSuffix === name)
    return [...new Set(domains)].slice(0, SAME_NAME_LIMIT)
}

/** The way on when a store has no code: another ending, or asking for it. */
export async function noCodesFor(domain: string): Promise<NoCodes> {
    const [same, known] = await Promise.all([
        sameNameStores(domain),
        isKnownStore(domain),
    ])
    const [first] = same
    if (first) {
        return {
            message: `Caramel lists no code for ${domain} right now, but it does for the same name at another address. Say which address a code is for: it may not work at ${domain}.`,
            sameNameStores: same,
            next: { tool: 'get_store_deals', args: { store: first } },
        }
    }
    if (known) {
        return {
            message: `Caramel knows ${domain} but lists no code for it right now. Say so plainly and do not guess a code.`,
            sameNameStores: [],
        }
    }
    return {
        message: `Caramel does not list ${domain} yet. Say so plainly and do not guess a code. If the user wants, ask Caramel to add the store.`,
        sameNameStores: [],
        next: { tool: 'request_store', args: { store: domain } },
    }
}
