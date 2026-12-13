package az.xanliqlar.app;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

/**
 * Xanlıqlar tətbiqi: xanliqlar.az/app/ veb tətbiqinin qabığı.
 * Ekranlar və offline iş veb tərəfdədir (service worker + lokal növbə); burada yalnız WebView,
 * xarici keçidlər (zəng, xəritə, APK yeniləməsi) və versiya körpüsü var.
 */
public class MainActivity extends Activity {
    static final String HOME = "https://xanliqlar.az/app/";
    private static final int REQUEST_MEDIA = 1;
    private WebView web;
    private boolean pendingMediaCanceled;
    private PermissionRequest pendingMedia;   // kamera/mikrofon sorğusu sistem icazəsini gözləyir

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        applyBars(false);
        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // giriş tokeni və offline növbə localStorage-dadır
        web.addJavascriptInterface(new Bridge(), "XanApp");
        s.setMediaPlaybackRequiresUserGesture(false);   // gələn zəngin səsi toxunmadan oxunsun
        web.setWebChromeClient(new WebChromeClient() {   // alert/confirm/prompt dialoqları + zəng üçün kamera/mikrofon
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                Uri origin = request.getOrigin();
                if (!"https".equals(origin.getScheme()) || !"xanliqlar.az".equals(origin.getHost())
                        || (origin.getPort() != -1 && origin.getPort() != 443) || pendingMedia != null) {
                    request.deny();
                    return;
                }
                java.util.List<String> ask = new java.util.ArrayList<>();
                String[] resources = request.getResources();
                if (resources.length == 0) { request.deny(); return; }
                for (String resource : resources) {
                    String permission;
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) permission = Manifest.permission.RECORD_AUDIO;
                    else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) permission = Manifest.permission.CAMERA;
                    else { request.deny(); return; }
                    if (checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) ask.add(permission);
                }
                if (ask.isEmpty()) { request.grant(resources); return; }
                pendingMedia = request;
                pendingMediaCanceled = false;
                requestPermissions(ask.toArray(new String[0]), REQUEST_MEDIA);
            }

            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pendingMedia == request) pendingMediaCanceled = true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith(HOME) && !url.contains("/releases/")) return false;
                openExternal(url);   // tel:, xəritə, APK yükləmə → sistem tətbiqləri
                return true;
            }

            @Override
            public void onReceivedError(WebView view, int code, String description, String failingUrl) {
                if (!HOME.equals(failingUrl)) return;
                // İlk açılış internetsiz olduqda (keş hələ yoxdur)
                view.loadDataWithBaseURL(null,
                    "<meta name='viewport' content='width=device-width'><body style='font-family:sans-serif;text-align:center;padding:80px 24px;background:#f5f5ef;color:#142d24'>"
                    + "<h2>İnternet bağlantısı yoxdur</h2><p style='color:#5e6f67'>Tətbiqin ilk açılışı üçün internet lazımdır.</p>"
                    + "<a href='" + HOME + "' style='display:inline-block;margin-top:16px;background:#146344;color:#fff;padding:14px 26px;border-radius:14px;text-decoration:none;font-weight:bold'>Yenidən cəhd et</a></body>",
                    "text/html", "utf-8", null);
            }
        });
        web.setDownloadListener(new DownloadListener() {
            @Override
            public void onDownloadStart(String url, String ua, String disposition, String mime, long length) {
                openExternal(url);
            }
        });

        if (state == null) web.loadUrl(HOME); else web.restoreState(state);
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code != REQUEST_MEDIA || pendingMedia == null) return;
        boolean ok = results.length > 0 && results.length == permissions.length;
        for (int r : results) ok &= r == PackageManager.PERMISSION_GRANTED;
        PermissionRequest request = pendingMedia;
        pendingMedia = null;
        if (pendingMediaCanceled) return;
        if (ok) request.grant(request.getResources()); else request.deny();
    }

    private void openExternal(String url) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (Exception e) { /* uyğun tətbiq yoxdur */ }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onBackPressed() {
        // anonim sinif: dalvik-exchange (min SDK 23) lambda-nı çevirə bilmir
        web.evaluateJavascript("Boolean(window.xanCloseOverlay && window.xanCloseOverlay())", new android.webkit.ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if ("true".equals(handled)) return;
                if (web.canGoBack()) web.goBack();
                else MainActivity.super.onBackPressed();
            }
        });
    }

    /** Sistem panelləri tətbiqin temasına uyğun: açıq temada tünd ikonlar, tünd temada açıq. */
    void applyBars(boolean dark) {
        int bg = dark ? 0xFF090E16 : 0xFFF1F3F6;
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(dark ? 0xFF121925 : 0xFFFFFFFF);
        int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                | (android.os.Build.VERSION.SDK_INT >= 26 ? 0x10 /* LIGHT_NAVIGATION_BAR */ : 0);
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : light);
    }

    /** Veb tətbiq quraşdırılmış versiyanı buradan oxuyur (Ayarlar → yeniləmə). */
    class Bridge {
        /** Toxunuş titrəməsi: 0 yüngül, 1 uğur, 2 xəbərdarlıq. Sistemin "toxunuş titrəməsi" ayarına tabedir, icazə tələb etmir. */
        @JavascriptInterface
        public void haptic(final int kind) {
            web.post(new Runnable() {
                @Override
                public void run() {
                    web.performHapticFeedback(kind == 0 ? android.view.HapticFeedbackConstants.KEYBOARD_TAP
                            : kind == 1 ? android.view.HapticFeedbackConstants.CONTEXT_CLICK
                            : android.view.HapticFeedbackConstants.LONG_PRESS);
                }
            });
        }

        @JavascriptInterface
        public void theme(final int dark) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() { applyBars(dark == 1); }
            });
        }

        @JavascriptInterface
        public int versionCode() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode; } catch (Exception e) { return 0; }
        }

        /** Zəng səsi: 1 = dinamik, 0 = qulaqlıq (telefon kimi), -1 = zəng bitdi. */
        @JavascriptInterface
        public void speaker(final int mode) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
                    am.setMode(mode < 0 ? AudioManager.MODE_NORMAL : AudioManager.MODE_IN_COMMUNICATION);
                    am.setSpeakerphoneOn(mode == 1);
                    // zəng zamanı ekran sönməsin
                    if (mode < 0) getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }

        @JavascriptInterface
        public String versionName() {
            try { return getPackageManager().getPackageInfo(getPackageName(), 0).versionName; } catch (Exception e) { return "?"; }
        }
    }
}
