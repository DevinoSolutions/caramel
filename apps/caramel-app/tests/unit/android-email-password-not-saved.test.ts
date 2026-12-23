import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The Android email sign-in dialog must keep the typed password out of the
// saved-instance-state Bundle. `rememberTextFieldState` and `rememberSaveable`
// both write there (background or process death), so the dialog may only hold
// the password in a plain `remember { TextFieldState() }`.
const DIALOG = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../caramel-android/app/src/main/java/com/devino/caramel/ui/EmailSignInDialog.kt',
)

/** Kotlin source without block and line comments, so the KDoc may name the banned calls. */
function code(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

describe('EmailSignInDialog password state', () => {
    const source = code(fs.readFileSync(DIALOG, 'utf8'))

    it('holds the password in a plain remember { TextFieldState() }', () => {
        expect(source).toMatch(
            /val passwordState = remember \{ TextFieldState\(\) \}/,
        )
    })

    it('never uses a saveable state holder', () => {
        expect(source).not.toMatch(/rememberTextFieldState|rememberSaveable/)
    })
})
