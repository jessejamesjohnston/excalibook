// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;

/** Reads a stream whole, up to a limit, so a file is either complete or not used at all. */
final class BoundedRead {
  private BoundedRead() {}

  /** The stream held more bytes than the limit allows. */
  static final class TooLargeException extends IOException {
    private static final long serialVersionUID = 1L;

    TooLargeException() {
      super("over the limit");
    }
  }

  /**
   * Every byte of {@code in}, or an exception: {@link TooLargeException} as soon as more than
   * {@code limit} bytes arrive, or whatever the stream throws. Never returns part of a stream.
   */
  static byte[] readAll(InputStream in, long limit) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buffer = new byte[64 * 1024];
    long total = 0;
    for (int n; (n = in.read(buffer)) != -1; ) {
      total += n;
      if (total > limit) throw new TooLargeException();
      out.write(buffer, 0, n);
    }
    return out.toByteArray();
  }
}
