package dev.severnbli.ktone;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;

import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.Collections;

public final class MainActivity extends Activity {
    private static final int REQUEST_MICROPHONE = 1;
    private static final int REQUEST_SCORE = 2;
    private ValueCallback<Uri[]> pendingScore;
    private FrameLayout container;
    private WebView tuner;
    private PermissionRequest pendingMicrophone;
    private boolean permissionDialogOpen;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        container = new FrameLayout(this);
        if (Build.VERSION.SDK_INT >= 35) {
            container.setOnApplyWindowInsetsListener((view, windowInsets) -> {
                Insets insets = windowInsets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(container);
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    @SuppressWarnings("deprecation")
    private void handleBack() {
        WebView currentTuner = tuner;
        if (currentTuner == null) {
            super.onBackPressed();
            return;
        }
        // Each web sheet already closes on Escape and restores focus to its opener.
        currentTuner.evaluateJavascript("""
                (() => {
                    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
                    if (!dialog) return false;
                    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
                    return true;
                })()
                """, handled -> {
            if (currentTuner != tuner || "true".equals(handled)) return;
            if (currentTuner.canGoBack()) currentTuner.goBack();
            else super.onBackPressed();
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onStart() {
        super.onStart();
        if (tuner != null) {
            tuner.onResume();
            return;
        }
        tuner = new WebView(this);
        WebSettings settings = tuner.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUseWideViewPort(true);
        // Web Audio creates its AudioContext after the asynchronous microphone dialog.
        settings.setMediaPlaybackRequiresUserGesture(false);
        tuner.setWebViewClient(new AssetClient());
        tuner.setWebChromeClient(new MicrophoneClient());
        container.addView(tuner);
        tuner.loadUrl(BundledSite.HOME);
    }

    @Override
    protected void onStop() {
        // Release all capture tracks and oscillators when the Activity leaves the screen.
        // The next session restores the user's settings from same-origin DOM storage.
        if (pendingMicrophone != null) {
            pendingMicrophone.deny();
            pendingMicrophone = null;
        }
        // The score sheet stops capture before opening the system picker.
        // Keep its file input alive only for the pending selection.
        if (pendingScore != null && !isFinishing() && !isChangingConfigurations()) {
            tuner.onPause();
            super.onStop();
            return;
        }
        destroyTuner();
        super.onStop();
    }

    private void destroyTuner() {
        if (pendingScore != null) {
            pendingScore.onReceiveValue(null);
            pendingScore = null;
        }
        if (tuner == null) return;
        container.removeView(tuner);
        tuner.destroy();
        tuner = null;
    }

    @Override
    protected void onDestroy() {
        destroyTuner();
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != REQUEST_SCORE || pendingScore == null) return;
        ValueCallback<Uri[]> callback = pendingScore;
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        new Thread(() -> {
            boolean valid = validScore(uri);
            runOnUiThread(() -> {
                if (pendingScore != callback) return;
                pendingScore = null;
                callback.onReceiveValue(valid ? new Uri[] {uri} : null);
            });
        }, "score-size-check").start();
    }

    private boolean validScore(Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null
                || getPackageName().equals(uri.getAuthority())) return false;
        try (AssetFileDescriptor file = getContentResolver().openAssetFileDescriptor(uri, "r")) {
            if (file == null) return false;
            long length = file.getLength();
            return BundledSite.validScoreLength(length);
        } catch (IOException | SecurityException | IllegalArgumentException exception) {
            return false;
        }
    }

    private static boolean isLocal(Uri uri) {
        return BundledSite.isLocal(uri.getScheme(), uri.getEncodedAuthority());
    }

    private final class AssetClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if ("GET".equals(request.getMethod()) && isLocal(uri)) {
                String path = BundledSite.assetPath(uri.getEncodedPath());
                if (path != null) {
                    try {
                        InputStream stream = getAssets().open(path);
                        String mime = BundledSite.mimeType(path);
                        String charset = mime.startsWith("text/") ? "UTF-8" : null;
                        return new WebResourceResponse(mime, charset, 200, "OK",
                                Collections.singletonMap("Cache-Control", "no-store"), stream);
                    } catch (IOException missing) {
                        // Return an offline 404 for missing packaged assets.
                    }
                }
            }
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), null);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (isLocal(uri)) return false;
            if (request.isForMainFrame() && request.hasGesture() && BundledSite.isAboutLink(uri.toString())) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (ActivityNotFoundException ignored) {
                    // Devices without a browser can still use the tuner.
                }
            }
            return true;
        }
    }

    private final class MicrophoneClient extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                FileChooserParams params) {
            if (view != tuner || !BundledSite.HOME.equals(view.getUrl()) || pendingScore != null
                    || params.getMode() != FileChooserParams.MODE_OPEN || params.isCaptureEnabled()) {
                callback.onReceiveValue(null);
                return true;
            }
            pendingScore = callback;
            Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                    .putExtra(Intent.EXTRA_LOCAL_ONLY, true)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            try {
                startActivityForResult(picker, REQUEST_SCORE);
            } catch (ActivityNotFoundException | SecurityException exception) {
                pendingScore = null;
                callback.onReceiveValue(null);
            }
            return true;
        }

        @Override
        public void onPermissionRequest(PermissionRequest request) {
            if (pendingScore != null || tuner == null || tuner.getWebChromeClient() != this || isFinishing()
                    || !isLocal(request.getOrigin()) || permissionDialogOpen
                    || !Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
                request.deny();
                return;
            }
            if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                grantMicrophone(request);
                return;
            }
            pendingMicrophone = request;
            permissionDialogOpen = true;
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, REQUEST_MICROPHONE);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (pendingMicrophone == request) pendingMicrophone = null;
        }
    }

    private static void grantMicrophone(PermissionRequest request) {
        request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_MICROPHONE) return;
        permissionDialogOpen = false;
        PermissionRequest request = pendingMicrophone;
        pendingMicrophone = null;
        if (request == null) return;
        if (grantResults.length == 1 && grantResults[0] == PackageManager.PERMISSION_GRANTED
                && !isFinishing() && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            grantMicrophone(request);
        } else {
            request.deny();
        }
    }
}
