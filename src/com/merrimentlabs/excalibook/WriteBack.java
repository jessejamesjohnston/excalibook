// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.content.ContentResolver;
import android.net.Uri;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.function.Predicate;
import java.util.function.Supplier;

/**
 * Saves back to a file the page was handed with a token (spec section 8). The bytes of a save
 * collect in the page's {@link Upload}; once whole and its own, the save is written on the file
 * thread by {@link SaveWrite}, over the version of the file the page expects and no other. The page
 * hears how it ended; an error's reason goes only to the log.
 */
final class WriteBack {
  private final ContentResolver resolver;
  private final Jobs jobs;
  private final Supplier<Page> current;
  private final Predicate<Uri> inTrash;

  WriteBack(ContentResolver resolver, Jobs jobs, Supplier<Page> current, Predicate<Uri> inTrash) {
    this.resolver = resolver;
    this.jobs = jobs;
    this.current = current;
    this.inTrash = inTrash;
  }

  /** {@code writeback}: a save to {@code token} of {@code size} bytes, over the version {@code expect}, starts. */
  void begin(Page page, String token, long size, String expect) {
    page.upload = Upload.start(token, size, page.tokens.get(token) != null, expect);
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
      reply(page, token, SaveWrite.Outcome.of(SaveWrite.End.FAILED));
      return;
    }
    Uri uri = page.tokens.get(token);
    byte[] bytes = result.bytes;
    String expect = upload.expect();
    jobs.background(() -> {
      SaveWrite.Outcome outcome = SaveWrite.write(target(uri), bytes, expect);
      jobs.onMain(() -> reply(page, token, outcome));
    });
  }

  /** {@code file.check}: what the file behind {@code token} holds now. Writes nothing. */
  void check(Page page, String id, String token) {
    if (!FileRules.isRequestId(id)) return;
    Uri uri = page.tokens.get(token);
    jobs.background(() -> {
      SaveWrite.Look look = uri == null ? SaveWrite.Look.LOST : SaveWrite.look(target(uri));
      jobs.onMain(() -> {
        if (page != current.get()) return;
        String state = look.bytes != null ? "found" : look.lost ? "lost" : "failed";
        page.send(Protocol.FILE_CHECKED, "id", id, "state", state,
            "version", look.bytes == null ? "" : SaveWrite.version(look.bytes));
      });
    });
  }

  private void reply(Page page, String token, SaveWrite.Outcome outcome) {
    if (page != current.get()) return;
    switch (outcome.end) {
      case SAVED:
        page.send(Protocol.WRITEBACK_DONE, "token", token, "ok", "true", "version", outcome.version);
        return;
      case CHANGED:
        // The token stays: the page asks, and a yes saves again over the version found.
        page.send(Protocol.WRITEBACK_DONE, "token", token, "ok", "false", "damaged", "false", "why", "changed",
            "version", outcome.version);
        return;
      case LOST:
      case FAILED:
      case DAMAGED:
      default:
        page.tokens.forget(token);
        page.send(Protocol.WRITEBACK_DONE, "token", token, "ok", "false",
            "damaged", Boolean.toString(outcome.end == SaveWrite.End.DAMAGED),
            "why", outcome.end == SaveWrite.End.LOST ? "lost" : "");
    }
  }

  /** A file by its address, as {@link SaveWrite} reads and replaces it. */
  private SaveWrite.Target target(Uri uri) {
    return new SaveWrite.Target() {
      @Override
      public InputStream read() throws IOException {
        if (inTrash.test(uri)) throw new FileNotFoundException("in the trash");
        return resolver.openInputStream(uri);
      }

      @Override
      public OutputStream replace() throws IOException {
        return resolver.openOutputStream(uri, "wt");
      }
    };
  }
}
