import { faqItems } from '@/lib/faqItems'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// The answer sends a shopper to a switch by its name. If the extension renames
// it or moves it out of Settings, this fails until the answer is updated.
const SETTINGS_VIEW = path.resolve(
    __dirname,
    '../../../caramel-extension/entrypoints/popup/views/SettingsView.tsx',
)

describe('FAQ: stop the prompt on one store', () => {
    it('names the switch the way the extension shows it', () => {
        const item = faqItems.find(
            i => i.question === "Can I stop Caramel's prompt on one store?",
        )
        const view = fs.readFileSync(SETTINGS_VIEW, 'utf8')

        expect(item?.answer).toContain('go to Settings')
        expect(item?.answer).toContain('"Pause on"')
        expect(view).toContain('<h3 className="settings-title">Settings</h3>')
        expect(view).toContain('<span>Pause on {site}</span>')
        expect(view).toContain('show the prompt on this site')
    })
})
