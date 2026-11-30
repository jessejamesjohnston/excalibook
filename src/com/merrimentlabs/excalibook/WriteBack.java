// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.content.ContentResolver;
import android.net.Uri;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.function.Supplier;

/**
 * Saves back to a file the page was handed with a token (spec section 8). The bytes of a save
 * collect in the page's {@link Upload}; once whole and its own, the save is written on the file
 * thread: the file's current bytes are read first, the new ones written through a truncating
 * mode, and on a failed write the old bytes go back. The page hears only ok or not, and whether
 * the file may be damaged; the reason goes to the log.
 */
final class WriteBack {
  private final ContentResolver resolver;
  private final Jobs jobs;
  private final Supplier<Page> current;

  WriteBack(ContentResolver resolver, Jobs jobs, Supplier<Page> current) {
    this.resolver = resolver;
    this.jobs = jobs;
    this.current = current;
  }

  /** {@code writeback}: a save to {@code token} of {@code size} bytes starts. */
  void begin(Page page, String token, long size) {
    page.upload = Upload.start(token, size, page.tokens.get(token) != null);
  }

  /** A binary chunk of the save in progress. */
  void chunk(Page page, byte[] bytes) {
    if (page.upload != null) page.upload.append(bytes);
    else AppLog.warn("bytes arrived with no save in progress", LogValue.of(bytes.length));
  }

  /** {@code writeback.end}: writes the save if it is whole and its own, then replies. */
  void end(Page page, String endToken) {
    Upload upload = page.upload;
    page.upload = null;
    Upload.Result result = upload == null ? Upload.notStarted() : upload.finish(endToken);
    String token = upload == null ? endToken : upload.token();
    if (result.problem != null) {
      AppLog.warn("save back refused", LogText.reason(result.problem));
      reply(page, token, Outcome.failed(false));
      return;
    }
    Uri uri = page.tokens.get(token);
    byte[] bytes = result.bytes;
    jobs.background(() -> {
      Outcome outcome = write(uri, bytes);
      jobs.onMain(() -> reply(page, token, outcome));
    });
  }

  private void reply(Page page, String token, Outcome outcome) {
    if (page != current.get()) return;
    if (outcome.ok) {
      page.send(Protocol.WRITEBACK_DONE, "token", token, "ok", "true");
    } else {
      page.tokens.forget(token);
      page.send(Protocol.WRITEBACK_DONE, "token", token, "ok", "false", "damaged", Boolean.toString(outcome.damaged));
    }
  }

  /** How a write ended. */
  static final class Outcome {
    final boolean ok;
    final boolean damaged;

    private Outcome(boolean ok, boolean damaged) {
      this.ok = ok;
      this.damaged = damaged;
    }

    static Outcome failed(boolean damaged) {
      return new Outcome(false, damaged);
    }
  }

  /** On the file thread: the write itself, which never leaves the file worse than it found it if it can help it. */
  private Outcome write(Uri uri, byte[] bytes) {
    byte[] before;
    try (InputStream in = resolver.openInputStream(uri)) {
      if (in == null) {
        AppLog.warn("save back failed: the provider offers no stream to keep a copy");
        return Outcome.failed(false);
      }
      before = BoundedRead.readAll(in, Protocol.MAX_FILE_BYTES);
    } catch (IOException | RuntimeException e) {
      AppLog.warn("save back failed: couldn't keep a copy of the file", LogText.error(e));
      return Outcome.failed(false);
    }
    OutputStream out;
    try {
      out = resolver.openOutputStream(uri, "wt");
      if (out == null) throw new IOException("no stream");
    } catch (IOException | RuntimeException e) {
      AppLog.warn("save back failed: the provider can't truncate the file", LogText.error(e));
      return Outcome.failed(false);
    }
    try (OutputStream o = out) {
      o.write(bytes);
    } catch (IOException | RuntimeException e) {
      AppLog.warn("save back failed while writing; putting the old file back", LogText.error(e));
      return restore(uri, before);
    }
    AppLog.info("save back ok", LogValue.of(bytes.length));
    return new Outcome(true, false);
  }

  private Outcome restore(Uri uri, byte[] before) {
    try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
      if (out == null) throw new IOException("no stream");
      out.write(before);
      return Outcome.failed(false);
    } catch (IOException | RuntimeException e) {
      AppLog.warn("couldn't put the old file back; the file may be damaged", LogText.error(e));
      return Outcome.failed(true);
    }
  }
}
