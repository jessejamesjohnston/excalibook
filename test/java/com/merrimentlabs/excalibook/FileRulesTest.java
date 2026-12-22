// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashSet;
import java.util.Set;

/** Spec sections 6 and 8: files are whole or not at all, saves are written only when whole and their own, tokens can't be guessed. */
final class FileRulesTest {
  private FileRulesTest() {}

  public static void aFileWithinTheLimitIsReadWhole() throws IOException {
    byte[] data = new byte[300_000];
    data[299_999] = 7;
    byte[] read = BoundedRead.readAll(new ByteArrayInputStream(data), data.length);
    Check.equal(data.length, read.length, "length");
    Check.equal((byte) 7, read[299_999], "last byte");
  }

  public static void aFileOverTheLimitIsRefusedNotCut() throws IOException {
    try {
      BoundedRead.readAll(new ByteArrayInputStream(new byte[1001]), 1000);
      Check.that(false, "should refuse");
    } catch (BoundedRead.TooLargeException e) {
      Check.that(true, "refused");
    }
  }

  public static void aStreamThatFailsPartwayGivesNoBytesAtAll() {
    InputStream failing = new InputStream() {
      int served;

      @Override
      public int read() throws IOException {
        if (served++ > 10) throw new IOException("gone");
        return 1;
      }
    };
    try {
      BoundedRead.readAll(failing, 1000);
      Check.that(false, "should fail");
    } catch (IOException e) {
      Check.that(!(e instanceof BoundedRead.TooLargeException), "the provider's failure, not too large");
    }
  }

  public static void aWholeSaveToAKnownTokenIsWritten() {
    Upload u = Upload.start("t", 5, true, "v1");
    u.append(new byte[] {1, 2});
    u.append(new byte[] {3, 4, 5});
    Upload.Result r = u.finish("t");
    Check.equal(null, r.problem, "no problem");
    Check.equal(5, r.bytes.length, "every byte");
  }

  public static void savesThatArentWholeOrTheirOwnAreRefused() {
    Check.equal(Upload.Problem.UNKNOWN_TOKEN, Upload.start("t", 0, false, "v1").finish("t").problem, "unknown token");
    Check.equal(Upload.Problem.WRONG_END, Upload.start("t", 0, true, "v1").finish("other").problem, "another end marker");
    Upload shorter = Upload.start("t", 4, true, "v1");
    shorter.append(new byte[3]);
    Check.equal(Upload.Problem.WRONG_SIZE, shorter.finish("t").problem, "fewer bytes");
    Upload longer = Upload.start("t", 4, true, "v1");
    longer.append(new byte[3]);
    longer.append(new byte[3]);
    Check.equal(Upload.Problem.WRONG_SIZE, longer.finish("t").problem, "more bytes");
    Check.equal(Upload.Problem.BAD_SIZE, Upload.start("t", -1, true, "v1").finish("t").problem, "negative size");
    Check.equal(Upload.Problem.BAD_SIZE, Upload.start("t", Protocol.MAX_FILE_BYTES + 1, true, "v1").finish("t").problem,
        "over the limit");
    for (String none : new String[] {"", null}) {
      Check.equal(Upload.Problem.NO_EXPECTED_VERSION, Upload.start("t", 0, true, none).finish("t").problem,
          "a save that doesn't say which version it replaces");
    }
    Check.equal(Upload.Problem.NOT_STARTED, Upload.notStarted().problem, "no save started");
  }

  public static void tokensAreUnguessableAndForgettable() {
    TokenTable<String> table = new TokenTable<>();
    Set<String> seen = new HashSet<>();
    for (int i = 0; i < 2000; i++) {
      String t = table.add("file" + i);
      Check.that(t.matches("[A-Za-z0-9_-]{22}"), "128 bits, URL-safe: " + t);
      Check.that(seen.add(t), "no repeats");
    }
    String t = table.add("plan");
    Check.equal("plan", table.get(t), "maps back");
    table.forget(t);
    Check.equal(null, table.get(t), "forgotten");
    Check.equal(null, table.get("made-up-token-00000000"), "made up");
    Check.equal(null, table.get(null), "none");
  }
}
