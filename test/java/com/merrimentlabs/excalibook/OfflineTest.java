// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * The app holds the INTERNET permission for one reason, the update check, and the drawing page
 * stays offline (README, "Your data"). This test proves the parts of that a source scan can:
 * - every request the page makes to any host but the app's own is refused (Routes.fetch, the
 *   rule the shell's request interception applies; RoutesTest covers it on every scheme too);
 * - the page's web view is told to block network loads, so a load the interception doesn't see
 *   still fails, and so is the web view's service worker;
 * - only the update check opens a connection, and only to its one address;
 * - the page's own code makes no request but for its notices file, and has no other way out.
 * Excalidraw's own code is covered by the first two points; a Googlebook check covers the
 * channels a source scan can't (docs/TESTING.md).
 */
final class OfflineTest {
  private OfflineTest() {}

  private static final Path ROOT = Path.of(System.getProperty("excalibook.root", "."));

  private static Map<Path, String> sources(String... dirs) {
    Map<Path, String> out = new java.util.TreeMap<>();
    for (String dir : dirs) {
      try (Stream<Path> s = Files.walk(ROOT.resolve(dir))) {
        for (Path p : (Iterable<Path>) s.filter(Files::isRegularFile)::iterator) {
          String n = p.toString();
          if (n.endsWith(".java") || n.endsWith(".ts") || n.endsWith(".tsx")) out.put(p, Files.readString(p));
        }
      } catch (IOException e) {
        throw new UncheckedIOException(e);
      }
    }
    return out;
  }

  public static void aPageRequestToAnyRemoteHostIsRefused() {
    String[] hosts = {"api.github.com", "github.com", "excalidraw.com", "libraries.excalidraw.com", "example.com",
        "localhost", "127.0.0.1", "203.0.113.7", "[::1]", "appassets.androidplatform.net.example.com",
        "sub.appassets.androidplatform.net", "", null};
    for (String scheme : new String[] {"https", "http", "HTTPS", "ws", "wss", "ftp", "file", "content", "chrome", "intent"}) {
      for (String host : hosts) {
        Check.equal(Routes.Fetch.BLOCK, Routes.fetch(scheme, host), scheme + "://" + host);
      }
    }
    Check.equal(Routes.Fetch.APP_FILE, Routes.fetch("https", Routes.HOST), "the app's own files are served");
    Check.equal(Routes.Fetch.BLOCK, Routes.fetch("http", Routes.HOST), "plain http on the app's host is not the app");
  }

  public static void thePagesWebViewBlocksNetworkLoads() throws IOException {
    String host = Files.readString(ROOT.resolve("src/com/merrimentlabs/excalibook/PageHost.java"));
    Check.that(host.contains("s.setBlockNetworkLoads(true);"), "the page's settings block network loads");
    Check.that(host.contains("setBlockNetworkLoads(true)") && host.contains("ServiceWorkerController"),
        "the service worker's settings block network loads too");
    String gate = Files.readString(ROOT.resolve("src/com/merrimentlabs/excalibook/Gatekeeper.java"));
    Check.that(gate.contains("case BLOCK:") && gate.contains("plain(403"), "a blocked request is answered 403");
    String manifest = Files.readString(ROOT.resolve("AndroidManifest.xml"));
    Check.that(!manifest.contains("usesCleartextTraffic=\"true\""), "no plain http anywhere");
  }

  /** Review S1: the reviewer's policy, word for word, on every response the app serves. */
  public static void everyResponseCarriesThePagesContentSecurityPolicy() throws IOException {
    Check.equal("default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; "
        + "style-src 'self' 'unsafe-inline' blob:; img-src 'self' data: blob:; font-src 'self' data: blob:; "
        + "media-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; "
        + "object-src 'none'; base-uri 'none'; form-action 'none'; manifest-src 'self'", PageGuards.POLICY, "the policy");
    String gate = Files.readString(ROOT.resolve("src/com/merrimentlabs/excalibook/Gatekeeper.java"));
    Check.that(gate.contains("h.put(\"Content-Security-Policy\", PageGuards.POLICY);"), "the policy is in the shared headers");
    Check.equal(1, count(gate, "private static Map<String, String> headers()"), "one place builds the headers");
    Check.equal(count(gate, "new WebResourceResponse("), count(gate, "headers(),"), "every response the gatekeeper makes uses them");
    Check.that(!Files.readString(ROOT.resolve("web/index.html")).contains("Content-Security-Policy"), "a header, not a meta tag");
  }

