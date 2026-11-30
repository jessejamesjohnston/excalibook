// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

/**
 * What keeps the drawing page from reaching the network by channels the request interception
 * never sees (WebSocket handshakes, WebRTC's STUN and TURN, beacons), now that the app holds
 * INTERNET for the shell's update check. Two layers, each tested:
 * - {@link #POLICY}, the Content Security Policy every response the app serves carries
 *   (Gatekeeper): connections, frames, form posts and loads stay on the app's origin. It doesn't
 *   restrict script execution, so Excalidraw's workers, WebAssembly and inline styles still work.
 * - {@link #SCRIPT_ASSET}, run at document start before any page script (PageHost): it removes
 *   the WebRTC entry points, which no policy governs, and WebSocket, EventSource, WebTransport and
 *   sendBeacon, from the editor's window and from the frames the page creates. The built page uses
 *   none of them (tools/offline_check.py fails the build if it starts to).
 * Both are defense in depth against script running in the page, which no drawing is known to
 * achieve; neither is a formal guarantee.
 */
final class PageGuards {
  private PageGuards() {}

  /** The page's Content Security Policy, sent as a header on every response. */
  static final String POLICY = "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; "
      + "style-src 'self' 'unsafe-inline' blob:; img-src 'self' data: blob:; font-src 'self' data: blob:; "
      + "media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; "
      + "object-src 'none'; base-uri 'none'; form-action 'none'; manifest-src 'self'";

  /**
   * The document-start script, in the APK's assets (web/public/page-guards.js in the source): it
   * removes the entry points from the editor's window and from every frame window the page creates
   * or reaches. The page tests run it (web/test/pageGuards.test.ts).
   */
  static final String SCRIPT_ASSET = "web/page-guards.js";
}
