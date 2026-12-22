#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Builds Excalibook without Gradle: aapt2 (resources), javac (the shell), D8 (dex), zipalign and
# apksigner, with Node for the page and Python 3 for tools/.
#
#   ./build.sh fetch   once per machine: the Android jars, D8, AndroidX WebKit, Node, Liberation
#                      Sans and a Python venv, into the build cache (EXCALIBOOK_CACHE, else
#                      ~/.cache/excalibook). Every download is pinned in tools/downloads.txt and
#                      tools/requirements.txt and checked by SHA-256 before it is used.
#   ./build.sh         the tests, then build/Excalibook.apk (release: no test hooks)
#   ./build.sh debug   the tests, then build/Excalibook-debug.apk (with the test hooks ./dev uses)
#   ./build.sh test    only the tests: the page's typecheck and unit tests, the JVM tests and the
#                      harness's own tests
#
# aapt2, zipalign and apksigner come from the system (Debian's aapt, zipalign and apksigner
# packages), else from the newest build-tools of the Android SDK at ANDROID_HOME.
#
# Signing: EXCALIBOOK_KEYS names a directory holding keystore.jks, the owner's release key; the
# password is typed at a prompt or read from EXCALIBOOK_KEYSTORE_PASS and is never written down.
# Without EXCALIBOOK_KEYS, and for every debug build, a test key made in the cache signs the APK.
# A release build from a clean git checkout records its commit in the APK; scripts/release.sh
# builds a signed tag that way and checks the result (docs/RELEASING.md).
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"

CACHE=${EXCALIBOOK_CACHE:-$HOME/.cache/excalibook}
NODE_VERSION=24.22.3
FONTTOOLS_VENV=$CACHE/venv-$(sha256sum tools/requirements.txt | cut -c1-12)
ARCH=$(uname -m)
NODE_DIR=$CACHE/node-v$NODE_VERSION-$ARCH
OUT=build
# The minimum and target API level (one place; the manifest's uses-sdk is checked against it).
API=37

die() { echo "build.sh: $*" >&2; exit 1; }

# KEY: the pinned SHA-256 and URL of a download in tools/downloads.txt.
pin() { awk -v k="$1" '$1 == k { print $2, $3; found = 1 } END { exit !found }' tools/downloads.txt; }

# URL FILE: downloads with Python's urllib, so no ~/.curlrc or ~/.netrc can change what is fetched.
download() {
  python3 - "$1" "$2" <<'PY'
import shutil, sys, urllib.request
url, out = sys.argv[1:]
try:
    req = urllib.request.Request(url, headers={"User-Agent": "excalibook-build"})
    with urllib.request.urlopen(req, timeout=300) as r, open(out, "wb") as f:
        shutil.copyfileobj(r, f)
except Exception as e:
    sys.exit(f"download failed: {url}: {type(e).__name__}")
PY
}

# KEY FILE: FILE is the pinned download KEY, fetched if missing and always checked. A file that
# doesn't match is deleted, so nothing unverified stays in the cache.
verified() {
  local sha url
  read -r sha url < <(pin "$1") || die "no pin for $1 in tools/downloads.txt"
  if [[ ! -f $2 ]]; then
    download "$url" "$2.part" || { rm -f "$2.part"; return 1; }
    mv "$2.part" "$2"
  fi
  sha256sum -c --status <<<"$sha  $2" || { rm -f "$2"; die "checksum mismatch for $1 ($url); the file was deleted"; }
}

# ZIP MEMBER OUT: extracts one member of a verified zip to OUT, atomically.
unzip_member() {
  python3 -c 'import sys, zipfile; open(sys.argv[3] + ".part", "wb").write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))' "$@" &&
    mv "$3.part" "$3"
}

