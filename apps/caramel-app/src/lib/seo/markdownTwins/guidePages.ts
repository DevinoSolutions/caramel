import { cachedTopSites } from '@/lib/anonymousReadCaches'
import { FIREFOX_ADDONS_URL } from '@/lib/brandLinks'
import { attachSignals } from '@/lib/couponSignals'
import { listCoupons } from '@/lib/couponsRepo'
import {
    CODE_REFUSED_BODY,
    CODE_REFUSED_CHECKED_ON,
    CODE_REFUSED_FAQ,
    REFUSAL_REASONS,
    REFUSAL_SOURCES,
} from '@/lib/seo/codeRefusedGuide'
import {
    COUPON_API_BODY,
    COUPON_API_CHECKED_ON,
    COUPON_API_ENVELOPE,
    COUPON_API_FAQ,
    COUPON_API_FIELDS,
    COUPON_API_PARAMETERS,
    COUPON_API_SECTIONS,
} from '@/lib/seo/couponApiGuide'
import {
    COUPON_BADGE_BODY,
    COUPON_BADGE_CHECKED_ON,
    COUPON_BADGE_FAQ,
    COUPON_BADGE_LABELS,
    COUPON_BADGE_SECTIONS,
} from '@/lib/seo/couponBadgeGuide'
import {
    COUPON_MCP_BODY,
    COUPON_MCP_CHECKED_ON,
    COUPON_MCP_FAQ,
    COUPON_MCP_GROUPS,
    COUPON_MCP_SECTIONS,
    COUPON_MCP_TOOLS,
} from '@/lib/seo/couponMcpGuide'
import {
    COUPON_SAVINGS_BODY,
    COUPON_SAVINGS_CHECKED_ON,
    COUPON_SAVINGS_FAQ,
    COUPON_SAVINGS_PLACES,
    COUPON_SAVINGS_SECTIONS,
} from '@/lib/seo/couponSavingsGuide'
import {
    COUPON_SUBMIT_BODY,
    COUPON_SUBMIT_CHECKED_ON,
    COUPON_SUBMIT_CHECKS,
    COUPON_SUBMIT_FAQ,
    COUPON_SUBMIT_SECTIONS,
} from '@/lib/seo/couponSubmitGuide'
import {
    COMPARED_EXTENSIONS,
    COMPARISON_CHECKED_ON,
    COMPARISON_FAQ,
    COMPARISON_PATH,
    COMPARISON_PICKS,
    COMPARISON_SOURCES,
    COMPARISON_SUMMARY,
    HONEY_TIMELINE,
    comparisonSourceOrder,
    formatComparisonDate,
    type ComparisonSourceId,
} from '@/lib/seo/extensionComparison'
import {
    FIREFOX_GUIDE_BODY,
    FIREFOX_GUIDE_CHECKED_ON,
    FIREFOX_GUIDE_FAQ,
    FIREFOX_GUIDE_PATH,
    FIREFOX_GUIDE_SECTIONS,
    FIREFOX_GUIDE_SUMMARY_SOURCES,
    firefoxGuideSourceOrder,
} from '@/lib/seo/firefoxExtensionGuide'
import {
    COMPARISON_BODY,
    COUPONS_BODY,
    DIRECTORY_BODY,
    GUIDE_BODY,
    HONEY_GUIDE_BODY,
    storeDirectorySummary,
} from '@/lib/seo/guidePageCopy'
import {
    CARAMEL_ROW,
    HONEY_GUIDE_FAQ,
    HONEY_GUIDE_PATH,
    HONEY_GUIDE_SUMMARY,
    HONEY_GUIDE_SUMMARY_SOURCES,
    HONEY_ROW,
    HONEY_VS_CARAMEL,
    honeyGuideSourceOrder,
} from '@/lib/seo/honeyExtensionGuide'
import {
    bucketStoresByLetter,
    directoryLetterLabel,
    directoryPath,
    type DirectoryBucket,
} from '@/lib/seo/storeDirectory'
import { getStoreDirectoryEntries } from '@/lib/seo/storeDirectoryCache'
import {
    STORE_REQUEST_BODY,
    STORE_REQUEST_CHECKED_ON,
    STORE_REQUEST_CHECKS,
    STORE_REQUEST_FAQ,
    STORE_REQUEST_SECTIONS,
} from '@/lib/seo/storeRequestGuide'
import {
    SYRUP_BODY,
    SYRUP_CHECKED_ON,
    SYRUP_OPTIONS,
    SYRUP_SOURCES,
} from '@/lib/seo/syrupArchivedGuide'
import {
    couponMarkdown,
    markdownCode,
    markdownLink,
    markdownText,
    type MarkdownPageContent,
} from './content'

