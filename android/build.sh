#!/usr/bin/env bash
# Baut die Android-APK ohne Gradle/Android Studio, nur mit JDK 17 und den Android build-tools.
#
# Benötigt (Pfade per Umgebungsvariable):
#   JAVA_HOME    – JDK 17
#   BUILD_TOOLS  – Android build-tools 34 (Ordner mit aapt2, zipalign, lib/d8.jar, lib/apksigner.jar)
#   ANDROID_JAR  – platforms/android-34/android.jar
#
# Signaturschlüssel: android/keystore/release.jks (wird beim ersten Lauf erzeugt, Passwort in
# android/keystore/password.txt). NICHT verlieren – Updates müssen mit demselben Schlüssel signiert sein.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && (pwd -W 2>/dev/null || pwd))"
ROOT="$(dirname "$HERE")"
OUT="$HERE/build"
VERSION_CODE="${VERSION_CODE:-1}"
VERSION_NAME="${VERSION_NAME:-1.0}"

: "${JAVA_HOME:?JAVA_HOME (JDK 17) setzen}"
: "${BUILD_TOOLS:?BUILD_TOOLS setzen}"
: "${ANDROID_JAR:?ANDROID_JAR setzen}"
JAVA="$JAVA_HOME/bin/java"

rm -rf "$OUT"
mkdir -p "$OUT/assets/www/vendor" "$OUT/classes" "$OUT/gen" "$OUT/dex" "$OUT/res/mipmap-xxxhdpi" "$OUT/res/mipmap-xhdpi"

echo "== Web-App in Assets kopieren"
cp -r "$ROOT/app/." "$OUT/assets/www/"
rm -f "$OUT/assets/www/_headers" "$OUT/assets/www/robots.txt"
cp "$HERE/shim.js" "$OUT/assets/www/android-shim.js"
cp "$HERE/vendor/pdf-lib.min.js" "$OUT/assets/www/vendor/pdf-lib.min.js"

echo "== Ressourcen"
cp -r "$HERE/res/." "$OUT/res/"
cp "$ROOT/app/icons/icon-192.png" "$OUT/res/mipmap-xxxhdpi/ic_launcher.png"
cp "$ROOT/app/icons/icon-192.png" "$OUT/res/mipmap-xhdpi/ic_launcher.png"
"$BUILD_TOOLS/aapt2" compile --dir "$OUT/res" -o "$OUT/res.zip"
"$BUILD_TOOLS/aapt2" link -o "$OUT/unsigned.apk" -I "$ANDROID_JAR" \
  --manifest "$HERE/AndroidManifest.xml" --java "$OUT/gen" \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" \
  "$OUT/res.zip"

echo "== Java kompilieren"
"$JAVA_HOME/bin/javac" -nowarn -Xlint:-options -source 8 -target 8 -encoding UTF-8 \
  -bootclasspath "$ANDROID_JAR;$BUILD_TOOLS/core-lambda-stubs.jar" -d "$OUT/classes" \
  $(find "$HERE/src" "$OUT/gen" -name '*.java')

echo "== DEX"
"$JAVA" -cp "$BUILD_TOOLS/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 24 \
  --lib "$ANDROID_JAR" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
# Assets und DEX mit jar hinzufügen (aapt2 -A schreibt unter Windows Backslashes in die Pfade)
"$JAVA_HOME/bin/jar" --update --no-manifest --file "$OUT/unsigned.apk" -C "$OUT" assets -C "$OUT/dex" classes.dex

echo "== Ausrichten und signieren"
KS="$HERE/keystore/release.jks"
PW_FILE="$HERE/keystore/password.txt"
if [ ! -f "$KS" ]; then
  mkdir -p "$HERE/keystore"
  head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$PW_FILE"
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$KS" -storepass "$(cat "$PW_FILE")" \
    -alias abnahme -keyalg RSA -keysize 4096 -validity 10000 \
    -dname "CN=Abzeichen-Abnahme, O=Wasserwacht" >/dev/null
  echo "   Neuer Signaturschlüssel: $KS"
fi
"$BUILD_TOOLS/zipalign" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
APK="$ROOT/dist/Abzeichen-Abnahme-$VERSION_NAME.apk"
mkdir -p "$ROOT/dist"
"$JAVA" -jar "$BUILD_TOOLS/lib/apksigner.jar" sign --ks "$KS" --ks-pass "file:$PW_FILE" \
  --out "$APK" "$OUT/aligned.apk"
"$JAVA" -jar "$BUILD_TOOLS/lib/apksigner.jar" verify "$APK"
echo "== Fertig: $APK"
