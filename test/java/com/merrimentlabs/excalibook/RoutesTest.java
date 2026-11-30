// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import com.merrimentlabs.excalibook.Routes.Fetch;
import com.merrimentlabs.excalibook.Routes.Navigation;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Spec section 2 on plain strings: what the web view loads, drops, opens in another app or
 * refuses, which asset serves a path, and content types. The navigation table is generated from
 * every combination of the parts below, in both directions.
 */
final class RoutesTest {
  private RoutesTest() {}

  private static final List<String> SCHEMES = Arrays.asList("https", "HTTPS", "Https", "http", "HTTP", "mailto",
      "MailTo", "MAILTO", "intent", "INTENT", "file", "FILE", "content", "javascript", "JavaScript", "JAVASCRIPT", "data", "blob", "about", "chrome", "market",
      "tel", "sms", "ftp", "ws", "wss", "excalibook", "android-app", "", null);
  private static final List<String> HOSTS = Arrays.asList(Routes.HOST, "APPASSETS.androidplatform.net", "APPASSETS.ANDROIDPLATFORM.NET",
      "appassets.androidplatform.net.example.com", "sub.appassets.androidplatform.net", "example.com",
      "excalidraw.com", "localhost", "127.0.0.1", "[::1]", "", null);
  private static final List<String> PATHS = Arrays.asList("/", "", "/index.html", "/INDEX.HTML", "/licenses.html",
      "/assets/index.js", "/fonts/Virgil/Virgil.woff2", "/index.html/../x", "/../secret", "/?q=1", null);

  /** The spec's rule, stated independently of Routes, for the generated table. */
  private static Navigation expected(String scheme, String host, String path, boolean mainFrame, boolean gesture) {
    String s = scheme == null ? "" : scheme.toLowerCase(Locale.ROOT);
    boolean appHost = host != null && host.toLowerCase(Locale.ROOT).equals("appassets.androidplatform.net");
    if (s.equals("https") && appHost) {
      if (!mainFrame) return Navigation.LOAD;
      return Set.of("", "/", "/index.html").contains(path == null ? "" : path) ? Navigation.LOAD : Navigation.DROP;
    }
    boolean web = s.equals("https") || (s.equals("http") && !appHost) || s.equals("mailto");
    return web && (mainFrame || gesture) ? Navigation.OPEN_OUTSIDE : Navigation.REFUSE;
  }

  public static void everyCombinationOfNavigationGoesWhereTheSpecSays() {
    int cases = 0;
    for (String scheme : SCHEMES) {
      for (String host : HOSTS) {
        for (String path : PATHS) {
          for (boolean main : new boolean[] {true, false}) {
            for (boolean gesture : new boolean[] {true, false}) {
              Check.equal(expected(scheme, host, path, main, gesture), Routes.navigation(scheme, host, path, main, gesture),
                  scheme + "://" + host + path + " main=" + main + " gesture=" + gesture);
              cases++;
            }
          }
        }
      }
    }
    Check.that(cases >= 1405, "the navigation table is at least as wide as 1,405 cases (" + cases + ")");
  }

  public static void noSchemeButWebAndMailEverLeavesTheApp() {
    for (String scheme : SCHEMES) {
      String s = scheme == null ? "" : scheme.toLowerCase(Locale.ROOT);
      if (Set.of("http", "https", "mailto").contains(s)) continue;
      for (String host : HOSTS) {
        for (boolean main : new boolean[] {true, false}) {
          for (boolean gesture : new boolean[] {true, false}) {
            Check.that(Routes.navigation(scheme, host, "/x", main, gesture) != Navigation.OPEN_OUTSIDE,
                scheme + " must never open another app");
          }
        }
      }
    }
  }

  public static void aFrameInADrawingCantLaunchAnAppWithoutAGesture() {
    for (String scheme : List.of("https", "http", "mailto")) {
      Check.equal(Navigation.REFUSE, Routes.navigation(scheme, "example.com", "/", false, false), scheme + " frame");
      Check.equal(Navigation.OPEN_OUTSIDE, Routes.navigation(scheme, "example.com", "/", false, true), scheme + " tap");
    }
  }

  public static void realLinksOpenOutside() {
    String[][] links = {{"https", "github.com", "/jessejamesjohnston/excalibook/issues"},
        {"https", "docs.excalidraw.com", "/"}, {"http", "example.org", "/page"}, {"mailto", null, null},
        {"HTTPS", "plus.excalidraw.com", "/blog"}};
    for (String[] l : links) {
      Check.equal(Navigation.OPEN_OUTSIDE, Routes.navigation(l[0], l[1], l[2], true, false), String.join(" ", Arrays.asList(l)));
    }
  }

