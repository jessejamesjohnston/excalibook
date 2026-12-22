# Security

## Reporting a problem

Please report security problems privately, not in a public issue: use GitHub's
[private vulnerability reporting](../../security/advisories/new) for this repository, or write to
hello@merrimentlabs.com. Say what
you found, how to reproduce it, and which version (Settings, About) you tested. You will get an answer as
soon as I can manage; this is a one-person project.

## What is in scope

- **The drawing page loads nothing from the network.** The page is served from the APK on a
  private origin (`appassets.androidplatform.net`); any other http or https request is answered
  with a 403 inside the app and never leaves it (`Gatekeeper`, `Routes`), and the page's web view
  and its service worker are set to block network loads (`PageHost`). Every response the app
  serves carries a Content Security Policy that refuses the page's connections, frames and form
  posts to anywhere but its own origin. Before any page script runs, the shell removes the
  connection interfaces (WebRTC, which no policy governs, and WebSocket, EventSource, WebTransport
  and `sendBeacon`) from the editor's window, and the same script removes them from every frame
  window the page creates or reaches, at the moment it is inserted or read (`PageGuards`,
  `web/public/page-guards.js`; the build fails if Excalidraw's page starts using one of them). The
  APK holds the INTERNET permission only for the update check below (with notifications, run at
  startup and network state for its weekly job, which waits for a connection);
  `test/java/.../OfflineTest`
  fails the build if any code but the update check opens a connection, or if the page's own code
  gains a way out. Checked on a Googlebook on 2026-11-29 (docs/TESTING.md, step 13, with Chrome on
  the same device and network as the control): the policy refused fetch and both WebSockets, and
  the connection interfaces were gone, in the editor's window and in frames the page made three
  ways (appendChild, innerHTML, and a frame inside a frame).
  The policy and the removals are defense in depth against script running in the page, which no
  drawing is known to achieve. They are not a formal guarantee: the removal script captures the
  built-ins it relies on and its wrappers can't be replaced, and after each wrapped call it cleans
  every frame window it can reach, but a frame used before the next such call, or a DNS prefetch
  hint injected into the page, is not covered. Nor do they close the link channel, which is open
  by design: script in the editor's own window could put drawing data in a web or mail link and
  have the shell open it without a tap (the `link.open` message, or a navigation of that window),
  where it shows as a new browser tab or a new message in the mail app.
- **The update check.** Excalibook contacts one address:
  `https://api.github.com/repos/jessejamesjohnston/excalibook/releases/latest`, an unauthenticated
  GET with no redirects followed, made by the Android shell (`UpdateCheck`), never the page, and
  only when the person selects Check for updates in Settings, About, or has turned on the weekly
  check (off by default), and then only in a week when its notification could show (not while
  Excalibook's notifications, or only its "App updates" channel, are off). It reads at most 64 KB and gives up after about 45 seconds at most
  (15 seconds to connect, 15 for each read, and no read started after 30 seconds), plus however
  long the name lookup takes, which those timeouts don't bound. It takes only the release's
  tag, shown only if it is a plain version number. The release page opens only when the person
  chooses View release (or taps the weekly notification); its address is fixed in the shell,
  never taken from the answer or sent by the page, and nothing is downloaded or installed.
- **Links.** A link in a drawing or in Help opens in another app only if it is an `http`,
  `https` or `mailto` link, and a link fired by a frame inside a drawing needs a real tap
  (`Routes.navigation`, tested both ways in `test/java/.../RoutesTest`). The window only ever
  shows the editor page. A mail link reaches the mail app with only its address, subject and
  body; a subject or body whose decoded text holds "&" is dropped, and an address whose decoded
  text holds "&" or "?" refuses the link, so a mail app that decodes once more can't find an
  attach, cc or bcc field in it (`Routes.outbound`).
- **Files.** Files reach the app through Open with and Share (content URIs only, at most 100 MB)
  and the system's Open and Save dialogs. Saving back to an opened file needs the write grant
  the system gave for that file; the file's old bytes are written back if a save fails
  (`WriteBack`).
- **What reaches the log.** File names are reduced to a known extension, URIs to their provider
  and exceptions to their type (`LogText`); a test fails any log call that goes around it.
- **Test hooks** (adb commands, WebView debugging, the page's test API) exist only in debug
  builds; `tools/apk_check.py` fails a release build that contains them.
- **Stored data.** The current drawing, its images, the library and the view live in the app's
  private storage (IndexedDB and SharedPreferences). Stored with the drawing, in the same
  record, is the address (content URI), name, folder and a hash of the content of the file it was last opened from or
  saved to, so Ctrl+S can save there again after a restart. An address alone can't write: the
  shell writes only with a token it hands out for a file Android still grants write access to.
  Backup is off (`allowBackup="false"`).
- **Embedded web content is removed.** Excalidraw renders two element types as a frame: an
  "iframe" shows HTML (scripts included) carried in the drawing, and an "embeddable" shows a site.
  A drawing from anywhere could carry them, so every way a drawing or library enters (opened,
  dropped, pasted, restored at startup, Excalidraw's own paste) turns them into plain rectangles
  that keep their links, and says so once (`web/src/embedded.ts`). Such a frame could never reach
  the shell or navigate the editor, but with a click inside it could have opened a link or
  reloaded the editor.
- **Excalidraw's Firebase key is taken out.** Excalidraw's published package carries
  excalidraw.com's Firebase web configuration, a public client key for its collaboration rooms,
  in every build. Nothing in the package reads it: the collaboration code lives in Excalidraw's
  own web app, not in the editor component Excalibook bundles, and the page has no network to use
  it with. The page build removes it (`web/patches.ts`, a patch that must match exactly
  once), and the build fails if a Google API key appears anywhere in the page, so an Excalidraw
  update can't bring it back unnoticed. It identified excalidraw.com's project, not a person, and
  was never a secret: the same key ships in every Excalidraw build on the web, so it is not a
  vulnerability to report.

## Known advisories in dependencies

`npm audit --omit=dev` reports 4 low advisories, all in KaTeX, which reaches the app through
Excalidraw's Mermaid support: "existing prototype pollution can bypass trust restrictions"
(fixed in KaTeX 0.18.2). Exploiting it needs a separate prototype-pollution bug first, and the
input is Mermaid text the person types or pastes themselves, in a page with no network. The
fix lies outside the KaTeX range Mermaid declares (^0.16), so it waits for Mermaid to move.
The patched releases of lodash-es, DOMPurify and nanoid are pinned with npm overrides
(`web/package.json`).

Excalidraw and the other bundled components are listed in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); report problems in them upstream as well.

## Supported versions

Only the latest release gets fixes.
