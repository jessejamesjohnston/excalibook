# Changelog

All notable changes to Excalibook are written here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [0.3.0] - Unreleased

Ctrl+S now knows what it is about to replace. Excalibook already came back after a restart with
the drawing, its name and its file; this release makes that safe when the file didn't stay put:

- If something else changed the file since Excalibook last opened or saved it (another app, a sync,
  another device), Ctrl+S asks before replacing it. Cancel leaves the file exactly as it is, and
  Save as keeps both. Before, Ctrl+S wrote over it without a word.
- If the file was moved or deleted, or Android took back access to it (it does that when Files moves
  a file to the trash), Ctrl+S says so and offers Save as, with the drawing still on the canvas.
  Before, a restart made Excalibook forget the file without a word. It now remembers it, and tries
  it again at the next Ctrl+S.
- A drawing opened from Files is the usual case of that: Android gives Excalibook the file for one
  session. After a restart, Ctrl+S says so, then asks where to save.
- Before another drawing takes the canvas, Excalibook looks at the file of the one on it. If the file
  changed or is gone, can't be read, or didn't take the last save, it asks first, since the canvas
  may be the only copy.
  It can't always tell: after a restart it can't look at a file that was opened from Files.
- After this update, the first Ctrl+S on a drawing you had already saved asks before it writes, and
  opening another drawing before that asks too, because earlier versions didn't note what was in the
  file.
- The editor's top row is one height, 48px, on one line: the menu button, the toolbar, the gear and
  Library, with the Library panel's own buttons on the same line. In the compact layout, the
  toolbar and the gear are.
- In a window between 730 and 812px wide, Library ran past the window's edge. It now stays inside:
  below 798px it shows its icon without the word.
- Escape closes Excalibook's own questions, as Cancel does, and a "Saved" message no longer lies
  over Settings: while Settings is open, it shows in the bar at the bottom.
- With a right-to-left system language, the sentences in Settings and the startup notice end with
  their period. Before, it stood at the wrong end.
- The open-source notices now list the parts of the Emscripten compiler that are built into the
  two font modules: Emscripten's own runtime, musl, libc++, libc++abi and LLVM's compiler-rt.

## [0.2.2] - 2026-12-14

The editor is easier to follow with a keyboard, Help keeps the two links that matter here, and
the open-source notices name the libraries inside its font modules:

- Moving with Tab, every stop in the editor shows a focus ring. The lock, the chosen tool and
  Library now draw one around their icon. Before, they showed nothing. Past the last control,
  Tab goes back to the first instead of leaving the page, where two more stops showed nothing.
  Shift+Tab goes round the other way.
- Excalidraw's own buttons, its menu and its menu items, the welcome screen's items, the zoom
  buttons, Help's links and the gear that opens Settings now show a 3px ring in the editor's
  accent color. Before, most of them showed a 1px ring, the zoom buttons a light blue one, and
  Help's links the browser's default.
- The Library panel shows its ring when it has keyboard focus. Before, it showed none.
- Library, the gear beside it and the buttons in Help are 48px tall, so they're easier to tap.
  In a window narrower than 824px the gear keeps its 36px width.
- Help lists two links: Excalidraw's documentation, and Found an issue?, which opens Excalibook's
  issues on GitHub. Excalidraw's blog and YouTube links are gone.
- In Settings, after you answer the notification question from the keyboard, focus goes to the
  note's Allow notifications or Open Settings (after Not now or Don't allow), or to the weekly
  switch (after Allow). Before, no control kept focus.
- Closing Excalibook while files opened with it or shared to it were still on their way to the
  drawing could crash the app. It no longer does.
- The one-line description on the welcome screen and in Settings, About is now one sentence:
  "Sketch and diagram on your Googlebook, with drawings that stay where you save them." The
  README says the same.
- The open-source notices (Settings, Open-source notices, and THIRD_PARTY_NOTICES.md) now list
  the code inside the two WebAssembly modules Excalidraw's editor uses for fonts:
  fonteditor-core 2.4.0 and harfbuzzjs 0.3.6, and the libraries compiled into them, HarfBuzz
  (with the ISC notice of its Unicode data functions, hb-ucd.cc), woff2 and Brotli, along with
  the notice of the woff2-wasm binding that fonteditor-core's woff2 module is modified from.

## [0.2.1] - 2026-12-04

Settings' Check for updates row now behaves as in the other Merriment Labs apps:

- The weekly check asks GitHub nothing while only the "App updates" notifications are off in
  Android's Settings (as it already did with all of Excalibook's notifications off), so a version
  it couldn't show is still announced once they are back on. Settings adds no note for that
  alone: you blocked that category yourself.
- The sentence before Android's notification question comes back on your next visit to Settings
  if you left without choosing Not now or Continue, and again whenever you turn the switch off and
  on while Android would still ask.
