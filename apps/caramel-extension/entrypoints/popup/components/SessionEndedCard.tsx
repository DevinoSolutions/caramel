/**
 * Said when the SERVER ended the session (a 401 from /api/extension/me: the
 * password was reset, or the session ran out), never after a sign-out the
 * person pressed. Same sentence as the phone apps (SessionStore, both of them),
 * same card as the diagnostics ask.
 */
export function SessionEndedCard({ onSignIn }: { onSignIn: () => void }) {
    return (
        <section className="diagnostics-card" id="sessionEndedCard">
            <p role="status">Your session expired. Please sign in again.</p>
            <div className="diagnostics-card-actions">
                <button
                    type="button"
                    className="diagnostics-card-btn"
                    onClick={onSignIn}
                >
                    Sign in
                </button>
            </div>
        </section>
    )
}
