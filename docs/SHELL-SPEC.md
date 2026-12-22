# Excalibook's Android shell: what it must do

This is the specification for the Android side of Excalibook: the app that hosts the editor page
and connects it to Android. It says what the shell must do and what it must never do, and it is
kept up to date with the shell as built: where the spec left a choice, the choice made is written
here (section 15).

Terms used throughout:

- **The page** is the web app under `web/` (Excalidraw's editor and the code around it), built by
  Vite into static files. It is not part of the shell, except the page's bridge module (section 5).
- **The shell** is everything else in the APK: the window, the web view that shows the page, file
  handling, dialogs, and the build that produces the APK.
- **Must** is a requirement. **Should** is a strong default that can be broken for a reason
  written down where a reader finds it.
- Names in `code font` in sections 4 to 6, 11 and 12 are an interface. The page, its unit tests
  and the end-to-end checks rely on them; changing one means changing all three in one change.

## 1. The app as Android sees it

1. Package `com.merrimentlabs.excalibook`. Minimum and target API level 37 (Android 17). Version
   name and code live in one place, the manifest, and the build passes the version name to the
   page.
2. **Four permissions, for the update check only.** INTERNET (its one request, made by the shell,
   never the page), POST_NOTIFICATIONS (the weekly check's notice), RECEIVE_BOOT_COMPLETED (its
   job surviving a restart) and ACCESS_NETWORK_STATE (its job waiting for a connection). The build fails if the APK requests any other (section 13). The
   page's web view blocks network loads (section 2.5), every response carries the Content Security
   Policy in `PageGuards.POLICY`, and a document-start script (`web/public/page-guards.js`)
   removes the WebRTC, WebSocket, EventSource, WebTransport and `sendBeacon` entry points before
   any page script runs, and from each frame window the page creates or reaches.
3. **No native code.** One APK runs on x86_64 and arm64 Googlebooks. The build fails on any
   native library in the APK.
4. The code is Java. The only library inside the APK is AndroidX WebKit (Apache-2.0), at a pinned
   version; adding another needs the owner's approval and a line in the license list.
5. App data is not backed up (backup disabled), as the README promises.
6. The app asks Android for a large heap: a drawing with many images is held in memory whole.
7. **One window.** The activity is the launcher entry, is resizable, and exists once: a file
   opened while Excalibook runs goes to the running window, not a second one.
8. The page never reloads and the window never restarts because of anything the person or the
   system does to the window or the device's settings: resizing, moving to another display,
   rotating, attaching or detaching a keyboard, switching light and dark, changing display size,
   font size, language or text direction. (Each one is handled in place.)
9. In desktop windowing the window can't be made smaller than 560 by 420 dp. Its default size is
   1040 by 700 dp, which opens comfortably on a 13-inch Googlebook.
10. App name `Excalibook`. The icon is adaptive and uses Excalibook's own artwork: the white
    hand-drawn box and arrow on purple `#6965DB`, with a monochrome version for themed icons. The
    adaptive-icon wrapper (`res/mipmap-anydpi/ic_launcher.xml`) uses the artwork for both layers.

### Which files Android offers to Excalibook

11. **Open with, by name.** VIEW and EDIT on `content:` URIs whose path ends in `.excalidraw`,
    `.excalidrawlib`, `.excalidraw.png` or `.excalidraw.svg`, for any MIME type, categories
    DEFAULT and BROWSABLE. Android has no MIME type for these files and Files hands them over as
    `application/octet-stream`; matching the name ending (available from API 31) claims only
    Excalidraw's own files.
12. **Open with, by type.** VIEW and EDIT on `content:` URIs of type
    `application/vnd.excalidraw+json` and `application/vnd.excalidrawlib+json`, for a provider
    that knows those types.
13. **Share.** SEND and SEND_MULTIPLE for `image/*` and the two Excalidraw types above.
14. Excalibook must **never** register for `application/octet-stream`, `application/json`,
    `text/plain` or `*/*` without a name ending. Choosing "Always" for a `.excalidraw` file must
    make Excalibook the default for those names only.
15. Known limit, to keep in the docs: a provider whose URIs don't end in the file name (Files'
    Downloads and Recent views hand over MediaStore ids) can't be matched by name, so Excalibook
    isn't offered there.

### The update check (Settings, About)

The app's one network request, made by the shell, never the page:
- `UpdateCheck`: one GET to `https://api.github.com/repos/jessejamesjohnston/excalibook/releases/latest`
  with only `Accept` and a `User-Agent` of `Excalibook`; no redirect followed; at most 64 KiB read;
  15 s to connect and for each read, no read started after 30 s, so about 45 s at most plus the
  name lookup, which no timeout bounds; only `tag_name` read, and shown only as a plain version number. Outcomes: newer,
  latest, no release (404), offline, failed. The JVM tests run it against a local server.
- `Updates`, `UpdateJob`, `UpdateReschedule`: the weekly switch (off by default) in the app's own
  preferences; a persisted periodic job (7 days, battery not low) scheduled only while it is on and
  canceled when it is turned off, put back in line at every start and after an update of the app;
  one IMPORTANCE_LOW notification per new version, tapping it opens the release page in the
  default browser (`Links.browserIntent`). The decisions are `UpdateRules`', tested on plain values.
- Notifications are asked for only from the page's Continue (section 4, `notify.ask`), and only
  when Android would still ask; the answer comes back as `update.state`. The shell keeps whether
  the page's sentence is owed (`UpdateRules.askOwed`): turning the switch on owes it, Not now
  (`notify.notnow`) or Continue answers it, so a sentence left unanswered shows again on the next
  visit. The weekly job asks GitHub nothing while no notification could show, the "App updates"
  channel blocked included, and a scheduler failure is logged, never thrown (`UpdateRules.apply`).

## 2. Serving the page

