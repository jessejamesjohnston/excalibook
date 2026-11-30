# Contributing to Excalibook

Thanks for taking a look. Excalibook is maintained by one person in spare time, so there is no
support promise and replies can take a while.

## Issues

Bug reports and ideas are welcome as [issues](../../issues/new/choose). Problems with the drawing
editor itself (a tool, a shortcut, how a shape draws) usually belong to
[Excalidraw](https://github.com/excalidraw/excalidraw/issues); problems with files, saving, the
window or anything Googlebook-specific belong here. Security problems go through
[SECURITY.md](SECURITY.md), not a public issue.

Excalibook's messages are in its own words; the detail behind them goes to the device's log. To
include it, connect the Googlebook over adb, reproduce the problem, and run:

```sh
adb logcat -d -s Excalibook
```

The log names the kind of file (`*.excalidraw`) and the app that provided it, never a file's
name or folder. Read it before you attach it anyway.

## Pull requests

Pull requests are read. This public repository is a copy of a private working repository, so a
change that fits is applied there and carried back here as its own commit, credited to you in the
commit message. Small, focused changes with a test are the easiest to take. Before a larger
change, open an issue so we can agree on the shape first. There is no contributor agreement;
contributions are accepted under the [MIT License](LICENSE), Excalidraw's license, which Excalibook keeps for its own code.

## Building and testing

Excalibook builds without Gradle: `build.sh` drives aapt2, javac, D8 and apksigner. The README's
Building section has the packages to install.

```sh
./build.sh fetch     # once: the Android jars, Node, Liberation Sans, a Python venv
./build.sh test      # the page's typecheck and unit tests, and the JVM tests
./build.sh           # the tests, then build/Excalibook.apk (release, no test hooks)
./build.sh debug     # build/Excalibook-debug.apk, with the test hooks ./dev uses
```

[docs/TESTING.md](docs/TESTING.md) covers the end-to-end checks on a device or emulator
(`./dev smoke`) and the hands-on pass. [docs/DESIGN.md](docs/DESIGN.md) explains how the pieces
fit.

## What the code holds to

- **Offline page.** The drawing page makes no request and loads no CDN URL; the only request in
  the app is the shell's update check. The build fails if a permission beyond the update check's
  three, a connection outside `UpdateCheck`, or a URL from outside the app appears.
- **Licenses.** `tools/notices.py` fails the build on any bundled package or font that isn't
  permissively licensed.
- **Patches to Excalidraw** live in `web/vite.config.ts`, each with its reason, and must match
  exactly as often as declared or the build stops. After an Excalidraw update, fix the patterns,
  never the counts. Excalidraw's own wording stays as upstream ships it.
- **User-facing text we write** lives in `web/src/strings.ts` and `res/values/strings.xml`;
  `web/test/strings.test.ts` holds it to the house rules (no closing period on a single
  sentence, no ellipsis on a button, no dashes or semicolon joins, American spelling,
  contractions). An error says what happened and what to do.
- **Logs never name a user's files** (`LogText.java`; `LogCallScanTest` fails a log call that
  adds anything but a fixed string and redacted values).
- **Zero warnings.** javac runs with `-Werror`, D8's output is checked, and the page's
  TypeScript is strict.
- **Test hooks only in debug builds.** `tools/apk_check.py` fails a release build that
  contains any.
- **Comments say why**, for a stranger reading the code later. A refactor changes no behavior
  and lands apart from fixes.
