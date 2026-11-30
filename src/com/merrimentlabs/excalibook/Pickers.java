// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient.FileChooserParams;
import android.webkit.WebView;
import java.util.ArrayList;
import java.util.List;

/**
 * The system's Open and Save dialogs (spec section 12), for two kinds of request: the drawing's
 * own Open and Save as, which the page asks for with an id (pick.open, pick.save), and the web
 * view's file chooser for everything else (exports, the library, Save a copy), which never links a
 * file to the drawing. One dialog is pending at a time: a new request cancels the one before, and a
 * dialog's answer goes only to the request that opened it (each opens with its own request code).
 */
final class Pickers {
  /** Download on the device's own storage, where the Save dialog starts. */
  private static final Uri DOWNLOAD = DocumentsContract.buildDocumentUri(
      "com.android.externalstorage.documents", "primary:Download");
  /** The type the drawing's Save dialog creates (the suggested name ends in .excalidraw). */
  private static final String DRAWING_TYPE = "application/vnd.excalidraw+json";

  /** Where the drawing's dialogs answer. */
  interface PageAnswers {
    /** The dialog for `id` returned a file. */
    void picked(Page page, String id, boolean save, Uri uri);

    /** The dialog for `id` ended without one: "canceled" or "failed". */
    void ended(Page page, String id, String outcome);
  }

  private final Activity activity;
  private final PageAnswers answers;
  private final FileInbox.Toaster toaster;
  private ValueCallback<Uri[]> chooser;
  private WebView chooserView;
  private final PickLedger ledger = new PickLedger();
  private Page pickPage;
  private boolean pickSave;
  private int nextRequest;
  /** The request code of a dialog whose page ended (its renderer died) while it was up, or -1. */
  private int lostToReload = -1;

  Pickers(Activity activity, PageAnswers answers, FileInbox.Toaster toaster) {
    this.activity = activity;
    this.answers = answers;
    this.toaster = toaster;
  }

  // ---- The web view's file chooser ------------------------------------------------------------

  /** Starts the dialog for a chooser request; always answers the web view in the end. */
  boolean show(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
    cancelAll();
    Intent intent = params.getMode() == FileChooserParams.MODE_SAVE ? chooserSave(params) : chooserOpen(params);
    try {
      activity.startActivityForResult(intent, PickLedger.CHOOSER_REQUEST);
    } catch (ActivityNotFoundException e) {
      AppLog.warn("no app for the file dialog", LogText.error(e));
      callback.onReceiveValue(null);
      return true;
    }
    chooser = callback;
    chooserView = view;
    return true;
  }

  private static Intent chooserOpen(FileChooserParams params) {
    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
    String[] types = mimeTypes(params.getAcceptTypes());
    if (types.length > 0) i.putExtra(Intent.EXTRA_MIME_TYPES, types);
    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
    return i;
  }

  private static Intent chooserSave(FileChooserParams params) {
    String[] types = mimeTypes(params.getAcceptTypes());
    // The web view leaves the page's suggested name out of the dialog; it is the file name hint.
    return saveIntent(types.length > 0 ? types[0] : "application/octet-stream", params.getFilenameHint());
  }

  private static Intent saveIntent(String type, String name) {
    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(type)
        .putExtra(DocumentsContract.EXTRA_INITIAL_URI, DOWNLOAD);
    if (name != null && !name.isEmpty()) i.putExtra(Intent.EXTRA_TITLE, name);
    return i;
  }

  /** The accept list's MIME types (the page also lists extensions, which a dialog can't use). */
  private static String[] mimeTypes(String[] accept) {
    List<String> out = new ArrayList<>();
    if (accept != null) {
      for (String a : accept) {
        for (String part : a.split(",")) {
          String t = part.trim();
          if (t.indexOf('/') > 0 && !out.contains(t)) out.add(t);
        }
      }
    }
    return out.toArray(new String[0]);
  }

  // ---- The drawing's own Open and Save as -----------------------------------------------------

