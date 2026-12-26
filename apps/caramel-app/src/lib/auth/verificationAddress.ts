/** The address a visitor just signed up or tried to sign in with, for /verify
 *  to show and to send another mail to. Kept in this tab's sessionStorage and
 *  never in the page address, which analytics and logs would record. */
const KEY = 'caramel_verification_address'

export function rememberVerificationAddress(email: string): void {
    try {
        window.sessionStorage.setItem(KEY, email)
    } catch (error) {
        // Site data blocked: /verify then asks for the address, as before.
        console.warn('[verify] could not keep the address:', error)
    }
}

export function readVerificationAddress(): string {
    try {
        return window.sessionStorage.getItem(KEY) ?? ''
    } catch (error) {
        console.warn('[verify] could not read the address:', error)
        return ''
    }
}
