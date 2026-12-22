<p align="center">
  <img src="web/public/favicon.svg" width="96" alt="Excalibook icon: a hand-drawn circle and a hatched square, white on purple">
</p>

<h1 align="center">Excalibook</h1>

<p align="center"><b>Sketch and diagram on your Googlebook, with drawings that stay where you save them.</b></p>

<p align="center">
  <a href="https://github.com/excalidraw/excalidraw">Excalidraw</a>, the open-source virtual whiteboard,
  as an offline app for Googlebooks: one download for Intel and Snapdragon models.
</p>

<p align="center">
  <a href="../../releases/latest"><b>Download the latest release</b></a>
  &nbsp;·&nbsp; <a href="#install">Install</a>
  &nbsp;·&nbsp; <a href="#how-its-built">How it's built</a>
  &nbsp;·&nbsp; <a href="https://merrimentlabs.com/excalibook">merrimentlabs.com/excalibook</a>
  &nbsp;·&nbsp; <a href="https://merrimentlabs.com/privacy/excalibook">Privacy</a>
</p>

<p align="center"><sub>Android 17 · Googlebooks, Intel and Snapdragon · drawings never leave the device · talks only to GitHub, when you check for updates · MIT License</sub></p>

<p align="center">
  <img src="docs/images/hero.png" width="880" alt="Excalibook with a hand-drawn diagram: a hatched Googlebook box with an offline arrow to a green Excalibook ellipse, the ellipse selected with its style panel open">
</p>

## What it does

Excalibook is Excalidraw's editor built as an app for Googlebooks. Sketch diagrams, wireframes
and flowcharts with the shapes, arrows, text and hand-drawn style Excalidraw is known for, in a
resizable window, with your keyboard, trackpad, touch screen or pen.

- **Offline by design.** The drawing page loads nothing from the network, so your drawings stay on the
  Googlebook until you save or share them. The app contacts one address, GitHub's releases API,
  and only when you check for updates.
- **Picks up where you left off.** The drawing, its view and your library are kept as you work,
  so closing the window or restarting the Googlebook loses nothing.
- **Real files.** Open and save `.excalidraw` drawings and export PNG and SVG. Ctrl+S saves back to
  the file you opened or saved, and says so if it can't. After Excalibook restarts, the drawing and
  its name are still there, and Ctrl+S still saves to a file you opened or saved with the Open and
  Save dialogs. Android gives a file opened from Files for one session only, so after a restart
  Ctrl+S says so and offers Save as, with the name filled in. Save as
  starts in Download. After a save, a toast names the file and its folder. A drawing that didn't
  come from a file Excalibook may write to (a new drawing, a dropped file, a file opened read-only)
  always asks where to save, and so does a drawing opened from an image export, so Ctrl+S never
  writes over the image. A dropped file is read for what it is, whatever its name.
- **The library.** Keep reusable shapes and import `.excalidrawlib` files.
- **Mermaid to Excalidraw.** Paste a Mermaid flowchart, sequence or class diagram and get an
  editable drawing, all on the device. Other diagram types come in as an image.

Live collaboration, share links, the online library browser and the AI tools need Excalidraw's
servers, so they aren't in Excalibook. Everything else is Excalidraw as you know it.

## A look around

<p align="center">
  <img src="docs/images/dark.png" width="880" alt="The same diagram in the dark theme">
</p>

**Export.** PNG or SVG, with or without the background, light or dark, at 1x to 3x, or straight
to the clipboard. Turn on **Embed scene** and the image (`name.excalidraw.png`) opens in
Excalibook again as an editable drawing.

<p align="center">
  <img src="docs/images/export.png" width="880" alt="Export image, with a preview of the diagram and PNG, SVG and Copy to clipboard">
</p>

**Mermaid to Excalidraw.** Paste a flowchart, sequence or class diagram written in Mermaid and
insert it as hand-drawn shapes you can keep editing.

<p align="center">
  <img src="docs/images/mermaid.png" width="880" alt="Mermaid to Excalidraw turning a small flowchart into an editable hand-drawn diagram">