1. The page is served from the APK's assets on the origin `https://appassets.androidplatform.net`
   (Android's reserved host for app assets). The page's entry is `/`. Nothing else is ever loaded
   as the top page.
2. **What is served:** the files the page build produced, at the paths the build gave them. A path
   ending in `/` serves that folder's `index.html`. A path containing `..` is refused with 404. A
   path with no file is answered 404 and logged with the words `no such file in the app` and the redacted
   name of section 10 (the end-to-end check looks for those words).
3. **Content types**, by extension, case-insensitive:

   | Extension | Type |
   |---|---|
   | css | `text/css` |
   | html | `text/html` |
   | ico | `image/x-icon` |
   | js, mjs | `text/javascript` |
   | json | `application/json` |
   | png | `image/png` |
   | svg | `image/svg+xml` |
   | ttf, woff, woff2 | `font/ttf`, `font/woff`, `font/woff2` |
   | txt | `text/plain` |
   | wasm | `application/wasm` |
   | anything else | `application/octet-stream` |

   Text types (`text/*`, JavaScript, JSON, XML) declare UTF-8.
4. **Every response** carries `X-Content-Type-Options: nosniff`, `Cache-Control: no-cache`, and
   `Access-Control-Allow-Origin` set to the origin above (Excalidraw's export fetches the app's
   fonts to embed them in SVG files).
5. **Anything outside the app is refused.** Every other `http:` or `https:` request (any host, any
   frame) is answered 403 with a short plain-text body, and logged with the words `blocked network
   request`, the scheme and whether the host is the app's or another (never the host itself). The web view also blocks network loads, so a load
   the interception doesn't see fails too; the answer keeps the page from waiting and the log line lets the end-to-end check prove nothing
   reached out. `data:` and `blob:` URLs stay with the page.
6. **What the page may and may not do in the web view:**
   - It runs scripts and keeps data in IndexedDB and local storage.
   - It can't read the device's files or content providers directly; files reach it only through
     section 6 and the pickers of section 12.
   - It never loads plain-http content, and it can't open extra windows.
   - The web view never zooms the page on its own (no pinch zoom, no zoom buttons) and never
     recolors it for dark mode: Excalidraw zooms the canvas and has its own dark theme.
   - The system font size doesn't scale Excalidraw's text (the text zoom stays 100%). Excalidraw's
     toolbar and hints are fixed-size and overlap at 200%; the README states the exception and
     points to Display size. The app's own text follows it: `text.scale` at ready and after every
     configuration change.
7. The page's camera and microphone requests are denied. The page's own service worker
   registration is refused by the page itself; the shell needs no service worker support.
8. The page's title becomes the window and task title when it is not empty and doesn't look like
   a URL.
9. The page's console goes to the log only in a debug build with DevTools turned on (section 11),
   never in a release build.

### Navigation: where links go

10. The window only ever shows the editor (`/` or `/index.html` on the app's origin). A
    main-frame navigation to any other page of the app's origin is dropped, so the editor stays,
    and logged with its scheme and host kind only ("https to app").
11. The app's own pages may load in a frame inside the page (none does today: Settings draws its
    pages itself, from `/licenses.json`).
12. The page opens links itself and never navigates for one (`web/src/outbound.ts`): Excalidraw's
    `onLinkOpen` (a link on a shape), every anchor (Help, Settings) and `window.open` go through one
    route decision. A web or mail link is sent as `link.open` (section 4); a link to a shape in the
    drawing scrolls to it; anything else gets the toast "This link can't be opened".
    The shell is the authority and checks the link's raw text (`Routes.outbound`, with
    `java.net.URI`): `http:` and `https:` open only with a host other than the app's and no user
    info (`https://google.com@evil.example/` reads as another site); `mailto:` opens reduced to its
    address, `subject` and `body` (never `attach`, `cc`, `bcc` or any other field; a subject or
    body whose percent-decoded text holds `&` is dropped, and an address whose decoded text holds
    `&` or `?` refuses the link, against a mail app that decodes a second time); a link with a
    control, format or whitespace character or a backslash, or any other scheme, is refused. A
    refused link is logged and the person sees "This link can't be opened" (resource
    `link_refused`) once.
13. A web link opens in a new tab of the default browser: the shell asks which app opens a plain
    `https://` link with no site in it (browsers answer; apps that claim a site's links name their
    sites), sends the VIEW intent (BROWSABLE) to that package, and leaves the choice to Android when
    no default is set. A `mailto:` link opens the mail app.
14. As a backstop, a navigation the page didn't stop follows the same schemes: `http:`, `https:`
    and `mailto:` open as above when the navigation is in the main frame or comes from a real tap
    or key press (an embedded frame in a drawing that navigates by itself is refused: opening a
    drawing must not launch other apps), through the same raw-text check; every other scheme
    (`intent:`, `file:`, `content:`, `javascript:`, custom schemes), and `http:` on the app's own
    host, is refused and logged with its scheme and host kind only, with the same toast when the
    person started it (the main frame or a tap or key).
15. If no app can open a link, the person sees the toast "Couldn't open the link. No app on this
    device opens it" (resource `link_no_handler`).
16. These decisions are made on the URL's parts as plain strings (scheme, host, path, whether the
    main frame, whether a gesture), so that a JVM test can check them without Android (section 14).

## 3. Layout, window and system bar colors

1. The page is laid out inside the system bars, the caption bar and any display cutout: the
   caption bar's buttons never cover Excalidraw's menu or toolbar.
2. **The window takes the canvas's color.** The window background, the area behind the caption
   bar, the task's color in recents and the status and navigation bar colors are all set to the
   color the page last reported (`theme` message, section 4). The caption bar's own background is
   transparent so that color shows through.
3. Bar icons are dark on a light color and light on a dark one; the line is a relative luminance
   of 0.5.
4. The last reported color is kept in private storage, so the next launch opens in it before the
   page has loaded. On the very first launch, before any report, the window uses the system
   theme's canvas color: `#FFFFFF` in light mode and `#121212` in dark mode.
5. The app theme follows the system's light and dark setting (a DayNight theme), so the page's
   `prefers-color-scheme` matches the system and a first drawing opens in the system's theme. No
   action bar, no title bar.

## 4. The channel between the page and the shell

The shell injects one message channel into the page, a WebMessageListener named `excalibook`
(the page sees it as `window.excalibook`), allowed **only** for the origin of section 2. Messages
are either text (one JSON object with a `type` field) or binary (an ArrayBuffer). Every value the
shell sends is a string, booleans included (`"true"`, `"false"`). The page ignores text that isn't
JSON and types it doesn't know; the shell must do the same.

