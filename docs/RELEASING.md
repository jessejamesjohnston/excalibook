# Releasing Excalibook

Excalibook is released as a signed APK on GitHub. Every release is built from a clean checkout of
its signed tag and signed on the maintainer's machine with the app's release key, by
`scripts/release.sh`. CI never sees the key and never builds a release; it builds and tests only.

## The release key

- One key signs every release, so each one installs as an update over the last. A lost key or
  password means no more updates to installed copies, so the keystore is backed up on a second
  machine and its password lives in a password manager, never in a file.
- It lives in `~/.config/excalibook/keystore.jks` (`EXCALIBOOK_KEYS` names another folder): a
  PKCS12 keystore holding one key, whose password equals the keystore's.
- Its certificate SHA-256 is published in the README and in every release's notes, so anyone can
  check an APK, and it is pinned in `scripts/release.sh` (`OFFICIAL_CERT`):
  `6A:57:56:7E:95:0C:68:26:0E:FE:FF:3C:33:1B:EC:D2:0F:66:38:5E:57:3C:C1:13:59:D0:DD:E8:41:4D:40:AA`. The script refuses an APK signed with any other certificate unless
  `EXCALIBOOK_EXPECTED_CERT` names that one. `web/test/releaseCert.test.ts` keeps the README and
  the script on the same digest.
  `apksigner verify --print-certs` prints the same digest in lowercase with no colons;
  `EXCALIBOOK_EXPECTED_CERT` takes either form.
- Never commit a keystore, and never put the password in a file, a command line or a log. The
  password is typed at the prompt, or read from `EXCALIBOOK_KEYSTORE_PASS`.

