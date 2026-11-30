// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;

/**
 * Spec section 10's redaction rules, generated in both directions: inputs carrying a marker in
 * every place a secret can hide (a file's name, a folder, a query, a fragment, credentials, an
 * exception's message) must never let it through, and realistic inputs must come out as the
 * spec's examples.
 */
final class LogTextTest {
  private LogTextTest() {}

  /** Stands for anything private: it must never appear in a redacted value. */
  private static final String MARK = "Tax2026Private";

  private static List<String> namesCarryingTheMark() {
    List<String> out = new ArrayList<>();
    String[] exts = {"excalidraw", "EXCALIDRAW", "png", "pdf", "docx", "", "tar.gz", MARK.toLowerCase()};
    String[] folders = {"", "Download/", MARK + "/", "a/" + MARK + "/b/", "C:\\Users\\" + MARK + "\\", "..\\" + MARK + "\\"};
    String[] bases = {MARK, MARK + " plan", "plan-" + MARK, "." + MARK, MARK + ".", MARK + "." + MARK};
    for (String folder : folders) {
      for (String base : bases) {
        for (String ext : exts) out.add(folder + base + (ext.isEmpty() ? "" : "." + ext));
      }
    }
    return out;
  }

  public static void noFileNameOrFolderEverReachesTheLog() {
    List<String> names = namesCarryingTheMark();
    for (String n : names) {
      String out = LogText.fileName(n).toString();
      Check.that(!out.toLowerCase().contains(MARK.toLowerCase()), "leaked from " + n + ": " + out);
      Check.that(out.equals("(other)") || out.equals("(no name)") || out.matches("\\*\\.[a-z]+"), "shape of " + out);
    }
    Check.that(names.size() > 250, "name table size " + names.size());
  }

  public static void namesBecomeTheirKnownExtension() {
    String[][] table = {{"plan.excalidraw", "*.excalidraw"}, {"Plan.EXCALIDRAW", "*.excalidraw"},
        {"shapes.excalidrawlib", "*.excalidrawlib"}, {"photo.JPG", "*.jpg"}, {"photo.jpeg", "*.jpeg"},
        {"a.gif", "*.gif"}, {"scene.json", "*.json"}, {"export.excalidraw.png", "*.png"}, {"d.svg", "*.svg"},
        {"w.webp", "*.webp"}, {"Download/plan.excalidraw", "*.excalidraw"}, {"a\\b\\c.png", "*.png"},
        {"report.pdf", "(other)"}, {"notes", "(other)"}, {"archive.tar.gz", "(other)"}, {"", "(no name)"},
        {null, "(no name)"}, {"folder.png/notes", "(other)"}};
    for (String[] row : table) Check.equal(row[1], LogText.fileName(row[0]).toString(), String.valueOf(row[0]));
  }

  private static List<String> urisCarryingTheMark() {
    List<String> out = new ArrayList<>();
    String[] schemes = {"content", "https", "file", "CONTENT", "intent", "x-" + MARK.toLowerCase()};
    String[] authorities = {"com.android.externalstorage.documents", MARK + ":pw@host.example",
        "user:" + MARK + "@host.example", MARK + "@media", "host.example:8080", "[::1]:99", ""};
    String[] tails = {"/document/primary%3ADownload%2F" + MARK + ".excalidraw", "/" + MARK, "/a?q=" + MARK,
        "/a#" + MARK, "?" + MARK, "#" + MARK, "/tree/" + MARK + "/document/" + MARK, ""};
    for (String s : schemes) {
      for (String a : authorities) {
        for (String t : tails) out.add(s + "://" + a + t);
      }
    }
    out.add(MARK + "/no-scheme.png");
    out.add("mailto:" + MARK + "@example.com");
    out.add("javascript:alert('" + MARK + "')");
    out.add("data:text/plain," + MARK);
    return out;
  }

  public static void noPathQueryOrCredentialsOfAUriEverReachTheLog() {
    List<String> uris = urisCarryingTheMark();
    for (String u : uris) {
      String out = LogText.uri(u).toString();
      boolean schemeIsMarked = u.startsWith("x-");
      Check.that(schemeIsMarked || !out.toLowerCase().contains(MARK.toLowerCase()), "leaked from " + u + ": " + out);
      Check.that(out.endsWith("/…") && out.contains("://"), "shape of " + out);
    }
    Check.that(uris.size() > 300, "URI table size " + uris.size());
  }

  public static void urisBecomeSchemeAndHost() {
    String[][] table = {
        {"content://com.android.externalstorage.documents/document/primary%3ADownload%2Fplan.excalidraw",
            "content://com.android.externalstorage.documents/…"},
        {"https://user:pw@example.com:8443/a?b#c", "https://example.com/…"},
        {"CONTENT://media/external/downloads/12", "content://media/…"},
        {"mailto:someone@example.com", "mailto:///…"}, {"no scheme here", "?://?/…"}, {null, "?://?/…"},
        {"https://[::1]:8080/x", "https://[::1]/…"}, {"https://bad host/x", "https://?/…"}};
    for (String[] row : table) Check.equal(row[1], LogText.uri(row[0]).toString(), String.valueOf(row[0]));
  }

  public static void exceptionsAreTheirClassNameNeverTheirMessage() {
    Throwable[] errors = {new IOException(MARK + ".excalidraw"), new FileNotFoundException("/sdcard/" + MARK),
        new SecurityException("uri content://x/" + MARK), new IllegalArgumentException(MARK),
        new RuntimeException(new IOException(MARK))};
    for (Throwable t : errors) {
      String out = LogText.error(t).toString();
      Check.equal(t.getClass().getSimpleName(), out, "error " + t.getClass());
      Check.that(!out.contains(MARK), "leaked from an exception");
    }
    Check.equal("(no exception)", LogText.error(null).toString(), "none");
  }

  public static void schemesAreLoggedAloneAndOnlyWhenTheyAreSchemes() {
    Check.equal("intent", LogText.scheme("INTENT").toString(), "intent");
    Check.equal("?", LogText.scheme("not a scheme " + MARK).toString(), "junk");
    Check.equal("?", LogText.scheme(null).toString(), "none");
  }

  /** Where a link or navigation went, as its scheme and the kind of host, never the host. */
  public static void targetsAreSchemeAndHostKind() {
    String[][] table = {
        {"https", "example.com", "https to web"}, {"HTTPS", Routes.HOST, "https to app"},
        {"https", "appassets.androidplatform.net", "https to app"}, {"mailto", null, "mailto"},
        {"about", "", "about"}, {"javascript", null, "javascript"}, {"bad scheme", "x", "? to web"},
        {null, null, "?"}, {"http", "user:pw@example.com", "http to web"}};
    for (String[] row : table) Check.equal(row[2], LogText.target(row[0], row[1]).toString(), row[0] + " " + row[1]);
  }
}
