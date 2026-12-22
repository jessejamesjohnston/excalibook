# Testing Excalibook

## Unit tests: `cd web && npm test`

Vitest under jsdom, with an in-memory IndexedDB, against Excalidraw as
published (`web/test/`). They cover the page's logic: the unsaved-changes
fingerprint (one table row per field, so dropping a field fails a test),
file names, the view kept across restarts, the drawing, images and library
in IndexedDB, what startup does with a stored drawing it can't read or
storage it can't use, autosave and its retries, Save as, the channel to
the app (incoming batches, saves back to a file and their failures,
questions), Settings (its rows, their order and icons, the notices pages, Escape a page at a
time), links out (`outbound.test.ts`), and the keyboard in Settings and the startup notice.

Which file the drawing belongs to has a test of its own,
`web/test/fileModel.test.ts`: seeded random sequences of 24 actions (1,500
in `npm test`; `MODEL_SEQUENCES` and `MODEL_SEED` run more). The actions
are what a person does and what finishes meanwhile: drawing, deleting some
or all, clearing, undo, redo, Open of two `plan.excalidraw` files in
different folders and of one Excalibook may not write, canceled dialogs,
Save as, Ctrl+S, writes and opened files and write-access answers arriving
later in any order, storage saves at any moment, restarts through the real
storage, a drawing that can't be read, Save a copy, Delete it, drops and
pastes whose name and content disagree, Excalidraw replacing the drawing
by itself, write access lost, a file moved and back, something else writing
a file. They run through the page's real
modules (file commands, link rules, channel, command queue, record keeper,
storage on an in-memory IndexedDB, kept copies) against a stand-in shell and
a stand-in canvas that reports changes after the fact as Excalidraw does,
and a small reference model (`web/test/fileModel.ts`) checks after every
step that Ctrl+S wrote without asking only to the file of the most recent
completed Open or Save of the drawing on the canvas, that no save replaced
content the page hadn't opened, saved or asked about, and that replacing
unsaved work asked. `web/test/wiring.test.tsx` runs the page's real hooks against a
stand-in editor: the keys and drops that reach those modules, the undo
history cleared on every replacement, and Back with a dialog open. `npm test`
fails below 95% of lines in `web/src/*.ts`. Exempt, as listed in
`web/vitest.config.ts`, and left to the smoke test below: the `.tsx`
components and the `use*.ts` hooks that wire that logic to Excalidraw's
component, and `windowHooks.ts` and `images.ts`, which work only on
Excalidraw's live page and canvas.

The contrast test (`web/test/contrast.test.ts`) reads the color tokens of
Excalibook's own dialogs from `web/src/app.css`, light and dark, and holds
text and link text to 4.5:1 and the focus ring to 3:1 (WCAG 2.2).
Excalidraw's own colors are upstream's.

The string-style test (`web/test/strings.test.ts`) reads every line of
the app's own text in `web/src/strings.ts` and `res/values/strings.xml`
(the licenses page's heading link and intro line, written by
`tools/notices.py`, follow the same rules by review), and
fails on a single sentence ending in a period (the tagline is the one
allowed exception), an ellipsis on anything but an "-ing" label, an em or
en dash, a semicolon join, UK spellings and uncontracted forms; a missing
serial comma prints a warning. Excalidraw's own wording is left as upstream
ships it and isn't checked.

## JVM tests: `./build.sh test`

The same command runs the page's typecheck and unit tests, then
`test/java` on a plain JVM against the Java that decides on plain strings,
without Android classes: which navigations load, are dropped, open in
another app or are refused (`Routes`: a generated table of every
combination of schemes, hosts, paths, frames and taps, both directions),
asset paths that climb out with `..`, and content types; the log's
redaction rules (`LogText`: generated names and URIs with a private marker
in every place, which must never come through) and a scan that fails any
log call adding anything but a fixed string and redacted values; the
save-back and read rules (`Upload`, `BoundedRead`, `TokenTable`, and `SaveWrite`, the whole write on files in memory); the bar
icon rule (`CanvasColor`); and that the shell's message names and limits
match `test/protocol.json`, which the page's tests check too. They run under
a Turkish locale, where a capital I lowercases to a dotless i, so a case
rule that follows the device's language fails (the table holds `MAILTO`,
`FILE` and `JAVASCRIPT`). Last, the
tools' own tests (`tools/test_wsframe.py`: the WebSocket framing the
DevTools helper uses; `tools/test_notices.py`: the license gate's lists of
packages inside Excalidraw's bundle and of the libraries compiled into its
WebAssembly modules). `./build.sh`
runs all of it before it builds, and stops on any compiler or typecheck
warning.

## Automated: `./dev smoke`

Needs the debug build installed (`./build.sh debug && ./dev install`).
Thirty-two checks, in the app's own WebView over DevTools and, for the
system's file dialogs and the app's own questions, through uiautomator. `persist` and `links`
report two results each, so a full run prints thirty-four. They leave the canvas as they found it and
delete their `xb-smoke*` files from Download. The harness is `tools/e2e.py`
(the runner and the editor's checks), `tools/file_checks.py` (the drawing's
file), `tools/session.py` (the page connection and test drawings),
`tools/device.py` (the log, the debug hooks, the test files and the
dialog) and `tools/devtools.py` (DevTools); `./dev smoke boot
saveback` runs only the checks named.

