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
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;

/**
 * Xanlıqlar tətbiqi. İnterfeys (HTML, CSS, JS, şriftlər, şəkillər, xəritə kitabxanası) APK-nın içindədir (assets/www) və
 * WebViewAssetLoader ilə HOME ünvanı altında verilir — internet olmadan, ilk açılışda da işləyir. Şəbəkəyə yalnız
 * API (HOME + "api/…") və APK yeniləməsi (HOME + "releases/…") sorğuları gedir: onlar paketdə olmadığı üçün ötürülür.
 * Oflayn məlumat və sinxron növbəsi veb tərəfdə IndexedDB-dədir; burada WebView, təhlükəsizlik, Keystore, bildiriş və körpü var.
 */
public class MainActivity extends Activity {
    static final String HOME = BuildConfig.HOME;
    static final Uri HOME_URI = Uri.parse(HOME);
    private static final int REQUEST_MEDIA = 1, REQUEST_NOTIFY = 2;
    private static final String CHANNEL = "xan";
    private static final java.util.Map<String, String> MIME = new java.util.HashMap<>();
    static {
        String[] m = { "html", "text/html", "js", "text/javascript", "css", "text/css", "json", "application/json", "svg", "image/svg+xml",
            "png", "image/png", "webp", "image/webp", "woff2", "font/woff2", "webmanifest", "application/manifest+json" };
        for (int i = 0; i < m.length; i += 2) MIME.put(m[i], m[i + 1]);
    }
    private WebViewAssetLoader assets;
    private WebView web;
    private boolean pendingMediaCanceled;
    private PermissionRequest pendingMedia;   // kamera/mikrofon sorğusu sistem icazəsini gözləyir

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        applyBars(false);
        web = new WebView(this);
        setContentView(web);

