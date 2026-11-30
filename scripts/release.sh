#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Build and sign an Excalibook release APK from a clean checkout of a signed tag, then verify it.
#
#   scripts/release.sh v0.2.0              build, sign and verify
#   scripts/release.sh --check-tag <tag>   run the release-tag check only (git and ssh-keygen only)
#   scripts/release.sh --verify <apk>      verify an APK only (its recorded commit is not compared)
#
# You supply the key, through the environment:
#   EXCALIBOOK_KEYS            the folder holding keystore.jks (PKCS12 or JKS, one key). Default:
#                              ~/.config/excalibook.
#   EXCALIBOOK_KEYSTORE_PASS   the password, used for the store and the key. If unset, the script
#                              asks for it (so it needs a terminal).
#   EXCALIBOOK_EXPECTED_CERT   the SHA-256 of the certificate the APK must be signed with. Default:
#                              the certificate of the published Excalibook releases. Set it to your
#                              own certificate when you sign with your own key. Either form works:
#                              uppercase pairs with colons (keytool) or lowercase hex (apksigner).
#   EXCALIBOOK_TAG_KEY         the fingerprint (SHA256:...) of the SSH key that must have signed
#                              the tag. Default: the key that signs the published release tags.
#
# The tag must be a tag object made for this tag's own name, carrying an SSH signature by the
# EXCALIBOOK_TAG_KEY key that verifies against the keys in the file git's
# gpg.ssh.allowedSignersFile setting names; the script refuses anything else (see check_tag
# below), before it reads the key folder and again just before it writes dist/, so a tag moved
# during the build is refused too.
#
# The password is checked against the keystore, and must unlock its key, before anything is
# fetched or built. The tag's commit is fetched into a temporary directory and built there with
# ./build.sh, so uncommitted changes and untracked files in this checkout never reach the release,
# and the commit recorded inside the APK (META-INF/version-control-info.textproto) is the tag's.
# The password reaches keytool and build.sh only through the environment: it is never printed,
# never put on a command line and never written to disk. The toolchain comes from ./build.sh
# fetch, as for any build.
#
# Output in dist/: excalibook-<version>.apk and SHA256SUMS. Nothing lands there unless the build
# succeeds and every check passes.
set -euo pipefail

# The SSH key that signs official release tags, by its fingerprint (ssh-keygen -lf).
OFFICIAL_TAG_KEY="SHA256:sxKlr/5ruHyIbd2mZcZCEW4L0hVedAq35LioP5GuUBE"
EXPECTED_TAG_KEY="${EXCALIBOOK_TAG_KEY:-$OFFICIAL_TAG_KEY}"
[[ "$EXPECTED_TAG_KEY" =~ ^SHA256:[A-Za-z0-9+/]{43}$ ]] \
    || { echo "release: EXCALIBOOK_TAG_KEY is not an SSH key fingerprint (SHA256:... as ssh-keygen -lf prints it)" >&2; exit 1; }
VCS_ENTRY=META-INF/version-control-info.textproto

die() { echo "release: $*" >&2; exit 1; }

# No shell function stands in for a command this script runs (an exported function named git or
# ssh-keygen would otherwise run in their place).
unset -f git ssh-keygen grep sed awk tr head tail sort paste mktemp rm cp mkdir ls cat keytool \
    unzip apksigner aapt2 python3 sha256sum shasum basename dirname type command builtin 2>/dev/null || true
# git and ssh-keygen, which decide whether a signature is good, by absolute paths found once in
# system directories only. The directories are walked here, with no lookup command (a function
# named type or command could answer for one), so a program of the same name earlier on PATH,
# or a function, is never run for them.
SAFE_DIRS=(/usr/bin /bin /usr/sbin /sbin)
system_program() {
    local d
    for d in "${SAFE_DIRS[@]}"; do
        [[ -f "$d/$1" && -x "$d/$1" ]] && { printf '%s\n' "$d/$1"; return 0; }
    done
    return 1
}
GIT="$(system_program git)" || die "no git in ${SAFE_DIRS[*]}"
SSH_KEYGEN="$(system_program ssh-keygen)" || die "no ssh-keygen in ${SAFE_DIRS[*]}"

