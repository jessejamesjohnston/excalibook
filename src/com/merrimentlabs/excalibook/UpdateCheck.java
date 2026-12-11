// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Asks GitHub's public API for Excalibook's latest release and compares it with the installed
 * version (the family's update check, app-standard rule 35; Bookmend's UpdateChecker is the
 * reference). One unauthenticated GET that carries no account, device or app version, only the
 * app's name as its User-Agent (GitHub refuses requests without one). It follows no redirect and
 * reads at most {@link #MAX_ANSWER_BYTES}, and only the version tag is taken from the answer. Time
 * is bounded three ways: connecting within {@link #TIMEOUT_MS}, each read (the wait for the answer,
 * then each piece of it) within {@link #TIMEOUT_MS}, and no further piece read once
 * {@link #TOTAL_MS} has passed. The deadline is checked between reads, so a check gives up after
 * about 45 seconds at most, plus however long the name lookup takes, which neither timeout bounds. Nothing is downloaded: the person opens {@link #RELEASES_PAGE}, a fixed
 * address, and installs the new version themselves.
 *
 * Guards against: the request saying anything about the person or device, following GitHub
 * elsewhere, a huge or endless answer, and anything from the answer but a plain version number
 * reaching the screen or choosing an address. Does not guard against: GitHub itself, or the
 * network seeing that the device asked GitHub (TLS hides only the content).
 *
 * This is the only network request in the app. It runs in the shell, never in the page, and only
 * when the person selects "Check for updates" or has turned the weekly check on. Plain Java with
 * an injected opener, so the JVM tests run it against a local server.
 */
final class UpdateCheck {
  /**
   * The one address the check asks. The repository it names is written again in
   * {@link #RELEASES_PAGE} and in the page's web/src/links.ts; OfflineTest holds the three together.
   */
  static final String LATEST = "https://api.github.com/repos/jessejamesjohnston/excalibook/releases/latest";
  /** Where a person reads about and downloads the newest release; never taken from an answer. */
  static final String RELEASES_PAGE = "https://github.com/jessejamesjohnston/excalibook/releases/latest";
  /** The most of an answer read; a real one is a few kilobytes. */
  static final int MAX_ANSWER_BYTES = 64 * 1024;
  /** After this, no further piece of the answer is read (checked between reads). */
  static final long TOTAL_MS = 30_000;
  static final int TIMEOUT_MS = 15_000;
  static final String USER_AGENT = "Excalibook";

  /** What a check found. */
  enum Outcome {
    /** A newer version is published; {@link Result#version()} names it, without its v. */
    AVAILABLE,
    /** The latest release is the installed version or older. */
    UP_TO_DATE,
    /** The repository has no published release yet (GitHub answers 404). */
    NO_RELEASE,
    /** No connection, or GitHub couldn't be reached. */
    OFFLINE,
    /** GitHub answered, but not with a release that can be read. */
    FAILED,
  }

  /**
   * A check's outcome, the version when one is available, and for the log only, the HTTP status
   * GitHub answered (0 when it didn't answer).
   */
  record Result(Outcome outcome, String version, int status) {
    static Result of(Outcome outcome, int status) {
      return new Result(outcome, "", status);
    }
  }

  /** Opens one connection to an address; tests pass one that reaches a local server. */
  interface Opener {
    HttpURLConnection open(String address) throws IOException;
  }

  private final Opener opener;
  private final long totalMillis;

  UpdateCheck(Opener opener, long totalMillis) {
    this.opener = opener;
    this.totalMillis = totalMillis;
  }

  /** The real check, on the network. */
  static UpdateCheck network() {
    return new UpdateCheck(address -> (HttpURLConnection) new URL(address).openConnection(), TOTAL_MS);
  }

  /**
   * Compares the latest published release with {@code installed}. Blocks, so it runs off the main
   * thread. Never throws: no connection is OFFLINE, anything else that goes wrong (an Error
   * included) is FAILED.
   */
  Result check(String installed) {
    long deadline = System.currentTimeMillis() + totalMillis;
    HttpURLConnection c = null;
    int status = 0;
    try {
      c = opener.open(LATEST);
      c.setConnectTimeout(TIMEOUT_MS);
      c.setReadTimeout(TIMEOUT_MS);
      c.setInstanceFollowRedirects(false);
      c.setUseCaches(false);
      c.setRequestMethod("GET");
      c.setRequestProperty("Accept", "application/vnd.github+json");
      c.setRequestProperty("User-Agent", USER_AGENT);
      status = c.getResponseCode();
      if (status == 404) return Result.of(Outcome.NO_RELEASE, status);
      if (status < 200 || status > 299) return Result.of(Outcome.FAILED, status);
      String body = readBounded(c.getInputStream(), deadline);
      if (body == null) return Result.of(Outcome.FAILED, status);
      String tag = tagName(body);
      Boolean newer = isNewer(tag, installed);
      if (newer == null) return Result.of(Outcome.FAILED, status);
      return newer ? new Result(Outcome.AVAILABLE, display(tag), status) : Result.of(Outcome.UP_TO_DATE, status);
    } catch (IOException e) {
      return Result.of(status == 0 ? Outcome.OFFLINE : Outcome.FAILED, status);
    } catch (Throwable e) { // an odd answer must end as a failed check, never end the app
      return Result.of(Outcome.FAILED, status);
    } finally {
      if (c != null) c.disconnect();
    }
  }

  /** The body as text, or null when it is larger than the limit or arrives after the deadline. */
  private static String readBounded(InputStream stream, long deadline) throws IOException {
    try (InputStream in = stream) {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      byte[] buffer = new byte[8 * 1024];
      while (true) {
        if (System.currentTimeMillis() > deadline) return null;
        int n = in.read(buffer);
        if (n < 0) break;
        out.write(buffer, 0, n);
        if (out.size() > MAX_ANSWER_BYTES) return null;
      }
      return out.toString(StandardCharsets.UTF_8);
    }
  }

  private static final Pattern TAG = Pattern.compile("\"tag_name\"\\s*:\\s*\"([^\"\\\\]{1,64})\"");

  /** The release's tag_name, or null. Only this field is read; the version shape check follows. */
  static String tagName(String json) {
    Matcher m = TAG.matcher(json);
    return m.find() ? m.group(1) : null;
  }

  private static final Pattern SHAPE = Pattern.compile("^[vV]?(\\d{1,9}(?:\\.\\d{1,9})*)(?:[-+][0-9A-Za-z.-]*)?$");

  /**
   * The numeric parts of a version ("0.3.0", optionally "v0.3.0"), or null when it isn't one. A
   * suffix such as "-beta1" is ignored for ordering.
   */
  static List<Integer> parse(String text) {
    if (text == null) return null;
    Matcher m = SHAPE.matcher(text.trim());
    if (!m.matches()) return null;
    List<Integer> parts = new ArrayList<>();
    for (String p : m.group(1).split("\\.")) parts.add(Integer.parseInt(p));
    return parts;
  }

  /** Whether {@code candidate} is later than {@code current}, number by number; null when either isn't a version. */
  static Boolean isNewer(String candidate, String current) {
    List<Integer> a = parse(candidate);
    List<Integer> b = parse(current);
    if (a == null || b == null) return null;
    for (int i = 0; i < Math.max(a.size(), b.size()); i++) {
      int x = i < a.size() ? a.get(i) : 0;
      int y = i < b.size() ? b.get(i) : 0;
      if (x != y) return x > y;
    }
    return false;
  }

  /** A version for display: without its leading v or any suffix ("0.4.0 is available"). */
  static String display(String tag) {
    StringBuilder b = new StringBuilder();
    for (int part : parse(tag)) b.append(b.length() == 0 ? "" : ".").append(part);
    return b.toString();
  }
}