const origin = 'https://grabcaramel.com'

function sourceRefs(
    ids: ReadonlyArray<ComparisonSourceId>,
    order: ReadonlyArray<ComparisonSourceId>,
): string {
    return ids
        .map(id => {
            const index = order.indexOf(id)
            if (index === -1) {
                throw new Error(`Markdown guide: source ${id} has no number`)
            }
            return markdownLink(String(index + 1), COMPARISON_SOURCES[id].url)
        })
        .join(' ')
}

function sources(order: ReadonlyArray<ComparisonSourceId>): string {
    return [
        `## ${GUIDE_BODY.sourcesHeading}`,
        order
            .map((id, index) => {
                const source = COMPARISON_SOURCES[id]
                return `${index + 1}. ${markdownLink(source.title, source.url)}, ${markdownText(source.publisher)}`
            })
            .join('\n'),
    ].join('\n\n')
}

function timeline(order: ReadonlyArray<ComparisonSourceId>): string {
    return [
        `## ${GUIDE_BODY.timelineHeading}`,
        ...HONEY_TIMELINE.map(
            event =>
                `- ${formatComparisonDate(new Date(`${event.date}T00:00:00Z`))}: ${markdownText(event.text)} ${sourceRefs(event.sources, order)}`,
        ),
    ].join('\n\n')
}

