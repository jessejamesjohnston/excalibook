// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.Locale;
import java.util.Map;

/**
 * What the web view may load and where links go, decided on a URL's parts as plain strings so
 * the JVM tests can check every rule without Android (spec section 2).
 */
final class Routes {
  private Routes() {}

  /** Android's reserved host for an app's own assets; the page's origin is https on it. */
  static final String HOST = "appassets.androidplatform.net";
  static final String ORIGIN = "https://" + HOST;
  /** Where the page's files sit in the APK's assets. */
  static final String ASSET_ROOT = "web/";

  /** What to do with a request the web view is about to make. */
  enum Fetch {
    /** One of the app's own files: serve it from the assets (or 404). */
    APP_FILE,
    /** Anything else on http or https: answer 403 and log it. */
    BLOCK,
    /** data: and blob: URLs, which stay inside the page. */
    PAGE_LOCAL,
  }

  /** Where a navigation goes. */
  enum Navigation {
    /** Let the web view load it: the editor in the window, or an app page in a frame. */
    LOAD,
    /** A main-frame navigation to another page of the app: dropped, so the editor stays. */
    DROP,
    /** A web or mail link: another app opens it. */
    OPEN_OUTSIDE,
    /** Anything else: refused and logged with its scheme only. */
    REFUSE,
  }

  /** The decision for a request with this scheme and host. */
  static Fetch fetch(String scheme, String host) {
    String s = lower(scheme);
    if (s.equals("https") && HOST.equalsIgnoreCase(nullToEmpty(host))) return Fetch.APP_FILE;
    if (s.equals("http") || s.equals("https")) return Fetch.BLOCK;
    if (s.equals("data") || s.equals("blob")) return Fetch.PAGE_LOCAL;
    // The web view makes no other kind of request; anything unforeseen is blocked.
    return Fetch.BLOCK;
  }

  /**
   * The decision for a navigation. {@code gesture} is whether a real tap or key press started it;
   * a frame inside a drawing that navigates on its own must not launch another app.
   */
  static Navigation navigation(String scheme, String host, String path, boolean mainFrame, boolean gesture) {
    String s = lower(scheme);
    if (s.equals("https") && HOST.equalsIgnoreCase(nullToEmpty(host))) {
      if (!mainFrame) return Navigation.LOAD;
      String p = nullToEmpty(path);
      return p.isEmpty() || p.equals("/") || p.equals("/index.html") ? Navigation.LOAD : Navigation.DROP;
    }
    // Plain http on the app's own host is not the app: the page never loads plain http.
    if (s.equals("http") && HOST.equalsIgnoreCase(nullToEmpty(host))) return Navigation.REFUSE;
    if (s.equals("http") || s.equals("https") || s.equals("mailto")) {
      return mainFrame || gesture ? Navigation.OPEN_OUTSIDE : Navigation.REFUSE;
    }
    return Navigation.REFUSE;
  }

  /**
   * The shell's decision for a link it is asked to open (link.open from the page, or a navigation
   * the page didn't stop), on the link's raw text. {@code url} is what to hand Android (a mail
   * link keeps only its address, subject and body); {@code browser} is whether it goes to the
   * default browser (web) or to the mail app.
   */
  record Outbound(boolean open, String url, boolean browser) {
    static final Outbound REFUSED = new Outbound(false, null, false);
  }

  /**
   * Opens: an http or https link with a host other than the app's and no user info (which would
   * make the address read as another site), and a mailto link, reduced to its address and its
   * subject and body (never attach, cc, bcc or anything else). Refused: any link with a control,
   * format or whitespace character or a backslash, one java.net.URI can't parse, and every other
   * scheme.
   */
  static Outbound outbound(String raw) {
    if (raw == null || raw.isEmpty()) return Outbound.REFUSED;
    for (int i = 0; i < raw.length(); i++) {
      if (hostileChar(raw.charAt(i))) return Outbound.REFUSED;
    }
    int colon = raw.indexOf(':');
    String scheme = colon > 0 ? raw.substring(0, colon).toLowerCase(Locale.ROOT) : "";
    if (scheme.equals("mailto")) return mail(raw.substring(colon + 1));
    if (!scheme.equals("http") && !scheme.equals("https")) return Outbound.REFUSED;
    java.net.URI u;
    try {
      u = new java.net.URI(raw);
    } catch (java.net.URISyntaxException e) {
      return Outbound.REFUSED;
    }
    String authority = u.getRawAuthority();
    String host = u.getHost();
    if (authority == null || authority.indexOf('@') >= 0 || u.getRawUserInfo() != null) return Outbound.REFUSED;
    if (host == null || host.isEmpty() || HOST.equalsIgnoreCase(host)) return Outbound.REFUSED;
    return new Outbound(true, raw, true);
  }