  /** The page's Open (pick.open). */
  void pageOpen(Page page, String id) {
    startPagePick(page, id, false, new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        .setType("*/*"));
  }

  /** The page's Save as (pick.save), with the suggested name filled in, starting in Download. */
  void pageSave(Page page, String id, String name) {
    startPagePick(page, id, true, saveIntent(DRAWING_TYPE, name));
  }

  private void startPagePick(Page page, String id, boolean save, Intent intent) {
    cancelChooser();
    Page before = pickPage;
    int code = PickLedger.code(save, nextRequest++);
    String replaced = ledger.begin(id, code);
    if (!ledger.awaits(id)) {
      AppLog.warn("refused a dialog request without a valid id");
      answers.ended(page, id, "failed");
      return;
    }
    if (replaced != null && before != null) answers.ended(before, replaced, "canceled");
    pickPage = page;
    pickSave = save;
    try {
      activity.startActivityForResult(intent, code);
    } catch (ActivityNotFoundException e) {
      AppLog.warn("no app for the file dialog", LogText.error(e));
      endPagePick(code, "failed");
    }
  }

  private void endPagePick(int code, String outcome) {
    String id = ledger.take(code);
    Page page = pickPage;
    pickPage = null;
    if (id != null && page != null) answers.ended(page, id, outcome);
  }

  /** A dialog's answer, routed by the request code it was opened with. */
  void onResult(int requestCode, int resultCode, Intent data) {
    if (requestCode == PickLedger.CHOOSER_REQUEST) {
      chooserResult(resultCode, data);
    } else if (PickLedger.kindOf(requestCode) != null) {
      // The ledger hands over the pick only for the request code its dialog opened with.
      String id = ledger.take(requestCode);
      Page page = pickPage;
      if (id == null || page == null) {
        AppLog.info("dropped the answer of a dialog no request waits for");
        // A file picked after the page that asked was gone: the person is told once to do it
        // again, and what is known. Either this shell saw the page's renderer end while the
        // dialog was up (the drawing reloaded), or the request belongs to an earlier start of the
        // app (Android closed it).
        boolean reloaded = requestCode == lostToReload;
        lostToReload = -1;
        if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
          boolean save = "save".equals(PickLedger.kindOf(requestCode));
          toaster.toast(reloaded
              ? (save ? R.string.picked_after_reload_save : R.string.picked_after_reload_open)
              : (save ? R.string.picked_after_restart_save : R.string.picked_after_restart_open), null);
        }
        return;
      }
      pickPage = null;
      Uri uri = resultCode == Activity.RESULT_OK && data != null ? data.getData() : null;
      if (uri == null) answers.ended(page, id, "canceled");
      else answers.picked(page, id, pickSave, uri);
    }
  }

  private void chooserResult(int resultCode, Intent data) {
    ValueCallback<Uri[]> callback = chooser;
    chooser = null;
    chooserView = null;
    if (callback == null) return;
    List<Uri> uris = new ArrayList<>();
    if (resultCode == Activity.RESULT_OK && data != null) {
      ClipData clip = data.getClipData();
      if (clip != null) {
        for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
      } else if (data.getData() != null) {
        uris.add(data.getData());
      }
    }
    uris.removeIf(u -> u == null);
    callback.onReceiveValue(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
  }

  /** Drops whatever the page of `view` was waiting on (its renderer ended): no answer reaches it. */
  void forget(WebView view) {
    if (chooserView == view) {
      chooser = null;
      chooserView = null;
    }
    if (pickPage != null && pickPage.view == view) {
      lostToReload = ledger.code();
      ledger.clear();
      pickPage = null;
    }
  }

  private void cancelChooser() {
    if (chooser != null) chooser.onReceiveValue(null);
    chooser = null;
    chooserView = null;
  }

  private void cancelAll() {
    cancelChooser();
    Page page = pickPage;
    pickPage = null;
    String id = ledger.retire();
    if (id != null && page != null) answers.ended(page, id, "canceled");
  }
}
