#!/bin/sh
# build/app-aligned.apk → build/xanliqlar-<versiya>.apk (imzalı). Açar: keystore/ (git-ə düşmür — EHTİYAT NÜSXƏSİNİ SAXLAYIN).
set -e
cd "$(dirname "$0")"
V=$(sed -n 's/.*versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)
java -jar build/apksigner.jar sign --ks keystore/xanliqlar-release.jks --ks-key-alias xanliqlar --ks-pass file:keystore/.kspass \
  --v1-signing-enabled true --v2-signing-enabled true --out "build/xanliqlar-$V.apk" build/app-aligned.apk
java -jar build/apksigner.jar verify --verbose "build/xanliqlar-$V.apk" | head -4
echo "ok: build/xanliqlar-$V.apk"