fetch() {
  local dl=$CACHE/downloads
  mkdir -p "$dl"
  local node_key
  case $ARCH in
    x86_64 | aarch64) node_key=node-$ARCH ;;
    *) die "Node is pinned for x86_64 and aarch64 only, not $ARCH" ;;
  esac
  verified platform-31 "$dl/platform-31.zip" && verified platform-37 "$dl/platform-37.zip" &&
    verified d8 "$CACHE/d8.jar" && verified webkit "$dl/webkit.aar" &&
    verified annotation "$CACHE/annotation.jar" && verified kotlin-stdlib "$CACHE/kotlin-stdlib.jar" &&
    verified "$node_key" "$dl/node.tar.xz" && verified liberation "$CACHE/liberation-fonts-ttf-2.1.5.tar.gz" ||
    die "fetch failed"
  [[ -f $CACHE/android-31.jar ]] || unzip_member "$dl/platform-31.zip" android-12/android.jar "$CACHE/android-31.jar" ||
    die "android-31.jar"
  [[ -f $CACHE/android-37.jar ]] || unzip_member "$dl/platform-37.zip" android-37.2/android.jar "$CACHE/android-37.jar" ||
    die "android-37.jar"
  unzip_member "$dl/webkit.aar" classes.jar "$CACHE/webkit.jar" || die "webkit.jar"
  if [[ ! -x $NODE_DIR/bin/node ]]; then
    rm -rf "$NODE_DIR.part" && mkdir -p "$NODE_DIR.part" &&
      tar xJf "$dl/node.tar.xz" -C "$NODE_DIR.part" --strip-components=1 &&
      mv "$NODE_DIR.part" "$NODE_DIR" || die "unpacking Node"
  fi
  if [[ ! -x $FONTTOOLS_VENV/bin/python ]]; then
    rm -rf "$FONTTOOLS_VENV.part" && python3 -m venv "$FONTTOOLS_VENV.part" &&
      "$FONTTOOLS_VENV.part/bin/python" -m pip install -q --disable-pip-version-check --no-cache-dir \
        --require-hashes --only-binary :all: -r tools/requirements.txt &&
      mv "$FONTTOOLS_VENV.part" "$FONTTOOLS_VENV" || die "the Python venv"
  fi
  rm -rf "$dl"
  echo "toolchain ready in $CACHE: Node $NODE_VERSION, D8, AndroidX WebKit, android-31 and android-37 jars"
}

need() { for f in "$@"; do [[ -e $f ]] || die "missing $f: run ./build.sh fetch"; done; }

# Node from the cache, by its exact version, whatever else is on PATH or in the cache.
node_env() {
  need "$NODE_DIR/bin/node"
  export PATH=$NODE_DIR/bin:$PATH
  [[ $(node --version) == "v$NODE_VERSION" ]] || die "Node in $NODE_DIR isn't $NODE_VERSION"
  # npm ci checks every package against the lockfile's integrity hashes. It reruns whenever the
  # lockfile changes (a stamp of its hash sits in node_modules).
  local lock stamp=web/node_modules/.excalibook-lock
  lock=$(sha256sum web/package-lock.json | cut -d' ' -f1)
  if [[ ! -f $stamp || $(<"$stamp") != "$lock" ]]; then
    (cd web && npm ci --no-audit --no-fund --loglevel=error) && echo "$lock" > "$stamp" || die "npm ci"
  fi
}

# The page's typecheck (strict; any diagnostic fails) and its unit tests with the coverage floor.
# The tests get a 4 GB heap. The file link's model test (web/test/fileModel.test.ts) passes under
# that and runs out of memory under the 2 GB that Node gives itself on a small machine.
page_tests() {
  (cd web && npx --no-install tsc -p . &&
    NODE_OPTIONS=--max-old-space-size=4096 npx --no-install vitest run --coverage) || die "page tests"
}

# The JVM tests: the shell's rules that decide on plain strings, compiled without Android.
JT=$OUT/jvm-tests
jvm_tests() {
  rm -rf $JT && mkdir -p $JT
  # The classes that decide on plain strings and bytes, with no Android class in them, and the file
  # thread (Jobs, with the log it writes to), whose three Android classes test/java/android stands in for.
  local c pure=()
  for c in Routes LogText LogValue CanvasColor TokenTable Upload BoundedRead SaveWrite Protocol FileRules PickLedger UpdateCheck UpdateRules PageGuards Jobs AppLog; do
    pure+=(src/com/merrimentlabs/excalibook/$c.java)
  done
  javac --release 17 -Xlint:all -Werror -proc:none -encoding UTF-8 -d $JT "${pure[@]}" \
    $(find test/java -name '*.java') || die "JVM tests don't compile"
  # Under a Turkish locale, where "I" lowercases to a dotless i: case rules must not follow the locale.
  java -Duser.language=tr -Duser.country=TR -cp $JT -Dexcalibook.root="$PWD" com.merrimentlabs.excalibook.RunTests \
    || die "JVM tests failed"
}