        // Paketdəki interfeys: HOME altındakı yol assets/www-də varsa oradan, yoxdursa (api/, releases/) şəbəkədən
        assets = new WebViewAssetLoader.Builder()
            .setDomain(HOME_URI.getAuthority()).setHttpAllowed("http".equals(HOME_URI.getScheme()))
            .addPathHandler(HOME_URI.getPath(), new WebViewAssetLoader.PathHandler() {
                @Override
                public WebResourceResponse handle(String path) {
                    if (path.isEmpty()) path = "index.html";
                    if (path.contains("..") || path.startsWith("api/") || path.startsWith("releases/")) return null;
                    try {
                        String ext = path.substring(path.lastIndexOf('.') + 1);
                        return new WebResourceResponse(MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream",
                            ext.matches("html|js|css|json|svg|webmanifest") ? "utf-8" : null, getAssets().open("www/" + path));
                    } catch (java.io.IOException e) { return null; }
                }
            }).build();
        if (android.os.Build.VERSION.SDK_INT >= 24) {   // köhnə versiyadan qalan xidmət işçisi də paketdən oxusun
            android.webkit.ServiceWorkerController.getInstance().setServiceWorkerClient(new android.webkit.ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) { return local(request); }
            });
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // IndexedDB (oflayn nüsxə, növbə) və cihaz ayarları
        // Sərt WebView siyasəti: fayl/content:// girişi yox, qarışıq (http) məzmun yox, yeni pəncərə yox, yer məlumatı yox
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (android.os.Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.addJavascriptInterface(new Bridge(), "XanApp");   // yalnız HOME yüklənir (aşağıda başqa ünvana keçid bloklanır)
        s.setMediaPlaybackRequiresUserGesture(false);   // gələn zəngin səsi toxunmadan oxunsun
        web.setWebChromeClient(new WebChromeClient() {   // alert/confirm/prompt dialoqları + zəng üçün kamera/mikrofon
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                Uri origin = request.getOrigin();
                if (!HOME_URI.getScheme().equals(origin.getScheme()) || !HOME_URI.getAuthority().equals(origin.getAuthority()) || pendingMedia != null) {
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
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) { return local(request); }
        });
        watchNetwork();
        askNotifications();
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

    /** GET sorğusu paketdəki fayla düşürsə onu qaytarır; əks halda null → WebView şəbəkəyə gedir. */
    WebResourceResponse local(WebResourceRequest request) {
        return "GET".equals(request.getMethod()) ? assets.shouldInterceptRequest(request.getUrl()) : null;
    }

    /** Şəbəkə qayıdanda veb tərəfə xəbər: gözləyən əməliyyatlar dərhal göndərilsin (tətbiq arxa fonda olsa da). */
    private void watchNetwork() {
        if (android.os.Build.VERSION.SDK_INT < 24) return;
        try {
            ((android.net.ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE)).registerDefaultNetworkCallback(
                new android.net.ConnectivityManager.NetworkCallback() {
                    @Override
                    public void onAvailable(android.net.Network network) {
                        runOnUiThread(new Runnable() {
                            @Override
                            public void run() { web.evaluateJavascript("window.xanOnline && window.xanOnline()", null); }
                        });
                    }
                });
        } catch (Exception e) { /* icazə yoxdur → veb tərəfin öz yoxlaması qalır */ }
    }

    private void askNotifications() {
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            android.app.NotificationChannel ch = new android.app.NotificationChannel(CHANNEL, "Sifariş və zənglər", android.app.NotificationManager.IMPORTANCE_HIGH);
            ((android.app.NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).createNotificationChannel(ch);
        }
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !getPreferences(MODE_PRIVATE).getBoolean("asked_notify", false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked_notify", true).apply();   // bir dəfə soruşulur
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, REQUEST_NOTIFY);
        }
    }

    /** Android Keystore-dakı AES açarı (cihazdan çıxarıla bilmir). Giriş tokeni onunla şifrələnib saxlanır. */
    private javax.crypto.SecretKey secretKey() throws Exception {
        java.security.KeyStore ks = java.security.KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias("xan-session")) {
            javax.crypto.KeyGenerator g = javax.crypto.KeyGenerator.getInstance(android.security.keystore.KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            g.init(new android.security.keystore.KeyGenParameterSpec.Builder("xan-session",
                    android.security.keystore.KeyProperties.PURPOSE_ENCRYPT | android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
            g.generateKey();
        }
        return (javax.crypto.SecretKey) ks.getKey("xan-session", null);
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
        /** Şifrələnmiş anbar (Keystore AES-256-GCM): dəyər boşdursa silinir. */
        @JavascriptInterface
        public void secureSet(String name, String value) {
            if (name == null || !name.matches("[a-z]{1,20}")) return;
            android.content.SharedPreferences.Editor e = getSharedPreferences("secure", MODE_PRIVATE).edit();
            try {
                if (value == null || value.isEmpty()) e.remove(name);
                else {
                    javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
                    c.init(javax.crypto.Cipher.ENCRYPT_MODE, secretKey());
                    e.putString(name, android.util.Base64.encodeToString(c.getIV(), android.util.Base64.NO_WRAP) + ":"
                        + android.util.Base64.encodeToString(c.doFinal(value.getBytes("UTF-8")), android.util.Base64.NO_WRAP));
                }
            } catch (Exception x) { e.remove(name); }   // açar yaradıla bilmədi → açıq mətn saxlanmır, növbəti açılışda yenidən giriş
            e.apply();
        }

        @JavascriptInterface
        public String secureGet(String name) {
            try {
                String[] p = getSharedPreferences("secure", MODE_PRIVATE).getString(name, "").split(":");
                if (p.length != 2) return "";
                javax.crypto.Cipher c = javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
                c.init(javax.crypto.Cipher.DECRYPT_MODE, secretKey(), new javax.crypto.spec.GCMParameterSpec(128, android.util.Base64.decode(p[0], android.util.Base64.NO_WRAP)));
                return new String(c.doFinal(android.util.Base64.decode(p[1], android.util.Base64.NO_WRAP)), "UTF-8");
            } catch (Exception x) { return ""; }
        }

        /** Sistem bildirişi (tətbiq arxa fonda olanda yeni sifariş / gələn zəng). Toxunanda tətbiq açılır. */
        @JavascriptInterface
        public void notify(String title, String text, String tag) {
            if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return;
            android.app.PendingIntent open = android.app.PendingIntent.getActivity(MainActivity.this, 0,
                new Intent(MainActivity.this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), android.app.PendingIntent.FLAG_IMMUTABLE);
            android.app.Notification.Builder b = android.os.Build.VERSION.SDK_INT >= 26
                ? new android.app.Notification.Builder(MainActivity.this, CHANNEL) : new android.app.Notification.Builder(MainActivity.this);
            b.setSmallIcon(android.R.drawable.stat_notify_chat).setContentTitle(title).setContentText(text)
                .setStyle(new android.app.Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(open);
            ((android.app.NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).notify(tag == null ? "" : tag, 1, b.build());
        }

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