How `build.sh` uses it: a release build with `EXCALIBOOK_KEYS` set signs with the keystore there.
Such a build runs only from a git checkout with nothing uncommitted, because it records the commit
it was built from in `META-INF/version-control-info.textproto` (the record the Android Gradle
Plugin writes into Gradle apps' release builds). Without `EXCALIBOOK_KEYS`, and for every debug
build, a test key made in the build cache signs the APK; such a build must never be distributed.

## Tags

A release is built only from a tag that:

- is an annotated tag object whose own name is the tag being built (a signed tag made for another
  version, renamed or copied, is refused);
- carries an SSH signature (git's own format; an OpenPGP or X.509 signature is refused, whatever
  keyring would accept it);
- is reached as `refs/tags/<tag>`, with no branch of the same name;
- verifies with `git verify-tag` against the allowed-signers file git's `gpg.ssh.allowedSignersFile`
  setting names, with ssh-keygen forced as the verifier (a `gpg.ssh.program` in any git config is
  ignored);
- was signed by the release-tag key, whose fingerprint is pinned in `scripts/release.sh`
  (`OFFICIAL_TAG_KEY`):

  `SHA256:sxKlr/5ruHyIbd2mZcZCEW4L0hVedAq35LioP5GuUBE`

  The signer is found by key, not by the name in the allowed-signers file: a second key listed
  under the same name, or another file listing some key under it, is refused.
  `EXCALIBOOK_TAG_KEY` replaces the fingerprint for your own builds.

The script prints the key and the name the file lists it under. The tag is checked before the key
folder is read and again before anything is written to `dist/`: if it changed during the build,
nothing is written. `scripts/release.sh --check-tag vX.Y.Z` runs the check alone (it needs only git
and ssh-keygen); `tools/test-release-tag-check.sh` proves it on throwaway keys.

The maintainer's machine needs no change for this: the allowed-signers file his git already names
lists the release-tag key, which signs his tags.

## Every release

1. **Version.** Raise `android:versionCode` by one and set `android:versionName` in
   `AndroidManifest.xml`. An installed copy refuses an update whose `versionCode` is not higher,
   and a number a tester build used is never used again.
2. **Notices.** Every build regenerates `THIRD_PARTY_NOTICES.md`. If a dependency changed, commit
   the regenerated file.
3. **Changelog.** Write the release's section in `CHANGELOG.md`, dated the day it is published.
4. **Green.** `./build.sh test`, then on an emulator `./build.sh debug`, install it, and
   `./dev smoke` ([TESTING.md](TESTING.md)).
5. **Tag.** Commit, then make a signed tag and push it. A tag starts no release build.

   ```sh
   git tag -s vX.Y.Z -m "Excalibook X.Y.Z"
   git push origin vX.Y.Z
   ```

6. **Build.** `scripts/release.sh vX.Y.Z`. It checks the tag and the keystore, fetches the tag
   into a temporary directory, runs `./build.sh` there, and verifies the APK:
   - `apksigner verify`, the certificate SHA-256 equals the pinned one, and the certificate is
     neither the test key nor a debug key;
   - `META-INF/version-control-info.textproto` names the tag's commit;
   - no test hooks, no native code, only the update check's three permissions (`tools/apk_check.py`).

   Then it checks the tag again, and only then writes `dist/excalibook-X.Y.Z.apk` and
   `dist/SHA256SUMS`. `scripts/release.sh --verify <apk>` runs the checks on any APK (without the
   commit comparison).
7. **Walk the signed build.** Install `dist/excalibook-X.Y.Z.apk` on a Googlebook with no debug
   build of Excalibook and walk the hand checks in [TESTING.md](TESTING.md).
8. **Publish.** Create the release as a draft from the tag, attach the APK and `SHA256SUMS`,
   paste the changelog section and the certificate SHA-256 into the notes, then publish, and
   download the APK anonymously to compare its checksum:

   ```sh
   gh release create vX.Y.Z dist/excalibook-X.Y.Z.apk dist/SHA256SUMS --draft \
     --title "Excalibook X.Y.Z" --notes-file <notes.md>
   gh release edit vX.Y.Z --draft=false
   curl -sL -o /tmp/excalibook.apk https://github.com/jessejamesjohnston/excalibook/releases/download/vX.Y.Z/excalibook-X.Y.Z.apk
   sha256sum /tmp/excalibook.apk
   ```

   Tag, sign and publish on the same day.

## Signing your own build

You can build and sign Excalibook with your own key. Android will not install it over an official
release (the signatures differ), so uninstall the official copy first; save your drawing to a file
before you do.

1. Make a key, once, giving it a name and nothing else:

   ```sh
   mkdir -p ~/excalibook-key && chmod 700 ~/excalibook-key
   keytool -genkeypair -keystore ~/excalibook-key/keystore.jks -storetype PKCS12 \
     -alias excalibook -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Your Name"
   chmod 600 ~/excalibook-key/keystore.jks
   ```

2. Find its certificate's SHA-256 (the script refuses an APK signed with any other):

   ```sh
   keytool -list -v -keystore ~/excalibook-key/keystore.jks > /tmp/key.txt; grep 'SHA256:' /tmp/key.txt; rm /tmp/key.txt
   ```

3. Let git check your tag's signature. Make an allowed-signers file of your own, holding your SSH
   key's public half under any name you like, and point this clone's git at it. The settings
   below are this clone's only (no `--global`), so they change nothing for your other
   repositories, and an allowed-signers file you already have stays as it is:

   ```sh
   echo "me $(cat ~/.ssh/id_ed25519.pub)" > ~/excalibook-key/allowed_signers
   git config gpg.ssh.allowedSignersFile ~/excalibook-key/allowed_signers
   git config gpg.format ssh
   git config user.signingkey ~/.ssh/id_ed25519.pub
   ```

4. Set `android:versionName` in `AndroidManifest.xml` to your version (three numbers, such as
   `0.2.1`) and commit. Tag it `v` plus that version, name your key's fingerprint in
   `EXCALIBOOK_TAG_KEY` (without it the script expects the official release-tag key), check the
   tag, and build:

   ```sh
   git tag -s v0.2.1 -m "My build"
   export EXCALIBOOK_TAG_KEY="$(ssh-keygen -lf ~/.ssh/id_ed25519.pub | awk '{print $2}')"
   scripts/release.sh --check-tag v0.2.1
   EXCALIBOOK_KEYS=~/excalibook-key \
   EXCALIBOOK_EXPECTED_CERT=<the SHA256 value from step 2> \
   scripts/release.sh v0.2.1
   ```

The script asks for the password. Without a terminal, set `EXCALIBOOK_KEYSTORE_PASS` in the
environment instead. It uses that one password for the keystore and the key, so your key password
must equal your store password (keytool makes PKCS12 keystores that way).

For a quick build without any of this, `./build.sh` signs with the test key, and
`EXCALIBOOK_KEYS=~/excalibook-key ./build.sh` signs with yours.

## CI

`.github/workflows/build.yml` runs the tests and both builds on pull requests, in a clean Debian
container with only the packages the README lists. It holds no secrets and has no release job.
