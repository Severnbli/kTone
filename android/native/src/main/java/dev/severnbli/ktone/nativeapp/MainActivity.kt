package dev.severnbli.ktone.nativeapp

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.ViewModelProvider

class MainActivity : ComponentActivity() {
    internal val audio by lazy { ViewModelProvider(this)[AudioController::class.java] }
    private var pendingCapture: (() -> Unit)? = null
    private val microphone = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val capture = pendingCapture
        pendingCapture = null
        if (capture != null) {
            if (granted) capture() else audio.permissionDenied()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        volumeControlStream = AudioManager.STREAM_MUSIC
        setContent {
            KtoneApp(audio, ::withMicrophone) {
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            }
        }
    }

    private fun withMicrophone(capture: () -> Unit) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            capture()
        } else if (pendingCapture == null) {
            pendingCapture = capture
            microphone.launch(Manifest.permission.RECORD_AUDIO)
        }
    }

    override fun onStart() {
        super.onStart()
        audio.setWaveformActive(true)
    }

    override fun onStop() {
        if (!isChangingConfigurations) audio.setWaveformActive(false)
        pendingCapture = null
        // A rotation can keep preparing the selected file. Only the new activity presents the result.
        if (!isChangingConfigurations || audio.state.phase != AudioPhase.LOADING) audio.stop()
        super.onStop()
    }
}
