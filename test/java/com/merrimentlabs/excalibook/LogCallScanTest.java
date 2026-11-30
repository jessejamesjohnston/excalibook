// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * Spec section 10.5: no log call in the shell's source can add anything to a log line but a
 * fixed string and {@link LogValue}s (numbers, booleans and redacted values). AppLog's signature
 * enforces the values; this scan enforces the rest: only AppLog touches android.util.Log, every
 * AppLog call's message is one plain string literal, and only LogText makes redacted values.
 */
final class LogCallScanTest {
  private LogCallScanTest() {}

  private static final Path ROOT = Path.of(System.getProperty("excalibook.root", "."));
  /** The debug build's two lines that pass page text through (its console and the dump command). */
  private static final String DEBUG_EXCEPTION = "// debug only: page text";

  private static List<Path> sources() {
    List<Path> out = new ArrayList<>();
    for (String dir : List.of("src", "release", "debug")) {
      try (Stream<Path> s = Files.walk(ROOT.resolve(dir))) {
        s.filter(p -> p.toString().endsWith(".java")).forEach(out::add);
      } catch (IOException e) {
        throw new UncheckedIOException(e);
      }
    }
    return out;
  }

  private static String read(Path p) {
    try {
      return Files.readString(p);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  public static void onlyAppLogUsesAndroidsLog() {
    Pattern raw = Pattern.compile("\\bLog\\.(v|d|i|w|e|wtf|println)\\(");
    for (Path p : sources()) {
      if (p.getFileName().toString().equals("AppLog.java")) continue;
      String[] lines = read(p).split("\n", -1);
      for (int i = 0; i < lines.length; i++) {
        if (!raw.matcher(lines[i]).find()) continue;
        boolean allowed = p.toString().contains("/debug/") && lines[i].contains(DEBUG_EXCEPTION);
        Check.that(allowed, p + ":" + (i + 1) + " logs without AppLog");
      }
      Check.that(!read(p).contains("System.out") && !read(p).contains("System.err") && !read(p).contains("printStackTrace"),
          p + " prints outside the log");
    }
  }

  public static void everyLogMessageIsOneStringLiteral() {
    Pattern call = Pattern.compile("AppLog\\.(info|warn)\\(");
    Pattern literalThenValues = Pattern.compile("\\A\"(?:[^\"\\\\]|\\\\.)*\"\\s*(\\)|,)");
    int calls = 0;
    for (Path p : sources()) {
      String text = read(p);
      Matcher m = call.matcher(text);
      while (m.find()) {
        calls++;
        String rest = text.substring(m.end());
        Matcher lit = literalThenValues.matcher(rest);
        Check.that(lit.find(), p + ": an AppLog message must be a plain string literal: " + firstLine(rest));
        String argsAfter = rest.substring(lit.end() - 1, closingParen(rest));
        Check.that(!argsAfter.contains("+") && !argsAfter.contains("\""), p + ": values must be LogValues: " + firstLine(rest));
      }
    }
    Check.that(calls > 20, "found the log calls (" + calls + ")");
  }

  public static void onlyLogTextMakesRedactedValues() {
    for (Path p : sources()) {
      String name = p.getFileName().toString();
      if (name.equals("LogText.java") || name.equals("LogValue.java")) continue;
      Check.that(!read(p).contains("LogValue.redacted("), p + " makes a redacted value itself");
    }
  }

  /** The scan itself catches what it should: a concatenated message is refused. */
  public static void theScanRefusesAConcatenatedMessage() {
    Pattern literalThenValues = Pattern.compile("\\A\"(?:[^\"\\\\]|\\\\.)*\"\\s*(\\)|,)");
    Check.that(!literalThenValues.matcher("\"opened \" + name);").find(), "concatenation is refused");
    Check.that(!literalThenValues.matcher("name);").find(), "a variable message is refused");
    Check.that(literalThenValues.matcher("\"save back ok\", LogValue.of(n));").find(), "a fixed message passes");
  }

  private static int closingParen(String s) {
    int depth = 1;
    boolean inString = false;
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (inString) {
        if (c == '\\') i++;
        else if (c == '"') inString = false;
      } else if (c == '"') {
        inString = true;
      } else if (c == '(') {
        depth++;
      } else if (c == ')' && --depth == 0) {
        return i;
      }
    }
    return s.length();
  }

  private static String firstLine(String s) {
    int nl = s.indexOf('\n');
    return nl < 0 ? s : s.substring(0, nl);
  }
}
