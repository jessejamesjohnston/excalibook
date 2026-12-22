// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.content.ContentResolver;
import android.content.UriPermission;
import android.net.Uri;
import java.util.List;
import java.util.function.Function;
import java.util.function.Predicate;
import java.util.function.Supplier;

/**
 * The shell's side of the drawing's own file (the page's side is web/src/drawingFile.ts): the
 * Open and Save as dialogs the page asks for by id, and write access asked back after a restart.
 * The rules: an answer carries the id it was asked with and goes only to the page that asked; a
 * file gets a token, and so can become a link, only when it is a content file Android granted
 * write access to (FileRules.mayLink); after a restart a token is given back only for a file whose
 * write access was kept and which the provider still finds. Anything else is no token: Ctrl+S
 * says the file can't be reached and asks. The shell keeps no file link of its own: the link lives in the drawing's record.
 */
final class DrawingFiles implements Pickers.PageAnswers {
  private final ContentResolver resolver;
  private final Jobs jobs;
  private final Supplier<FileInbox> inbox;
  private final Supplier<Page> current;
  private final Predicate<Uri> mayWrite;
  private final Function<Uri, String> placeOf;
  private final Predicate<Uri> inTrash;

  DrawingFiles(ContentResolver resolver, Jobs jobs, Supplier<FileInbox> inbox, Supplier<Page> current,
      Predicate<Uri> mayWrite, Function<Uri, String> placeOf, Predicate<Uri> inTrash) {
    this.resolver = resolver;
    this.placeOf = placeOf;
    this.inTrash = inTrash;
    this.jobs = jobs;
    this.inbox = inbox;
    this.current = current;
    this.mayWrite = mayWrite;
  }

  @Override
  public void picked(Page page, String id, boolean save, Uri uri) {
    if (page != current.get()) return;
    if (!save) {
      // The picked file reaches the page as a batch answering this Open (FileInbox decides its token).
      // An address the inbox refuses would leave the page waiting: it is answered as a failure.
      if (!ProviderFiles.isContentFile(uri)) {
        ended(page, id, "failed");
        return;
      }
      inbox.get().add(List.of(uri), id);
      return;
    }
    jobs.background(() -> {
      boolean linkable = FileRules.mayLink(uri.getScheme(), mayWrite.test(uri));
      String name = "";
      String place = "";
      boolean keeps = false;
      try {
        name = ProviderFiles.facts(resolver, uri).name;
        if (linkable) {
          keeps = ProviderFiles.keepAccess(resolver, uri);
          place = placeOf.apply(uri);
        }
      } catch (RuntimeException e) {
        AppLog.warn("couldn't ask the provider about the saved file", LogText.uri(uri.toString()), LogText.error(e));
        linkable = false;
      }
      boolean writable = linkable;
      boolean kept = keeps;
      String fileName = name;
      String folder = place;
      jobs.onMain(() -> {
        if (page != current.get()) return;
        String token = writable ? page.tokens.add(uri) : "";
        page.send(Protocol.PICK_DONE, "id", id, "outcome", "picked", "token", token,
            "uri", writable ? uri.toString() : "", "name", fileName, "place", writable ? folder : "",
            "kept", Boolean.toString(writable && kept));
      });
    });
  }

  @Override
  public void ended(Page page, String id, String outcome) {
    if (page == current.get()) page.send(Protocol.PICK_DONE, "id", id, "outcome", outcome);
  }

  /** file.resume: a token for the file at `address` again, if its write access was kept and it is still there. */
  void resume(Page page, String id, String address) {
    if (!FileRules.isRequestId(id)) return;
    jobs.background(() -> {
      Uri uri = Uri.parse(address);
      boolean kept = ProviderFiles.isContentFile(uri) && keptWriteAccess(uri);
      boolean found = false;
      String name = "";
      String place = "";
      if (kept) {
        try {
          ProviderFiles.Facts facts = ProviderFiles.facts(resolver, uri);
          name = facts.name;
          found = facts.found && !inTrash.test(uri);
          if (found) place = placeOf.apply(uri);
        } catch (RuntimeException e) {
          // The file moved or the provider refuses: no token.
        }
      }
      boolean ok = FileRules.mayResume(uri.getScheme(), kept, found);
      // With write access kept, a file the provider doesn't find is gone; without it, nobody can tell.
      boolean gone = kept && !found;
      AppLog.info("write access to the drawing's file after a restart", LogValue.of(ok));
      String fileName = name;
      String folder = place;
      jobs.onMain(() -> {
        if (page != current.get()) return;
        page.send(Protocol.FILE_RESUMED, "id", id, "token", ok ? page.tokens.add(uri) : "",
            "gone", Boolean.toString(gone), "name", fileName, "place", folder);
      });
    });
  }

  private boolean keptWriteAccess(Uri uri) {
    for (UriPermission p : resolver.getPersistedUriPermissions()) {
      if (p.getUri().equals(uri) && p.isWritePermission()) return true;
    }
    return false;
  }
}
