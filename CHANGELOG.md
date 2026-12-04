# Changelog

All notable changes to Excalibook are written here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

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