- With the switch on and notifications unable to show (Don't allow once, Not now, or turned off
  later in Android's Settings), a note under the row now says a new version won't be announced,
  with Allow notifications while Android would still ask, and Open Settings once it won't. Before,
  the note appeared only once Android stopped asking.
- A failure of Android's job scheduler can no longer stop Excalibook from opening.
- The weekly check waits for a network connection (a fourth permission, network state, lets
  Android's scheduler see one), and turning the switch on never checks at once: the first weekly
  check comes six to seven days later. A weekly check set up by 0.2.0 is replaced by this one
  when Excalibook starts or is updated.
- Settings, its notices, the startup notice and the message bar follow Android's font size.
  Excalidraw's editor keeps its size.
- The weekly switch tells TalkBack whether it is on or off.
- With the message bar showing, its buttons are the next stops after Check for updates when you
  move with Tab, before the switch. Closing the bar from the keyboard puts you back on the row.
- With a right-to-left system language, Settings, its notices, the startup notice and the message
  bar are laid out right to left. Excalidraw's editor keeps its own layout.
- After a single Don't allow, or when notifications were allowed and later taken back, the note
  offers Allow notifications. It offers Open Settings only once Android won't ask again.
- The message bar stays 6 seconds, or 10 with View release, or longer when Android's "time to
  take action" setting asks for it.

## [0.2.0] - 2026-11-30

The first release published by Merriment Labs, signed with the release key every later version
uses. 0.1.0 was signed with a different key, so Android won't install 0.2.0 over it: reinstall
once. Save your drawing to a file (Ctrl+S) and your library from the Library's menu, uninstall
0.1.0, install 0.2.0, and open them again. Uninstalling removes the drawing the app kept for you.

Excalibook is Excalidraw 0.18.1's editor as an offline app for Googlebooks (Android 17):

- The whole editor: shapes, arrows, text, free draw, images, frames, the laser pointer, the
  library, Mermaid to Excalidraw, light and dark themes, and Excalidraw's keyboard shortcuts
  (all but Ctrl+/, whose command palette isn't in the published editor).
- The drawing, its images, the library and the view (theme, zoom, scroll position) are kept in
  the app as you work, and come back after a restart.
- Open, save and export (PNG, SVG, clipboard). Ctrl+S saves back to the file you opened or
  saved, including files opened from Files with Open with. After a restart it still saves to a
  file opened or saved with the Open and Save dialogs; a file opened from Files asks where to
  save, with its name filled in. Save as starts in Download. After a save, a toast names the file
  and its folder. A drawing that didn't come from a file Excalibook may write to always asks where
  to save, and so does a drawing opened from an image export (a PNG or SVG with the drawing
  inside), so Ctrl+S never writes over the image.
- A save that fails says so. A failed save back to a file names it and points to Save as.
- Opening a file asks first only when the canvas has changes that aren't saved. A dropped file is
  read for what it is, whatever its name: one that holds a drawing (a PNG export called
  photo.jpg, say) asks the same way. A pasted picture is placed as a picture, as Excalidraw's own
  Paste does, and a paste into a text field stays in the field.
- If Excalibook restarts, or reloads the drawing, while the Open or Save dialog is up, it says so
  and asks you to open or save the file again.
- A stored drawing that can't be read is set aside, never overwritten, and offered at every
  launch until it is saved to a file, with its images, or deleted. If the app can't use its storage at all,
  it says that changes aren't being kept.
- The window can be resized down to its smallest size, 560 by 420 dp. Excalidraw's compact
  layout keeps its controls inside the window there; zoom is on the keyboard (Ctrl and + or −).
- Your drawings never leave the device: the drawing page loads nothing from the network, a Content
  Security Policy refuses its connections, and the connection interfaces (WebRTC, WebSocket and
  beacons) are removed from the page and from frames it creates, as defense in depth against
  script running in the page, not a formal guarantee. Collaboration, share links, the online library browser, web
  embeds and the AI tools are left out.
- Settings, About is the Merriment Labs About block: Merriment Labs, Source code, Privacy,
  Open-source notices, License, Check for updates, Help and Contact.
- Check for updates: selecting the row asks GitHub's releases API whether a newer version is out,
  and its switch (off until you turn it on) asks once a week and announces each new version with
  one quiet notification. The answer appears in a message at the bottom of Settings, with View
  release for a newer version. This is the only request the app makes, and the reason it asks for
  the internet, notification and run-at-startup permissions.
- Every bundled part is permissively licensed (Settings, Open-source notices lists them);
  Liberation Sans 2.1.5 (OFL) replaces Excalidraw's GPL 1.05 copy.

## [0.1.0] - 2026-10-02

The first build, signed with an earlier key.
