'use client'

import {
    HOME_CONTRIBUTIONS,
    HOME_OPEN_SOURCE_COPY,
    HOME_PLATFORMS,
    HOME_SECURITY_FEATURES,
} from '@/lib/marketing/homeContent'

import { DISCORD_INVITE_URL, GITHUB_REPO_URL } from '@/lib/brandLinks'
import { useReducedMotion } from '@/lib/reducedMotion'
import { m } from 'framer-motion'
import {
    FaArrowRight,
    FaBan,
    FaBug,
    FaCode,
    FaDiscord,
    FaEye,
    FaGithub,
    FaLightbulb,
    FaLock,
    FaStore,
    FaUsers,
} from 'react-icons/fa'

const platformsIcons = [<FaGithub key="0" />, <FaDiscord key="1" />]
const platforms = HOME_PLATFORMS.map((item, index) => ({
    ...item,
    icon: platformsIcons[index],
}))

const contributionsIcons = [
    <FaCode key="0" />,
    <FaStore key="1" />,
    <FaBug key="2" />,
    <FaLightbulb key="3" />,
]
const contributions = HOME_CONTRIBUTIONS.map((item, index) => ({
    ...item,
    icon: contributionsIcons[index],
}))

const securityFeaturesIcons = [
    <FaLock key="0" />,
    <FaEye key="1" />,
    <FaBan key="2" />,
    <FaUsers key="3" />,
]
const securityFeatures = HOME_SECURITY_FEATURES.map((item, index) => ({
    ...item,
    icon: securityFeaturesIcons[index],
}))