`./dev smoke` assumes a single-user device: its file checks read and delete
files under `/sdcard` as Android user 0, and its link check asks for user 0's
browser (`tools/e2e.py`). A Googlebook runs the app as Android user 10, so
five checks fail there for harness reasons, not app reasons.

Android's WebView fills in a control's checked state (`checkable`, `checked`) only while a
screen reader such as TalkBack runs. With none running, `uiautomator dump` shows
`checkable="false" checked="false"` for every checkbox and switch in the page, whatever its
state, so check the weekly switch's state with TalkBack on.

| Check | What it proves |
|---|---|
| boot | Excalidraw is up, the channel to Android exists; reports whether File System Access is on |
| persist | a drawing (shapes, arrow, text) and its view (a chosen theme, zoom, scroll position) survive `am force-stop` and a cold start |
| export | PNG and SVG export work, and the SVG embeds the font (fonts load from the app) |
| incoming | Open with a `.excalidraw` file replaces the canvas and takes the file's name |
| saveback | Ctrl+S, sent to the page over DevTools, writes the opened drawing back to its file; the check reads the file back |
| savefail | the drawing's file deleted while the drawing is open: Ctrl+S says the file can't be reached, and Cancel leaves the drawing and writes nothing |
| trashed | the drawing's file in the system's trash: Ctrl+S says the file can't be reached, and writes nothing there |
| readonly | a file opened without write access is not the drawing's file: Ctrl+S opens the Save dialog and writes nothing |
| restart | after a restart, a file whose write access Android didn't keep is never written: the drawing is back, and Ctrl+S says the file can't be reached |
| history | a file the app was started with opens on a fresh start, and not again when the same start comes back from Recents |
| emptied | select all and Delete, with real keys, leave no shape, and the drawing is no longer the opened file's |
| onemoment | a save forced in the instant after an Open replaces the drawing, before Excalidraw reports it, stores the new drawing with the new file (read back from IndexedDB) |
| killedpick | a file picked after Android closed Excalibook behind the Open dialog gets one toast saying Excalibook restarted and to open it again (read from the accessibility events) |
| crashedpick | the same after the page's renderer crashed behind the dialog (the debug hook `crash-renderer`): the toast says the drawing reloaded |
| noticeback | with the startup notice open (a stored drawing that can't be read), Back closes the notice and the window stays |
| saveas | Ctrl+S with no file opens the Save dialog in Download; after Save the toast names the file and its folder, and the next Ctrl+S writes without a dialog |
| resume | after a restart, the file saved through the dialog is the drawing's file again, and Ctrl+S writes to it without a dialog |
| changed | that file changed by something else while Excalibook was closed: Ctrl+S asks, Escape (as Cancel) leaves its bytes as they were, Replace writes the drawing, and the save after that asks nothing |
| gone | that file deleted while Excalibook was closed: the drawing is back, Ctrl+S says the file can't be reached, and Save as makes a new one |
| unfiled | the drawing's file changed, or was taken away with its write access, and no Ctrl+S since: another drawing arriving asks before it replaces the canvas, also after a restart; with the file as it was, nothing is asked |
| savegate | a Save dialog answer Excalibook may not write to (the debug hook `deny-write`) writes nothing and links nothing |
| toasts | what a failed save says is drawn over Excalidraw's Help, and in Settings' message bar while Settings is open |
| narrow | the page resized to 560x372 while open switches to Excalidraw's compact layout with the controls it shows inside the window (the compact layout has no zoom buttons), and back to the full toolbar when wide again |
| toprow | the menu button, the toolbar, the gear and Library measured at fifteen window sizes, light and dark, right to left, and with the Library panel open: one height, one center line, nothing past the window's edge |
| rtl | with the app's own UI right to left, the English sentences in Settings end with their period, at the right edge |
| keys | the main menu's button has a name, Enter opens the menu and Down moves into it; Help's issue link is this app's |
| links | a link on a shape and Help's link each open one new tab in the default browser, and the editor stays |
| library | Open with a `.excalidrawlib` file adds its items to the library |
| image | a shared PNG lands on the canvas as an image |
| partway | a file whose reading fails partway (the debug hook `break-next-read`) is logged and never lands on the canvas |
| inplace | night mode, display size, font size, screen size and rotation change while the page stays the same page (no reload) |
| offline | no `blocked network request` and no `no such file in the app` lines in the log |

## Results

Each release's results (the smoke test on a Googlebook and an emulator, and
the hands-on list below) are recorded in its release notes.

DevTools screenshots (`python3 tools/devtools.py shot FILE`) don't include
Excalidraw's canvas (it is GPU-composited); the page around it shows. To see
the drawing itself, dump the canvas:
`./dev eval "document.querySelector('canvas.static').toDataURL()"`.
`./dev shot FILE.png` takes the device's real screen.

## By hand on a Googlebook