</p>

**The library.** Select shapes and add them to the library to reuse them in any drawing. Open a
`.excalidrawlib` file to import someone else's.

<p align="center">
  <img src="docs/images/library.png" width="880" alt="The library sidebar with three reusable shapes: a device, an app and a labeled arrow">
</p>

### Made for the Googlebook

- **A desktop window.** Resize it or move it to another display and the drawing stays put. In a
  narrow window Excalidraw switches to its compact layout, which keeps its controls inside the
  window but has no zoom buttons: zoom with Ctrl and + or −. The
  caption bar takes the canvas color, light or dark.
- **Keyboard first.** Excalidraw's shortcuts work (`?` lists them), except Ctrl+/, whose command
  palette isn't in the published editor. Escape never closes the window, and the Back gesture
  closes an open menu, dialog or sidebar before the window.
- **Files that open in Excalibook.** Open a `.excalidraw` file from Files and choose Excalibook,
  **Always**: from then on drawings open straight in Excalibook. It registers for Excalidraw's own
  file names only, never for every unknown file.
- **Careful with your work.** Opening a file asks first only when the canvas has changes that
  aren't saved, or a drawing its own file no longer holds. Saving back to a file puts the old version back if the write fails. If something
  else changed the file since Excalibook last opened or saved it, Ctrl+S asks before replacing it,
  and if the file was moved or deleted, it says so and keeps the drawing.
- **Dark mode follows the system,** unless you've picked the other theme yourself, also after a
  restart.

### Accessibility, and its limits

The menu, the toolbar and the dialogs are reachable by keyboard, the menu's arrow keys work, and
dialogs close on Escape. Tab goes round the editor's controls, each showing a focus ring, and
from the last one back to the first. Excalibook's own Settings page (the gear, or Ctrl+comma) and the notice
at startup keep the keyboard inside them until they close, with a visible focus ring; on Settings,
Escape and Back go back one page. Three things work differently
from most apps, all for the same reason: the editor is Excalidraw's canvas and its own fixed
layout.

- **Right-to-left languages.** With a right-to-left system language, Excalibook's own screens
  (Settings, its notices, the startup notice, the message at the bottom of Settings) are laid out
  right to left. Excalidraw's editor keeps its own layout.
- **Text size.** Android's font size setting scales Excalibook's own text: Settings, its
  notices, the startup notice and the message at the bottom of Settings. It doesn't change
  Excalidraw's editor (its menus, toolbar, hints and dialogs): those are laid out in fixed
  sizes, so at 200% their text would overlap and clip. Android's
  **Display size** setting scales the whole interface evenly instead, and works: at 150%
  Excalidraw moves to its compact layout and its controls stay inside the window. The drawing
  itself zooms with Ctrl and + or −, or the zoom buttons in the full layout, from 10% to 3,000%.
- **TalkBack** reads the menus, dialogs and buttons, but not what is drawn on the canvas, which
  is a picture to it.

## Your data

Excalibook collects nothing. Your drawings never leave the device: the current drawing, its
images, your library and the view live in the app's private storage, and are not backed up. Files
you save go where you choose. A link you click in a drawing, in Help or in Settings opens in your
browser.

The only address the app contacts is GitHub's releases API (`api.github.com`), to see whether a
newer version is out: when you select Check for updates in Settings, About, and once a week if you
turn on that row's switch (off until you do). The Android side of the app makes that request, never
the drawing page, which loads nothing from the network: its web view blocks network loads, a
Content Security Policy refuses its connections to anywhere but the app, and the connection
interfaces (WebRTC, WebSocket and beacons) are removed from the page and from frames it creates,
as defense in depth against script running in the page, not a formal guarantee.
The request carries no account and nothing about your device beyond what any web request carries,
such as your IP address; with the switch off and the row not selected, Excalibook never contacts
GitHub. There are no accounts, analytics, ads or crash reporting.