  /**
   * The shell's own check of a link's raw text (Routes.outbound, which parses it with java.net.URI):
   * a generated table of ordinary web links that must open unchanged, and hostile shapes that must
   * not. The shell is the authority; the page's check is a first pass.
   */
  public static void ordinaryWebLinksOpenUnchanged() {
    List<String> schemes = List.of("https", "http", "HTTPS", "Http");
    List<String> hosts = List.of("example.com", "github.com", "docs.excalidraw.com", "EXAMPLE.ORG", "a-b.example.co.uk",
        "xn--bcher-kva.example", "127.0.0.1", "localhost", "example.com:8443", "[2001:db8::1]");
    List<String> paths = List.of("", "/", "/a", "/a/b.html", "/search", "/%E2%9C%93", "/a;b", "/~user/", "/path-with_mixed.Chars");
    List<String> tails = List.of("", "?q=1", "?a=1&b=two", "#section", "?q=a%20b#top", "?x=%3Cy%3E");
    int n = 0;
    for (String scheme : schemes) {
      for (String host : hosts) {
        for (String path : paths) {
          for (String tail : tails) {
            String link = scheme + "://" + host + path + tail;
            Routes.Outbound o = Routes.outbound(link);
            Check.that(o.open(), "opens: " + link);
            Check.equal(link, o.url(), "unchanged: " + link);
            Check.that(o.browser(), "in the browser: " + link);
            n++;
          }
        }
      }
    }
    Check.that(n >= 2000, "the table has " + n + " links");
  }

  public static void hostileLinksDoNotOpen() {
    List<String> bad = new java.util.ArrayList<>(List.of(
        // User info makes the address read as another site.
        "https://google.com@evil.example/", "https://user:pw@example.com/", "http://a@b@example.com/",
        "https://@example.com/", "HTTPS://Google.Com@evil.example", "https://google.com%40evil.example/",
        // No host, or the app's own.
        "https:///path", "https:", "https://", "http://:80/", "https://appassets.androidplatform.net/",
        "http://APPASSETS.androidplatform.net/x", "https://?q=1", "https://#x",
        // Other schemes and no scheme.
        "javascript:alert(1)", "JavaScript:alert(1)", "intent://x#Intent;scheme=https;end", "file:///sdcard/x",
        "content://media/1", "data:text/html,x", "blob:https://example.com/1", "about:blank", "tel:123",
        "market://details?id=x", "chrome://settings", "ftp://example.com/", "example.com", "//example.com/x",
        "", "   ", "mailto", "https//example.com",
        // A backslash, which some parsers read as a slash.
        "https://example.com\\@evil.example/", "https:\\\\evil.example/", "https://example.com/a\\b"));
    // Control and whitespace characters anywhere in an otherwise ordinary link.
    String base = "https://example.com/path?q=1#f";
    char[] hostile = {'\u0000', '\u0001', '\t', '\n', '\r', '\u000b', '\u000c', '\u001f', ' ', '\u007f',
        '\u0085', '\u00a0', '\u2028', '\u2029', '\u3000', '\u200b', '\ufeff'};
    for (char c : hostile) {
      for (int at = 0; at <= base.length(); at += 2) bad.add(base.substring(0, at) + c + base.substring(at));
    }
    for (String link : bad) {
      Check.that(!Routes.outbound(link).open(), "refused: " + link.replaceAll("\\p{C}|\\s", "<?>"));
    }
    Check.that(!Routes.outbound(null).open(), "refused: null");
    Check.that(bad.size() > 300, "the table has " + bad.size() + " hostile links");
  }

  public static void mailLinksKeepOnlyTheAddressSubjectAndBody() {
    String[][] table = {
        {"mailto:someone", "mailto:someone"},
        {"MAILTO:someone", "mailto:someone"},
        {"mailto:someone?subject=Hi", "mailto:someone?subject=Hi"},
        {"mailto:someone?subject=Hi&body=Hello%20there", "mailto:someone?subject=Hi&body=Hello%20there"},
        {"mailto:someone?attach=/sdcard/secret.txt&subject=Hi", "mailto:someone?subject=Hi"},
        {"mailto:someone?cc=other&bcc=spy&to=third&body=b", "mailto:someone?body=b"},
        {"mailto:someone?Subject=Hi&BCC=spy", "mailto:someone?Subject=Hi"},
        {"mailto:?subject=Hi", "mailto:?subject=Hi"},
        {"mailto:someone?attachment=x&in-reply-to=y", "mailto:someone"},
        // A value that a second decode would split: the field goes (review S2).
        {"mailto:someone?body=x%26attach%3D%2Fsdcard%2Fx", "mailto:someone"},
        {"mailto:someone?subject=Hi&body=x%26cc%3Dspy", "mailto:someone?subject=Hi"},
        {"mailto:someone?subject=x%26bcc%3Dspy&body=Hello", "mailto:someone?body=Hello"},
        {"mailto:someone?body=x%2526attach%3Dy", "mailto:someone?body=x%2526attach%3Dy"},
        {"mailto:someone?subject=Lunch%3F%20At%20noon%3D12", "mailto:someone?subject=Lunch%3F%20At%20noon%3D12"},
        {"mailto:someone?body=50%25%20off", "mailto:someone?body=50%25%20off"},
        {"mailto:someone?body=bad%2", "mailto:someone"},
    };
    for (String[] row : table) {
      Routes.Outbound o = Routes.outbound(row[0]);
      Check.that(o.open(), "opens: " + row[0]);
      Check.equal(row[1], o.url(), row[0]);
      Check.that(!o.browser(), "in the mail app: " + row[0]);
    }
    for (String link : List.of("mailto:someone\nbcc:spy", "mailto:some one", "mailto:a\\b",
        "mailto:a%40b.com%3Fattach%3D%2Fsdcard%2Fx", "mailto:a%26cc%3Dspy", "mailto:a%zz")) {
      Check.that(!Routes.outbound(link).open(), "refused: " + link);
    }
  }