# The tools' own pieces that need no device (the WebSocket framing tools/devtools.py uses, and the
# license gate's lists of packages inside Excalidraw's bundle and of the libraries compiled into its
# WebAssembly modules).
tool_tests() {
  python3 -m unittest discover -q -s tools -p 'test_*.py' || die "tool tests"
}

all_tests() { node_env && page_tests && jvm_tests && tool_tests; }

case ${1:-} in
  fetch) fetch; exit ;;
  test) all_tests; exit ;;
  debug) VARIANT=debug ;;
  "") VARIANT=release ;;
  *) die "unknown argument $1 (fetch, test, debug, or nothing for a release)" ;;
esac

need "$CACHE/android-31.jar" "$CACHE/android-37.jar" "$CACHE/d8.jar" "$CACHE/webkit.jar" "$CACHE/annotation.jar" \
  "$CACHE/kotlin-stdlib.jar" "$CACHE/liberation-fonts-ttf-2.1.5.tar.gz" "$FONTTOOLS_VENV/bin/python"
if ! command -v aapt2 >/dev/null; then
  SDK=${ANDROID_HOME:-}
  BT=$( [[ -n $SDK ]] && ls -d "$SDK"/build-tools/* 2>/dev/null | sort -V | tail -1 || true)
  [[ -n $BT ]] || die "no aapt2: install Debian's aapt, zipalign and apksigner, or set ANDROID_HOME"
  export PATH=$BT:$PATH
fi
for t in aapt2 zipalign apksigner keytool javac java; do command -v $t >/dev/null || die "missing $t"; done

VERSION=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "no versionName in AndroidManifest.xml"
grep -q "android:minSdkVersion=\"$API\"" AndroidManifest.xml && grep -q "android:targetSdkVersion=\"$API\"" AndroidManifest.xml ||
  die "the manifest's uses-sdk must be API $API"

# The commit a release is built from, recorded in the APK (META-INF/version-control-info.textproto,
# the shape the Android Gradle Plugin writes for Gradle apps), so anyone can check out the source an
# APK came from. Only from a git checkout of this directory with nothing uncommitted, so the record
# never names a commit the build doesn't match. Debug builds carry none.
vcs_revision() {
  local top dirty
  top=$(git rev-parse --show-toplevel 2>/dev/null) && [[ $top == "$PWD" ]] || return 1
  dirty=$(git status --porcelain 2>/dev/null) && [[ -z $dirty ]] || return 1
  git rev-parse --verify HEAD 2>/dev/null
}
REVISION=
if [[ $VARIANT == release ]]; then
  REVISION=$(vcs_revision) || REVISION=
  if [[ -n $REVISION ]]; then
    echo "source commit: $REVISION (recorded in the APK)"
  elif [[ -n ${EXCALIBOOK_KEYS:-} ]]; then
    die "a release signed with the release key builds only from a git checkout with nothing uncommitted (see git status)"
  else
    echo "source commit: not recorded (not a git checkout, or uncommitted changes)"
  fi
fi

all_tests
rm -rf $OUT/assets $OUT/res $OUT/gen $OUT/classes $OUT/dex $OUT/unsigned.apk $OUT/aligned.apk
mkdir -p $OUT/assets/web $OUT/gen $OUT/classes $OUT/dex

# The page, with the version and, for a debug build, the test hooks.
(cd web && rm -rf dist && XB_VERSION=$VERSION XB_DEBUG=$([[ $VARIANT == debug ]] && echo 1 || echo 0) \
  npx --no-install vite build --logLevel warn) || die "page build"
python3 tools/offline_check.py web/dist/index.html web/dist/assets || die "offline check"
cp -r web/dist/. $OUT/assets/web/
rm -f $OUT/assets/web/.modules.json
"$FONTTOOLS_VENV/bin/python" tools/fonts.py web/node_modules/@excalidraw/excalidraw/dist/prod/fonts \
  $OUT/assets/web/fonts "$CACHE/liberation-fonts-ttf-2.1.5.tar.gz" || die "font check"
# AndroidX WebKit's version for the notices, from its pinned download: the one place it is written.
WEBKIT_VERSION=$(pin webkit | sed -n 's|.*/webkit-\(.*\)\.aar$|\1|p') && [[ -n $WEBKIT_VERSION ]] ||
  die "no AndroidX WebKit version in tools/downloads.txt"
python3 tools/notices.py --modules web/dist/.modules.json --node-modules web/node_modules --version "$VERSION" \
  --webkit-aar-version "$WEBKIT_VERSION" --fonts-dir $OUT/assets/web/fonts --page-assets web/dist/assets \
  --markdown THIRD_PARTY_NOTICES.md --json $OUT/assets/web/licenses.json ||
  die "license gate"

# Resources link against API 31: Debian's aapt2 (2.19) can't read API 37's platform, and the
# manifest's name-ending filters need 31. The code compiles against 37.
aapt2 compile --dir res -o $OUT/res.zip || die "aapt2 compile"
aapt2 link -o $OUT/unsigned.apk -I "$CACHE/android-31.jar" --manifest AndroidManifest.xml \
  -A $OUT/assets --java $OUT/gen $OUT/res.zip || die "aapt2 link"

# Zero warnings: javac fails on any lint warning (-Werror). D8 has no such switch, so any line it
# prints fails the build instead. The annotation jars are read by javac only, never dexed.
javac --release 17 -Xlint:all -Werror -proc:none -encoding UTF-8 \
  -cp "$CACHE/android-37.jar:$CACHE/webkit.jar:$CACHE/annotation.jar:$CACHE/kotlin-stdlib.jar" -d $OUT/classes \
  $(find src $VARIANT $OUT/gen -name '*.java') || die "javac"
java -cp "$CACHE/d8.jar" com.android.tools.r8.D8 --release --min-api $API --lib "$CACHE/android-37.jar" \
  --output $OUT/dex $(find $OUT/classes -name '*.class') "$CACHE/webkit.jar" > $OUT/d8.log 2>&1 || {
  cat $OUT/d8.log; die "D8"; }
[[ ! -s $OUT/d8.log ]] || { cat $OUT/d8.log; die "D8 printed warnings"; }
python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1], "a", zipfile.ZIP_DEFLATED).write(sys.argv[2], "classes.dex")' \
  $OUT/unsigned.apk $OUT/dex/classes.dex || die "adding classes.dex"

