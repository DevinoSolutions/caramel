package com.devino.caramel

import android.app.Activity
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Test

/**
 * The Amazon Appstore build (-PCARAMEL_STORE=amazon, app/build.gradle.kts) has no Google Play services, so nothing
 * that reaches Google may live in the shared sources, and the Amazon lane's classpath must not hold any of it.
 * Gradle runs unit tests with the module directory (app/) as the working directory and passes the lane as the system
 * property caramel.store. The two classpath tests run in the lane they describe (the verify job of
 * release-android-app.yml runs the unit tests in both).
 */
class StoreLaneTest {
    private val store = System.getProperty("caramel.store") ?: "play"

    /** Source text that names a Google Play services / Firebase / Billing / Credential Manager API. */
    private val googleNeedles = listOf(
        "androidx.credentials",
        "com.google.android.libraries.identity",
        "com.google.android.gms",
        "com.google.firebase",
        "com.android.billingclient",
    )

    /** Everything a Play-only dependency may reach, as classes: none of these may load on the Amazon classpath. */
    private val googleClasses = listOf(
        "androidx.credentials.CredentialManager",
        "androidx.credentials.playservices.CredentialProviderPlayServicesImpl",
        "com.google.android.libraries.identity.googleid.GoogleIdTokenCredential",
        "com.google.android.gms.common.GoogleApiAvailability",
        "com.google.firebase.FirebaseApp",
        "com.android.billingclient.api.BillingClient",
    )

    private fun sources(root: String, vararg extensions: String): List<File> {
        val dir = File(root)
        assertTrue("source root $root not found from ${File(".").absoluteFile}", dir.isDirectory)
        return dir.walkTopDown().filter { it.isFile && it.extension in extensions }.toList()
    }

    private fun offenders(files: List<File>): List<String> = files.flatMap { file ->
        file.readLines().withIndex()
            .filter { (_, line) -> googleNeedles.any { it in line } }
            .map { (index, line) -> "${file.path}:${index + 1} ${line.trim()}" }
    }

    @Test
    fun sharedSourcesNameNoGoogleSignInClasses() {
        val shared = sources("src/main", "kt", "java", "xml")
        val found = offenders(shared)
        assertTrue("Google/Play Services APIs belong in src/storePlay, not in the shared sources:\n" + found.joinToString("\n"), found.isEmpty())
    }

    @Test
    fun amazonSourcesNameNoGoogleSignInClasses() {
        val found = offenders(sources("src/storeAmazon", "kt", "java", "xml"))
        assertTrue("src/storeAmazon must not touch Google APIs:\n" + found.joinToString("\n"), found.isEmpty())
    }

    @Test
    fun playSourcesHoldTheNativeGoogleSignIn() {
        val play = sources("src/storePlay", "kt").map { it.name }
        assertTrue("src/storePlay lost GoogleCredentialSignIn.kt: $play", "GoogleCredentialSignIn.kt" in play)
        val amazon = sources("src/storeAmazon", "kt").map { it.name }
        assertEquals("both lanes must define the same shared-API class", listOf("GoogleCredentialSignIn.kt"), amazon)
    }

    @Test
    fun amazonClasspathHoldsNoGoogleClasses() {
        assumeTrue("Amazon lane only (-PCARAMEL_STORE=amazon)", store == "amazon")
        val loaded = googleClasses.filter { name ->
            try {
                Class.forName(name, false, javaClass.classLoader)
                true
            } catch (_: ClassNotFoundException) {
                false
            }
        }
        assertTrue("these Google classes are on the Amazon classpath: $loaded", loaded.isEmpty())
    }

    @Test
    fun playClasspathStillHoldsCredentialManager() {
        // Control for the test above: proves the class names it looks for are real, so a pass is not vacuous.
        assumeTrue("Play lane only", store == "play")
        Class.forName("androidx.credentials.CredentialManager", false, javaClass.classLoader)
        Class.forName("com.google.android.libraries.identity.googleid.GoogleIdTokenCredential", false, javaClass.classLoader)
    }

    @Test
    fun amazonGoogleSignInFallsBackToTheBrowserFlow() {
        assumeTrue("Amazon lane only (-PCARAMEL_STORE=amazon)", store == "amazon")
        // The stub never touches the Activity; allocate one without running its (Android-only) constructor.
        val unsafe = Class.forName("sun.misc.Unsafe").getDeclaredField("theUnsafe").apply { isAccessible = true }.get(null)
        val activity = unsafe.javaClass.getMethod("allocateInstance", Class::class.java).invoke(unsafe, Activity::class.java) as Activity
        val outcome = runBlocking { GoogleCredentialSignIn(activity).requestIdToken() }
        if (outcome != GoogleCredentialSignIn.Outcome.Unavailable) fail("expected Unavailable (MainActivity opens the browser sign-in), got $outcome")
    }
}
