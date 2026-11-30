// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import com.merrimentlabs.excalibook.UpdateCheck.Outcome;
import com.merrimentlabs.excalibook.UpdateCheck.Result;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The update check against a local server standing in for GitHub (app-standard rule 35): each
 * answer, each failure, the limits, and the exact request. The opener sends the check's one
 * address to the local server, keeping its path, and records every address it was asked for.
 */
final class UpdateCheckTest {
  private UpdateCheckTest() {}

  /** What the server saw of one request. */
  record Seen(String method, String path, String query, Map<String, List<String>> headers, int bodyBytes) {}

  /** A local server that answers every request with {@code answer}, recording what it saw. */
  private static final class Fake implements AutoCloseable {
    final HttpServer server;
    final List<Seen> seen = new ArrayList<>();
    final List<String> asked = new ArrayList<>();
    final AtomicInteger elsewhere = new AtomicInteger();

    interface Answer {
      void answer(HttpExchange e) throws IOException;
    }

    Fake(Answer answer) throws IOException {
      server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
      server.createContext("/", e -> {
        Map<String, List<String>> h = new TreeMap<>(String.CASE_INSENSITIVE_ORDER);
        h.putAll(e.getRequestHeaders());
        byte[] body = e.getRequestBody().readAllBytes();
        synchronized (seen) {
          seen.add(new Seen(e.getRequestMethod(), e.getRequestURI().getPath(), e.getRequestURI().getQuery(), h, body.length));
        }
        try {
          answer.answer(e);
        } finally {
          e.close();
        }
      });
      server.createContext("/elsewhere", e -> {
        elsewhere.incrementAndGet();
        send(e, 200, "{\"tag_name\":\"v99.0.0\"}");
      });
      server.start();
    }

    String base() {
      return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    UpdateCheck check(long totalMillis) {
      return new UpdateCheck(address -> {
        asked.add(address);
        return (HttpURLConnection) new URL(base() + URI.create(address).getRawPath()).openConnection();
      }, totalMillis);
    }

    Result run(String installed) {
      return check(5_000).check(installed);
    }

    @Override
    public void close() {
      server.stop(0);
    }
  }

  private static void send(HttpExchange e, int status, String body) throws IOException {
    byte[] b = body.getBytes(StandardCharsets.UTF_8);
    e.sendResponseHeaders(status, b.length == 0 ? -1 : b.length);
    if (b.length > 0) {
      try (OutputStream out = e.getResponseBody()) {
        out.write(b);
      }
    }
  }

  private static Result answered(int status, String body, String installed) throws IOException {
    try (Fake f = new Fake(e -> send(e, status, body))) {
      return f.run(installed);
    }
  }

  public static void aNewerReleaseIsAvailableWithoutItsV() throws IOException {
    Result r = answered(200, "{\"url\":\"x\",\"tag_name\":\"v0.3.0\",\"name\":\"Excalibook 0.3.0\"}", "0.2.0");
    Check.equal(Outcome.AVAILABLE, r.outcome(), "newer");
    Check.equal("0.3.0", r.version(), "shown without its v");
    Check.equal("0.10.0", answered(200, "{\"tag_name\": \"0.10.0\"}", "0.9.0").version(), "0.10 is newer than 0.9");
  }

  public static void theSameOrAnOlderReleaseIsTheLatest() throws IOException {
    Check.equal(Outcome.UP_TO_DATE, answered(200, "{\"tag_name\":\"v0.2.0\"}", "0.2.0").outcome(), "same");
    Check.equal(Outcome.UP_TO_DATE, answered(200, "{\"tag_name\":\"v0.1.0\"}", "0.2.0").outcome(), "older");
    Check.equal(Outcome.UP_TO_DATE, answered(200, "{\"tag_name\":\"v0.2\"}", "0.2.0").outcome(), "0.2 equals 0.2.0");
  }

  public static void noPublishedReleaseIsSaidSo() throws IOException {
    Check.equal(Outcome.NO_RELEASE, answered(404, "{\"message\":\"Not Found\"}", "0.2.0").outcome(), "404");
  }

  public static void aServerErrorARateLimitOrAnOddAnswerFails() throws IOException {
    Check.equal(Outcome.FAILED, answered(500, "", "0.2.0").outcome(), "server error");
    Check.equal(Outcome.FAILED, answered(403, "{\"message\":\"API rate limit exceeded\"}", "0.2.0").outcome(), "rate limit");
    Check.equal(Outcome.FAILED, answered(429, "", "0.2.0").outcome(), "too many requests");
    Check.equal(Outcome.FAILED, answered(200, "not json", "0.2.0").outcome(), "not json");
    Check.equal(Outcome.FAILED, answered(200, "{\"name\":\"no tag\"}", "0.2.0").outcome(), "no tag");
    Check.equal(Outcome.FAILED, answered(200, "{\"tag_name\":\"latest\"}", "0.2.0").outcome(), "a tag that isn't a version");
    Check.equal(Outcome.FAILED, answered(200, "{\"tag_name\":\"v9.9.9 <b>now</b>\"}", "0.2.0").outcome(), "text after the version");
    Check.equal(Outcome.FAILED, answered(200, "{\"tag_name\":\"v0.3.0\"}", "not a version").outcome(), "an unreadable installed version");
    Check.equal(Outcome.FAILED, answered(204, "", "0.2.0").outcome(), "an empty answer");
  }

