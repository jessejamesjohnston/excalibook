// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.content.ContentResolver;
import android.net.Uri;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.function.Supplier;

/**
 * Files opened with or shared to Excalibook, on their way to the page (spec section 6). Files
 * wait in arrival order until the page has said {@code ready}, then go as one batch. Each file is
 * read whole on the file thread before its header is sent, so a file that fails partway never
 * reaches the page; batches never interleave.
 */
final class FileInbox {
  /** Opens a file for reading; the debug build can make one fail partway. */
  interface Opener {
    InputStream open(Uri uri) throws IOException;
  }

  /** How a failed file is shown: a toast with the resource and, for too_large, the name. */
  interface Toaster {
    void toast(int resource, String name);
  }

  private final ContentResolver resolver;
  private final Jobs jobs;
  private final Opener opener;
  private final Predicate<Uri> mayWrite;
  private final Function<Uri, String> placeOf;
  private final Supplier<Page> current;
  private final Toaster toaster;
  /** A file waiting for the page, with the id of the Open it answers ("" for Open with and Share). */
  private static final class Waiting {
    final Uri uri;
    final String pick;

    Waiting(Uri uri, String pick) {
      this.uri = uri;
      this.pick = pick;
    }
  }

  private final ArrayDeque<Waiting> waiting = new ArrayDeque<>();
  private boolean delivering;

  FileInbox(ContentResolver resolver, Jobs jobs, Opener opener, Predicate<Uri> mayWrite, Function<Uri, String> placeOf,
      Supplier<Page> current, Toaster toaster) {
    this.resolver = resolver;
    this.placeOf = placeOf;
    this.jobs = jobs;
    this.opener = opener;
    this.mayWrite = mayWrite;
    this.current = current;
    this.toaster = toaster;
  }

  /** Adds files from Open with or Share to the end of the queue (never replacing ones waiting). */
  void add(List<Uri> uris) {
    add(uris, "");
  }

  /** Adds files, answering the page's Open `pick` ("" for none); they go as a batch of their own. */
  void add(List<Uri> uris, String pick) {
    for (Uri u : uris) {
      if (ProviderFiles.isContentFile(u)) waiting.add(new Waiting(u, pick));
    }
    deliver();
  }

  /** How many files wait for the page. */
  int waiting() {
    return waiting.size();
  }

  /** Sends the waiting files as one batch, if the page is ready and no batch is under way. */
  void deliver() {
    Page page = current.get();
    if (delivering || waiting.isEmpty() || page == null || !page.isReady()) return;
    // One batch per Open (or per run of Open with and Share files), in arrival order.
    String pick = waiting.peekFirst().pick;
    List<Waiting> batch = new ArrayList<>();
    while (!waiting.isEmpty() && waiting.peekFirst().pick.equals(pick)) batch.add(waiting.pollFirst());
    delivering = true;
    AppLog.info("delivering files", LogValue.of(batch.size()), LogValue.of(!pick.isEmpty()));
    page.send(Protocol.OPEN_BEGIN, "pick", pick);
    jobs.background(() -> readBatch(page, batch));
  }

  /** On the file thread: each file read whole, then handed to the main thread to send. */
  private void readBatch(Page page, List<Waiting> batch) {
    for (int i = 0; i < batch.size(); i++) {
      Read read = read(batch.get(i).uri);
      boolean[] sent = {false};
      CountDownLatch done = new CountDownLatch(1);
      jobs.onMain(() -> {
        sent[0] = send(page, read);
        done.countDown();
      });
      try {
        done.await();
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        return;
      }
      if (!sent[0]) {
        // The page was replaced mid-batch: the files not yet sent wait for the new page.
        List<Waiting> rest = batch.subList(i, batch.size());
        jobs.onMain(() -> requeueFront(rest));
        return;
      }
    }
    jobs.onMain(() -> {
      if (page == current.get()) page.send(Protocol.OPEN_END);
      delivering = false;
      deliver();
    });
  }

  private void requeueFront(List<Waiting> rest) {
    for (int i = rest.size() - 1; i >= 0; i--) waiting.addFirst(rest.get(i));
    delivering = false;
    deliver();
  }

  /** What reading one file produced. */
  private static final class Read {
    Uri uri;
    String name = "";
    String mime = "";
    byte[] bytes;
    /** Whether the file may be the drawing's link (content, write access granted), and its folder. */
    boolean linkable;
    String place = "";
    /** Whether Android keeps the write access across restarts. */
    boolean kept;
    /** The version of its bytes (SaveWrite.version), for a file that may be the drawing's link. */
    String version = "";
    /** 0 when the bytes are good, else the toast's string resource. */
    int problem;
  }

  private Read read(Uri uri) {
    Read r = new Read();
    r.uri = uri;
    long size;
    try {
      ProviderFiles.Facts facts = ProviderFiles.facts(resolver, uri);
      r.name = facts.name;
      size = facts.size;
      String type = resolver.getType(uri);
      r.mime = type == null ? "" : type;
    } catch (RuntimeException e) {
      AppLog.warn("couldn't ask the provider about a file", LogText.uri(uri.toString()), LogText.error(e));
      r.problem = R.string.file_error;
      return r;
    }
    if (r.name.isEmpty()) r.name = "file";
    r.linkable = FileRules.mayLink(uri.getScheme(), mayWrite.test(uri));
    if (r.linkable) {
      // Write access kept across restarts where the provider offers it (the system's dialogs
      // do); the page asks for it back by address (file.resume) and the shell checks it then.
      r.kept = ProviderFiles.keepAccess(resolver, uri);
      r.place = placeOf.apply(uri);
    }
    if (size > Protocol.MAX_FILE_BYTES) {
      AppLog.warn("file too large", LogText.fileName(r.name), LogValue.of(size));
      r.problem = R.string.too_large;
      return r;
    }
    try (InputStream in = opener.open(uri)) {
      if (in == null) throw new IOException("no stream");
      r.bytes = BoundedRead.readAll(in, Protocol.MAX_FILE_BYTES);
      if (r.linkable) r.version = SaveWrite.version(r.bytes);
    } catch (BoundedRead.TooLargeException e) {
      AppLog.warn("file too large while reading", LogText.fileName(r.name));
      r.problem = R.string.too_large;
    } catch (IOException | RuntimeException e) {
      AppLog.warn("couldn't read a file", LogText.fileName(r.name), LogText.uri(uri.toString()), LogText.error(e));
      r.problem = R.string.file_read_failed;
    }
    return r;
  }

  /** On the main thread: sends one file to the page; false when the page is no longer current. */
  private boolean send(Page page, Read r) {
    if (page != current.get() || !page.isReady()) return false;
    if (r.problem != 0) {
      toaster.toast(r.problem, r.name);
      return true;
    }
    String token = r.linkable ? page.tokens.add(r.uri) : "";
    page.send(Protocol.OPEN_FILE, "name", r.name, "mime", r.mime, "token", token,
        "uri", token.isEmpty() ? "" : r.uri.toString(), "place", token.isEmpty() ? "" : r.place,
        "version", token.isEmpty() ? "" : r.version, "kept", Boolean.toString(!token.isEmpty() && r.kept));
    for (int at = 0; at < r.bytes.length; at += Protocol.CHUNK_BYTES) {
      page.sendBytes(Arrays.copyOfRange(r.bytes, at, Math.min(r.bytes.length, at + Protocol.CHUNK_BYTES)));
    }
    AppLog.info("sent a file", LogText.fileName(r.name), LogValue.of(r.bytes.length), LogValue.of(!token.isEmpty()));
    return true;
  }
}