Excalibook asks for four permissions, all for the update check: internet (for its one request),
notifications (for the weekly check's one notice per new version, asked only after you turn the
switch on), running at startup (so the weekly check's schedule survives a restart), and reading
the network state (so the weekly check can wait for a connection). The
details are on the [privacy page](https://merrimentlabs.com/privacy/excalibook).

## Install

1. On your Googlebook, download `excalibook-0.3.0.apk` and `SHA256SUMS` from the
   **[latest release](../../releases/latest)**.
2. Open the APK from the Download folder in Files, and allow Files to install apps if Android asks.
3. Open Excalibook from the launcher.

Excalibook needs Android 17, which every Googlebook runs. It doesn't come from a store, which is
why Android asks first; from 0.2.0 on, every release is signed with the same key, so a new one
installs over the old.

**If you have 0.1.0**, reinstall once: 0.1.0 was signed with a different key, so Android won't
install 0.3.0 over it. First save your drawing to a file (Ctrl+S) and your library from the
Library's menu, then uninstall 0.1.0, install 0.3.0, and open them again. Uninstalling removes the
drawing the app kept for you.

**Updates.** In Settings, About, selecting Check for updates asks GitHub whether a newer version
is out, and the switch at the end of that row (off until you turn it on) asks once a week and
tells you with a notification. While its notification can't show, the weekly check asks
nothing. When Excalibook's notifications aren't allowed or are off in Android's Settings, a note
under the row says so, with Allow notifications while Android would still ask, or Open Settings.
If you block only its "App updates" notifications, it stays silent on purpose. The answer appears in a message at the bottom of the
page; for a newer version it offers View release, which opens the release page only when you choose it.
Excalibook never downloads or installs anything itself.

**Check what you downloaded** (optional, in the Googlebook's Linux terminal, with the files moved
there from Download). The checksum must match the release's `SHA256SUMS`:

```sh
sha256sum -c SHA256SUMS
```

and the signing certificate's SHA-256 must be the release key's,

`6A:57:56:7E:95:0C:68:26:0E:FE:FF:3C:33:1B:EC:D2:0F:66:38:5E:57:3C:C1:13:59:D0:DD:E8:41:4D:40:AA`

which `apksigner verify --print-certs excalibook-0.3.0.apk` (Debian's `apksigner` package) prints
as

`6a57567e950c68260efeff3c331becd20f66385e573cc11359d0dde8414d40aa`

From a clone of this repository,
`scripts/release.sh --verify excalibook-0.3.0.apk` checks the signature, the certificate and the
contents for you.

**Live window resizing** (optional, needs adb once). Googlebook OS resizes most apps' windows under
a veil and redraws them when you let go. Android turns live resizing on per app, and only adb can
do it for apps outside Google's list:

```sh
adb shell am compat enable ENABLE_FLUID_RESIZING com.merrimentlabs.excalibook
```

It survives updates. Close and reopen Excalibook's window afterward.

## How it's built

The app is Excalidraw's published React component (`@excalidraw/excalidraw`), not a copy of
excalidraw.com: the parts that need a server were never added rather than switched off. Vite
builds it into a page that a WebView serves from the APK on a private origin. A small Android
shell connects the page to Android's files: Open with and Share, saving back to an opened file, the
system's Save dialog, Back, and the window's colors. There is no native code and no Gradle:
`build.sh` drives aapt2, javac, D8 and apksigner. How it fits together:
[docs/DESIGN.md](docs/DESIGN.md).

Every build runs the tests first and stops on a warning:

- **The page's unit tests** (Vitest, 595 tests): the unsaved-changes fingerprint, the drawing,
  images, library and view kept in IndexedDB, what startup does with a drawing it can't read,
  autosave, Save as, the channel to the Android side, Settings and its update row, the dialogs' keyboard handling and
  contrast, and the string-style test over the app's own text. Which file Ctrl+S writes to is
  tested against a small reference model over seeded random sequences of what a person does and
  what finishes meanwhile (two same-named files in different folders, canceled dialogs, writes
  and answers arriving in any order, storage saves at any moment, undo, restarts through the
  real storage, a drawing that can't be read, drops and pastes whose name and content disagree,
  Excalidraw replacing the drawing by itself, something else writing, moving or deleting the
  file): 1,500 in every build, and 10,500 more on fresh seeds before this release. They cover 99.1% of the lines they measure.
  Exempt, and run in the end-to-end checks instead: the React components and hooks that wire
  that logic to Excalidraw (the `.tsx` files and `use*.ts`), and the two files that work only on
  Excalidraw's live page (`windowHooks.ts`, `images.ts`).
- **JVM tests** for the Java that decides on plain strings, without Android classes (87 tests,
  190,899 cases, run under a Turkish locale): a generated table of 15,840 navigations and 497 file
  paths that try to climb out, the shell's own check of a link's raw text over 2,160 ordinary links
  that must open and 300-odd hostile ones that must not, generated file names and links that must never reach the log, a
  scan that fails any log call that could carry a file's name, and the rules for which files may
  become the drawing's file, checked against a reference over random sequences, and the whole write of
  a save, on files in memory that change, vanish and fail partway. The update check
  runs against a local server standing in for GitHub (each answer, each failure, the size and time
  limits, an unfollowed redirect, and the exact request), and a scan fails the build if any code
  but the update check opens a connection or the drawing page's own code gains a way out.
- **End-to-end checks** (`./dev smoke`: 32 checks, 34 results) on a device or emulator: a
  drawing and its view survive a cold start, export embeds the fonts, Open with and saving back
  work, the system's Save dialog links the file and a restart keeps it, a file changed or deleted
  meanwhile is asked about and never overwritten silently, a file without write access or a stale launch never becomes the drawing's file, an emptied
  canvas is no file's drawing, the record kept on the device is one moment, a file picked after
  Excalibook restarted or reloaded is told, Back with the startup notice closes the notice, a narrow window keeps its controls inside it, the top row keeps one height at every width, the menu works by
  keyboard, a link on a shape and Help's link open in a new tab of the default browser, a file that fails partway never lands, the page survives night mode, display and
  font size, resizing and rotation without reloading, and the page reaches for no network. They run on an Android 17 emulator; the hand
  checks in [docs/TESTING.md](docs/TESTING.md) are walked on a Googlebook before a release is
  published.
- **CI**: the workflow in `.github/workflows/build.yml` runs the tests, the release build and the
  debug build on pull requests, in a clean Debian container with only the packages listed under
  Build it yourself.

**How this is built.** I'm a product manager who builds. I decide what each app does, how it
should feel, and what it leaves out. The code is written with AI coding agents that I direct,
inside a process I designed: every change has to pass unit tests, a license audit and an
independent review before it lands, and I check the result on real devices before anything
ships. This repo starts from a clean snapshot of my private working repo, and each change after
that is carried over as its own commit. I write about how the process works at
[jessejohnston.ai](https://jessejohnston.ai).

### What differs from Excalidraw

Excalibook keeps Excalidraw's editor and wording as upstream ships them. Where upstream behavior
is wrong for an offline app on a Googlebook, it changes, by a build-time patch
(`web/patches.ts`, each with its reason; the build stops if one no longer applies) or by
configuration:

- **Fonts load from the app.** Excalidraw's last-resort font download from a CDN points at the
  app's own files instead (patch).
- **No online library.** The library's Browse link and Publish item are gone, and the empty
  library's hint no longer points at them (patches; the hint is reworded in English only).
- **No web embeds.** The Web Embed tool is gone (patch), and pasted links stay links
  (`validateEmbeddable` off).
- **No collaboration key.** Excalidraw's package carries excalidraw.com's Firebase web key,
  which nothing in the editor reads; it is removed, and the build stops if a Google API key is
  in the page (patch; [SECURITY.md](SECURITY.md)).
- **No AI tools** (`aiEnabled` off). Live collaboration and share links need configuration the
  app never gives, so they never appear.
- **Help's links.** "Found an issue? Submit" opens this app's issues, not Excalidraw's tracker,
  and Excalidraw's blog and YouTube links are gone (patches). Excalidraw's documentation link
  stays and opens in the browser.
- **No Command palette item.** Excalidraw 0.18.1 doesn't export the palette itself, so its menu
  item and Ctrl+/ would open nothing.
- **The menu works by keyboard.** Its button gets a name for TalkBack, and Down and Up move
  through its items.
- **Open, Save and Save as are Excalibook's own.** Ctrl+O, Ctrl+S and Ctrl+Shift+S, and the
  menu's Open, Save and Save as, go through the system's dialogs, and Excalibook alone decides
  which file Ctrl+S writes to (Excalidraw 0.18.1's own Save as binding never fires).
- **The layout follows the window.** After a resize the page renders once more, so Excalidraw's
  switch between its compact and full layouts shows at once.
- **The theme and view are kept** across restarts, and the theme follows the system.

## Build it yourself

On a Googlebook's Linux terminal (Debian), or any Debian or Ubuntu machine:

```sh
sudo apt install aapt zipalign apksigner default-jdk-headless python3 python3-venv curl git
./build.sh fetch   # once: Android jars, Node, Liberation Sans, a Python venv
./build.sh         # the tests, then build/Excalibook.apk
./build.sh test    # only the tests
./build.sh debug   # build/Excalibook-debug.apk, with the test hooks ./dev uses
```

The build stops if a test fails, if the compiler or the typecheck warns, if a bundled part isn't
permissively licensed, if the APK asks for any permission but the update check's four, if the
drawing page loads anything from outside the app, if a release APK contains the debug
build's test hooks, or if a patch to Excalidraw no longer applies.
[docs/TESTING.md](docs/TESTING.md) covers the end-to-end checks.

### Signing a release

Without a key of your own, `./build.sh` signs with a test key, which is fine for trying the app.
Releases are built by `scripts/release.sh` from a clean checkout of an SSH-signed tag, signed with
the release key, and checked before anything is written: the certificate, the commit the APK
records, and that no test hooks are inside. [docs/RELEASING.md](docs/RELEASING.md) covers the
release key, the steps of a release, and building and signing your own with your own key.

## Roadmap

Likely next: a list of recent drawings, so going back to one doesn't start with finding its file.
No date, and no promise.

## Contributing

Bug reports, ideas and pull requests are welcome: [CONTRIBUTING.md](CONTRIBUTING.md) says how,
and [SECURITY.md](SECURITY.md) how to report a security problem privately.

## Licenses

- **Excalibook's own code** (the Android shell, the page around Excalidraw, the build tools and
  the patches) is under the [MIT License](LICENSE). That is Excalidraw's license, so the whole
  app reads as one license.
- **Excalidraw** is under the MIT License, Copyright (c) 2020 Excalidraw, with its dependencies
  under MIT, ISC, BSD, Apache-2.0 and CC0. Its font subsetting compiles in HarfBuzz (an older
  variant of the MIT License, with parts under MIT and ISC), woff2 and Brotli (both MIT), and
  pieces of the compiler that built them: Emscripten, libc++ and libc++abi (each MIT or NCSA),
  musl (MIT) and LLVM's compiler-rt (Apache-2.0 with the LLVM exception).
- **Fonts**: Excalidraw's fonts under the SIL Open Font License 1.1 and MIT. Excalibook ships
  Liberation Sans 2.1.5 (OFL) in place of the GPL Liberation Sans 1.05 in Excalidraw's package.
- **AndroidX WebKit** (Apache-2.0).

[`NOTICE`](NOTICE) and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) list every component
with its license; the app shows the full texts under **Settings, Open-source notices**, with
Excalibook's own license first.

## About

Excalibook is made by [Merriment Labs](https://merrimentlabs.com), a one-person Android studio
run by Jesse Johnston. Questions: [merrimentlabs.com/support/excalibook](https://merrimentlabs.com/support/excalibook)
or hello@merrimentlabs.com. It is not made or endorsed by Excalidraw: all the drawing power is Excalidraw's, and the Android
adaptation, and any bugs in it, are mine. If you like the editor, use
[excalidraw.com](https://excalidraw.com) and [star Excalidraw](https://github.com/excalidraw/excalidraw).
