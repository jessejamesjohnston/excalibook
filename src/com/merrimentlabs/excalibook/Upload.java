// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.ByteArrayOutputStream;

/**
 * The bytes of one save back as the page sends them: {@code writeback}, binary chunks, then
 * {@code writeback.end} (spec section 8, items 3 and 4). A save is written only when it is
 * whole and its own; {@link #finish} says which rule a save broke.
 */
final class Upload {
  /** Why a save can't be written. Names no file: these go to the log. */
  enum Problem {
    /** The token isn't one the shell gave the current page. */
    UNKNOWN_TOKEN,
    /** The end marker names another token than the save started with. */
    WRONG_END,
    /** More or fewer bytes arrived than the save declared. */
    WRONG_SIZE,
    /** The declared size is negative or over the limit. */
    BAD_SIZE,
    /** The save doesn't say which version of the file it expects to replace. */
    NO_EXPECTED_VERSION,
    /** An end marker or bytes arrived with no save in progress. */
    NOT_STARTED,
  }

  /** The outcome of finish: the bytes to write, or the problem. */
  static final class Result {
    final byte[] bytes;
    final Problem problem;

    private Result(byte[] bytes, Problem problem) {
      this.bytes = bytes;
      this.problem = problem;
    }
  }

  private final String token;
  private final long declared;
  private final boolean tokenKnown;
  private final String expect;
  private final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
  private boolean overflow;

  private Upload(String token, long declared, boolean tokenKnown, String expect) {
    this.token = token;
    this.declared = declared;
    this.tokenKnown = tokenKnown;
    this.expect = expect;
  }

  /**
   * Starts a save to {@code token}; {@code tokenKnown} is whether the page's table holds it, and
   * {@code expect} the version of the file it may replace (SaveWrite).
   */
  static Upload start(String token, long declaredSize, boolean tokenKnown, String expect) {
    return new Upload(token, declaredSize, tokenKnown, expect);
  }

  /** The version of the file the save may replace. */
  String expect() {
    return expect;
  }

  /** The token the save started with. */
  String token() {
    return token;
  }

  /** Adds a chunk. Bytes past the declared size are not kept; the save then fails at finish. */
  void append(byte[] chunk) {
    if (overflow || !sizeOk()) return;
    if (bytes.size() + (long) chunk.length > declared) {
      overflow = true;
      return;
    }
    bytes.write(chunk, 0, chunk.length);
  }

  /** The save as it ended with {@code endToken}: the bytes, or the first rule it broke. */
  Result finish(String endToken) {
    if (!tokenKnown) return new Result(null, Problem.UNKNOWN_TOKEN);
    if (!token.equals(endToken)) return new Result(null, Problem.WRONG_END);
    if (!sizeOk()) return new Result(null, Problem.BAD_SIZE);
    if (expect == null || expect.isEmpty()) return new Result(null, Problem.NO_EXPECTED_VERSION);
    if (overflow || bytes.size() != declared) return new Result(null, Problem.WRONG_SIZE);
    return new Result(bytes.toByteArray(), null);
  }

  /** The result for an end marker or chunk with no save in progress. */
  static Result notStarted() {
    return new Result(null, Problem.NOT_STARTED);
  }

  private boolean sizeOk() {
    return declared >= 0 && declared <= Protocol.MAX_FILE_BYTES;
  }
}