  /**
   * A mail app may decode the link once more before it splits the fields (Android's MailTo splits
   * the already decoded query on "&"), so a value whose decoded text holds "&" could smuggle in an
   * attach, cc or bcc field: such a field is dropped, and an address whose decoded text holds "&"
   * or "?" refuses the link. "=" and "?" stay ordinary inside a subject ("Lunch?").
   */
  private static Outbound mail(String rest) {
    int q = rest.indexOf('?');
    String address = q < 0 ? rest : rest.substring(0, q);
    String decodedAddress = percentDecoded(address);
    if (decodedAddress == null || decodedAddress.indexOf('&') >= 0 || decodedAddress.indexOf('?') >= 0) {
      return Outbound.REFUSED;
    }
    StringBuilder kept = new StringBuilder();
    if (q >= 0) {
      for (String field : rest.substring(q + 1).split("&", -1)) {
        int eq = field.indexOf('=');
        String name = (eq < 0 ? field : field.substring(0, eq)).toLowerCase(Locale.ROOT);
        if (!name.equals("subject") && !name.equals("body")) continue;
        String value = percentDecoded(eq < 0 ? "" : field.substring(eq + 1));
        if (value == null || value.indexOf('&') >= 0) continue;
        kept.append(kept.length() == 0 ? "?" : "&").append(field);
      }
    }
    String url = "mailto:" + address + kept;
    try {
      new java.net.URI(url);
    } catch (java.net.URISyntaxException e) {
      return Outbound.REFUSED;
    }
    return new Outbound(true, url, false);
  }

  /** {@code s} with its %XX escapes decoded (as UTF-8; "+" stays "+"), or null when one is malformed. */
  static String percentDecoded(String s) {
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c != '%') {
        out.writeBytes(String.valueOf(c).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        continue;
      }
      if (i + 2 >= s.length()) return null;
      int hi = Character.digit(s.charAt(i + 1), 16);
      int lo = Character.digit(s.charAt(i + 2), 16);
      if (hi < 0 || lo < 0) return null;
      out.write(hi * 16 + lo);
      i += 2;
    }
    return out.toString(java.nio.charset.StandardCharsets.UTF_8);
  }

  /** Control, format (zero-width, byte-order mark), whitespace and separator characters, and backslash. */
  private static boolean hostileChar(char c) {
    if (c == '\\' || Character.isISOControl(c) || Character.isWhitespace(c) || Character.isSpaceChar(c)) return true;
    int type = Character.getType(c);
    return type == Character.FORMAT || type == Character.LINE_SEPARATOR || type == Character.PARAGRAPH_SEPARATOR;
  }

  /**
   * The asset that serves a URL path on the app's origin, or null when there is none to serve:
   * a path containing {@code ..}, a backslash or a NUL is refused. A path ending in "/" serves
   * that folder's index.html.
   */
  static String assetFor(String path) {
    String p = nullToEmpty(path);
    if (p.contains("..") || p.indexOf('\\') >= 0 || p.indexOf('\0') >= 0) return null;
    while (p.startsWith("/")) p = p.substring(1);
    if (p.isEmpty() || p.endsWith("/")) p += "index.html";
    if (p.contains("//")) return null;
    return ASSET_ROOT + p;
  }

  private static final Map<String, String> EXTENSION_TYPES = Map.ofEntries(
      Map.entry("css", "text/css"),
      Map.entry("html", "text/html"),
      Map.entry("ico", "image/x-icon"),
      Map.entry("js", "text/javascript"),
      Map.entry("mjs", "text/javascript"),
      Map.entry("json", "application/json"),
      Map.entry("png", "image/png"),
      Map.entry("svg", "image/svg+xml"),
      Map.entry("ttf", "font/ttf"),
      Map.entry("woff", "font/woff"),
      Map.entry("woff2", "font/woff2"),
      Map.entry("txt", "text/plain"),
      Map.entry("wasm", "application/wasm"));

  /** The content type for a file name, by its extension, case-insensitively. */
  static String contentType(String name) {
    String n = nullToEmpty(name);
    int slash = n.lastIndexOf('/');
    int dot = n.lastIndexOf('.');
    if (dot <= slash) return "application/octet-stream";
    return EXTENSION_TYPES.getOrDefault(n.substring(dot + 1).toLowerCase(Locale.ROOT), "application/octet-stream");
  }

  /** The charset to declare for a content type: UTF-8 for text, JavaScript, JSON and XML. */
  static String charsetFor(String type) {
    boolean text = type.startsWith("text/") || type.equals("application/json") || type.endsWith("+xml")
        || type.endsWith("/xml") || type.endsWith("javascript");
    return text ? "utf-8" : null;
  }

  private static String lower(String s) {
    return nullToEmpty(s).toLowerCase(Locale.ROOT);
  }

  private static String nullToEmpty(String s) {
    return s == null ? "" : s;
  }
}