  public static void theWindowOnlyEverShowsTheEditor() {
    Check.equal(Navigation.LOAD, Routes.navigation("https", Routes.HOST, "/", true, false), "the editor");
    Check.equal(Navigation.DROP, Routes.navigation("https", Routes.HOST, "/licenses.html", true, true), "licenses in the window");
    Check.equal(Navigation.LOAD, Routes.navigation("https", Routes.HOST, "/licenses.html", false, false), "licenses in a frame");
    Check.equal(Navigation.REFUSE, Routes.navigation("http", Routes.HOST, "/", true, true), "plain http on the app's host");
  }

  public static void requestsOutsideTheAppAreBlockedAndPageDataStays() {
    for (String scheme : SCHEMES) {
      for (String host : HOSTS) {
        String s = scheme == null ? "" : scheme.toLowerCase(Locale.ROOT);
        boolean app = s.equals("https") && host != null && host.equalsIgnoreCase(Routes.HOST);
        Fetch want = app ? Fetch.APP_FILE : s.equals("data") || s.equals("blob") ? Fetch.PAGE_LOCAL : Fetch.BLOCK;
        Check.equal(want, Routes.fetch(scheme, host), scheme + "://" + host);
      }
    }
  }

  /** Paths that try to leave the app's files, made by putting ".." and friends everywhere. */
  public static void pathsThatClimbOutAreRefused() {
    List<String> bases = List.of("/index.html", "/assets/index.js", "/fonts/Virgil/Virgil.woff2", "/licenses.html");
    List<String> bad = List.of("..", "../", "/..", "\\", "\0", "..\\", "%2e%2e/..");
    int cases = 0;
    for (String base : bases) {
      for (String b : bad) {
        for (int at = 0; at <= base.length(); at++) {
          String path = base.substring(0, at) + b + base.substring(at);
          Check.equal(null, Routes.assetFor(path), "must refuse " + path.replace("\0", "\\0"));
          cases++;
        }
      }
    }
    Check.that(cases > 300, "refusal table size " + cases);
  }

  public static void theAppsOwnFilesAreServedFromWeb() {
    String[][] ok = {{"/", "web/index.html"}, {"", "web/index.html"}, {"/index.html", "web/index.html"},
        {"/licenses.html", "web/licenses.html"}, {"/assets/index-BdF3x9.js", "web/assets/index-BdF3x9.js"},
        {"/fonts/Excalifont/Excalifont-Regular-a88b72a24fb54c9f94e3b5fdaa7481c9.woff2",
            "web/fonts/Excalifont/Excalifont-Regular-a88b72a24fb54c9f94e3b5fdaa7481c9.woff2"},
        {"/fonts/ui-fonts.css", "web/fonts/ui-fonts.css"}, {"/favicon.svg", "web/favicon.svg"},
        {"/fonts/", "web/fonts/index.html"}, {"/a.b.c.js", "web/a.b.c.js"}};
    for (String[] c : ok) Check.equal(c[1], Routes.assetFor(c[0]), c[0]);
  }

  public static void contentTypesFollowTheSpecsTableCaseInsensitively() {
    String[][] table = {{"css", "text/css"}, {"html", "text/html"}, {"ico", "image/x-icon"},
        {"js", "text/javascript"}, {"mjs", "text/javascript"}, {"json", "application/json"},
        {"png", "image/png"}, {"svg", "image/svg+xml"}, {"ttf", "font/ttf"}, {"woff", "font/woff"},
        {"woff2", "font/woff2"}, {"txt", "text/plain"}, {"wasm", "application/wasm"},
        {"excalidraw", "application/octet-stream"}, {"bin", "application/octet-stream"}};
    for (String[] row : table) {
      for (String ext : List.of(row[0], row[0].toUpperCase(Locale.ROOT))) {
        Check.equal(row[1], Routes.contentType("web/assets/x." + ext), ext);
      }
    }
    Check.equal("application/octet-stream", Routes.contentType("web/no-extension"), "no extension");
    Check.equal("application/octet-stream", Routes.contentType("web/folder.js/file"), "a dot in a folder");
  }

  public static void textTypesDeclareUtf8AndOthersNothing() {
    for (String t : List.of("text/css", "text/html", "text/javascript", "application/json", "image/svg+xml", "text/plain")) {
      Check.equal("utf-8", Routes.charsetFor(t), t);
    }
    for (String t : List.of("image/png", "font/woff2", "application/wasm", "application/octet-stream")) {
      Check.equal(null, Routes.charsetFor(t), t);
    }
  }
}
