package az.xanliqlar.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.media.RingtoneManager;
import android.os.Build;
import android.os.IBinder;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Arxa fon xidməti: tətbiq bağlı olanda (siyahıdan silinsə də, telefon yenidən başlasa da) serverlə uzun sorğu kanalını
 * ("rtc/poll?ch=bg") açıq saxlayır. Gələn zəngi sistemin zəng melodiyası və tam ekran bildirişi ilə, yeni sifarişi adi
 * bildirişlə göstərir. Tətbiqin ekranı açıqdırsa heç nə göstərmir — onda veb tərəf özü işləyir.
 * Push xidməti (Google FCM) işlədilmir: hər şey öz serverimizlə gedir, ona görə daimi (səssiz) bildiriş lazımdır.
 */
public class LinkService extends Service implements Runnable {
    static final String CH_MSG = "xan", CH_CALL = "xan-call", CH_BG = "xan-bg";
    private static final int ID_BG = 1, ID_CALL = 2, ID_MSG = 3;
    private volatile boolean stopped;
    private Thread thread;
    private boolean seeded;
    private String ringing = "";   // hazırda çalan zəngin id-si

    /** Hesaba giriş edilibsə xidməti işə salır, çıxılıbsa dayandırır. */
    static void sync(Context ctx) {
        Intent i = new Intent(ctx, LinkService.class);
        try {
            if (Session.get(ctx, "token").isEmpty()) ctx.stopService(i);
            else if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception e) { /* sistem arxa fondan başlatmağa icazə vermədi → tətbiq açılanda başlayacaq */ }
    }