export default function OpenSourceSection() {
    const reduceMotion = useReducedMotion()

    return (
        <section id="opensource" className="relative overflow-hidden py-32">
            {/* Background Elements */}
            <div className="absolute inset-0">
                <div className="via-caramel/20 absolute left-0 top-0 h-px w-full bg-gradient-to-r from-transparent to-transparent"></div>
                <div className="via-caramel/20 absolute bottom-0 left-0 h-px w-full bg-gradient-to-r from-transparent to-transparent"></div>
            </div>

            <div className="relative z-10 mx-auto max-w-7xl px-6 lg:px-8">
                {/* Header Section */}
                <m.div
                    initial={{ opacity: 0, y: 30 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6, ease: 'easeOut' }}
                    className="mb-20 text-center"
                >
                    <h2 className="from-caramel mb-8 bg-gradient-to-r to-orange-600 bg-clip-text pb-1 text-5xl font-extrabold leading-tight tracking-tight text-transparent lg:text-4xl">
                        {HOME_OPEN_SOURCE_COPY.heading}
                    </h2>
                    <p className="mx-auto max-w-3xl text-xl leading-relaxed text-gray-600 lg:text-lg dark:text-gray-300">
                        {HOME_OPEN_SOURCE_COPY.summary}
                    </p>
                </m.div>

                {/* Security First */}
                <m.div
                    initial={{ opacity: 0, y: 30 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6, delay: 0.2, ease: 'easeOut' }}
                    className="mb-16"
                >
                    <h3 className="mb-8 text-center text-3xl font-extrabold tracking-tight text-gray-900 lg:text-2xl dark:text-white">
                        {HOME_OPEN_SOURCE_COPY.securityHeading}
                    </h3>
                    {/* Deliberately COMPACT: this row supports the two richer
                        groups below (Community, Contribution Pathways), so its
                        cards are quiet — small inline icon, tight padding, no
                        ambient icon/grid animation. Visual hierarchy, not a
                        third row of hero cards. */}
                    <div className="grid grid-cols-4 gap-6 sm:grid-cols-1 lg:grid-cols-2">
                        {securityFeatures.map((feature, index) => (
                            <m.div
                                key={feature.title}
                                initial={
                                    reduceMotion
                                        ? { opacity: 0 }
                                        : {
                                              opacity: 0,
                                              x: index % 2 === 0 ? -32 : 32,
                                          }
                                }
                                whileInView={{ opacity: 1, x: 0 }}
                                viewport={{
                                    once: true,
                                    margin: '0px 0px -60px 0px',
                                }}
                                transition={{
                                    duration: 0.6,
                                    delay: index * 0.08,
                                    type: 'spring',
                                    stiffness: 100,
                                    damping: 15,
                                }}
                            >
                                {/* A framer motion element writes its
                                    transform inline — including `none` at rest
                                    — so a Tailwind hover:-translate-y-1 placed
                                    on it never applies. Every card here splits
                                    the two: the motion element owns only the
                                    entrance, a plain child owns the chrome and
                                    the hover. Same reason the icon scale below
                                    rides on its own inner span. */}
                                <div className="border-caramel/20 from-caramel/5 to-caramel/5 hover:border-caramel/60 dark:border-caramel/30 dark:from-caramel/10 dark:to-caramel/10 group relative h-full overflow-hidden rounded-2xl border bg-gradient-to-br via-orange-50/30 p-5 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_32px_-8px_rgba(234,105,37,0.35)] dark:via-orange-900/20">
                                    <div className="flex items-start gap-3">
                                        <span
                                            aria-hidden="true"
                                            className="bg-caramel/10 text-caramel dark:bg-caramel/20 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg transition-transform duration-300 group-hover:scale-110"
                                        >
                                            {feature.icon}
                                        </span>
                                        <div>
                                            <h4 className="mb-1 text-lg font-bold text-gray-800 dark:text-white">
                                                {feature.title}
                                            </h4>
                                            <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-400">
                                                {feature.desc}
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            </m.div>
                        ))}
                    </div>
                </m.div>

                {/* Community Platforms */}
                <m.div
                    initial={{ opacity: 0, y: 30 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6, delay: 0.15, ease: 'easeOut' }}
                    className="mb-24"
                >
                    <h3 className="mb-12 text-center text-3xl font-extrabold tracking-tight text-gray-900 lg:text-2xl dark:text-white">
                        {HOME_OPEN_SOURCE_COPY.communityHeading}
                    </h3>
                    <div className="grid grid-cols-2 gap-8 sm:grid-cols-1">
                        {platforms.map((platform, index) => (
                            <m.a
                                key={platform.name}
                                href={platform.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                initial={
                                    reduceMotion
                                        ? { opacity: 0 }
                                        : {
                                              opacity: 0,
                                              x: index % 2 === 0 ? -32 : 32,
                                          }
                                }
                                whileInView={{ opacity: 1, x: 0 }}
                                viewport={{
                                    once: true,
                                    margin: '0px 0px -60px 0px',
                                }}
                                transition={{
                                    duration: 0.6,
                                    delay: index * 0.08,
                                    type: 'spring',
                                    stiffness: 100,
                                    damping: 15,
                                }}
                            >
                                <div className="border-caramel/20 from-caramel/5 to-caramel/5 hover:border-caramel/60 dark:border-caramel/30 dark:from-caramel/10 dark:to-caramel/10 group relative h-full overflow-hidden rounded-3xl border bg-gradient-to-br via-orange-50/30 p-8 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_32px_-8px_rgba(234,105,37,0.35)] sm:p-6 dark:via-orange-900/20">
                                    <div
                                        aria-hidden="true"
                                        className="absolute inset-0 opacity-5"
                                    >
                                        <m.div
                                            className="h-full w-full"
                                            style={{
                                                backgroundImage: `
                                                linear-gradient(90deg, #ea6925 1px, transparent 1px),
                                                linear-gradient(#ea6925 1px, transparent 1px)
                                            `,
                                                backgroundSize: '20px 20px',
                                            }}
                                            animate={
                                                reduceMotion
                                                    ? undefined
                                                    : {
                                                          backgroundPosition: [
                                                              '0px 0px',
                                                              '20px 20px',
                                                              '0px 0px',
                                                          ],
                                                      }
                                            }
                                            transition={{
                                                duration: 8,
                                                repeat: Infinity,
                                                ease: 'linear',
                                                repeatType: 'loop',
                                            }}
                                        />
                                    </div>
                                    <div className="relative z-10 flex items-start gap-6 sm:flex-col sm:items-center sm:gap-4">
                                        <m.div
                                            className="bg-caramel/10 text-caramel dark:bg-caramel/20 flex h-16 w-16 items-center justify-center rounded-2xl text-2xl"
                                            animate={
                                                reduceMotion
                                                    ? undefined
                                                    : {
                                                          rotate: [0, 2, -2, 0],
                                                          scale: [1, 1.02, 1],
                                                      }
                                            }
                                            transition={{
                                                duration: 4,
                                                repeat: Infinity,
                                                ease: 'easeInOut',
                                                repeatType: 'loop',
                                            }}
                                        >
                                            <span className="block transition-transform duration-300 group-hover:scale-110">
                                                {platform.icon}
                                            </span>
                                        </m.div>
                                        <div className="flex-1 sm:text-center">
                                            <h3 className="mb-3 text-2xl font-bold text-gray-800 sm:text-xl dark:text-white">
                                                {platform.name}
                                            </h3>
                                            <p className="text-base leading-relaxed text-gray-600 sm:text-sm dark:text-gray-400">
                                                {platform.desc}
                                            </p>
                                            <span className="text-caramel mt-4 inline-flex items-center gap-2 text-sm font-semibold underline-offset-4 group-hover:underline">
                                                Open {platform.name}
                                                <FaArrowRight
                                                    aria-hidden="true"
                                                    className="transition-transform duration-300 group-hover:translate-x-1"
                                                />
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </m.a>
                        ))}
                    </div>
                </m.div>

                {/* Contribution Pathways */}
                <m.div
                    initial={{ opacity: 0, y: 30 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6, delay: 0.15, ease: 'easeOut' }}
                    className="mb-24"
                >
                    <h3 className="mb-12 text-center text-3xl font-extrabold tracking-tight text-gray-900 lg:text-2xl dark:text-white">
                        {HOME_OPEN_SOURCE_COPY.contributionHeading}
                    </h3>
                    <div className="grid grid-cols-2 gap-8 sm:grid-cols-1 sm:gap-6">
                        {contributions.map((contribution, index) => (
                            <m.div
                                key={contribution.title}
                                initial={
                                    reduceMotion
                                        ? { opacity: 0 }
                                        : {
                                              opacity: 0,
                                              x: index % 2 === 0 ? -32 : 32,
                                          }
                                }
                                whileInView={{ opacity: 1, x: 0 }}
                                viewport={{
                                    once: true,
                                    margin: '0px 0px -60px 0px',
                                }}
                                transition={{
                                    duration: 0.6,
                                    delay: index * 0.08,
                                    type: 'spring',
                                    stiffness: 100,
                                    damping: 15,
                                }}
                            >
                                <div className="border-caramel/20 from-caramel/5 to-caramel/5 hover:border-caramel/60 dark:border-caramel/30 dark:from-caramel/10 dark:to-caramel/10 group relative h-full overflow-hidden rounded-3xl border bg-gradient-to-br via-orange-50/30 p-8 transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_12px_32px_-8px_rgba(234,105,37,0.35)] sm:p-6 dark:via-orange-900/20">
                                    <div
                                        aria-hidden="true"
                                        className="absolute inset-0 opacity-5"
                                    >
                                        <m.div
                                            className="h-full w-full"
                                            style={{
                                                backgroundImage: `
                                                linear-gradient(90deg, #ea6925 1px, transparent 1px),
                                                linear-gradient(#ea6925 1px, transparent 1px)
                                            `,
                                                backgroundSize: '20px 20px',
                                            }}
                                            animate={
                                                reduceMotion
                                                    ? undefined
                                                    : {
                                                          backgroundPosition: [
                                                              '0px 0px',
                                                              '20px 20px',
                                                              '0px 0px',
                                                          ],
                                                      }
                                            }
                                            transition={{
                                                duration: 8,
                                                repeat: Infinity,
                                                ease: 'linear',
                                                repeatType: 'loop',
                                            }}
                                        />
                                    </div>
                                    <div className="relative z-10 flex items-start gap-6 sm:flex-col sm:items-center sm:gap-4">
                                        <m.div
                                            className="text-caramel text-4xl sm:text-3xl"
                                            animate={
                                                reduceMotion
                                                    ? undefined
                                                    : {
                                                          rotate: [0, 2, -2, 0],
                                                          scale: [1, 1.02, 1],
                                                      }
                                            }
                                            transition={{
                                                duration: 4,
                                                repeat: Infinity,
                                                ease: 'easeInOut',
                                                repeatType: 'loop',
                                            }}
                                        >
                                            <span className="block transition-transform duration-300 group-hover:scale-110">
                                                {contribution.icon}
                                            </span>
                                        </m.div>
                                        <div className="flex-1 sm:text-center">
                                            <h4 className="mb-3 text-2xl font-bold text-gray-800 sm:text-xl dark:text-white">
                                                {contribution.title}
                                            </h4>
                                            <p className="mb-6 text-base leading-relaxed text-gray-600 sm:text-sm dark:text-gray-400">
                                                {contribution.desc}
                                            </p>
                                            <m.a
                                                href={contribution.href}
                                                {...(contribution.href.startsWith(
                                                    '/',
                                                )
                                                    ? {}
                                                    : {
                                                          target: '_blank',
                                                          rel: 'noopener noreferrer',
                                                      })}
                                                className="from-caramel inline-flex items-center rounded-full bg-gradient-to-r to-orange-600 px-6 py-3 text-sm font-semibold text-white shadow-md transition-all duration-200 hover:shadow-xl"
                                                whileHover={{
                                                    scale: 1.05,
                                                    transition: {
                                                        duration: 0.2,
                                                    },
                                                }}
                                                whileTap={{ scale: 0.95 }}
                                            >
                                                {contribution.action}
                                            </m.a>
                                        </div>
                                    </div>
                                </div>
                            </m.div>
                        ))}
                    </div>
                </m.div>

                {/* Call to Action */}
                <m.div
                    initial={{ opacity: 0, y: 30 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    transition={{ duration: 0.6, delay: 0.15, ease: 'easeOut' }}
                    className="from-caramel dark:border-caramel/30 dark:bg-caramel/[0.12] rounded-3xl bg-gradient-to-br to-[#c9531a] p-12 text-center text-white shadow-2xl ring-1 ring-inset ring-white/20 sm:p-6 lg:p-8 dark:border dark:bg-none dark:ring-0"
                >
                    <h3 className="mb-6 text-3xl font-semibold tracking-tight text-white lg:text-2xl">
                        {HOME_OPEN_SOURCE_COPY.actionHeading}
                    </h3>
                    <p className="mx-auto mb-8 max-w-2xl text-lg leading-relaxed text-white/90">
                        {HOME_OPEN_SOURCE_COPY.actionSummary}
                    </p>
                    <div className="flex justify-center gap-6 lg:flex-col lg:items-center lg:gap-4">
                        <m.a
                            href={GITHUB_REPO_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-caramel inline-flex items-center rounded-full bg-white px-8 py-4 font-semibold shadow-md transition-all duration-200 hover:bg-orange-50 hover:shadow-xl"
                            whileHover={{
                                scale: 1.05,
                                transition: { duration: 0.2 },
                            }}
                            whileTap={{ scale: 0.95 }}
                        >
                            View on GitHub
                        </m.a>
                        <m.a
                            href={DISCORD_INVITE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-caramel inline-flex items-center rounded-full border-2 border-white bg-transparent px-8 py-4 font-semibold text-white transition-all duration-200 hover:bg-white"
                            whileHover={{
                                scale: 1.05,
                                transition: { duration: 0.2 },
                            }}
                            whileTap={{ scale: 0.95 }}
                        >
                            Join Discord
                        </m.a>
                    </div>
                </m.div>
            </div>
        </section>
    )
}
