# Excalibook design

## What it is

Excalidraw's editor, the `@excalidraw/excalidraw` React component (MIT), in an
Android app for Googlebooks. The drawing page works offline, the shell's update check being the
app's only request, and
no native code, so one APK runs on Intel and Snapdragon. The Android shell
is Java with no Gradle, a WebView
serving the page from the APK's assets on `https://appassets.androidplatform.net`,
and a WebMessageListener channel between the page and the activity.

## Why a component, not excalidraw.com's app

The excalidraw.com app (`excalidraw-app/` upstream) is the component plus
Firebase collaboration, share links, the AI backend, Sentry and a service
worker. Each of those needs a server. Building on the component means that
code is never in the APK, so nothing has to be stripped out afterward. The
app adds the parts the component leaves to its host:

| Need | Where |
|---|---|
| Keep the drawing across restarts | `web/src/storage.ts`: scene JSON and the images it uses in IndexedDB, one transaction per save, saves queued in order; written 300 ms after each change and when the page is hidden. A failed save keeps its snapshot and retries every 5 s (one toast per failure streak). Unused images are deleted in the same transaction. Nothing is saved until the stored drawing is back on the canvas (`restore.ts`). A stored drawing that was read and isn't one is moved to `scene-unreadable-<time>` first, and offered at every launch until Save a copy writes it, with its images (no image is deleted while one is kept). Storage that can't be read is retried; if it stays unreadable, or the move fails, autosave stays off for the session and the user is told. The view (theme, zoom, scroll, and the drawing's name; `view.ts`) is kept beside the scene in the same transaction, because Excalidraw's file format leaves it out; a theme that matched the system follows the system at the next launch, one picked by hand stays |
| The library (reusable shapes) | `storage.ts` `libraryAdapter`, through `useHandleLibrary` |
| Open with / Share | `EditorActivity` → `FileInbox` (each file read whole on the file thread) → chunks over the channel → `web/src/android.ts` → `fileCommands.ts` |
| Menu, welcome screen and Settings | `AppMenu.tsx`: Excalidraw's own items, minus Socials, collaboration and the Command palette (not exported by Excalidraw), plus Save as and Settings, and the gear beside the Library button. `Settings.tsx` (with `settingsRows.ts` and `icons.tsx`): a full page holding only the About block, built like the About block of Merriment Labs' other apps (rows, order, Material Symbols icons, Figtree, 3px focus ring), with Open-source notices and the license as pages of their own, and the two-target Check for updates row (`UpdatesRow.tsx`) with its message bar (`MessageBar.tsx`). Ctrl+comma opens it (`windowHooks.ts`) |
| Embedded web content | `embedded.ts`: iframe and embeddable elements become plain rectangles (links kept) wherever a drawing or library enters: `loadFile.ts`, `restore.ts`, `storage.ts` (the library), Excalidraw's `onPaste`, and a backstop in `App.tsx`'s onChange |
| Links out | `outbound.ts` (with `useLinks.ts`): Excalidraw's `onLinkOpen`, every anchor and `window.open` go through one route decision; web and mail links reach the shell as `link.open`, which applies `Routes.outbound` and opens the default browser by package in a new tab |
| Window caption color | `android.ts reportColor` → `WindowTint.report` |

## Network: none for the page, enforced four ways; one request for the shell

The APK holds INTERNET, POST_NOTIFICATIONS, RECEIVE_BOOT_COMPLETED and ACCESS_NETWORK_STATE for the update check
(Settings, About) and no other permission (`tools/apk_check.py`). The check
is the shell's: `UpdateCheck` makes one GET to GitHub's latest-release address for this repo,
`Updates` and `UpdateJob` keep the opt-in weekly schedule and its notification, and the page only
sends `update.*` and `notify.*` messages with no address in them (`UpdatesRow.tsx`). The page:

1. `PageHost` sets `setBlockNetworkLoads(true)` on the page's web view and its service worker.
   `OfflineTest` fails the build if that goes, if any code but `UpdateCheck` opens a connection,
   or if the page's own code gains `fetch`, a socket or a beacon to anywhere but its notices file.
2. `Gatekeeper.shouldInterceptRequest` serves the app's origin from
   assets and answers every other http(s) URL with a 403 plus a log line
   (`blocked network request`). `./dev smoke` fails on that line.
3. Network UI is removed at build time by patches in `web/patches.ts`
   (the font CDN fallback, the library's Browse link and Publish item, and the
   empty-library hint that pointed at them) and in `App.tsx` (`aiEnabled`
   false, `validateEmbeddable` false; the web-embed tool is removed by a patch). Each
   patch must match exactly as many times as declared, or the build stops. One more patch
   removes excalidraw.com's Firebase web key, which Excalidraw's package carries but never
   reads, and the build stops if any Google API key is in the page.
4. The channels request interception never sees are closed twice (`PageGuards`). Every response
   the app serves carries a Content Security Policy that keeps connections, frames, form posts and
   loads on the app's origin. And a script that `PageHost` runs before any page script
   (`web/public/page-guards.js`) removes the WebRTC entry points, which no policy governs, and
   WebSocket, EventSource, WebTransport and `sendBeacon`, from the editor's window and from the
   frames the page creates; `tools/offline_check.py` fails the build if the built page uses one of
   them. Both are defense in depth, not a formal guarantee (SECURITY.md says what they don't cover).

Links in drawings and in Help go to the browser (`shouldOverrideUrlLoading`).
Only web and mail links leave the app, and a link fired from a frame inside
a drawing needs a tap. A main-frame navigation to any other page of the
app's own origin is ignored, so the window always shows the editor (the
pages inside Settings are drawn by the page itself). These decisions, the asset for a path (`..` refused) and
content types live in `Routes.java`, on plain strings, so `test/java`
checks them on a plain JVM.

## Files

Excalibook is for Googlebooks, which run Android 17 (API 37), and that is
its minimum. Excalidraw saves and opens through browser-fs-access, which
uses File System Access (`showSaveFilePicker`, `showOpenFilePicker`).
Android 17 gave WebView's file chooser a save mode
(`FileChooserParams.MODE_SAVE`), so `showSaveFilePicker` opens DocumentsUI's
Save dialog (CREATE_DOCUMENT); WebView leaves the suggested name out of the
intent (it is the chooser's file name hint), so `Pickers` adds it as EXTRA_TITLE and starts the dialog
in Download. Ctrl+S on a drawing opened or saved this way writes back to the
same file with no dialog. (Before Android 17 every save picker failed at
once with AbortError, which is why earlier versions are not supported.)

Open with and Share deliver files as batches (begin, header and chunks per
file, end), each batch one job on the io thread, and the page handles batches
one at a time, only after the stored drawing is restored (so a cold-start
Open with can't be overwritten by it). Files over 100 MB are refused.
Everything the page sends as bytes (saves back to a file) goes
through one queue in `android.ts`, since the activity writes chunks to
the transfer that is open; a save back's end marker carries its token.

A save that fails is shown, not only logged (Excalidraw itself only logs
it). For a file opened with Excalibook, the activity answers
`writeback.done` with `ok` and `damaged` (whether putting the old bytes
back also failed); the reason goes only to the log, and the page words the
message. Saves through Android's own file handles are reported by the
wrapper in `clean.ts`, at whichever step fails.

Open with: `.excalidraw` files have no Android MIME type, so Files calls
them `application/octet-stream`. Excalibook matches them by name instead:
a VIEW filter on any type with `pathSuffix` `.excalidraw`, `.excalidrawlib`,
`.excalidraw.png` and `.excalidraw.svg` (API 31+). It never claims
octet-stream or JSON in general, so it isn't offered for other unknown files,
and "Always" makes it the default for those names only (Android saves the
matched suffix with the preference; checked on the API 37 emulator).
The limit: a name can only be matched when the link carries it. Files'
device-storage folders do (`.../document/primary:Download/x.excalidraw`);
its Downloads and Recent views hand over `.../document/msf:39`, a MediaStore
id with no name, and a generic type, so Excalibook isn't offered there. A
file that turns out not to be a drawing, library or image gets a toast.

Every way a drawing arrives goes through one path (`fileCommands.ts
receive`): Open with and Share from the shell, and Ctrl+O, the menu's and
welcome screen's Open, and every dropped or pasted file from the page
(`useFileCommands.ts`, which takes them before Excalidraw's own handlers,
since those replace the canvas without asking). What a file is, its first
bytes decide (`sniff.ts`), never its name or declared type: a PNG with a
drawing inside called `photo.jpg` is read as a PNG and asks before it
replaces anything. Plain images go on the canvas, at the middle of the view.
A pasted picture is always placed as a picture, even with a drawing inside,
as Excalidraw's own Paste (its context menu) places it; a paste into a text
field stays in the field. A drawing read out of an image export opens
unlinked: Excalidraw doesn't save over images either, so Ctrl+S asks where
to save, suggesting the name with `.excalidraw`. What Excalidraw's loader did
decides it: only a file whose own text is the drawing can become its file. Drops and pastes with no
file in them (text, shapes, library items) stay Excalidraw's.

Replacing the canvas: an arriving drawing replaces it without asking when
the canvas is empty or matches its fingerprint at its last completed Open
or Save (`clean.ts` fingerprints content only: it leaves out version
counters and the text sizes Excalidraw recomputes when fonts load), kept in
the drawing's record. Otherwise the page asks first: "Reopen…" only for the
very file the drawing is linked to (same address), "Open…" for any other,
even one with the same name.

Saving back: a file handed over with write access gets a token (the
page's `TokenTable` keeps its URI under it), and Ctrl+S sends the drawing's
bytes with that token (`android.ts saveBack`); `Upload` checks the save is
whole and its own, and `WriteBack` writes it in one go with mode "wt"
(truncate). The file's current bytes are read first; if the write fails they
are written back. Those bytes are also how a save knows what it replaces: the shell
hashes them (`SaveWrite`) and writes only when they are the version the page last opened or
saved, which the page keeps with the link and sends with every save. A file changed since by
another app, a sync or another device is asked about ("Replace…", with Cancel focused), and never
written over silently; the hash is compared on every save, not only the first after a restart,
since the bytes are in hand anyway. Size and modified time aren't used: providers
leave them out or round them, and the content is the thing that would be lost. If a save back fails while the canvas is still that drawing,
the page drops its link to the file, so the next Ctrl+S asks where to save. A file that is gone
or closed to Excalibook is different: the link stays, unwritten, and Ctrl+S tries it again, then
says the file can't be reached and offers Save as. Before another drawing replaces a saved one, the
page looks at the saved one's file the same way (`file.check`), and asks when it doesn't hold the
drawing any more. Without write
access, Save asks where to save. The save dialog
starts in Download (`EXTRA_INITIAL_URI`).

The drawing's file (`drawingFile.ts` for the rules, `fileCommands.ts`
for Open, Ctrl+S, Save as, arriving files and the restart, `DrawingFiles`
and `Pickers` on the shell's side): a link is made only by a completed
Open or Save of the drawing, only for a file Excalibook may write, and is
stored inside the drawing's own record (`excalibookFile` in the stored
scene, same write). It goes with the drawing whenever the canvas stops
being it: replaced (the undo history starts again), emptied, or set aside
because it couldn't be read. Open and Save as are the page's requests by
one-use id (`pick.open`, `pick.save`); the shell answers only that id,
from the dialog opened with its own request code, and nothing is matched by
name. After a restart the page asks write access back by the file's address
(`file.resume`); the shell gives a token only for a kept (persisted) grant
to a file the provider still finds. The Open and Save dialogs offer
persisted grants; Files' Open with doesn't (checked on the API 37
emulator), so after a restart Ctrl+S on a drawing opened from Files says Excalibook no longer has
access to the file and asks where to save, suggesting its name. "Saved" is the drawing's fingerprint at its
last completed Open or Save, in the same record; Save a copy and exports
change nothing. Excalidraw's own file handle, Save to file and export
"Save to disk" aren't used, so nothing else can decide where Ctrl+S goes.

Things that finish later carry the drawing's generation (`drawingFile.ts`),
which changes whenever the canvas stops being the drawing: a Save as or a
save back still writing, and the answer about write access after a
restart, change nothing when it has moved on. Save as takes the drawing
before the write, and what it links as saved is what was written. The
record kept on the device is one moment (`recordKeeper.ts`): autosave reads
the scene from Excalidraw and the record together when it writes, never a
scene from one moment with a record from another.

A backstop for routes the page can't see (Excalidraw loading a drawing by
itself, a future version's new route): whenever a
drawing with shapes is followed by one that shares no shape with it, the
drawing counts as replaced, its link goes and Ctrl+S asks. This errs toward
asking. Ordinary editing (adding, deleting some, undo and redo, moving or
duplicating everything) always keeps a shape in common, and the page's own
replacements tell the rules the new shapes first, so they aren't counted
twice. A linked drawing that is empty has no shapes to compare, so a load
onto it isn't caught; there the file holds nothing to lose.

`test/fileModel.test.ts` checks all of it against a reference model, with
the writes, the opened file's arrival, the write-access answer and the
storage saves interleaved with drawing, clearing and dropping in every
order.

## Fonts and licenses

`window.EXCALIDRAW_ASSET_PATH = "/"` makes Excalidraw load its fonts from the
app. `tools/fonts.py` copies them into the assets, swaps Liberation Sans 1.05
(GPL-2.0 with a font exception) for Liberation Sans 2.1.5 (OFL, same metrics),
and writes `fonts/ui-fonts.css`, the Excalifont faces for the UI's hand-drawn
hints, built from each subset file's cmap.

`fonts.py` also checks every font file: its family name must match its
folder's entry in `licenses/fonts.json`, nothing may sit outside a listed
folder, and every Liberation file must be 2.x.

`tools/notices.py` reads the list of modules the build actually contains
(`web/dist/.modules.json`, from a Vite plugin) and fails the build on any
license outside MIT, ISC, BSD, Apache-2.0, 0BSD, CC0, Zlib, OFL and similar
permissive licenses, or on a package with no license text; fonts Vite emits next
to the scripts are matched to their families too. SPDX
expressions are parsed with their parentheses (a self-test of tricky cases
runs every build). AndroidX WebKit, the one Java library, is listed too, and so are the two
packages whose WebAssembly modules Excalidraw's bundle carries inside its own files (its font
subsetting): the gate finds them by the banner Excalidraw's build writes before each, and fails
on a package or a version it holds no license text for. Packages whose
npm release has no license file get the text from `licenses/texts/`. It
writes `THIRD_PARTY_NOTICES.md` and `licenses.json`, which Settings' Open-source notices shows
with Excalibook's own notice and license first.

## Android details

- `launchMode="singleTask"`, `configChanges` for every resize-related change:
  resizing or moving the window between displays never reloads the page.
- Below 730 px wide (or 500 px tall and under 1000 px wide) Excalidraw uses
  its compact layout. In 0.18.1 it shows a layout change only at its next
  render, so `windowHooks.ts` renders once more after each resize; without that, a
  window made narrow kept the full toolbar running off its edge.
- Escape always goes to the page (`dispatchKeyEvent`). Android would
  otherwise turn an unhandled Escape into Back and close the window.
- Back closes what's open first: the page reports whether a dialog, menu,
  popup, sidebar or Settings is open (`reportOverlay`), and while one is,
  EditorActivity holds an OnBackInvokedCallback that calls
  `excalibookApp.back()`. With nothing open, Back closes the window.
  Excalidraw's own dialogs that live outside its scene state (Clear
  canvas's question) are found in the document (`overlays.ts`) and closed
  with Escape.
- Text size: the WebView's text zoom is pinned to 100%, because the system
  font size would scale only the text and not Excalidraw's fixed-size
  layout (at 200% the toolbar's hints, the welcome screen and the zoom
  controls overlap). Display size scales everything evenly and works; the
  README states the exception. The app's own text (Settings, notices, the
  startup notice, the message bar) follows the font size: the shell sends
  it (`text.scale`) and app.css multiplies those sizes by `--xb-font-scale`.
- `window.confirm`/`alert` are AlertDialogs, without WebView's
  "The page at … says" heading.
- If the renderer dies (a huge drawing), the WebView is replaced and the
  drawing comes back from IndexedDB. Everything that belonged to the old
  page (its channel, tokens, a save in progress) lives in one `Page`
  object, which is dropped whole; a pending picker is dropped and Back's
  state reset with it.
- Files that arrive are read whole before their header is sent
  (`BoundedRead`), so a file that fails partway never reaches the page. The
  page would also drop a file marked `open.failed`, the other way the spec
  allows; this shell never sends that message.
- The splash screen Android draws before any app code runs takes the
  canvas's last color, light or dark (`setSplashScreenTheme`), so a dark
  drawing doesn't open with a white flash.
- Logs never name a user's files: a log is public the moment someone
  attaches it to an issue. File names are reduced to a known extension,
  URIs to their provider, exceptions to their type (`LogText.java`).
  `AppLog` takes only a fixed message and `LogValue`s (numbers, booleans,
  redacted text), and `LogCallScanTest` fails the build on a log call that
  adds anything else.
- Test hooks exist only in the debug build (`./build.sh debug`, which
  compiles `debug/` instead of `release/`): adb broadcasts (shell-only,
  guarded by `android.permission.DUMP`, action `<package>.TEST_HOOK`, extra
  `command`: web-debugging, open-test-file, deny-write, break-next-read, reload-page,
  crash-renderer, report-state, report-bounds), WebView debugging, and the page's
  `window.excalibookApp.api` for tools/e2e.py. `tools/apk_check.py`
  fails a release build that contains any of them.