These need a person: system pickers, the keyboard and trackpad, and Files.

1. **Draw.** Open Excalibook from the launcher. Draw a rectangle (2), an
   arrow (5) and some text (8, then click). Text is hand-drawn (Excalifont).
2. **Keep.** Close the window, open it again: the drawing is still there.
3. **Save.** Ctrl+S. The Save dialog opens in Download with the name filled
   in. Save: a toast names the file and its folder (`Saved to "plan.excalidraw"
   in Download`). Change something, Ctrl+S again: no dialog, the same toast.
   The window title shows the file name.
4. **Open.** Menu > Reset the canvas, then Ctrl+O and pick the file you saved.
   Change it and Ctrl+S: saved to the same file, no dialog.
5. **Open from Files.** In Files, go to the Googlebook's own storage > Download
   (not the Downloads shortcut; see DESIGN.md "Open with") and open the
   saved `.excalidraw` file. The first time, choose Excalibook and
   **Always**; after that `.excalidraw` files open straight in Excalibook.
   Other unknown files (a `.bin`, a `.json`) don't list Excalibook at all.
   Change the drawing and press Ctrl+S: it saves back to that file.
6. **Reopen.** With that file open and unchanged, open it again from Files:
   it just reloads, no question. Change something, open it again: it asks
   "Reopen…? The changes you made since you last saved it will be lost."
   Cancel keeps your changes. Save, open it again: no question.
   Then change the file from outside (save over it from another app, or `echo >> file` in the Linux
   terminal), change the drawing and press Ctrl+S: "Replace…?" asks first. Cancel leaves the file
   alone. Delete the file in Files and press Ctrl+S: "Can't save to…" offers Save as.
7. **Export.** Ctrl+Shift+E: PNG, SVG and Copy to clipboard. Paste the PNG
   into another app (Docs, Keep) to check the clipboard. Export a PNG with
   **Embed scene** on (saved as `name.excalidraw.png`), then open it from
   Files: it comes back as an editable drawing, not a flat image.
8. **Window.** Resize the window and move it between displays: the drawing
   doesn't reload. Toggle dark mode (Shift+Alt+D): the caption bar follows.
9. **Escape and Back.** With nothing selected, press Escape a few times: the
   window stays open. Open the menu (or Export, or the library) and use the
   Back gesture: it closes that first. Back again closes the window.
10. **Pen and touch**, if you use them: draw with the free-draw tool (7).
11. **Links.** Add a link to a shape (Ctrl+K), click it: it opens in Chrome.
12. **Updates.** Settings (Ctrl+comma), Check for updates: the line reads "Checking GitHub…",
    then the bar at the bottom answers (before the first release: "No release is published yet").
    Turn on the switch: the sentence about notifications shows with Not now and Continue, and
    Android asks only after Continue. Refuse twice: the note with Open Settings appears. The
    switch never starts a check; the row never flips the switch. Contact opens an email with the
    subject "Excalibook <version>".
13. **The page stays offline.** First the control: in Chrome on the same Googlebook and network,
    run the probes below in a page's console and see each succeed (the fetch answers, the
    WebSockets open, the peer connection gathers a `srflx` candidate). A probe that fails in Chrome
    proves nothing about Excalibook; fix the network first. Then in Excalibook (debug build, `./dev`
    attached to the page's DevTools), in the editor's console and again inside a same-origin
    iframe (`const f = document.body.appendChild(document.createElement("iframe"))`, then run each
    probe through `f.contentWindow`):
    - `fetch("https://example.com")` fails, and the log shows `blocked network request`;
    - `new WebSocket("wss://echo.websocket.org")` and `new WebSocket("ws://echo.websocket.org")`
      throw (the constructor is gone) or fire only an error event;
    - `typeof RTCPeerConnection`, `typeof webkitRTCPeerConnection` and `typeof RTCDataChannel`
      are `"undefined"`; if one isn't, an `RTCPeerConnection` with
      `iceServers: [{urls: "stun:stun.l.google.com:19302"}]` must gather no `srflx` candidate;
    - `typeof EventSource` and `typeof navigator.sendBeacon` are `"undefined"`.
    Then again with a frame made from markup: `const d = document.body.appendChild(document.createElement("div"));
    d.innerHTML = "<iframe></iframe>"; const g = d.querySelector("iframe");` and every probe
    through `g.contentWindow`, and once more with a frame made inside that frame
    (`g.contentDocument.body.innerHTML = "<iframe></iframe>"`).
    Record each result, pass or fail. If a WebRTC entry point survives (in the iframe, say), the
    remedy is to remove it there too before any page script runs; a Content Security Policy
    does not stop WebRTC.

Then clean up: delete the test files you made in Download (or keep them).

## Building for a device

The end-to-end checks and most of `./dev` need the debug build, which has
the test hooks; the release build has none (`./build.sh` checks).

```sh
./build.sh debug                          # build/Excalibook-debug.apk
./dev install                             # the Googlebook, from its Linux terminal (or an adb wrapper first on PATH)
ADB_SERIAL=emulator-5582 ./dev install    # an emulator
```
