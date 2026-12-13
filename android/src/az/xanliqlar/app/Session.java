package az.xanliqlar.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Şifrələnmiş anbar: dəyərlər Android Keystore-dakı AES-256-GCM açarı ilə (cihazdan çıxarıla bilmir) şifrələnib saxlanır. */
final class Session {
    private Session() { }

    private static SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (!ks.containsAlias("xan-session")) {
            KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            g.init(new KeyGenParameterSpec.Builder("xan-session", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
            g.generateKey();
        }
        return (SecretKey) ks.getKey("xan-session", null);
    }

    /** Dəyər boşdursa silinir. */
    static synchronized void set(Context ctx, String name, String value) {
        if (name == null || !name.matches("[a-z]{1,20}")) return;
        SharedPreferences.Editor e = ctx.getSharedPreferences("secure", Context.MODE_PRIVATE).edit();
        try {
            if (value == null || value.isEmpty()) e.remove(name);
            else {
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE, key());
                e.putString(name, Base64.encodeToString(c.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(c.doFinal(value.getBytes("UTF-8")), Base64.NO_WRAP));
            }
        } catch (Exception x) { e.remove(name); }   // açar yaradıla bilmədi → açıq mətn saxlanmır, növbəti açılışda yenidən giriş
        e.commit();   // xidmət dərhal oxuyur
    }

    static synchronized String get(Context ctx, String name) {
        try {
            String[] p = ctx.getSharedPreferences("secure", Context.MODE_PRIVATE).getString(name, "").split(":");
            if (p.length != 2) return "";
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
            return new String(c.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), "UTF-8");
        } catch (Exception x) { return ""; }
    }
}
