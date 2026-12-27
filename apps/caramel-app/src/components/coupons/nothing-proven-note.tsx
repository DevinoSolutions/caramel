/**
 * Under the intro of a store page that lists codes of which none is proven.
 * Server-rendered, so a visitor and a search engine read the same line.
 */
export default function NothingProvenNote() {
    return (
        <p
            className="mt-4 text-sm text-gray-600 dark:text-gray-300"
            data-testid="nothing-proven-note"
        >
            We haven’t confirmed any of these codes yet. Each one says
            “Unverified” until a check at the store shows it working.
        </p>
    )
}
