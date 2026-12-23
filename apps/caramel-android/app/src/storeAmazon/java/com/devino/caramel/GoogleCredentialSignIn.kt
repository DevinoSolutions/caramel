package com.devino.caramel

import android.app.Activity

/**
 * Amazon Appstore (Fire OS) twin of src/storePlay's GoogleCredentialSignIn. Fire OS has no Google Play
 * services, so this build carries no Credential Manager, no googleid and no Play Services provider: it
 * never asks the device for a Google account. The shared sign-in code (MainActivity.startGoogleSignIn)
 * treats [Outcome.Unavailable] as "use the browser flow", which signs the shopper in with any Google
 * account, so Google sign-in still works on Fire, through the system browser.
 *
 * Must expose exactly the API MainActivity uses from the Play class. Selected by -PCARAMEL_STORE=amazon
 * (app/build.gradle.kts); the default Play build compiles src/storePlay instead.
 */
@Suppress("UNUSED_PARAMETER")
class GoogleCredentialSignIn(activity: Activity) {
    sealed interface Outcome {
        data class Token(val idToken: String) : Outcome

        /** The shopper dismissed the sheet. Never produced here; kept so the shared caller compiles. */
        data object Cancelled : Outcome

        /** This build has no native Google sign-in: the caller opens the browser flow. */
        data object Unavailable : Outcome

        data class Failed(val message: String) : Outcome
    }

    suspend fun requestIdToken(): Outcome = Outcome.Unavailable
}