# The release-tag check. Builds nothing and reads no key; run first, and again just before
# anything is written to dist/. Only a tag signed with the release-tag key passes:
# 1. it is a tag object (a lightweight tag carries no signature);
# 2. the object names this tag, so a signed tag made for another version cannot be moved here;
# 3. its signature is an SSH signature. An OpenPGP or X.509 signature is refused before git sees
#    it, because git would check one against whatever keyring the releaser happens to have;
# 4. git verify-tag accepts it against the allowed-signers file git's gpg.ssh.allowedSignersFile
#    names, with ssh-keygen forced as the verifier. git asks it (-Y find-principals, then -Y verify
#    in the "git" namespace at the tag's own date), so the file is read as ssh-keygen documents
#    it, options such as namespaces="git", valid-after=... and cert-authority included, and the
#    signer is found by its key, never by git's user.email;
# 5. the signing key's fingerprint is EXPECTED_TAG_KEY.
# Prints the key and the principal that signed. Sets TAG_OBJECT and TAG_COMMIT.
check_tag() {
    local text named signers verified good principal key
    # The tag is always named in full (refs/tags/<tag>), and a branch of the same name is refused,
    # so nothing here or in a later checkout can take the branch for the tag.
    "$GIT" -C "$REPO" rev-parse -q --verify "refs/tags/$TAG" >/dev/null || die "no tag $TAG in $REPO"
    ! "$GIT" -C "$REPO" show-ref -q --verify "refs/heads/$TAG" \
        || die "a branch is also named $TAG; rename or delete it, so the tag cannot be mistaken for it"
    TAG_OBJECT="$("$GIT" -C "$REPO" rev-parse -q --verify "refs/tags/$TAG")"
    [[ "$("$GIT" -C "$REPO" cat-file -t "$TAG_OBJECT")" == tag ]] || die "tag $TAG is a lightweight tag, so it carries no signature"
    text="$("$GIT" -C "$REPO" cat-file tag "$TAG_OBJECT")"
    named="$(sed -n '1,/^$/s/^tag //p' <<<"$text")"
    [[ "$named" == "$TAG" ]] || die "the tag object at $TAG was made for another name ($named)"
    ! grep -qE -- '^-----BEGIN (PGP SIGNATURE|PGP MESSAGE|SIGNED MESSAGE)-----' <<<"$text" \
        || die "tag $TAG carries an OpenPGP or X.509 signature, which this script does not accept (only SSH)"
    grep -qx -- '-----BEGIN SSH SIGNATURE-----' <<<"$text" || die "tag $TAG has no SSH signature (it is unsigned)"
    signers="$("$GIT" -C "$REPO" config --type=path --get gpg.ssh.allowedSignersFile || true)"
    [[ -n "$signers" && -f "$signers" ]] \
        || die "set gpg.ssh.allowedSignersFile (git config) to the file of keys allowed to sign release tags"
    # The verifier is forced to the system's ssh-keygen: a gpg.ssh.program in any git config could
    # otherwise point git at a program that calls every signature good.
    verified="$("$GIT" -C "$REPO" -c gpg.format=ssh -c gpg.ssh.program="$SSH_KEYGEN" \
        -c gpg.ssh.allowedSignersFile="$signers" verify-tag --raw "$TAG_OBJECT" 2>&1)" \
        || die "the SSH signature on tag $TAG does not verify against $signers (a key it does not list, or an altered tag)"
    # ssh-keygen reports: Good "git" signature for <principal> with <TYPE> key SHA256:<fingerprint>
    # (a certificate adds its ID and CA after the fingerprint). Without a listed principal git
    # still reports a good signature, but not "for" anyone, and that is refused.
    good="$(grep -m1 '^Good "git" signature for .* with [^ ]* key SHA256:' <<<"$verified" || true)"
    principal="$(sed -n 's/^Good "git" signature for \(.*\) with [^ ]* key SHA256:.*$/\1/p' <<<"$good")"
    key="$(sed -n 's/^Good "git" signature for .* with [^ ]* key \(SHA256:[A-Za-z0-9+/]*\).*$/\1/p' <<<"$good")"
    [[ -n "$principal" && -n "$key" ]] || die "tag $TAG is signed by a key that $signers does not list"
    [[ "$key" == "$EXPECTED_TAG_KEY" ]] \
        || die "tag $TAG is signed by $key ($principal), not by the release-tag key $EXPECTED_TAG_KEY (set EXCALIBOOK_TAG_KEY to build with your own key)"
    TAG_COMMIT="$("$GIT" -C "$REPO" rev-parse "$TAG_OBJECT^{commit}")"
    echo "release: tag $TAG is signed by $key, listed for $principal in $signers"
}

REPO="$(cd "$(dirname "$0")/.." && pwd)"

if [[ "${1:-}" == "--check-tag" ]]; then
    TAG="${2:-}"
    [[ -n "$TAG" ]] || { echo "usage: scripts/release.sh --check-tag <tag>" >&2; exit 2; }
    check_tag
    echo "release: tag $TAG passes the release-tag check (commit $TAG_COMMIT)"
    exit 0
