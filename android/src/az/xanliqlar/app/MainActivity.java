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
    private WebView web;
    private PermissionRequest pendingMedia;   // kamera/mikrofon sorğusu sistem icazəsini gözləyir

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(0xFFEEF3F0);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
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
                // Yalnız öz saytımıza və yalnız sistem icazəsi veriləndən sonra
                if (!request.getOrigin().toString().startsWith("https://xanliqlar.az")) { request.deny(); return; }
                java.util.List<String> need = new java.util.ArrayList<String>();
                for (String r : request.getResources()) {
                    if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) need.add(Manifest.permission.RECORD_AUDIO);
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) need.add(Manifest.permission.CAMERA);
                }
                java.util.List<String> ask = new java.util.ArrayList<String>();
                for (String p : need) if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) ask.add(p);
                if (ask.isEmpty()) { request.grant(request.getResources()); return; }
                pendingMedia = request;
                requestPermissions(ask.toArray(new String[0]), 1);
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
                    "<meta name='viewport' content='width=device-width'><body style='font-family:sans-serif;text-align:center;padding:80px 24px;background:#eef3f0;color:#14201b'>"
                    + "<h2>İnternet bağlantısı yoxdur</h2><p style='color:#5e6f67'>Tətbiqin ilk açılışı üçün internet lazımdır.</p>"
                    + "<a href='" + HOME + "' style='display:inline-block;margin-top:16px;background:#0e7a53;color:#fff;padding:14px 26px;border-radius:14px;text-decoration:none;font-weight:bold'>Yenidən cəhd et</a></body>",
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
        if (pendingMedia == null) return;
        boolean ok = results.length > 0;
        for (int r : results) ok &= r == PackageManager.PERMISSION_GRANTED;
        if (ok) pendingMedia.grant(pendingMedia.getResources()); else pendingMedia.deny();
        pendingMedia = null;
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
        if (web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    /** Veb tətbiq quraşdırılmış versiyanı buradan oxuyur (Ayarlar → yeniləmə). */
    class Bridge {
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