function buildHoneyGuide(): MarkdownPageContent {
    const order = honeyGuideSourceOrder()
    return {
        title: HONEY_GUIDE_BODY.heading(COMPARISON_CHECKED_ON.getUTCFullYear()),
        summary: HONEY_GUIDE_SUMMARY,
        body: [
            sourceRefs(HONEY_GUIDE_SUMMARY_SOURCES, order),
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(COMPARISON_CHECKED_ON)}${HONEY_GUIDE_BODY.sourceNote}`,
            ),
            `## ${HONEY_GUIDE_BODY.tableHeading}`,
            [
                `| | ${HONEY_ROW.name} ${sourceRefs(HONEY_ROW.sources, order)} | ${CARAMEL_ROW.name} ${sourceRefs(CARAMEL_ROW.sources, order)} |`,
                '| --- | --- | --- |',
                ...HONEY_VS_CARAMEL.map(
                    row =>
                        `| ${markdownText(row.label)} | ${markdownText(row.honey)} | ${markdownText(row.caramel)} |`,
                ),
            ].join('\n'),
            `${markdownLink(HONEY_GUIDE_BODY.installLead, `${origin}/apps`)} ${markdownText(GUIDE_BODY.installBody)}`,
            timeline(order),
            `## ${HONEY_GUIDE_BODY.faqHeading}`,
            ...HONEY_GUIDE_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}\n\n${GUIDE_BODY.sourcesHeading}: ${sourceRefs(item.sources, order)}`,
            ),
            `${markdownText(HONEY_GUIDE_BODY.onwardBefore)}${markdownLink(HONEY_GUIDE_BODY.homeLink, `${origin}/`)}${markdownText(HONEY_GUIDE_BODY.onwardBetween)}${markdownLink(HONEY_GUIDE_BODY.comparisonLink, `${origin}${COMPARISON_PATH}`)}${markdownText(HONEY_GUIDE_BODY.onwardAfter)}`,
            `${markdownText(GUIDE_BODY.firefoxBefore)}${markdownLink(GUIDE_BODY.firefoxLink, `${origin}${FIREFOX_GUIDE_PATH}`)}.`,
            sources(order),
        ].join('\n\n'),
    }
}

function buildFirefoxGuide(): MarkdownPageContent {
    const order = firefoxGuideSourceOrder()
    return {
        title: FIREFOX_GUIDE_BODY.heading,
        summary: `${FIREFOX_GUIDE_BODY.summaryHoney} ${FIREFOX_GUIDE_BODY.summaryCaramel}`,
        body: [
            sourceRefs(FIREFOX_GUIDE_SUMMARY_SOURCES, order),
            `${markdownLink(FIREFOX_GUIDE_BODY.installLabel, FIREFOX_ADDONS_URL)}: ${markdownText(FIREFOX_GUIDE_BODY.installNote)}`,
            ...FIREFOX_GUIDE_SECTIONS.flatMap(section => [
                `## ${markdownText(section.heading)}`,
                section.points
                    .map(
                        point =>
                            `- ${markdownText(point.text)} ${sourceRefs(point.sources, order)}`,
                    )
                    .join('\n'),
            ]),
            `## ${FIREFOX_GUIDE_BODY.faqHeading}`,
            ...FIREFOX_GUIDE_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(FIREFOX_GUIDE_BODY.onwardBefore)}${markdownLink(FIREFOX_GUIDE_BODY.comparisonLink, `${origin}${COMPARISON_PATH}`)}${markdownText(FIREFOX_GUIDE_BODY.onwardBetween)}${markdownLink(FIREFOX_GUIDE_BODY.honeyLink, `${origin}${HONEY_GUIDE_PATH}`)}${markdownText(FIREFOX_GUIDE_BODY.onwardAfter)}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(FIREFOX_GUIDE_CHECKED_ON)}${FIREFOX_GUIDE_BODY.sourceNote}`,
            ),
            sources(order),
        ].join('\n\n'),
    }
}

function buildCodeRefusedGuide(): MarkdownPageContent {
    return {
        title: CODE_REFUSED_BODY.heading,
        summary: CODE_REFUSED_BODY.summary,
        body: [
            ...REFUSAL_REASONS.flatMap(reason => [
                `## ${markdownText(reason.heading)}`,
                `${CODE_REFUSED_BODY.messagesLabel}:`,
                reason.messages
                    .map(
                        message =>
                            `- "${markdownText(message.text)}" (${REFUSAL_SOURCES[message.source].system})`,
                    )
                    .join('\n'),
                `${CODE_REFUSED_BODY.meaningLabel}: ${markdownText(reason.meaning)}`,
                `${CODE_REFUSED_BODY.todoLabel}: ${markdownText(reason.todo)}`,
            ]),
            `${markdownLink(CODE_REFUSED_BODY.installLead, `${origin}/apps`)} ${markdownText(GUIDE_BODY.installBody)}`,
            `## ${CODE_REFUSED_BODY.faqHeading}`,
            ...CODE_REFUSED_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(CODE_REFUSED_BODY.onwardBefore)}${markdownLink(CODE_REFUSED_BODY.directoryLink, `${origin}${directoryPath()}`)}${markdownText(CODE_REFUSED_BODY.onwardBetween)}${markdownLink(CODE_REFUSED_BODY.submitLink, `${origin}/submit-coupon-code`)}${markdownText(CODE_REFUSED_BODY.onwardAfter)}${markdownText(CODE_REFUSED_BODY.badgeBefore)}${markdownLink(CODE_REFUSED_BODY.badgeLink, `${origin}/verified-coupon-codes`)}${markdownText(CODE_REFUSED_BODY.badgeAfter)}`,
            `## ${GUIDE_BODY.sourcesHeading}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(CODE_REFUSED_CHECKED_ON)}${CODE_REFUSED_BODY.sourceNote}`,
            ),
            Object.values(REFUSAL_SOURCES)
                .map(
                    source =>
                        `- ${source.system}: ${markdownLink(source.title, source.url)}`,
                )
                .join('\n'),
        ].join('\n\n'),
    }
}