  /** Review S1: the WebRTC and socket entry points go before any page script runs. */
  public static void theNetworkEntryPointsGoBeforeAnyPageScript() throws IOException {
    String host = Files.readString(ROOT.resolve("src/com/merrimentlabs/excalibook/PageHost.java"));
    int add = host.indexOf("WebViewCompat.addDocumentStartJavaScript(view, guards, Set.of(Routes.ORIGIN));");
    Check.that(add >= 0, "the script is added for the app's origin");
    Check.that(add < host.indexOf("view.loadUrl("), "before the page loads");
    Check.that(host.contains("activity.getAssets().open(PageGuards.SCRIPT_ASSET)"), "read from the assets");
    Check.equal("web/page-guards.js", PageGuards.SCRIPT_ASSET, "where the build puts it");
    String script = Files.readString(ROOT.resolve("web/public/page-guards.js"));
    for (String n : java.util.List.of("RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebSocket", "EventSource",
        "WebTransport")) {
      Check.that(script.contains("\"" + n + "\""), "removes " + n);
    }
    Check.that(script.contains("rdelete(nav.prototype, \"sendBeacon\")"), "removes sendBeacon");
  }

  /** A blocked request is logged by its scheme and the kind of host, never the host itself. */
  public static void theBlockedRequestLogNamesNoHost() throws IOException {
    String gate = Files.readString(ROOT.resolve("src/com/merrimentlabs/excalibook/Gatekeeper.java"));
    Check.that(gate.contains("AppLog.warn(\"blocked network request\", LogText.target(url.getScheme(), url.getHost()));"),
        "scheme and host class only");
  }

  /** The page's confirm dialog answers with verbs, not OK. */
  public static void theConfirmDialogUsesVerbs() throws IOException {
    String dialogs = Files.readString(ROOT.resolve("src/com/merrimentlabs/excalibook/NativeDialogs.java"));
    int confirm = dialogs.indexOf("void confirm(");
    String body = dialogs.substring(confirm, dialogs.indexOf("\n  }\n", confirm));
    Check.that(body.contains("R.string.dialog_continue") && body.contains("R.string.dialog_cancel"), "Continue and Cancel");
    Check.that(!body.contains("android.R.string.ok"), "never OK for a choice");
  }

  private static final Pattern CONNECTS = Pattern.compile(
      "openConnection|URLConnection|java\\.net\\.Socket|new Socket\\(|SocketChannel|DatagramSocket|new URL\\(|HttpClient|okhttp");

  public static void onlyTheUpdateCheckOpensAConnectionAndOnlyToItsOneAddress() {
    List<String> found = new ArrayList<>();
    for (Map.Entry<Path, String> e : sources("src", "release", "debug").entrySet()) {
      Matcher m = CONNECTS.matcher(e.getValue());
      while (m.find()) found.add(e.getKey().getFileName() + ": " + m.group());
    }
    for (String f : found) Check.that(f.startsWith("UpdateCheck.java: "), "a connection outside the update check: " + f);
    Check.that(!found.isEmpty(), "the scan sees the update check's own connection");
    String check = sources("src").entrySet().stream().filter(e -> e.getKey().endsWith("UpdateCheck.java")).findFirst()
        .orElseThrow().getValue();
    Check.that(check.contains("c = opener.open(LATEST);"), "the check opens the one address");
    Check.equal(1, count(check, "opener.open("), "and nothing else");
    for (Map.Entry<Path, String> e : sources("src", "release", "debug").entrySet()) {
      if (!e.getKey().endsWith("UpdateCheck.java")) {
        Check.that(!e.getValue().contains("api.github.com"), "GitHub's API is named only by the check: " + e.getKey());
      }
    }
  }

  /**
   * The repository is written three times: the page's Source code row (web/src/links.ts) and the
   * shell's two addresses. Redirects aren't followed, so one left behind when the repository moves
   * would break the check for installed copies; this holds the three to one repository.
   */
  public static void thePagesRepositoryLinkAndTheUpdateChecksAddressesNameOneRepository() throws IOException {
    Matcher m = Pattern.compile("export const REPO = \"https://github\\.com/([^\"]+)\";")
        .matcher(Files.readString(ROOT.resolve("web/src/links.ts")));
    Check.that(m.find(), "links.ts names the repository");
    Check.equal("https://github.com/" + m.group(1) + "/releases/latest", UpdateCheck.RELEASES_PAGE, "the release page");
    Check.equal("https://api.github.com/repos/" + m.group(1) + "/releases/latest", UpdateCheck.LATEST, "the address asked");
  }

  private static final Pattern PAGE_WAYS_OUT = Pattern.compile(
      "\\bfetch\\(|XMLHttpRequest|WebSocket|EventSource|RTCPeerConnection|sendBeacon|importScripts|serviceWorker\\.register\\(");

  public static void thePagesOwnCodeMakesNoRequestButItsNotices() {
    for (Map.Entry<Path, String> e : sources("web/src").entrySet()) {
      Matcher m = PAGE_WAYS_OUT.matcher(e.getValue());
      while (m.find()) {
        String rest = e.getValue().substring(m.start(), Math.min(e.getValue().length(), m.start() + 40));
        Check.that(rest.startsWith("fetch(\"/licenses.json\")"), "a way out in " + e.getKey().getFileName() + ": " + rest);
      }
      Check.that(!e.getValue().contains("api.github.com"), "the page never names GitHub's API: " + e.getKey());
    }
  }

  private static int count(String s, String part) {
    int n = 0;
    for (int i = s.indexOf(part); i >= 0; i = s.indexOf(part, i + 1)) n++;
    return n;
  }
}
