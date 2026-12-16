# Play build only (the Amazon build, -PCARAMEL_STORE=amazon, does not carry Credential Manager at all).
# Credential Manager finds its Play Services provider by reflection (androidx.credentials docs).
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** {
  *;
}