function buildCouponMcpGuide(): MarkdownPageContent {
    const rows = (list: ReadonlyArray<{ name: string; meaning: string }>) =>
        list
            .map(
                row =>
                    `- ${markdownCode(row.name)}: ${markdownText(row.meaning)}`,
            )
            .join('\n')
    return {
        title: COUPON_MCP_BODY.heading,
        summary: COUPON_MCP_BODY.summary,
        body: [
            ...COUPON_MCP_SECTIONS.flatMap(section => [
                `## ${markdownText(section.heading)}`,
                ...section.paragraphs.map(markdownText),
                ...(section.code ? [`\`\`\`sh\n${section.code}\n\`\`\``] : []),
            ]),
            `## ${COUPON_MCP_BODY.groupsHeading}`,
            rows(COUPON_MCP_GROUPS),
            `## ${COUPON_MCP_BODY.toolsHeading}`,
            rows(COUPON_MCP_TOOLS),
            `${markdownLink(COUPON_MCP_BODY.installLead, `${origin}/apps`)} ${markdownText(COUPON_MCP_BODY.installBody)}`,
            `## ${COUPON_MCP_BODY.faqHeading}`,
            ...COUPON_MCP_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(COUPON_MCP_BODY.onwardBefore)}${markdownLink(COUPON_MCP_BODY.apiLink, `${origin}/coupon-api`)}${markdownText(COUPON_MCP_BODY.onwardBetween)}${markdownLink(COUPON_MCP_BODY.agentLink, `${origin}/agent-setup`)}${markdownText(COUPON_MCP_BODY.onwardAfter)}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(COUPON_MCP_CHECKED_ON)}${COUPON_MCP_BODY.checkedNote}`,
            ),
        ].join('\n\n'),
    }
}

function buildCouponSavingsGuide(): MarkdownPageContent {
    return {
        title: COUPON_SAVINGS_BODY.heading,
        summary: COUPON_SAVINGS_BODY.summary,
        body: [
            `## ${COUPON_SAVINGS_BODY.placesHeading}`,
            COUPON_SAVINGS_PLACES.map(
                row =>
                    `- ${markdownText(row.name)}: ${markdownText(row.meaning)}`,
            ).join('\n'),
            ...COUPON_SAVINGS_SECTIONS.flatMap(section => [
                `## ${markdownText(section.heading)}`,
                ...section.paragraphs.map(markdownText),
            ]),
            `${markdownLink(COUPON_SAVINGS_BODY.installLead, `${origin}/apps`)} ${markdownText(COUPON_SAVINGS_BODY.installBody)}`,
            `## ${COUPON_SAVINGS_BODY.faqHeading}`,
            ...COUPON_SAVINGS_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(COUPON_SAVINGS_BODY.onwardBefore)}${markdownLink(COUPON_SAVINGS_BODY.refusedLink, `${origin}/coupon-code-not-working`)}${markdownText(COUPON_SAVINGS_BODY.onwardBetween)}${markdownLink(COUPON_SAVINGS_BODY.docsLink, `${origin}/docs`)}${markdownText(COUPON_SAVINGS_BODY.onwardAfter)}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(COUPON_SAVINGS_CHECKED_ON)}${COUPON_SAVINGS_BODY.checkedNote}`,
            ),
        ].join('\n\n'),
    }
}

function buildCouponSubmitGuide(): MarkdownPageContent {
    return {
        title: COUPON_SUBMIT_BODY.heading,
        summary: COUPON_SUBMIT_BODY.summary,
        body: [
            `## ${COUPON_SUBMIT_BODY.placesHeading}`,
            COUPON_SUBMIT_CHECKS.map(
                row =>
                    `- ${markdownText(row.name)}: ${markdownText(row.meaning)}`,
            ).join('\n'),
            ...COUPON_SUBMIT_SECTIONS.flatMap(section => [
                `## ${markdownText(section.heading)}`,
                ...section.paragraphs.map(markdownText),
            ]),
            `${markdownLink(COUPON_SUBMIT_BODY.installLead, `${origin}/apps`)} ${markdownText(COUPON_SUBMIT_BODY.installBody)}`,
            `## ${COUPON_SUBMIT_BODY.faqHeading}`,
            ...COUPON_SUBMIT_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(COUPON_SUBMIT_BODY.onwardBefore)}${markdownLink(COUPON_SUBMIT_BODY.refusedLink, `${origin}/coupon-code-not-working`)}${markdownText(COUPON_SUBMIT_BODY.onwardBetween)}${markdownLink(COUPON_SUBMIT_BODY.savingsLink, `${origin}/coupon-savings-tracker`)}${markdownText(COUPON_SUBMIT_BODY.onwardAfter)}${markdownText(COUPON_SUBMIT_BODY.badgeBefore)}${markdownLink(COUPON_SUBMIT_BODY.badgeLink, `${origin}/verified-coupon-codes`)}${markdownText(COUPON_SUBMIT_BODY.badgeAfter)}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(COUPON_SUBMIT_CHECKED_ON)}${COUPON_SUBMIT_BODY.checkedNote}`,
            ),
        ].join('\n\n'),
    }
}

function buildCouponBadgeGuide(): MarkdownPageContent {
    return {
        title: COUPON_BADGE_BODY.heading,
        summary: COUPON_BADGE_BODY.summary,
        body: [
            `## ${COUPON_BADGE_BODY.labelsHeading}`,
            COUPON_BADGE_LABELS.map(
                row =>
                    `- ${markdownText(row.name)}: ${markdownText(row.meaning)}`,
            ).join('\n'),
            ...COUPON_BADGE_SECTIONS.flatMap(section => [
                `## ${markdownText(section.heading)}`,
                ...section.paragraphs.map(markdownText),
            ]),
            `${markdownLink(COUPON_BADGE_BODY.installLead, `${origin}/apps`)} ${markdownText(COUPON_BADGE_BODY.installBody)}`,
            `## ${COUPON_BADGE_BODY.faqHeading}`,
            ...COUPON_BADGE_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(COUPON_BADGE_BODY.onwardBefore)}${markdownLink(COUPON_BADGE_BODY.refusedLink, `${origin}/coupon-code-not-working`)}${markdownText(COUPON_BADGE_BODY.onwardBetween)}${markdownLink(COUPON_BADGE_BODY.apiLink, `${origin}/coupon-api`)}${markdownText(COUPON_BADGE_BODY.onwardAfter)}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(COUPON_BADGE_CHECKED_ON)}${COUPON_BADGE_BODY.checkedNote}`,
            ),
        ].join('\n\n'),
    }
}

function buildStoreRequestGuide(): MarkdownPageContent {
    return {
        title: STORE_REQUEST_BODY.heading,
        summary: STORE_REQUEST_BODY.summary,
        body: [
            `## ${STORE_REQUEST_BODY.checksHeading}`,
            STORE_REQUEST_CHECKS.map(
                row =>
                    `- ${markdownText(row.name)}: ${markdownText(row.meaning)}`,
            ).join('\n'),
            ...STORE_REQUEST_SECTIONS.flatMap(section => [
                `## ${markdownText(section.heading)}`,
                ...section.paragraphs.map(markdownText),
            ]),
            `${markdownLink(STORE_REQUEST_BODY.installLead, `${origin}/apps`)} ${markdownText(STORE_REQUEST_BODY.installBody)}`,
            `## ${STORE_REQUEST_BODY.faqHeading}`,
            ...STORE_REQUEST_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(STORE_REQUEST_BODY.onwardBefore)}${markdownLink(STORE_REQUEST_BODY.submitLink, `${origin}/submit-coupon-code`)}${markdownText(STORE_REQUEST_BODY.onwardBetween)}${markdownLink(STORE_REQUEST_BODY.storesLink, `${origin}/supported-stores`)}${markdownText(STORE_REQUEST_BODY.onwardAfter)}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(STORE_REQUEST_CHECKED_ON)}${STORE_REQUEST_BODY.checkedNote}`,
            ),
        ].join('\n\n'),
    }
}

function buildCouponApiGuide(): MarkdownPageContent {
    const rows = (list: ReadonlyArray<{ name: string; meaning: string }>) =>
        list
            .map(
                row =>
                    `- ${markdownCode(row.name)}: ${markdownText(row.meaning)}`,
            )
            .join('\n')
    return {
        title: COUPON_API_BODY.heading,
        summary: COUPON_API_BODY.summary,
        body: [
            ...COUPON_API_SECTIONS.flatMap(section => [
                `## ${markdownText(section.heading)}`,
                ...section.paragraphs.map(markdownText),
                ...(section.code ? [`\`\`\`sh\n${section.code}\n\`\`\``] : []),
            ]),
            `## ${COUPON_API_BODY.parametersHeading}`,
            rows(COUPON_API_PARAMETERS),
            `## ${COUPON_API_BODY.fieldsHeading}`,
            markdownText(COUPON_API_ENVELOPE),
            rows(COUPON_API_FIELDS),
            `${markdownLink(COUPON_API_BODY.installLead, `${origin}/apps`)} ${markdownText(COUPON_API_BODY.installBody)}`,
            `## ${COUPON_API_BODY.faqHeading}`,
            ...COUPON_API_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(COUPON_API_BODY.onwardBefore)}${markdownLink(COUPON_API_BODY.agentLink, `${origin}/agent-setup`)}${markdownText(COUPON_API_BODY.onwardBetween)}${markdownLink(COUPON_API_BODY.sourcesLink, `${origin}/sources`)}${markdownText(COUPON_API_BODY.onwardAfter)}${markdownLink(COUPON_API_BODY.mcpLink, `${origin}/coupon-mcp-server`)}${markdownText(COUPON_API_BODY.onwardEnd)}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(COUPON_API_CHECKED_ON)}${COUPON_API_BODY.checkedNote}`,
            ),
        ].join('\n\n'),
    }
}

function buildComparison(): MarkdownPageContent {
    const order = comparisonSourceOrder()
    return {
        title: COMPARISON_BODY.heading,
        summary: COMPARISON_SUMMARY,
        body: [
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(COMPARISON_CHECKED_ON)}${COMPARISON_BODY.sourceNote}`,
            ),
            `## ${COMPARISON_BODY.tableHeading}`,
            ...COMPARED_EXTENSIONS.map(row =>
                [
                    `### ${markdownText(row.name)}`,
                    markdownText(row.maker),
                    ...(
                        [
                            'price',
                            'revenue',
                            'rewards',
                            'account',
                            'browsers',
                            'sourceCode',
                        ] as const
                    ).map(
                        key =>
                            `- ${COMPARISON_BODY.tableLabels[key]}: ${markdownText(row[key])}`,
                    ),
                    `${GUIDE_BODY.sourcesHeading}: ${sourceRefs(row.sources, order)}`,
                ].join('\n\n'),
            ),
            `## ${COMPARISON_BODY.picksHeading}`,
            ...COMPARISON_PICKS.map(
                pick =>
                    `### ${markdownText(pick.need)}\n\n${markdownText(pick.answer)}`,
            ),
            `${markdownLink(COMPARISON_BODY.installLead, `${origin}/apps`)} ${markdownText(GUIDE_BODY.installBody)}`,
            timeline(order),
            `${markdownText(COMPARISON_BODY.honeyBefore)}${markdownLink(COMPARISON_BODY.honeyLink, `${origin}${HONEY_GUIDE_PATH}`)}.`,
            `${markdownText(GUIDE_BODY.firefoxBefore)}${markdownLink(GUIDE_BODY.firefoxLink, `${origin}${FIREFOX_GUIDE_PATH}`)}.`,
            `## ${COMPARISON_BODY.faqHeading}`,
            ...COMPARISON_FAQ.map(
                item =>
                    `### ${markdownText(item.question)}\n\n${markdownText(item.answer)}`,
            ),
            `${markdownText(COMPARISON_BODY.onwardBefore)}${markdownLink(COMPARISON_BODY.faqLink, `${origin}/faq`)}${markdownText(COMPARISON_BODY.onwardBetween)}${markdownLink(COMPARISON_BODY.directoryLink, `${origin}${directoryPath()}`)}.`,
            sources(order),
        ].join('\n\n'),
    }
}