### From the page to the shell

| Message | Payload | When | What the shell must do |
|---|---|---|---|
| `ready` | none | The page is up and can take files | From now on, files and replies go to this page. (So the page sends requests it makes while it starts, such as `file.resume`, right after `ready`.) Back has nothing to close until the page reports otherwise (a page that opens with something showing, such as the startup notice, sends `overlay` again right after `ready`). Log the words `page is up`. Deliver the files waiting (section 6). |
| `overlay` | `open`: boolean | A dialog, menu, popup, sidebar or Settings opened or closed | Record it for Back (section 7). |
| `theme` | `color`: `#rrggbb` | The canvas color changed (the page sends `#121212` in dark mode, else the canvas background) | Parse it; if it isn't a color, ignore the message. Otherwise apply section 3 and keep the color. |
| `ask` | `id`, `title`, `body`, `yes`, `no`: strings | The page needs a yes or no (replacing a canvas with unsaved changes) | Show a native dialog: `title` as its title, `body` as its message, `yes` and `no` as its two buttons. The `no` button has the keyboard's focus when it opens. Reply `ask.done` exactly once: Back, a tap outside or Escape answer no. |
| `writeback` | `token`: string, `size`: number of bytes, `expect`: the version of the file the save may replace, or `any` | A save starts to a file the page holds a token for | Start collecting the bytes of one save for that token (section 8). |
| binary | ArrayBuffer | Between `writeback` and `writeback.end` | Append to the save in progress. The page sends at most 4 MiB per chunk. |
| `writeback.end` | `token` | Every byte of the save has been sent | Write the save (section 8) and reply `writeback.done`. |
| `open.taken` | `count`: number | The page took a batch of files | Log the count. Nothing else. |
| `pick.open` | `id`: string | The person chose Open | Open the system's Open dialog; answer with the picked file's batch carrying `id`, or `pick.done` (section 8.12). |
| `pick.save` | `id`, `name`: strings | Save as, or Ctrl+S with no link | Open the system's Save dialog with `name`; answer `pick.done` with `id` (section 8.12). |
| `file.resume` | `id`, `uri`: strings | The drawing's record has a link: at startup, and at Ctrl+S while the page has no token for it | Answer `file.resumed` with `id` (section 8.13). |
| `file.check` | `id`, `token`: strings | Before another drawing replaces one that counts as saved | Read the file behind the token and answer `file.checked` with `id`; write nothing (section 8.15). |
| `link.open` | `url`: string | A web or mail link was clicked (section 2, 12) | Open it by `Routes.outbound` (section 2, 13), or refuse and log. |
| `update.check` | none | Settings' Check for updates row was selected | One check at a time (`UpdateCheck`, off the main thread); answer `update.result`. |
| `update.weekly` | `on`: boolean | The row's Check weekly switch | Store it, schedule or cancel the weekly job (`Updates`), answer `update.state`. |
| `update.query` | none | Settings opened | Answer `update.state`. |
| `notify.ask` | none | Continue, after the page's sentence about notifications, or the note's Allow notifications | Record the sentence answered; Android's question, only if it would ask; the answer, as `update.state`. |
| `notify.notnow` | none | Not now, on that sentence | Record the sentence answered until the switch is turned on again; answer `update.state`. |
| `notify.settings` | none | Open Settings, with notifications off for good (refused for good is recorded from Android's answer, `UpdateRules.refusedForGood`) | Android's notification settings for the app. |
| `release.open` | none | View release, in the page's message bar | Open `UpdateCheck.RELEASES_PAGE`, a fixed address, by `openLink`. |

### From the shell to the page

| Message | Payload | When |
|---|---|---|
| `open.begin` | `pick`: the id of the Open it answers, or `""` | A batch of files starts (section 6) |
| `open.file` | `name`, `mime`, `token`, `uri`, `place`, `version`, `kept`: strings (all after `token` only with one; `kept` is `"true"` when Android keeps the write access across restarts) | One file of the batch starts; its bytes follow as binary messages |
| binary | ArrayBuffer, at most 4 MiB | The bytes of the current file, in order |
| `open.failed` | none | The current file could not be read to the end; the page must drop what it received of it (section 6.6) |
| `open.end` | none | The batch is complete |
| `pick.done` | `id`, `outcome` (`picked`, `canceled`, `failed`); for a picked Save as `token`, `uri`, `name`, `place`, `kept` | How a dialog the page asked for ended (section 8.12) |
| `file.resumed` | `id`, `token` (`""` for none), `gone` (`"true"` when write access was kept and the provider doesn't find the file), `name`, `place` | The answer to `file.resume` (section 8.13) |
| `file.checked` | `id`, `state` (`found`, `lost` or `failed`), `version` (with `found`) | The answer to `file.check` |
| `update.result` | `outcome` (`available`, `latest`, `none`, `offline`, `failed`), `version`, `shortMs`, `longMs` | A check's answer, with the message bar's times from Android's accessibility settings |
| `update.state` | `weekly` (`"true"`/`"false"`), `notifications` (`on`, `ask`, `off`), `askOwed` (`"true"`/`"false"`) | How the switch and notifications stand; also sent on every resume |
| `text.scale` | `scale` (the system font scale, `"1.3"`) | At ready and after every configuration change | The page sets `--xb-font-scale`, which sizes its own text, never Excalidraw's |
| `layout.dir` | `dir` (`rtl` or `ltr`) | With `text.scale` | The page sets `data-xb-dir`; its own UI (Settings, the startup notice) lays out right to left under `rtl`, never Excalidraw's editor |
| `writeback.done` | `token`; `ok`: `"true"` or `"false"`; when ok, `version`: the file's version now; when not, `damaged`: `"true"` or `"false"`, and `why`: `changed` (with `version`, the version the file is), `lost` or `""` | A save back finished (section 8) |
| `ask.done` | `id`; `yes`: `"true"` or `"false"` | The person answered a question |

### What the shell calls on the page

The page defines `window.excalibookApp` with two functions. The shell may call them at any time
by evaluating script, and must tolerate their absence (the page may not have loaded).

- `excalibookApp.flush()` saves the drawing to the page's storage now. The shell calls it whenever
  the activity pauses: a last opportunity to save before Android may end the process.
- `excalibookApp.back()` closes whatever is open on the page. The shell calls it on Back while the
  page has reported something open (section 7).

## 5. The page's side

The page reaches the shell only through `web/src/android.ts`, which carries messages and nothing
else; which file a drawing belongs to is decided by `web/src/drawingFile.ts` (the rules) and
`web/src/fileCommands.ts` (Open, Ctrl+S, Save as, files arriving, the restart). When the page runs
in an ordinary browser (Vite's dev server), the channel is absent and every function does nothing
harmful; files opened there are never linked and Ctrl+S always asks.

1. `receiveFiles(handler)`: registers the handler that gets each batch of files from Open with and
   Share and sends `ready`. The handler receives an array of files, each with `name`, `mime`,
   `blob` and `token`, and `uri`, `place` and `version` when Excalibook may write to it (the type
   `Incoming`). Batches are delivered whole, one call per batch, each file complete, in the order
   sent. A file with no name is called `file`. A batch that begins again drops what came before. An
   empty batch is acknowledged with `open.taken` and count 0 without calling the handler. A file
   followed by `open.failed` is dropped and never reaches the handler; the rest is delivered.
2. `requestOpen(id)`, `requestSaveTarget(id, name)`, `requestResume(id, uri)`: the drawing's Open
   and Save as dialogs and write access after a restart (section 8). Each carries a one-use id the
   page made; only an answer with that id resolves it, and anything else is dropped.
3. `saveBack(token, blob, expect)`: sends a save to the file behind a token, over the version
   `expect`, and resolves with how it ended (`saved`, `changed`, `lost` or `failed`); an answer
   that says none of these plainly is a failure. Every save back goes through one queue: a transfer starts
   only after the previous one has its `writeback.done`, so two saves never interleave.
4. `ask(question)`: sends `ask` with a fresh `id` and resolves with the answer from `ask.done`
   with that id. Two questions in flight each get their own answer. Without the channel it uses
   the browser's confirm dialog instead.
5. `reportOverlay(open)`: sends `overlay` once per change. `reportColor(color)`: sends `theme` once
   per change.
6. Inside the app, the page refuses service worker registration (everything is local already).

## 6. Files arriving: launcher, Open with and Share

1. **What counts.** Every `content:` file an intent opens or shares reaches the page: the one file
   of Open with, and every file of a share, one or many. Anything that isn't a `content:` URI is
   ignored. Opening Excalibook from the launcher brings no files.
2. **Queue.** Files from each intent are added to the files waiting for the page, never replacing
   ones already waiting. Files arrive from the intent that started the activity and from every
   later one delivered to the running window.
3. **Delivery.** Waiting files are sent as one batch as soon as the page has said `ready`: at once
   if it already has, else when it does. On a cold start, the page says `ready` only after it has
   put its stored drawing back on the canvas, so a file opened at launch can't be overwritten by
   that drawing. Batches never interleave and keep their order. A batch is `open.begin`, then
   for each file an `open.file` header followed by its bytes, then `open.end`, which is
   sent even if every file failed.
4. **Per file:** the display name the provider reports (else `file`), the size if it reports one,
   the MIME type the provider reports (else empty), and a token for saving back when the app holds
   write access to the file (else empty; section 8).
5. **Too large.** Files over 100 MiB are refused (the page keeps each file entirely in memory). When the
   provider reports a size over the limit, the file is skipped before its header is sent and the
   person sees "Couldn't open <name>. Excalibook opens files up to 100 MB" (resource `too_large`).
   A file that turns out larger while reading gets the same message, not the "try again" one: the
   same file would fail the same way every time.
6. **A file that fails partway never reaches the page.** If reading stops early (the provider
   throws, the volume goes away, the limit is crossed), the page must not receive the bytes read so
   far as if they were the whole file. Either the shell reads the whole file before sending its
   header, or it sends `open.failed` after the bytes already sent and the page drops them. (The
   shell reads every file whole before its header.) The
   person sees "Couldn't read the file. Try opening it again" (resource `file_read_failed`), or the
   too-large message of item 5. One toast per failed file; the page shows nothing more for it.
7. Reading and writing files never freezes the window, and files reach the page in the order they
   arrived. A provider that fails in any way must never end the app: the failure is logged
   (section 10) and the person sees "Couldn't finish reading or saving a file. Try again"
   (resource `file_error`).

### Replacing the drawing on the canvas

8. Opening a drawing replaces the canvas. Whenever the canvas has content that isn't saved to a
   file, the page asks first in the app's own question (section 4, `ask`; the verbs as buttons,
   Cancel focused), for every way a drawing arrives: Open with, Share, Ctrl+O, the menu's and the
   welcome screen's Open, and a dropped or pasted file that holds a drawing. An empty canvas, or
   one that matches its file, never asks. Images and libraries are added, never replacing the
   drawing, so they don't ask. Ctrl+O, Open and every drop or paste that carries a file go
   through the page's own open path, not Excalidraw's handlers, which replace the canvas without
   asking. What a file is, its first bytes decide, never its name or declared type (a PNG with a
   drawing inside called `photo.jpg` asks like any drawing). A pasted picture is placed as a
   picture even with a drawing inside, as Excalidraw's own Paste does, and a paste into a text
   field stays in the field. If the drawing changes while the question is up, the page asks again.
   A drawing read out of an image export opens unlinked whatever access came with it, so Ctrl+S
   asks where to save instead of writing the drawing over the image. Excalidraw's loader decides
   this, not a check beside it: a drawing it took out of a PNG or SVG, or found in a file whose
   own text isn't the drawing, opens unlinked (`web/src/loadFile.ts`). An image type the bytes
   don't bear out is dropped, in any letter case.

## 7. Back and Escape

1. **Escape belongs to the page.** Every Escape key goes to the page (to cancel a tool or close a
   menu), and is never turned into Back. Escape never closes the window.
2. **Back closes what's open first.** While the page has reported `overlay` with `open: true`,
   Back calls `excalibookApp.back()` and does nothing else. With nothing open, Back does what
   Android does by default (the window closes). This must work with Android 17's predictive Back.
3. Back's state resets to "nothing open" when the page says `ready` and when the page is replaced
   after its renderer ends (section 9).
4. What counts as open, on the page's side: a dialog, menu, popup, sidebar or the hyperlink popup
   in Excalidraw's scene state, Settings, the startup notice, and any dialog Excalidraw renders
   outside that state (its Modal, as Clear canvas's confirmation is). The page's `back()` goes back
   one page in Settings (closing it from its first) or closes the notice, else such a dialog (by sending it Escape), else the scene's menus and
   dialogs.

## 8. Saving back to a file, and what survives a restart

### Saving back during a session

1. **Tokens.** For each file handed to the page, the shell checks whether Android granted the app
   write access to that URI. If it did, the file gets a random, unguessable token (from a
   cryptographically secure source), which the shell maps to the URI. If not, the token is empty and the page's Save asks where
   to save.
2. Tokens live as long as the page that received them. They are all forgotten when the page is
   replaced (section 9) or the activity is destroyed, and a single token is forgotten when a save
   back to it fails.
3. **Saves arrive one at a time.** The page sends a second save only after the first has its
   `writeback.done`. The bytes between a `writeback` and its `writeback.end` are that save's.
4. **A save is written only when it is whole and its own.** The file is left untouched and the
   save fails when the token isn't one the shell gave the current page, when the end marker's
   token isn't the one the save started with, when the number of bytes isn't the size declared, or
   when the save doesn't say which version of the file it expects.
5. **The write.** First the shell reads the whole existing file. If they can't be read, or the
   provider offers no stream for them, the save fails without writing: the shell never writes over
   a file it couldn't keep a copy of. Then the new bytes are written in one go, through a mode that
   truncates the file (a shorter drawing must not keep trailing bytes of the earlier version). A provider
   that can't open the file in a truncating mode fails the save; the page then offers Save as.
   **Only over what the page has seen.** A file's version is the SHA-256 of its bytes. The shell
   tells the page the version of every file it hands over with a token and of every file it
   writes, the page keeps the version with the drawing's link, and every save names the version it
   expects to replace. When the bytes just read are another version, something else changed the
   file: nothing is written, and the reply says `changed` and which version the file is. The page
   asks (item 15), and a yes saves again over that version and no later one. Bytes equal to the
   ones being saved are a save with nothing to write. Only a file the person just chose in the Save
   dialog, which asks before taking one that exists, is replaced whatever it holds (`any`). Between
   the read and the write another app could still write the file; Android offers no lock for that.
6. **If the write fails**, the original bytes are written back. If that fails too, the reply says
   `damaged: "true"` and the log says the file may be damaged.
7. **The reply.** `writeback.done` with the token and `ok: "true"`, or `ok: "false"` with
   `damaged` and `why`. `why` is `changed` as in item 5, `lost` when the file is gone or closed to
   Excalibook (the provider doesn't find it or refuses access, or the media store says it is in the
   trash, where it would still take the write and later delete it), and empty for anything else, whose
   reason goes only to the log; the page words the messages. On failure the token is forgotten
   (item 2), except after `changed`, where it writes the save a yes leads to.
8. **Log lines.** Every save back logs its outcome: on success a line containing `save back ok`
   and the byte count (the end-to-end check waits for those words), on failure the reason, which
   names no file (section 10).
9. The save picker the page opens through File System Access (Save, Save as, Export) is section 12.

### The drawing's file

10. **What a link is.** A link says which file the drawing on the canvas belongs to: Ctrl+S writes
    there without asking. It is a fact about one drawing, made only by a completed Open or Save of
    that drawing that the person started (Open with, Share, Open, Save as), and only for a file
    Android granted Excalibook write access to. It is stored inside the drawing's own record in
    the page's storage (the same record and the same write as the drawing), with the file's
    content URI, its name, its folder and the version of its content at that Open or Save. Nothing infers a link: not from a name, not from the
    canvas having no file, not from anything kept apart from the drawing. The shell keeps no link
    of its own.
11. **When it goes.** Whenever the canvas stops being that drawing, the link goes with it: another
    drawing replaces it, the canvas becomes empty (Clear, or undoing to nothing), or the drawing
    couldn't be read at startup (it is set aside with its record). Replacing the drawing starts a
    new undo history, so an undo never brings back the drawing before while the new file's link
    stays. A save back that fails unlinks too, unless the file changed or is lost (item 15). With
    no link, Ctrl+S asks where to save. The canvas counts as empty when no shape
    is left that isn't deleted (Excalidraw keeps deleted shapes; select all and Delete empties it).
    A backstop catches replacements by routes the page doesn't see: a drawing with shapes followed
    by one sharing none of them counts as replaced, and the link goes. It errs toward asking.
    **Work that finishes later:** each drawing has a generation, which changes whenever the canvas
    stops being it (any of the above). A Save as or save back still writing, and the answer to
    `file.resume`, carry the generation they started under, and change neither the link nor the
    saved state when it differs, on success and on failure alike. Save as takes the drawing before
    the write; what it marks as saved is what was written. The record kept in the page's storage
    is written from one moment: the scene, read from Excalidraw when the write happens, and the
    record together.
12. **Dialogs by id.** The page's Open (`pick.open`) and Save as (`pick.save`, with the suggested
    name) carry an id the page made for that one request. The shell opens one dialog at a time,
    with its own request code, and answers only that request: Open with the picked file's batch
    (`open.begin` carries the id), Save as with `pick.done` (the token, address, name and folder;
    a token only when Excalibook may write there). A cancel or a failure answers `pick.done` with
    that outcome, and a new request cancels the one before. The page takes an answer only for the
    id it still awaits; a stale or unknown id is dropped. Nothing is matched by file name. Open's
    request codes and Save as's come from separate ranges, so a file picked after the page that
    asked was gone, which no request waits for any more, gets one toast saying which to do again
    ("Open the file again", "Save the drawing again") and what is known: the drawing reloaded
    (the shell saw that page's renderer end while the dialog was up) or Excalibook restarted.
13. **After a restart.** The page reads the drawing's record and, if it has a link, sends
    `file.resume` with an id and the file's address. The shell answers `file.resumed`: a token if
    it kept write access to that address (a persisted grant, which the system dialogs offer) and
    the provider still finds the file, outside the trash, else an empty token, and the file is lost (item 15). Files' Open with
    offers no persisted grant, so a drawing opened that way asks where to save after a restart,
    with its name filled in. Android keeps persisted grants across an update of the app and drops
    them with its data, as it does the page's storage with the link in it.
14. **Saved, and seeing where.** The record also keeps the drawing's fingerprint at its last
    completed Open or Save; replacing the canvas asks first whenever the drawing differs from it
    (section 6.8). Saving a copy elsewhere (Save a copy, an export) is not a save of the drawing and
    changes neither. After a save the toast names the file and, when the system reports it, its
    folder (`Saved to "plan.excalidraw" in Download`). The folder comes from the provider: the
    document's path when the app may read its parent, else the media store's relative path for
    the same file (`MediaStore.getMediaUri`), which covers the device's storage and Downloads.
15. **A file that changed, and one that is lost.** Ctrl+S on a drawing whose file changed since
    asks `Replace "plan.excalidraw"?` before anything is written: Cancel (which has the focus)
    leaves the file and the link as they are, so the next Ctrl+S asks again; Replace writes over
    the content the question was about. A link kept by a version of Excalibook that noted no
    version asks the same once, and says that it can't tell. A file is **lost** when it can't be
    reached, after a restart (item 13) or at a save (item 7): nothing is said until the person
    saves; then Ctrl+S asks the shell for the file once more (it may be back), and if it still
    can't be reached says `Can't save to "plan.excalidraw"` and why, with Save as
    (the Save dialog, the name filled in) and Cancel. The drawing stays on the canvas, and the link
    stays in its record, never written to, so a file
    that is back is saved to again when Android still allows it (it takes the access away with a
    file moved to the trash).
    Whenever the file is found not to hold the drawing any more (changed, gone, or a save that
    failed), the drawing counts as unsaved, so replacing the canvas asks first: it may be the only
    copy. It also counts as unsaved, in storage too, from before a write over its file until the
    write ends well, since the app can end in the middle of one. And before a drawing that counts as
    saved is replaced, the page looks at its file: by `file.check` with a token, else by
    `file.resume`, or by the version of the arriving file when that is the drawing's own. When the
    file can't be read, doesn't answer within five seconds, or has no version noted, nobody can tell:
    the page asks, says so, and looks again the next time, without calling the drawing unsaved. A file whose
    access Android kept and then took back was deleted or trashed in Files, so it holds no copy. A
    file whose access was for one session only, as one opened from Files is after a restart, may
    still hold the drawing; nobody can tell, and nothing is asked.
    **The trash.** A trashed file is recognized in two ways: Android takes back the access when Files
    trashes a file picked by its path, and the media store says so for the files it can be asked
    about. It can't be asked about one picked under Downloads in the Open dialog
    (`MediaStore.getMediaUri` doesn't take that provider's addresses), so there the shell relies on
    the provider's own answer.
    There is one window (`singleTask`), so two Excalibook windows
    never hold one file; another app or another device writing it is the case this covers.

## 9. When the page's renderer ends

1. If the web view's renderer ends for any reason (out of memory, a crash, Android stopping it),
   the app must not end with it. The shell replaces the web view with a new one and loads the page
   again; the page restores the drawing from its own storage.
2. Nothing of the old page carries over: its channel, its tokens and any save in progress, a
   picker it was waiting on, a question of its own on screen, and Back's overlay state are all dropped.
3. The person sees the toast "Excalibook reloaded the drawing" (resource `page_reloaded`). It names
   no cause, because the shell can't tell running out of memory from the other cases.
4. The log records that the renderer ended and whether the system reported it as a crash.

## 10. Logs and what they may say

A log becomes public as soon as anyone attaches it to a bug report. The tag is `Excalibook`.

1. **No log line may contain** a file's name, a path, a URI's path or query, a URI's user or
   password part, an exception's message, or any file content.
2. A file name is logged only as its extension (lowercased), and only for these: `excalidraw`,
   `excalidrawlib`, `gif`, `jpeg`, `jpg`, `json`, `png`, `svg`, `webp`. `plan.excalidraw` becomes
   `*.excalidraw`. Any other name is `(other)`; no name is `(no name)`. Folders in the name are
   ignored, for either slash.
3. A URI is logged as `<scheme>://<host>/…`, built from the URI's host, never its authority, so
   credentials embedded in a URI never appear. A missing scheme is `?`.
4. An exception is logged as its class's simple name only, without its message. None is
   `(no exception)`.
5. The redaction rules work on plain strings, so a JVM test can check them, and a second JVM test
   must fail the build on any log call in the shell's source that adds anything to a log message
   other than a redacted value, a number, a boolean or a fixed string.
6. The words named elsewhere in this document as log content (`page is up`, `no such file in the app`,
   `blocked network request`, `save back ok`) keep their wording: the end-to-end checks and the
   developer script read them.

## 11. Debug builds only

A debug build is the same app plus test hooks. **A release build contains
none of them**, and the build proves it (section 13).

1. **DevTools.** WebView debugging can be turned on and off by a debug command; the setting is
   kept in the debug build's own private settings and applied at every launch. While it is on, the
   page's console goes to the log.
2. **Debug commands.** A broadcast receiver for the action `com.merrimentlabs.excalibook.TEST_HOOK`,
   which only the shell user can send (it requires the `android.permission.DUMP` permission, which
   apps can't hold). The command is the string extra `command`:
   - `web-debugging`, with boolean extra `on` (default true): switches web view debugging; the choice
     also applies to future launches.
   - `open-test-file`, with string extras `name` and `content` (the file's bytes, Base64): writes a test file
     with that name to the device's Download folder as a file the app owns, marks it writable for
     save back (or, with boolean extra `readonly` true, as a file the app may not write), and
     hands it to the page the way Open with does. The end-to-end checks use this; they also
     delete such files afterward, matched by name and owner.
   - `deny-write`, with boolean extra `on` (default true): every file counts as one the app may not
     write until it is switched off, so a Save dialog answer can be checked without write access.
   - `reload-page`: reloads the page.
   - `crash-renderer`: makes the renderer crash, to exercise section 9.
   - `report-state`: logs the page's URL, its title, whether the page is ready, and how many files wait.
   - `report-bounds`: logs the web view's position and size on screen.
   - `break-next-read`: the next file opened delivers its first read, then fails, to exercise 6.6.
3. **The page's debug hooks.** The page build has a debug flag (the build passes it); with it, the
   page adds Excalidraw's API, its library and the version to `window.excalibookApp` and logs the
   marker `xb-debug-hooks`. The end-to-end checks drive the page through these over DevTools.
4. **The release rule.** A release APK contains no debug receiver, no call that turns on WebView
   debugging, no debug command names, no code reachable only from debug hooks (such as helpers
   that exist to mark test files writable or count waiting files), and no page script carrying the
   debug marker.

## 12. The system's file dialogs and other native dialogs

1. **The drawing's dialogs.** Open and Save as for the drawing itself are the page's requests by
   id (section 8.12). The Save dialog has the suggested name filled in and starts in the device's
   Download folder.
2. **Everything else** the page saves or opens through File System Access (exports, the library,
   Save a copy) arrives as the web view's file chooser requests: an open request becomes the Open
   dialog with the page's types and multiple selection when the page allows it; a save request the
   Save dialog, with the page's suggested name (the web view leaves it out) and starting in
   Download. These never link a file to the drawing.
3. Only one dialog is pending at a time: a new request of either kind cancels the one before.
   Canceling the dialog, or having no app for it, answers with "canceled" (or "failed").
4. **The page's alert and confirm** appear as plain native dialogs with the page's message and
   no "The page at … says" heading. Confirm has OK and Cancel; Back or a tap outside cancels.
   Alert has OK; Back dismisses it.
5. **Questions** from `ask` are section 4.
6. **Toasts** are long toasts with the strings named in this document. All UI text lives in the
   resource file `res/values/strings.xml`, which the string-style test checks; the shell adds no
   other text.

## 13. The build

1. **One script, no Gradle.** The README's commands are the interface: plain `./build.sh` produces
   the release APK at `build/Excalibook.apk`, the `debug` argument produces
   `build/Excalibook-debug.apk`, `test` runs the tests alone, and `fetch` installs the toolchain
   once per machine. The tools are aapt2 (resources), javac (Java), D8 (dex), zipalign
   and apksigner, plus keytool for the test key, Node with npm for the page, and Python 3 for the
   tools under `tools/`. They run on Debian or Ubuntu, x86_64 or arm64, from distribution packages
   (the README's install line) or from the build-tools of an Android SDK located by
   `ANDROID_HOME`.
2. **Inputs:** the manifest, `res/`, the shell's Java, the debug or release variant's Java, `web/`,
   `tools/`, `licenses/`. **Outputs:** the APK, the in-app licenses page inside it, and a
   regenerated `THIRD_PARTY_NOTICES.md`.
3. **Gates:** no APK is produced when any of these fails: the page's typecheck; its unit tests
   with the 95% line floor; the JVM tests; the check that the page's `index.html` loads nothing
   from the internet; the font check; the license gate. The page is built with the version name
   and the debug flag.
4. **Warnings fail the build:** the TypeScript compiler (strict), javac (all lint warnings, as
   errors; any suppression carries its reason on the same line), and D8 (which has no switch for
   it, so its output is checked).
5. The build works with Debian's own aapt2 (2.19), which can't read API 37's platform, as well as
   with an SDK's build-tools. The name-ending filters of section 1 need API 31 or later.
6. **Checks on the APK:** no native code; exactly the four permissions of section 1; for a release build, none of the
   debug hooks of section 11 (looked for in the dex and in the page's scripts). Any hit fails the
   build.
7. **Every download is verified.** Each thing `fetch` downloads (the API 31 and API 37 platforms,
   D8, the AndroidX WebKit library, the annotations jar javac reads, Node, the Liberation Sans
   fonts, the Python packages) is pinned to an exact version and checked against a SHA-256 written
   in the repository before it is used; a mismatch stops the build and leaves nothing half
   installed. No step looks up "the latest" anything. A second Node version in the cache must not
   break the build.
8. **Signing.** Release signing uses the owner's key only if `EXCALIBOOK_KEYS` points to a
   directory containing `keystore.jks`. The password comes from a prompt or from
   `EXCALIBOOK_KEYSTORE_PASS` and is never stored. If `EXCALIBOOK_KEYS` points to a directory
   without that file, the build stops. If it is unset, and for every debug build, a test key
   (created in the build cache the first time) signs the APK; its certificate name is
   `CN=Excalibook test build`.
9. **Caches** live outside the repository (under `~/.cache`), never inside it.
10. **Stranger build:** a clean Debian container with only the packages of item 1 builds both
    variants from the files the public tree ships. CI runs the tests and both builds on pull
    requests the same way.

## 14. Acceptance: what proves the shell

The shell is accepted when all of this holds, on the release build unless a line says otherwise.

### Automated

1. Every page unit test under `web/test/` (Vitest), with the page's coverage floor of 95% of
   lines. That includes `android.test.ts` (the channel, section 5), the string-style test over
   `web/src/strings.ts` and `res/values/strings.xml`, and `fileModel.test.ts`: thousands of seeded
   random sequences of what a person does and what finishes meanwhile (drawing, deleting some or
   all, clearing, undo and redo, Open of two same-named files in different folders and of one
   without write access, canceled dialogs, Save as, Ctrl+S, writes, opened files and write-access
   answers arriving later in any order, storage saves at any moment, restarts through the real
   storage, a drawing that can't be read, Save a copy, Delete it, drops and pastes whose name and
   content disagree, Excalidraw replacing the drawing by itself, write access lost, a file moved
   and back, something else writing a file).
   They run through the page's real modules (file commands, link rules, channel, command queue,
   record keeper, storage, kept copies) against a reference model, with the invariant of section
   8.10: Ctrl+S writes without asking only to the file of the most recent completed Open or Save
   of the drawing on the canvas, never over content the page hasn't opened, saved or asked about,
   and replacing unsaved work always asks when the page replaces it.
2. The JVM tests under `test/java`, generated in both directions as the app standard asks: every
   combination of schemes, hosts, paths, frames and taps for navigations, and paths that try to
   leave the app's files (section 2); the redaction rules and the log-call scan (section 10); the
   save and read rules, with the whole write of a save on files in memory (`SaveWrite`); the content-URI, write-access and request-id rules and the dialog ledger
   (section 8.12, random sequences against a reference); and that the message names and limits
   match `test/protocol.json`, which the page's tests check too.
3. The tools' own tests (`tools/test_*.py`: the WebSocket framing the DevTools helper uses, and the license
   gate's lists of packages inside Excalidraw's bundle and of the libraries compiled into its
   WebAssembly modules).
4. The end-to-end checks (`tools/e2e.py`, run by `./dev smoke`) on an Android 17 emulator with
   the debug build: boot, persist (two results), export, incoming, saveback, savefail; the
   drawing's file (section 8.10): readonly (a file opened without write access is no link, and
   Ctrl+S opens the Save dialog), restart (a file whose write access wasn't kept is lost after a
   restart, and Ctrl+S says so), history (the launch file counts once), emptied (select all and Delete, with the
   keyboard, empty the canvas and the drawing is no file's any more), onemoment (a save forced in
   the instant after an Open replaces the drawing stores the new drawing with the new file),
   killedpick and crashedpick (a file picked after Android closed the app, or after the page's
   renderer crashed, behind the Open dialog gets one toast saying what happened and to open it
   again), noticeback (Back with the startup notice open
   closes the notice, section 7.4), saveas (the Save dialog, its toast with the
   folder, and the next Ctrl+S without a dialog), resume (that file is the drawing's again after a
   restart), changed (the same file, changed by something else while Excalibook was closed: Cancel
   leaves its bytes alone, Replace writes), gone (deleted: said so, then the Save dialog), trashed (a file in the system's trash is never written) and savegate (a Save dialog answer without write access links nothing); narrow, toprow (the top row's one height and center line at
   every width), rtl (the app's own sentences right to left), keys, links,
   library, image, partway (section 6.6) and inplace (section 1.8), and offline last, which reads
   every log line of the run. The harness opens the page over DevTools (`tools/devtools.py`),
   reads the log, sends the debug commands of section 11 and taps the system's file dialog through
   uiautomator (`tools/device.py`).
5. The build's own gates: both variants build with no warning, the release build passes the debug
   hook scan, the license gate passes, the APK requests only the update check's permissions.

### Checks by hand

Walk these on a Googlebook and on an Android 17 emulator, with the release build, keyboard and
trackpad, light and dark. Screenshots of each, looked at.

6. Everything in `docs/TESTING.md` "By hand on a Googlebook".
7. Open a `.excalidraw` file from Files (device storage, Download); choose Excalibook, Always; open
   another: it opens straight in Excalibook. A `.json` or `.bin` file doesn't offer Excalibook.
8. Share one image, then three images at once, from another app: they land on the canvas, stepped
   so none hides another.
9. Open with while Excalibook is running, and from a cold start: one window; the file is not
   overwritten by the stored drawing.
10. Save back: open a drawing from Files, change it, Ctrl+S: the file changes, no dialog. Make the
    file unwritable (delete it in Files), Ctrl+S: the question names the file and says why, and its
    Save as opens the Save dialog.
11. Restart: after closing Excalibook and after stopping it (`am force-stop`), the drawing, its
    view and its name are back; Ctrl+S behaves as section 8.10 requires.
12. A file that fails partway (the debug hook of section 11.2, debug build): one toast, nothing
    lands on the canvas.
13. A file over 100 MB: the too-large toast with its name.
14. Renderer death (`crash-renderer`, debug build): one window remains, the drawing comes back, the toast is
    "Excalibook reloaded the drawing".
15. Back with a menu, the Export dialog, the library, Settings: each closes first (Settings one
    page at a time), then Back closes
    the window. Escape several times on an empty canvas: the window stays.
16. Window colors: switch the canvas to dark and back, change its background: the caption bar and
    the window follow, bar icons stay readable. Close and reopen in dark: no white flash.
17. Links: a link on a shape (Ctrl+K, then its icon or the link in its popup) opens in a new tab of
    the default browser and the editor stays; Help's links and Settings' rows that leave the app do
    the same; a `mailto:` link opens a mail app (`./dev smoke links` checks the first two).
18. Resize the window down to its minimum and up, maximize, move it to another display: the page
    never reloads and the layout follows.
19. A secondary Android user installs and uses the app; their drawing is theirs alone.
20. The log after the whole walk (`adb logcat -s Excalibook`) holds no file name, path or URI path.

## 15. Choices made where this spec leaves room

| Where | Choice |
|---|---|
| Message names (section 4) | `open.begin`, `open.file`, `open.failed`, `open.end`, `open.taken` for files arriving; `pick.open`, `pick.save`, `pick.done`, `file.resume`, `file.resumed` for the drawing's file |
| Test hooks (section 11) | Action `<package>.TEST_HOOK` with extra `command`; commands `web-debugging`, `open-test-file`, `deny-write`, `break-next-read`, `reload-page`, `crash-renderer`, `report-state`, `report-bounds` |
| Log words (section 10.6) | `page is up`, `no such file in the app`, `blocked network request`, `save back ok` |
| The origin (section 2) | `appassets.androidplatform.net`, Android's reserved host for app assets |
| Default window size (section 1.9) | 1040 by 700 dp |
| Handled configuration changes (section 1.8) | screenSize, smallestScreenSize, screenLayout, orientation, density, keyboard, keyboardHidden, navigation, uiMode, fontScale, fontWeightAdjustment, locale, layoutDirection |
| First-launch window color (section 3.4) | The resource `system_canvas` (`#FFFFFF`, night `#121212`); the next launch's splash screen takes the last canvas color, light or dark |
| Files failing partway (section 6.6) | Each file is read whole before its header is sent |
| A batch cut short by a renderer death (section 9) | The files not yet sent wait for the new page |
| Toast resources | `file_read_failed`, `too_large`, `file_error`, `link_no_handler`, `page_reloaded` |
