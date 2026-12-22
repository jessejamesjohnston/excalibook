// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.HexFormat;

/**
 * The write of one save back (spec section 8), on streams, so the JVM tests run all of it. The
 * file's current bytes are read first. The save is written only when they are still the version the
 * page expects, so a file changed by anything else since Excalibook last opened or saved it is
 * never overwritten without a question; and they are put back if the write fails.
 */
final class SaveWrite {
  /** What the page expects of a file the person just chose in the Save dialog: any content. */
  static final String ANY_VERSION = "any";

  /** The file being saved to. */
  interface Target {
    /** Its bytes; null or an exception when it can't be read. */
    InputStream read() throws IOException;

    /** A stream that replaces everything in it. */
    OutputStream replace() throws IOException;
  }

  /** How a save ended. */
  enum End {
    /** Written, or it held these very bytes already. */
    SAVED,
    /** Not written: the file isn't the version the page expects. */
    CHANGED,
    /** Not written: the file is gone, or closed to Excalibook. */
    LOST,
    /** Not written; the file is as it was. */
    FAILED,
    /** The write failed partway and the old bytes couldn't be put back. */
    DAMAGED,
  }

  /** How a save ended, and the version the file holds now ("" when that isn't known). */
  static final class Outcome {
    final End end;
    final String version;

    private Outcome(End end, String version) {
      this.end = end;
      this.version = version;
    }

    static Outcome of(End end) {
      return new Outcome(end, "");
    }
  }

  private SaveWrite() {}

  /** The version of a file's content: the SHA-256 of its bytes. */
  static String version(byte[] bytes) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("every Android and Java release has SHA-256", e);
    }
  }

  /** What reading the file gave: its bytes, or why there are none. */
  static final class Look {
    static final Look LOST = new Look(null, true);
    private static final Look FAILED = new Look(null, false);

    /** Every byte of the file, or null. */
    final byte[] bytes;
    /** Without bytes: whether the file is gone or closed to Excalibook, rather than failing to read. */
    final boolean lost;

    private Look(byte[] bytes, boolean lost) {
      this.bytes = bytes;
      this.lost = lost;
    }
  }

  /** Reads the file whole. */
  static Look look(Target target) {
    try (InputStream in = target.read()) {
      if (in == null) {
        AppLog.warn("couldn't read the drawing's file: the provider offers no stream");
        return Look.FAILED;
      }
      return new Look(BoundedRead.readAll(in, Protocol.MAX_FILE_BYTES), false);
    } catch (FileNotFoundException | SecurityException e) {
      AppLog.warn("the drawing's file is gone or closed to Excalibook", LogText.error(e));
      return Look.LOST;
    } catch (IOException | RuntimeException e) {
      AppLog.warn("couldn't read the drawing's file", LogText.error(e));
      return Look.FAILED;
    }
  }

  /** Writes {@code bytes} over a file that must still be the version {@code expect}. */
  static Outcome write(Target target, byte[] bytes, String expect) {
    Look look = look(target);
    if (look.bytes == null) return Outcome.of(look.lost ? End.LOST : End.FAILED);
    byte[] before = look.bytes;
    if (Arrays.equals(before, bytes)) {
      AppLog.info("save back ok: the file holds these bytes already", LogValue.of(bytes.length));
      return new Outcome(End.SAVED, version(bytes));
    }
    String found = version(before);
    if (!ANY_VERSION.equals(expect) && !found.equals(expect)) {
      AppLog.info("save back stopped: the file changed since it was last opened or saved");
      return new Outcome(End.CHANGED, found);
    }
    OutputStream out;
    try {
      out = target.replace();
      if (out == null) throw new IOException("no stream");
    } catch (SecurityException e) {
      AppLog.warn("save back stopped: Excalibook may no longer write to the file", LogText.error(e));
      return Outcome.of(End.LOST);
    } catch (IOException | RuntimeException e) {
      AppLog.warn("save back failed: the provider can't truncate the file", LogText.error(e));
      return Outcome.of(End.FAILED);
    }
    try (OutputStream o = out) {
      o.write(bytes);
    } catch (IOException | RuntimeException e) {
      AppLog.warn("save back failed while writing; putting the old file back", LogText.error(e));
      return putBack(target, before);
    }
    AppLog.info("save back ok", LogValue.of(bytes.length));
    return new Outcome(End.SAVED, version(bytes));
  }

  private static Outcome putBack(Target target, byte[] before) {
    try (OutputStream out = target.replace()) {
      if (out == null) throw new IOException("no stream");
      out.write(before);
      return Outcome.of(End.FAILED);
    } catch (IOException | RuntimeException e) {
      AppLog.warn("couldn't put the old file back; the file may be damaged", LogText.error(e));
      return Outcome.of(End.DAMAGED);
    }
  }
}