function letterStrip(buckets: ReadonlyArray<DirectoryBucket>): string {
    if (buckets.length === 0) return ''
    return [
        `## ${DIRECTORY_BODY.browseHeading}`,
        ...buckets.map(
            bucket =>
                `- ${markdownLink(directoryLetterLabel(bucket.letter), `${origin}${directoryPath(bucket.letter)}`)}`,
        ),
        `- ${markdownLink(DIRECTORY_BODY.allStores, `${origin}${directoryPath()}`)}`,
    ].join('\n\n')
}

async function buildCouponHub(): Promise<MarkdownPageContent> {
    // Match the HTML's first-page ranking, signal overlay and existing cached
    // directory. Each underlying list is read once, as on /coupons.
    const [{ coupons, total }, topSites, entries] = await Promise.all([
        listCoupons({ limit: COUPONS_BODY.pageSize, skip: 0 }),
        cachedTopSites(),
        getStoreDirectoryEntries(),
    ])
    const withSignals = await attachSignals(coupons)
    const seen = new Set<string>()
    const visible = withSignals.filter(coupon => {
        if (seen.has(coupon.id)) return false
        seen.add(coupon.id)
        return true
    })
    const popular = topSites.filter(
        (row): row is { site: string; coupon_count: number } =>
            Boolean(row.site),
    )
    return {
        title: COUPONS_BODY.heading,
        summary: COUPONS_BODY.summary,
        body: [
            ...visible.map(couponMarkdown),
            ...(coupons.length === 0
                ? [COUPONS_BODY.emptyHeading, COUPONS_BODY.emptyBody]
                : coupons.length >= total
                  ? [COUPONS_BODY.endHeading, COUPONS_BODY.endBody]
                  : []),
            markdownText(COUPONS_BODY.sidebarDescription),
            `## ${COUPONS_BODY.browserHeading}`,
            markdownText(COUPONS_BODY.browserBody),
            ...COUPONS_BODY.browsers.map(
                browser => `- ${markdownLink(browser.name, browser.href)}`,
            ),
            `## ${markdownText(COUPONS_BODY.supportedHeading)}`,
            markdownText(COUPONS_BODY.supportedBody),
            markdownLink(
                COUPONS_BODY.supportedLink,
                `${origin}/supported-stores`,
            ),
            ...(popular.length > 0
                ? [
                      `## ${COUPONS_BODY.popularHeading}`,
                      ...popular.map(
                          row =>
                              `- ${markdownLink(row.site, `${origin}/coupons/${encodeURIComponent(row.site)}`)} — ${row.coupon_count} ${row.coupon_count === 1 ? 'code' : 'codes'}`,
                      ),
                  ]
                : []),
            letterStrip(bucketStoresByLetter(entries)),
        ]
            .filter(Boolean)
            .join('\n\n'),
    }
}

