package com.devino.caramel.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp

/**
 * Email and password sign-in, for shoppers (and Play's reviewers) without a Google or Apple account. The credentials go to
 * the same server route as the extension's sign-in ([com.devino.caramel.core.CaramelApi.emailSignIn]) and come back as the
 * same bearer the other sign-ins store. The password lives only in a plain `remember`ed [TextFieldState]: never
 * `rememberTextFieldState` or `rememberSaveable` (both write into the saved-instance-state Bundle), never stored, never
 * logged. The server's refusal ([errorMessage], e.g. "Please verify your email first") is shown under the fields.
 * Creating an account and resetting a password stay on the web (grabcaramel.com/signup and /forgot-password).
 */
@Composable
fun EmailSignInDialog(
    isSigningIn: Boolean,
    errorMessage: String?,
    onSubmit: (email: String, password: String) -> Unit,
    onDismiss: () -> Unit,
) {
    var email by remember { mutableStateOf("") }
    val passwordState = remember { TextFieldState() }
    val canSubmit = !isSigningIn && email.isNotBlank() && passwordState.text.isNotEmpty()
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Sign in with email") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    modifier = Modifier.fillMaxWidth(),
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email") },
                    singleLine = true,
                    enabled = !isSigningIn,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                )
                OutlinedSecureTextField(
                    modifier = Modifier.fillMaxWidth(),
                    state = passwordState,
                    label = { Text("Password") },
                    enabled = !isSigningIn,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                )
                if (isSigningIn) Text("Signing in...")
                if (errorMessage != null) {
                    Text(errorMessage, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                }
            }
        },
        confirmButton = { TextButton(enabled = canSubmit, onClick = { onSubmit(email, passwordState.text.toString()) }) { Text("Sign in") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
