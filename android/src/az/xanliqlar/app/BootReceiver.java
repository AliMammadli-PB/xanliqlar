package az.xanliqlar.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Telefon yenidən başlayanda və ya tətbiq yenilənəndə arxa fon xidmətini qaldırır (hesaba giriş edilibsə). */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        String a = intent == null ? null : intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)) LinkService.sync(ctx);
    }
}
