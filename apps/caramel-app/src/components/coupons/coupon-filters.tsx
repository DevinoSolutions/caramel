'use client'

import { ThemeContext } from '@/lib/contexts'
import type { CouponFilters } from '@/types/coupon'
import { MagnifyingGlassIcon, XMarkIcon } from '@heroicons/react/24/outline'
import debounce from 'lodash.debounce'
import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { FaFilter } from 'react-icons/fa'
import Select, { type StylesConfig } from 'react-select'
import AsyncSelect from 'react-select/async'

interface CouponFiltersProps {
    filters: CouponFilters
    onChange: (filters: Partial<CouponFilters>) => void
    storeOptions?: string[]
    discountOptions?: string[]
    onClearAll?: () => void
}

export default function CouponFilters({
    filters,
    onChange,
    storeOptions = [],
    discountOptions = [],
    onClearAll,
}: CouponFiltersProps) {
    type Option = { value: string; label: string }
    const { isDarkMode } = useContext(ThemeContext)
    const [localSearch, setLocalSearch] = useState(filters.search)
    const [showFilters, setShowFilters] = useState(false)

    const debouncedSearch = useMemo(
        () =>
            debounce((value: string) => {
                onChange({ search: value })
            }, 400),
        [onChange],
    )

    useEffect(() => () => debouncedSearch.cancel(), [debouncedSearch])

    const handleSearchChange = (value: string) => {
        setLocalSearch(value)
        debouncedSearch(value)
    }

    const loadStoreOptions = useCallback(
        async (inputValue: string): Promise<Option[]> => {
            const query = inputValue?.trim() || ''
            const params = new URLSearchParams({ q: query, limit: '20' })
            try {
                const res = await fetch(`/api/coupons/stores?${params}`)
                if (!res.ok) throw new Error('Failed to fetch stores')
                const data = await res.json()
                const combined = Array.from(
                    new Set([...(data.sites || []), ...storeOptions]),
                )
                return combined.map(site => ({ value: site, label: site }))
            } catch (err) {
                console.error('Failed to load store options:', err)
                return []
            }
        },
        [storeOptions],
    )

    const selectedStore =
        filters.site && filters.site.length
            ? { value: filters.site, label: filters.site }
            : null

    const normalizeOptions = (opts: string[]): Option[] =>
        opts.map(type => ({
            value: type,
            label:
                type.charAt(0) + type.slice(1).toLowerCase().replace(/_/g, ' '),
        }))

    const resolvedDiscountOptions = normalizeOptions(
        discountOptions.length
            ? discountOptions
            : ['PERCENTAGE', 'CASH', 'SAVE'],
    )

    const selectedDiscount =
        filters.type && filters.type !== 'all'
            ? normalizeOptions([filters.type])[0]
            : null

    const selectStyles: StylesConfig<Option, false> = useMemo(
        () => ({
            control: (base, state) => ({
                ...base,
                borderColor: state.isFocused
                    ? isDarkMode
                        ? '#fb923c' // orange-400 for dark mode focus
                        : '#ea6925' // caramel for light mode focus
                    : 'rgba(234, 105, 37, 0.3)', // caramel/30 for default
                boxShadow: 'none',
                paddingLeft: '4px',
                paddingRight: '4px',
                minHeight: '44px',
                // react-select can't take Tailwind classes, so these hexes must
                // track the brand surfaces: darkSurface #1E1916 (warm charcoal,
                // globals.css @theme) instead of the blue-hued gray-900/800.
                backgroundColor: isDarkMode ? '#1E1916' : '#ffffff',
                width: '100%',
            }),
            menu: base => ({
                ...base,
                zIndex: 20,
                backgroundColor: isDarkMode ? '#1E1916' : '#ffffff',
            }),
            option: (base, state) => ({
                ...base,
                backgroundColor: state.isFocused
                    ? isDarkMode
                        ? '#2B241F' // warm hover step above darkSurface
                        : '#f3f4f6'
                    : isDarkMode
                      ? '#1E1916'
                      : '#ffffff',
                color: isDarkMode ? '#ffffff' : '#111827',
                cursor: 'pointer',
            }),
            singleValue: base => ({
                ...base,
                color: isDarkMode ? '#ffffff' : '#111827',
            }),
            input: base => ({
                ...base,
                color: isDarkMode ? '#ffffff' : '#111827',
            }),
            placeholder: base => ({
                ...base,
                color: isDarkMode ? '#6b7280' : '#9ca3af',
            }),
        }),
        [isDarkMode],
    )

    return (
        <div className="mb-8 space-y-3">
            <div className="flex flex-wrap items-end gap-3">
                {/* Search */}
                <div className="min-w-[220px] flex-1">
                    <label
                        htmlFor="coupon-search"
                        className="mb-2 block text-sm font-semibold text-gray-700 dark:text-gray-300"
                    >
                        Search
                    </label>
                    <div className="relative">
                        <MagnifyingGlassIcon className="text-caramel absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2" />
                        <input
                            id="coupon-search"
                            type="text"
                            value={localSearch}
                            onChange={e => handleSearchChange(e.target.value)}
                            // With a store chosen the search looks only at that
                            // store's codes, so it must not offer other sites.
                            placeholder={
                                filters.site
                                    ? `Search ${filters.site} codes...`
                                    : 'Search coupons by site, title, or description...'
                            }
                            className="border-caramel/30 focus:border-caramel dark:bg-darkSurface w-full rounded-md border-2 bg-white px-3 py-[11px] pl-10 text-sm outline-none transition-all dark:text-white dark:placeholder-gray-500 dark:focus:border-orange-400"
                        />
                    </div>
                </div>

                {/* Store Filter */}
                <div className="min-w-[220px] flex-1">
                    <label
                        htmlFor="coupon-store-filter"
                        className="mb-2 block text-sm font-semibold text-gray-700 dark:text-gray-300"
                    >
                        Store
                    </label>
                    {/* instanceId pins the ids react-select stamps on its
                        live-region/placeholder/listbox nodes. Without it they
                        come from a module-level counter that keeps climbing in
                        the server process (react-select-8-… on the Nth SSR)
                        while a fresh client starts at 1 — an id-attribute
                        hydration mismatch on every load of this page. */}
                    <AsyncSelect
                        instanceId="coupon-store-filter"
                        inputId="coupon-store-filter"
                        cacheOptions
                        defaultOptions
                        loadOptions={loadStoreOptions}
                        placeholder="Search stores..."
                        value={selectedStore}
                        onChange={(opt: Option | null) =>
                            onChange({ site: opt?.value || '' })
                        }
                        isClearable
                        styles={selectStyles}
                        classNamePrefix="store-select"
                    />
                </div>

                {/* Type Filter */}
                <div className="min-w-[200px] flex-1">
                    <label
                        htmlFor="coupon-type-filter"
                        className="mb-2 block text-sm font-semibold text-gray-700 dark:text-gray-300"
                    >
                        Discount Type
                    </label>
                    <Select
                        instanceId="coupon-type-filter"
                        inputId="coupon-type-filter"
                        isClearable
                        isSearchable={false}
                        placeholder="All discount types"
                        options={resolvedDiscountOptions}
                        value={selectedDiscount}
                        onChange={(opt: Option | null) =>
                            onChange({
                                type:
                                    (opt?.value as CouponFilters['type']) ||
                                    'all',
                            })
                        }
                        styles={selectStyles}
                        classNamePrefix="discount-select"
                    />
                </div>

                {/* Clear Filters Button */}
                {(filters.search || filters.site || filters.type !== 'all') && (
                    <button
                        type="button"
                        onClick={() => {
                            setLocalSearch('')
                            onChange({ search: '', site: '', type: 'all' })
                            onClearAll?.()
                        }}
                        className="from-caramel focus-visible:ring-caramel dark:focus-visible:ring-offset-darkBg flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-r to-orange-600 text-white shadow-md transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                        title="Clear filters"
                        aria-label="Clear filters"
                    >
                        <XMarkIcon className="h-5 w-5" />
                    </button>
                )}
            </div>

            {/* Mobile toggle (md and down per custom breakpoints) */}
            <button
                type="button"
                aria-expanded={showFilters}
                onClick={() => setShowFilters(!showFilters)}
                className="text-caramel focus-visible:ring-caramel dark:bg-darkSurface dark:focus-visible:ring-offset-darkBg mt-2 hidden w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3 shadow-md transition-all hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 md:flex dark:text-orange-400"
            >
                <FaFilter className="h-4 w-4" />
                <span className="font-semibold">Filters</span>
            </button>

            <div
                className={`${showFilters ? 'max-h-full' : 'md:max-h-0'} overflow-visible transition-all duration-300 md:overflow-hidden`}
            />
        </div>
    )
}