fi

# The certificate of the published releases (the release key's, as keytool -list -v prints its
# SHA256), also printed in the README's install check. An APK signed with any other certificate is
# refused unless EXCALIBOOK_EXPECTED_CERT names that one (your own key).
OFFICIAL_CERT="6A:57:56:7E:95:0C:68:26:0E:FE:FF:3C:33:1B:EC:D2:0F:66:38:5E:57:3C:C1:13:59:D0:DD:E8:41:4D:40:AA"

# One form for a certificate digest, whichever was given: uppercase pairs joined by colons.
cert_form() { tr -d ': \t' <<<"$1" | tr 'a-f' 'A-F' | sed 's/../&:/g; s/:$//'; }
WANT_CERT="${EXCALIBOOK_EXPECTED_CERT:-$OFFICIAL_CERT}"
EXPECTED_CERT="$(cert_form "$WANT_CERT")"
[[ "$EXPECTED_CERT" =~ ^([0-9A-F]{2}:){31}[0-9A-F]{2}$ ]] \
    || die "EXCALIBOOK_EXPECTED_CERT is not a SHA-256 digest (64 hex digits, with or without colons)"

# apksigner: the one on PATH (Debian's apksigner package), else the newest SDK build-tools, the
# same order build.sh uses.
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
if command -v apksigner >/dev/null; then
    APKSIGNER="$(command -v apksigner)"
else
    APKSIGNER="$( (ls -d "$SDK"/build-tools/* 2>/dev/null || true) | sort -V | tail -1)/apksigner"
    [[ -x "$APKSIGNER" ]] || die "no apksigner: sudo apt install apksigner, or set ANDROID_HOME to an SDK with build-tools"
fi
command -v unzip >/dev/null || die "unzip not on PATH"
# aapt2, for the contents check (tools/apk_check.py): on PATH, else the newest SDK build-tools.
if ! command -v aapt2 >/dev/null; then
    BT="$( (ls -d "$SDK"/build-tools/* 2>/dev/null || true) | sort -V | tail -1)"
    [[ -n "$BT" && -x "$BT/aapt2" ]] && PATH="$BT:$PATH"
fi
command -v aapt2 >/dev/null || die "no aapt2: sudo apt install aapt, or set ANDROID_HOME to an SDK with build-tools"

# Every check a release APK must pass. $2, when given, is the commit the APK must record.
# Prints what it checked; returns non-zero on any failure.
verify() {
    local apk="$1" want="${2:-}" fail=0 out rc sha dn rev
    [[ -f "$apk" ]] || die "no APK at $apk"

    echo "== Signature"
    # One apksigner run: its exit status says whether the signature verifies at all (a modified
    # APK does not), and its output names the signing certificate.
    rc=0
    out="$("$APKSIGNER" verify --verbose --print-certs "$apk" 2>&1)" || rc=$?
    if (( rc != 0 )); then
        echo "  the signature does not verify (the APK was modified after signing, or is not signed)" >&2
        sed -n 's/^ERROR: /  apksigner: /p' <<<"$out" | head -3 >&2
        return 1
    fi
    grep -E "^Verified using" <<<"$out" || true
    sha="$(cert_form "$(sed -n 's/^.*[Ss]igner.* certificate SHA-256 digest: //p' <<<"$out" | head -1)")"
    dn="$(sed -n 's/^.*[Ss]igner.* certificate DN: //p' <<<"$out" | head -1)"
    echo "Certificate SHA-256: $sha"
    echo "Expected:            $EXPECTED_CERT"
    [[ "$sha" == "$EXPECTED_CERT" ]] || { echo "  not the expected certificate" >&2; fail=1; }
    # The test key build.sh makes, and Android's debug keys, must never sign a published APK.
    [[ "$dn" != *"CN=Excalibook test build"* && "$dn" != *"CN=Android Debug"* ]] \
        || { echo "  signed with a test or debug key" >&2; fail=1; }

    echo "== Source commit"
    rev="$(unzip -p "$apk" "$VCS_ENTRY" 2>/dev/null | sed -n 's/^ *revision: "\([0-9a-f]*\)"/\1/p' | head -1)"
    if [[ -z "$rev" ]]; then
        echo "  no $VCS_ENTRY naming a commit" >&2; fail=1
    else
        echo "Recorded: $rev"
        if [[ -n "$want" ]]; then
            echo "Tag:      $want"
            [[ "$rev" == "$want" ]] || { echo "  not the tag's commit" >&2; fail=1; }
        fi
    fi

    echo "== Contents"
    # No test hooks and no native code: the same check build.sh runs on every release build.
    if [[ -f "$REPO/tools/apk_check.py" ]]; then
        python3 "$REPO/tools/apk_check.py" "$apk" --variant release || fail=1
    fi
    return "$fail"
}

