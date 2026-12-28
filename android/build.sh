#!/bin/bash
# Builds android/build/unmark.apk with the Android SDK's own tools; no Gradle.
# Needs ANDROID_HOME, a JDK, and the page (npm install in ../typescript).
# Signs with KEYSTORE (password in KEYSTORE_PASSWORD), or a key made on the spot.
# VERSION=1.2.3 overrides the version in the manifest.
set -euo pipefail
cd "$(dirname "$0")"
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | grep -v -- -rc | sort -V | tail -1)
platform=$(ls -d "$ANDROID_HOME"/platforms/android-[0-9]* | sort -V | tail -1)/android.jar
echo "using $(basename "$tools") and $(basename "$(dirname "$platform")")"

rm -rf build && mkdir -p build/assets build/classes
cp ../typescript/dist/unmark.html build/assets/
version=()
if [ -n "${VERSION:-}" ]; then
  IFS=. read -r major minor patch <<< "$VERSION"
  version=(--replace-version --version-name "$VERSION" --version-code $((major * 10000 + minor * 100 + patch)))
fi
"$tools/aapt2" compile --dir res -o build/res.zip
"$tools/aapt2" link "${version[@]}" --manifest AndroidManifest.xml -I "$platform" -A build/assets --java build/java -o build/raw.apk build/res.zip
javac -nowarn -Xlint:-options --release 17 -cp "$platform" -d build/classes MainActivity.java $(find build/java -name '*.java')
"$tools/d8" --release --min-api 29 --lib "$platform" --output build $(find build/classes -name '*.class')
(cd build && zip -q raw.apk classes.dex)
"$tools/zipalign" -f 4 build/raw.apk build/aligned.apk

if [ -z "${KEYSTORE:-}" ]; then
  KEYSTORE=$PWD/build/throwaway.jks KEYSTORE_PASSWORD=throwaway
  keytool -genkeypair -keystore "$KEYSTORE" -storepass "$KEYSTORE_PASSWORD" -alias unmark -keyalg RSA -keysize 3072 -validity 10000 -dname CN=unmark 2>/dev/null
fi
export KEYSTORE_PASSWORD
"$tools/apksigner" sign --ks "$KEYSTORE" --ks-pass env:KEYSTORE_PASSWORD --out build/unmark.apk build/aligned.apk
"$tools/apksigner" verify build/unmark.apk
ls -l build/unmark.apk | awk '{ print $5, "bytes" }'