    static void channels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(CH_MSG, "Sifariş və bildirişlər", NotificationManager.IMPORTANCE_HIGH));
        nm.deleteNotificationChannel("xan-quiet");   // 1.7.4–1.7.6: iş vaxtından kənar səssiz kanal (indi heç bildiriş getmir)
        NotificationChannel call = new NotificationChannel(CH_CALL, "Gələn zənglər", NotificationManager.IMPORTANCE_HIGH);
        call.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        call.enableVibration(true);
        call.setVibrationPattern(new long[] { 0, 600, 400, 600, 1200 });
        call.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(call);
        NotificationChannel bg = new NotificationChannel(CH_BG, "Arxa fon bağlantısı", NotificationManager.IMPORTANCE_MIN);
        bg.setShowBadge(false);
        nm.createNotificationChannel(bg);
    }

    /** Çalan zəng bildirişini götürür (tətbiq açıldı və ya zəng bitdi). */
    static void cancelCall(Context ctx) {
        ((NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE)).cancel(ID_CALL);
    }

    private static Notification.Builder builder(Context ctx, String channel) {
        return Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(ctx, channel) : new Notification.Builder(ctx);
    }

    private static PendingIntent open(Context ctx, int code, boolean call) {
        Intent i = new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra("call", call);
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Adi bildiriş (yeni sifariş, buraxılmış zəng). Toxunanda tətbiq açılır. */

    /** İş vaxtı "07:00-18:00": indi ondan kənardırsa true (gecəyə keçən vaxt da olur, məs. 20:00-08:00). */
    static boolean offHours(String h) {
        if (h == null || !h.matches("\\d\\d:\\d\\d-\\d\\d:\\d\\d")) return false;
        java.util.Calendar c = java.util.Calendar.getInstance();
        int now = c.get(java.util.Calendar.HOUR_OF_DAY) * 60 + c.get(java.util.Calendar.MINUTE);
        int a = Integer.parseInt(h.substring(0, 2)) * 60 + Integer.parseInt(h.substring(3, 5)), b = Integer.parseInt(h.substring(6, 8)) * 60 + Integer.parseInt(h.substring(9, 11));
        return a < b ? now < a || now >= b : now < a && now >= b;
    }

    static void message(Context ctx, String title, String text, String tag) {
        if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        Notification.Builder b = builder(ctx, CH_MSG).setSmallIcon(android.R.drawable.stat_notify_chat).setContentTitle(title).setContentText(text)
            .setStyle(new Notification.BigTextStyle().bigText(text)).setAutoCancel(true).setContentIntent(open(ctx, 0, false));
        if (Build.VERSION.SDK_INT < 26) b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        ((NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE)).notify(tag == null ? "" : tag, ID_MSG, b.build());
    }

    /** Gələn zəng: melodiya susdurulanadək təkrarlanır, kilidli ekranda tam ekran açılır. 45 saniyədən sonra özü itir. */
    static void incoming(Context ctx, String name, boolean video) {
        if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
        PendingIntent pi = open(ctx, 1, true);
        Notification.Builder b = builder(ctx, CH_CALL).setSmallIcon(android.R.drawable.sym_call_incoming)
            .setContentTitle(video ? "Görüntülü zəng gəlir" : "Zəng gəlir").setContentText(name + " · cavab vermək üçün toxunun")
            .setCategory(Notification.CATEGORY_CALL).setVisibility(Notification.VISIBILITY_PUBLIC).setOngoing(true).setAutoCancel(true)
            .setContentIntent(pi).setFullScreenIntent(pi, true);
        if (Build.VERSION.SDK_INT >= 26) b.setTimeoutAfter(45000);
        else b.setPriority(Notification.PRIORITY_MAX).setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)).setVibrate(new long[] { 0, 600, 400, 600, 1200 });
        Notification n = b.build();
        n.flags |= Notification.FLAG_INSISTENT;
        ((NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE)).notify(ID_CALL, n);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        channels(this);
        thread = new Thread(this, "xan-link");
        thread.start();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification n = builder(this, CH_BG).setSmallIcon(android.R.drawable.stat_notify_sync_noanim).setContentTitle("Xanlıqlar")
            .setContentText("Zəng və sifariş bildirişləri aktivdir").setOngoing(true).setContentIntent(open(this, 2, false)).build();
        try {
            if (Build.VERSION.SDK_INT >= 34) startForeground(ID_BG, n, 512 /* FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING */);
            else startForeground(ID_BG, n);
        } catch (Exception e) { /* sistem ön plana keçirmədi → adi xidmət kimi davam edir, tətbiq açılanda düzələcək */ }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        stopped = true;
        thread.interrupt();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    private String fetch(String path, String token, int readTimeout) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(MainActivity.HOME + path).openConnection();
        try {
            c.setConnectTimeout(15000);
            c.setReadTimeout(readTimeout);
            c.setRequestProperty("Authorization", "Bearer " + token);
            int code = c.getResponseCode();
            if (code == 401) return null;
            if (code != 200) throw new java.io.IOException("HTTP " + code);
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally { c.disconnect(); }
    }

    @Override
    public void run() {
        int wait = 0;
        while (!stopped) {
            try {
                if (wait > 0) Thread.sleep(wait * 1000L);
                String token = Session.get(this, "token");
                String body = token.isEmpty() ? null : fetch("api/rtc/poll?ch=bg", token, 75000);   // server ən çox 55 san saxlayır
                if (!token.isEmpty() && !token.equals(Session.get(this, "token"))) { seeded = false; continue; }   // gözləyərkən hesab dəyişib: əvvəlki adamın hadisəsi yenisinə düşməsin
                if (body == null) { stopSelf(); return; }   // çıxış edilib və ya sessiya bitib
                wait = 0;
                if (!seeded) { seeded = true; if (!getSharedPreferences("bg", MODE_PRIVATE).contains("seen")) notices(token); }
                JSONArray events = new JSONObject(body).getJSONArray("events");
                boolean orders = false;
                for (int i = 0; i < events.length(); i++) {
                    JSONObject e = events.getJSONObject(i);
                    String type = e.optString("type");
                    if (BuildConfig.DEBUG) android.util.Log.d("xan-link", "hadisə " + type + " visible=" + MainActivity.visible);
                    if ("data".equals(type)) orders |= e.optString("path").startsWith("orders");
                    else if ("say".equals(type)) say(e.optString("name", "Admin"), e.optString("text"));
                    else call(type, e);
                }
                if (orders && !MainActivity.visible) notices(token);
            } catch (InterruptedException e) { return; }
            catch (Exception e) { wait = Math.min(60, wait == 0 ? 3 : wait * 2); android.util.Log.w("xan-link", "kanal: " + e); }   // internet yoxdur / server cavab vermir
        }
    }

    private void call(String type, JSONObject e) {
        String id = e.optString("call"), name = e.optString("name", "İşçi");
        if ("invite".equals(type)) {
            if (MainActivity.visible) return;   // ekran açıqdır → tətbiq özü göstərir
            ringing = id;
            JSONObject d = e.optJSONObject("data");
            incoming(this, name, d != null && d.optBoolean("video"));
        } else if (id.equals(ringing) && ("end".equals(type) || "decline".equals(type) || "busy".equals(type))) {
            ringing = "";
            cancelCall(this);
            if ("end".equals(type) && !MainActivity.visible && !offHours(getSharedPreferences("bg", MODE_PRIVATE).getString("hours", ""))) message(this, "Buraxılmış zəng", name, "missed:" + id);
        }
    }

    /** Yeni sifariş: serverin bildiriş siyahısında əvvəl görülməmiş sifariş varsa göstərilir (ilk dəfə yalnız yadda saxlanır). */
    private void notices(String token) throws Exception {
        String body = fetch("api/notifications", token, 20000);
        if (body == null) return;
        JSONArray items = new JSONObject(body).getJSONArray("items");
        SharedPreferences prefs = getSharedPreferences("bg", MODE_PRIVATE);
        String seen = prefs.getString("seen", null);
        StringBuilder all = new StringBuilder("|");
        JSONObject fresh = null;
        for (int i = 0; i < items.length(); i++) {
            JSONObject it = items.getJSONObject(i);
            String key = it.optString("key");
            all.append(key).append('|');
            if (fresh == null && seen != null && "order".equals(it.optString("kind")) && !seen.contains("|" + key + "|")) fresh = it;
        }
        prefs.edit().putString("seen", all.toString()).apply();
        // İş vaxtı (admin təyin edir) yadda saxlanır: ondan kənarda sifariş və buraxılmış zəng bildirişi göstərilmir
        String hours = new JSONObject(body).optString("work_hours");
        prefs.edit().putString("hours", hours).apply();
        if (fresh != null && !offHours(hours)) message(this, "Yeni sifariş · " + fresh.optString("label"), fresh.optString("detail"), fresh.optString("key"));
    }

    /**
     * Səsli mesaj: zəng səsi kanalının (alarm) səsi sona qədər açılır, mətn Azərbaycan dilində oxunur, sonra səs əvvəlki
     * həddinə qayıdır. Telefonda Azərbaycan səsi yoxdursa türk səsi işlədilir (Ayarlar → Mətndən nitqə çıxış).
     */
    private void say(final String from, final String text) {
        if (text.isEmpty()) return;
        message(this, "Səsli mesaj · " + from, text, "say:" + System.currentTimeMillis());
        new android.os.Handler(android.os.Looper.getMainLooper()).post(new Runnable() {
            @Override
            public void run() {
                final AudioManager am = (AudioManager) getSystemService(AUDIO_SERVICE);
                final int old = am.getStreamVolume(AudioManager.STREAM_ALARM);
                try { am.setStreamVolume(AudioManager.STREAM_ALARM, am.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0); } catch (Exception e) { /* "Narahat etməyin" rejimi icazə vermədi */ }
                final TextToSpeech[] t = new TextToSpeech[1];
                t[0] = new TextToSpeech(LinkService.this, new TextToSpeech.OnInitListener() {
                    @Override
                    public void onInit(int status) {
                        if (status != TextToSpeech.SUCCESS) return;
                        java.util.Locale az = new java.util.Locale("az", "AZ");
                        t[0].setLanguage(t[0].isLanguageAvailable(az) >= TextToSpeech.LANG_AVAILABLE ? az : new java.util.Locale("tr", "TR"));
                        t[0].setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
                        t[0].setOnUtteranceProgressListener(new UtteranceProgressListener() {
                            void done() { try { am.setStreamVolume(AudioManager.STREAM_ALARM, old, 0); } catch (Exception e) { /* eyni */ } t[0].shutdown(); }
                            @Override public void onStart(String id) {}
                            @Override public void onDone(String id) { done(); }
                            @Override public void onError(String id) { done(); }
                        });
                        android.util.Log.i("xan-say", "səs: " + t[0].getVoice());
                        android.os.Bundle p = new android.os.Bundle();
                        p.putInt(TextToSpeech.Engine.KEY_PARAM_STREAM, AudioManager.STREAM_ALARM);
                        t[0].speak(text, TextToSpeech.QUEUE_FLUSH, p, "say");
                    }
                });
            }
        });
    }
}