  public static void aRedirectIsNotFollowed() throws IOException {
    try (Fake f = new Fake(e -> {
      e.getResponseHeaders().add("Location", "/elsewhere");
      send(e, 302, "");
    })) {
      Check.equal(Outcome.FAILED, f.run("0.2.0").outcome(), "a redirect is a failed check");
      Check.equal(0, f.elsewhere.get(), "the redirect's target is never asked");
    }
  }

  public static void anAnswerFarLargerThanAReleaseIsRefused() throws IOException {
    String big = "{\"tag_name\":\"v0.3.0\",\"body\":\"" + "x".repeat(UpdateCheck.MAX_ANSWER_BYTES) + "\"}";
    Check.equal(Outcome.FAILED, answered(200, big, "0.2.0").outcome(), "over the limit");
    String fits = "{\"tag_name\":\"v0.3.0\",\"body\":\"" + "x".repeat(UpdateCheck.MAX_ANSWER_BYTES - 100) + "\"}";
    Check.equal(Outcome.AVAILABLE, answered(200, fits, "0.2.0").outcome(), "just under the limit");
  }

  public static void anAnswerThatTricklesInPastTheTotalTimeFails() throws IOException {
    try (Fake f = new Fake(e -> {
      e.sendResponseHeaders(200, 0);
      try (OutputStream out = e.getResponseBody()) {
        for (int i = 0; i < 12; i++) {
          out.write(" ".getBytes(StandardCharsets.US_ASCII));
          out.flush();
          Thread.sleep(50);
        }
        out.write("{\"tag_name\":\"v0.3.0\"}".getBytes(StandardCharsets.US_ASCII));
      } catch (InterruptedException ex) {
        Thread.currentThread().interrupt();
      } catch (IOException ex) {
        // The check hung up, as it should.
      }
    })) {
      Check.equal(Outcome.FAILED, f.check(200).check("0.2.0").outcome(), "past the total time");
    }
  }

  public static void noConnectionIsOffline() throws IOException {
    int port;
    try (ServerSocket s = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
      port = s.getLocalPort();
    }
    String closed = "http://127.0.0.1:" + port + "/x";
    Result r = new UpdateCheck(a -> (HttpURLConnection) new URL(closed).openConnection(), 5_000).check("0.2.0");
    Check.equal(Outcome.OFFLINE, r.outcome(), "nothing listening");
    Result thrown = new UpdateCheck(a -> {
      throw new IOException("no network");
    }, 5_000).check("0.2.0");
    Check.equal(Outcome.OFFLINE, thrown.outcome(), "the connection can't be opened");
    Result error = new UpdateCheck(a -> {
      throw new OutOfMemoryError("odd");
    }, 5_000).check("0.2.0");
    Check.equal(Outcome.FAILED, error.outcome(), "an Error is a failed check, not a crash");
  }

  /** The request carries the app's name and nothing about the person, the device or the version. */
  public static void itAsksOneAddressWithTheAppsNameAndNothingElse() throws IOException {
    try (Fake f = new Fake(e -> send(e, 200, "{\"tag_name\":\"v0.2.0\"}"))) {
      f.run("0.2.0");
      Check.equal(List.of(UpdateCheck.LATEST), f.asked, "one address, the fixed one");
      Check.equal("https://api.github.com/repos/jessejamesjohnston/excalibook/releases/latest", UpdateCheck.LATEST, "the address");
      Check.equal(1, f.seen.size(), "one request");
      Seen s = f.seen.get(0);
      Check.equal("GET", s.method(), "a GET");
      Check.equal("/repos/jessejamesjohnston/excalibook/releases/latest", s.path(), "the path");
      Check.equal(null, s.query(), "no query");
      Check.equal(0, s.bodyBytes(), "no body");
      Check.equal(List.of("Excalibook"), s.headers().get("User-Agent"), "the app's name only");
      Check.equal(List.of("application/vnd.github+json"), s.headers().get("Accept"), "GitHub's JSON");
      Set<String> allowed = Set.of("user-agent", "accept", "host", "connection", "cache-control", "pragma");
      for (String h : s.headers().keySet()) {
        Check.that(allowed.contains(h.toLowerCase(java.util.Locale.ROOT)), "no other header: " + h);
        for (String v : s.headers().get(h)) Check.that(!v.contains("0.2.0"), "the installed version isn't sent: " + h);
      }
    }
    Check.equal("https://github.com/jessejamesjohnston/excalibook/releases/latest", UpdateCheck.RELEASES_PAGE,
        "View release opens a fixed address");
  }

  public static void versionsCompareNumberByNumber() {
    Check.equal(Boolean.TRUE, UpdateCheck.isNewer("0.10.0", "0.9.0"), "0.10 > 0.9");
    Check.equal(Boolean.TRUE, UpdateCheck.isNewer("v1.0.0", "0.99.99"), "1.0 > 0.99");
    Check.equal(Boolean.FALSE, UpdateCheck.isNewer("1.0", "1.0.0"), "1.0 == 1.0.0");
    Check.equal(Boolean.FALSE, UpdateCheck.isNewer("0.2.0-beta1", "0.2.0"), "a suffix doesn't order");
    Check.equal(null, UpdateCheck.isNewer("", "0.2.0"), "empty");
    Check.equal(null, UpdateCheck.isNewer(null, "0.2.0"), "null");
    Check.equal(null, UpdateCheck.isNewer("1..0", "0.2.0"), "an empty part");
    Check.equal(null, UpdateCheck.isNewer("99999999999.0", "0.2.0"), "a number too long to be a version");
    Check.equal("0.3.0", UpdateCheck.display("v0.3.0-rc1"), "display keeps only the numbers");
  }
}