if [[ -n $REVISION ]]; then
  python3 - "$OUT/unsigned.apk" "$REVISION" <<'PY' || die "recording the source commit"
import sys, zipfile
record = 'repositories {\n  system: GIT\n  local_root_path: "$PROJECT_DIR"\n  revision: "%s"\n}\n' % sys.argv[2]
zipfile.ZipFile(sys.argv[1], "a", zipfile.ZIP_DEFLATED).writestr("META-INF/version-control-info.textproto", record)
PY
fi

python3 tools/apk_check.py $OUT/unsigned.apk --variant $VARIANT $([[ $VARIANT == debug ]] && echo --expect-hooks) ||
  die "APK check"

zipalign -f 4 $OUT/unsigned.apk $OUT/aligned.apk || die "zipalign"
if [[ $VARIANT == release && -n ${EXCALIBOOK_KEYS:-} ]]; then
  KS=$EXCALIBOOK_KEYS/keystore.jks
  [[ -f $KS ]] || die "EXCALIBOOK_KEYS is set but $KS doesn't exist"
  if [[ -z ${EXCALIBOOK_KEYSTORE_PASS:-} ]]; then
    [[ -t 0 ]] || die "the release key needs its password: run in a terminal, or set EXCALIBOOK_KEYSTORE_PASS"
    read -rsp "Excalibook keystore password: " EXCALIBOOK_KEYSTORE_PASS && echo >&2
  fi
  export EXCALIBOOK_KEYSTORE_PASS
  KS_PASS=env:EXCALIBOOK_KEYSTORE_PASS
else
  KS=$CACHE/test-key.jks KS_PASS=pass:excalibook-test
  [[ -f $KS ]] || keytool -genkeypair -keystore "$KS" -storetype PKCS12 -storepass excalibook-test \
    -alias test -keyalg RSA -keysize 3072 -validity 36500 -dname "CN=Excalibook test build" 2>/dev/null ||
    die "making the test key"
  echo "signing with the test key ($KS)"
fi
APK=$OUT/Excalibook.apk
[[ $VARIANT == release ]] || APK=$OUT/Excalibook-debug.apk
apksigner sign --ks "$KS" --ks-pass "$KS_PASS" --out "$APK" $OUT/aligned.apk || die "apksigner"
rm -f "$APK.idsig" $OUT/unsigned.apk $OUT/aligned.apk
echo "built $APK ($VARIANT, version $VERSION, $(stat -c %s "$APK") bytes)"