async function buildStoreDirectory(): Promise<MarkdownPageContent> {
    const entries = await getStoreDirectoryEntries()
    const buckets = bucketStoresByLetter(entries)
    return {
        title: DIRECTORY_BODY.heading,
        summary: storeDirectorySummary(entries.length),
        body: [
            letterStrip(buckets),
            ...(buckets.length > 0
                ? [
                      `## ${DIRECTORY_BODY.lettersHeading}`,
                      ...buckets.map(
                          bucket =>
                              `- ${markdownLink(directoryLetterLabel(bucket.letter), `${origin}${directoryPath(bucket.letter)}`)} — ${bucket.stores.length.toLocaleString('en-US')} ${bucket.stores.length === 1 ? 'store' : 'stores'}`,
                      ),
                  ]
                : []),
        ]
            .filter(Boolean)
            .join('\n\n'),
    }
}

function buildSyrupGuide(): MarkdownPageContent {
    return {
        title: SYRUP_BODY.heading,
        summary: SYRUP_BODY.summary,
        body: [
            `## ${SYRUP_BODY.optionsHeading}`,
            ...SYRUP_OPTIONS.map(
                option =>
                    `### ${option.heading}\n\n${markdownText(option.text)}`,
            ),
            `${markdownLink(SYRUP_BODY.installLead, `${origin}/apps`)} ${markdownText(GUIDE_BODY.installBody)}`,
            `## ${GUIDE_BODY.sourcesHeading}`,
            markdownText(
                `${GUIDE_BODY.checkedOn} ${formatComparisonDate(SYRUP_CHECKED_ON)}${SYRUP_BODY.sourceNote}`,
            ),
            SYRUP_SOURCES.map(
                source => `- ${markdownLink(source.label, source.url)}`,
            ).join('\n'),
        ].join('\n\n'),
    }
}

export const guidePageBuilders = {
    '/honey-extension': buildHoneyGuide,
    '/firefox-coupon-extension': buildFirefoxGuide,
    '/syrup-archived': buildSyrupGuide,
    '/compare/coupon-extensions': buildComparison,
    '/coupon-code-not-working': buildCodeRefusedGuide,
    '/coupon-api': buildCouponApiGuide,
    '/coupon-mcp-server': buildCouponMcpGuide,
    '/coupon-savings-tracker': buildCouponSavingsGuide,
    '/submit-coupon-code': buildCouponSubmitGuide,
    '/request-a-store': buildStoreRequestGuide,
    '/verified-coupon-codes': buildCouponBadgeGuide,
    '/coupons': buildCouponHub,
    '/coupons/stores': buildStoreDirectory,
} satisfies Record<
    string,
    () => MarkdownPageContent | Promise<MarkdownPageContent>
>