if [[ "${1:-}" == "--verify" ]]; then
    verify "${2:-}" || die "verification FAILED"
    echo "release: verified"
    exit 0
fi

TAG="${1:-}"
[[ -n "$TAG" ]] || { echo "usage: scripts/release.sh <tag> | --check-tag <tag> | --verify <apk>" >&2; exit 2; }
check_tag

KEYS="${EXCALIBOOK_KEYS:-$HOME/.config/excalibook}"
STORE="$KEYS/keystore.jks"
[[ -f "$STORE" ]] || die "no keystore at $STORE (set EXCALIBOOK_KEYS to the folder holding keystore.jks)"
KEYS="$(cd "$KEYS" && pwd)"

if [[ -z "${EXCALIBOOK_KEYSTORE_PASS:-}" ]]; then
    [[ -t 0 ]] || die "set EXCALIBOOK_KEYSTORE_PASS or run this in a terminal"
    read -rsp "Keystore password: " EXCALIBOOK_KEYSTORE_PASS; echo >&2
fi
[[ -n "$EXCALIBOOK_KEYSTORE_PASS" ]] || die "empty keystore password"
# Fail before the build if the password is wrong. keytool reads the password from the environment
# and runs in English so its listing can be parsed the same way everywhere.
export EXCALIBOOK_KEYSTORE_PASS
keytool_en() { keytool -J-Duser.language=en -J-Duser.country=US "$@"; }
LISTING="$(keytool_en -list -keystore "$STORE" -storepass:env EXCALIBOOK_KEYSTORE_PASS 2>/dev/null)" \
    || die "the keystore or its password did not check out"
ALIASES="$(sed -n 's/^\([^,]*\),.*PrivateKeyEntry.*/\1/p' <<<"$LISTING")"
[[ "$(grep -c . <<<"$ALIASES")" == 1 ]] || die "the keystore must hold exactly one key (it holds: $(paste -sd, - <<<"$ALIASES"))"
keytool_en -certreq -keystore "$STORE" -alias "$ALIASES" -storepass:env EXCALIBOOK_KEYSTORE_PASS \
    -keypass:env EXCALIBOOK_KEYSTORE_PASS >/dev/null 2>&1 \
    || die "the password does not unlock the key (the key's password must equal the keystore's)"
echo "release: signing with key '$ALIASES'"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
# Fetch only the tag and check out its commit.
"$GIT" init --quiet "$WORK/src"
cd "$WORK/src"
"$GIT" fetch --quiet --depth 1 --no-tags "file://$REPO" "refs/tags/$TAG"
"$GIT" -c advice.detachedHead=false checkout --quiet FETCH_HEAD
[[ "$("$GIT" rev-parse HEAD)" == "$TAG_COMMIT" ]] || die "the checkout is not the commit tag $TAG names"

VERSION="$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' AndroidManifest.xml)"
[[ "$TAG" == "v$VERSION" ]] || die "tag $TAG does not match versionName $VERSION (expected v$VERSION)"

echo "release: building $TAG ($("$GIT" rev-parse --short HEAD))"
./build.sh fetch >/dev/null
EXCALIBOOK_KEYS="$KEYS" ./build.sh
unset EXCALIBOOK_KEYSTORE_PASS

BUILT_APK=build/Excalibook.apk
verify "$BUILT_APK" "$TAG_COMMIT" || die "verification FAILED; dist/ left as it was"

# The tag again, as it is now: it must still pass every check, and still be the object this
# build came from.
BUILT_OBJECT="$TAG_OBJECT"
check_tag
[[ "$TAG_OBJECT" == "$BUILT_OBJECT" ]] \
    || die "tag $TAG moved during the build (it was $BUILT_OBJECT, now $TAG_OBJECT); dist/ left as it was"

mkdir -p "$REPO/dist"
APK="excalibook-$VERSION.apk"
cp "$BUILT_APK" "$REPO/dist/$APK"
cd "$REPO/dist"
sha256sum "$APK" > SHA256SUMS
cat SHA256SUMS
echo "release: wrote dist/$APK and dist/SHA256SUMS"
echo "release: certificate SHA-256: $EXPECTED_CERT"
