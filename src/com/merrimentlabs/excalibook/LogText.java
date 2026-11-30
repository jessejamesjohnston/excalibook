// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.Locale;
import java.util.Set;

/**
 * The redaction rules for log lines, on plain strings (spec section 10). A log is public as soon
 * as someone attaches it to a bug report, so a line may name the kind of file and the app that
 * provided it, never a file's name, a path, a query, credentials or an exception's message.
 */
final class LogText {
  private LogText() {}

  /** The extensions a log line may name; every other name is "(other)". */
  static final Set<String> NAMED_EXTENSIONS =
      Set.of("excalidraw", "excalidrawlib", "gif", "jpeg", "jpg", "json", "png", "svg", "webp");

  /** A file name as its lowercased extension ({@code *.excalidraw}), "(other)" or "(no name)". */
  static LogValue fileName(String name) {
    if (name == null || name.isEmpty()) return LogValue.redacted("(no name)");
    int folder = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
    String base = name.substring(folder + 1);
    int dot = base.lastIndexOf('.');
    if (dot < 0) return LogValue.redacted("(other)");
    String ext = base.substring(dot + 1).toLowerCase(Locale.ROOT);
    return LogValue.redacted(NAMED_EXTENSIONS.contains(ext) ? "*." + ext : "(other)");
  }

  /**
   * A URI as {@code scheme://host/…}: the host comes from the authority with any user and
   * password and the port removed, and the path, query and fragment never appear. A missing or
   * malformed scheme is "?"; a host with anything but letters, digits, dots, dashes and
   * underscores is "?".
   */
  static LogValue uri(String uri) {
    String u = uri == null ? "" : uri;
    int colon = u.indexOf(':');
    String scheme = colon > 0 ? u.substring(0, colon) : "";
    if (!isScheme(scheme)) return LogValue.redacted("?://?/…");
    String rest = u.substring(colon + 1);
    String host = "";
    if (rest.startsWith("//")) {
      int end = 2;
      while (end < rest.length() && "/?#".indexOf(rest.charAt(end)) < 0) end++;
      host = hostOf(rest.substring(2, end));
    }
    return LogValue.redacted(scheme.toLowerCase(Locale.ROOT) + "://" + (isHost(host) ? host : "?") + "/…");
  }

  /** A URI's scheme only, lowercased; "?" when it isn't a valid scheme. */
  static LogValue scheme(String scheme) {
    String s = scheme == null ? "" : scheme;
    return LogValue.redacted(isScheme(s) ? s.toLowerCase(Locale.ROOT) : "?");
  }

  /**
   * Where a link or navigation went: its scheme and the kind of host ("to app" for the app's own
   * origin, "to web" for any other host), never the host, path or query.
   */
  static LogValue target(String scheme, String host) {
    String s = scheme(scheme).toString();
    if (host == null || host.isEmpty()) return LogValue.redacted(s);
    return LogValue.redacted(s + (hostOf(host).equalsIgnoreCase(Routes.HOST) ? " to app" : " to web"));
  }

  /** An exception as its class's simple name, never its message; "(no exception)" for none. */
  static LogValue error(Throwable t) {
    if (t == null) return LogValue.redacted("(no exception)");
    String name = t.getClass().getSimpleName();
    return LogValue.redacted(name.isEmpty() ? "(anonymous exception)" : name);
  }

  /** A reason the shell names itself (an enum constant), which can carry nothing of a file. */
  static LogValue reason(Enum<?> reason) {
    return LogValue.redacted(reason == null ? "(no reason)" : reason.name());
  }

  /** The host in an authority: after the last "@", without a port; IPv6 literals keep brackets. */
  private static String hostOf(String authority) {
    String a = authority.substring(authority.lastIndexOf('@') + 1);
    if (a.startsWith("[")) {
      int close = a.indexOf(']');
      return close > 0 ? a.substring(0, close + 1) : "";
    }
    int port = a.indexOf(':');
    return port >= 0 ? a.substring(0, port) : a;
  }

  private static boolean isScheme(String s) {
    if (s.isEmpty() || s.length() > 32 || !isAsciiLetter(s.charAt(0))) return false;
    for (int i = 1; i < s.length(); i++) {
      char c = s.charAt(i);
      if (!isAsciiLetter(c) && !(c >= '0' && c <= '9') && c != '+' && c != '-' && c != '.') return false;
    }
    return true;
  }

  private static boolean isHost(String h) {
    if (h.isEmpty()) return true;
    if (h.length() > 255) return false;
    for (int i = 0; i < h.length(); i++) {
      char c = h.charAt(i);
      boolean ok = isAsciiLetter(c) || (c >= '0' && c <= '9') || c == '.' || c == '-' || c == '_'
          || ((c == '[' || c == ']' || c == ':') && h.startsWith("["));
      if (!ok) return false;
    }
    return true;
  }

  private static boolean isAsciiLetter(char c) {
    return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
  }
}
