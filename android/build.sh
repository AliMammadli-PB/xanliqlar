#!/bin/sh
# Gradle-siz minimal build. Tələb: aapt, dalvik-exchange, zipalign, javac, android.jar (Debian/Ubuntu paketləri).
# Çıxış: build/app-aligned.apk (imzasız) — imzalama ayrıca: sign.sh
set -e
cd "$(dirname "$0")"
JAR=${ANDROID_JAR:-$(find /usr/lib/android-sdk /usr/share/java -name 'android*.jar' 2>/dev/null | grep -E 'android-23|android\.jar' | head -1)}
rm -rf build && mkdir -p build/gen build/obj
aapt package -f -m -J build/gen -M AndroidManifest.xml -S res -I "$JAR"
javac -encoding UTF-8 --release 8 -Xlint:-options -cp "$JAR" -d build/obj src/az/xanliqlar/app/*.java build/gen/az/xanliqlar/app/R.java
dalvik-exchange --dex --output=build/classes.dex build/obj
aapt package -f -M AndroidManifest.xml -S res -I "$JAR" -F build/app-unsigned.apk
(cd build && aapt add app-unsigned.apk classes.dex >/dev/null)
zipalign -f 4 build/app-unsigned.apk build/app-aligned.apk
echo "ok: build/app-aligned.apk"
