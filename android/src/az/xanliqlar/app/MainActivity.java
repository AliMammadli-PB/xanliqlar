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
    private static final int REQUEST_MEDIA = 1, REQUEST_NOTIFY = 2, REQUEST_FILE = 3, REQUEST_GEO = 4;
    private android.webkit.GeolocationPermissions.Callback pendingGeo;   // yer sorğusu sistem icazəsini gözləyir
    private String geoOrigin;
    private android.webkit.ValueCallback<Uri[]> pendingFile;   // sifarişə şəkil: qalereyadan seçim
    static volatile boolean visible;   // ekran açıqdır → arxa fon xidməti (LinkService) bildiriş göstərmir
    private boolean inCall;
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
        // Sərt WebView siyasəti: fayl/content:// girişi yox, qarışıq (http) məzmun yox, yeni pəncərə yox; yer yalnız qəbz çəkiləndə, icazə ilə
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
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

            @Override
            public void onGeolocationPermissionsShowPrompt(String origin, android.webkit.GeolocationPermissions.Callback callback) {
                Uri o = Uri.parse(origin);
                if (!HOME_URI.getScheme().equals(o.getScheme()) || !HOME_URI.getAuthority().equals(o.getAuthority()) || pendingGeo != null) { callback.invoke(origin, false, false); return; }
                if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED) { callback.invoke(origin, true, false); return; }
                pendingGeo = callback;
                geoOrigin = origin;
                requestPermissions(new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }, REQUEST_GEO);
            }

            @Override
            public void onGeolocationPermissionsHidePrompt() { pendingGeo = null; }

            @Override
            public boolean onShowFileChooser(WebView view, android.webkit.ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingFile != null) pendingFile.onReceiveValue(null);
                pendingFile = callback;
                try { startActivityForResult(params.createIntent(), REQUEST_FILE); }
                catch (Exception e) { pendingFile = null; return false; }
                return true;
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
        LinkService.sync(this);
        askBackground();
        fromCall(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        fromCall(intent);
    }

    @Override
    protected void onStart() {
        super.onStart();
        visible = true;
        LinkService.cancelCall(this);   // zəngi bundan sonra tətbiqin öz ekranı göstərir və çaldırır
    }

    @Override
    protected void onDestroy() {
        // Ekran bağlananda veb tərəf tam dayanmalıdır: əks halda görünməyən WebView serverlə kanalı tutub saxlayır və
        // yenidən açılan tətbiqə gələn zəngi "udur". Bundan sonra bildirişləri arxa fon xidməti göstərir.
        ((android.view.ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }

    @Override
    protected void onStop() {
        visible = false;
        super.onStop();
    }

    /** Gələn zəng bildirişindən açılıb: kilidli ekranın üstündə görünür. Zəng bitəndə (və ya 70 saniyəyə başlamasa) bu hüquq geri alınır. */
    private void fromCall(Intent intent) {
        if (intent == null || !intent.getBooleanExtra("call", false)) return;
        intent.removeExtra("call");
        overLock(true);
        web.postDelayed(new Runnable() {
            @Override
            public void run() { if (!inCall) overLock(false); }
        }, 70000);
    }

    private void overLock(boolean on) {
        if (android.os.Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(on); setTurnScreenOn(on); }
        else if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
    }

    /**
     * Arxa fonda zəng qəbulu üçün iki sistem icazəsi, hər açılışda ən çoxu biri və hər biri yalnız bir dəfə soruşulur:
     * 1) batareya qənaəti bağlantını kəsməsin; 2) Android 14+: kilidli ekranda gələn zəng tam ekran açılsın.
     */
    private void askBackground() {
        if (android.os.Build.VERSION.SDK_INT < 23 || Session.get(this, "token").isEmpty()) return;
        android.content.SharedPreferences prefs = getPreferences(MODE_PRIVATE);
        try {
            if (!prefs.getBoolean("asked_battery", false) && !((android.os.PowerManager) getSystemService(Context.POWER_SERVICE)).isIgnoringBatteryOptimizations(getPackageName())) {
                prefs.edit().putBoolean("asked_battery", true).apply();
                startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
            } else if (android.os.Build.VERSION.SDK_INT >= 34 && !prefs.getBoolean("asked_fullscreen", false)
                    && !((android.app.NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).canUseFullScreenIntent()) {
                prefs.edit().putBoolean("asked_fullscreen", true).apply();
                startActivity(new Intent("android.settings.MANAGE_APP_USE_FULL_SCREEN_INTENT", Uri.parse("package:" + getPackageName())));
            }
        } catch (Exception e) { /* bu cihazda belə pəncərə yoxdur */ }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQUEST_FILE || pendingFile == null) return;
        pendingFile.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        pendingFile = null;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code, permissions, results);
        if (code == REQUEST_GEO && pendingGeo != null) {   // təxmini yer icazəsi də kifayətdir
            pendingGeo.invoke(geoOrigin, checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED, false);
            pendingGeo = null;
        }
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
        LinkService.channels(this);
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !getPreferences(MODE_PRIVATE).getBoolean("asked_notify", false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked_notify", true).apply();   // bir dəfə soruşulur
            requestPermissions(new String[] { Manifest.permission.POST_NOTIFICATIONS }, REQUEST_NOTIFY);
        }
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
        int bg = dark ? 0xFF121517 : 0xFFF6F4EF;
        getWindow().setStatusBarColor(bg);
        getWindow().setNavigationBarColor(bg);
        int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
                | (android.os.Build.VERSION.SDK_INT >= 26 ? 0x10 /* LIGHT_NAVIGATION_BAR */ : 0);
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : light);
    }

    /** Veb tətbiq quraşdırılmış versiyanı buradan oxuyur (Ayarlar → yeniləmə). */
    class Bridge {
        /** Şifrələnmiş anbar (Session). Giriş açarı dəyişəndə arxa fon xidməti başlayır və ya dayanır. */
        @JavascriptInterface
        public void secureSet(String name, String value) {
            if ("token".equals(name) && !Session.get(MainActivity.this, name).equals(value == null ? "" : value)) {   // hesab dəyişir: əvvəlki adamın bildirişləri ekrandan və yaddaşdan silinir
                getSharedPreferences("bg", MODE_PRIVATE).edit().remove("seen").remove("hours").apply();
                ((android.app.NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE)).cancelAll();
            }
            Session.set(MainActivity.this, name, value);
            if (!"token".equals(name)) return;
            LinkService.sync(MainActivity.this);
            if (value != null && !value.isEmpty()) runOnUiThread(new Runnable() {
                @Override
                public void run() { askBackground(); }
            });
        }

        @JavascriptInterface
        public String secureGet(String name) { return Session.get(MainActivity.this, name); }

        /** Bu qabıqda arxa fon xidməti var: tətbiq görünməyəndə zəng və sifariş bildirişini o göstərir (veb tərəf təkrarlamır). */
        @JavascriptInterface
        public boolean bg() { return true; }

        /** Sistem bildirişi. Toxunanda tətbiq açılır. */
        @JavascriptInterface
        public void notify(String title, String text, String tag) { LinkService.message(MainActivity.this, title, text, tag); }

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
                    inCall = mode >= 0;
                    if (mode < 0) overLock(false);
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
