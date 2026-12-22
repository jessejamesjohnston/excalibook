// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.view.KeyEvent;
import android.webkit.JsResult;
import android.widget.Button;
import java.util.function.Consumer;

/**
 * The page's dialogs as plain native ones: its alert and confirm without the web view's "The page
 * at ... says" heading, and the yes-or-no questions the page sends as {@code ask} (spec sections
 * 4 and 12). Every dialog answers exactly once, whichever way it closes.
 */
final class NativeDialogs {
  private final Activity activity;
  /** The page's question on screen, or null. */
  private AlertDialog asking;

  NativeDialogs(Activity activity) {
    this.activity = activity;
  }

  /** The page's alert: its message and OK. Back dismisses it. */
  void alert(String message, JsResult result) {
    Once once = new Once(yes -> result.confirm());
    new AlertDialog.Builder(activity)
        .setMessage(message)
        .setPositiveButton(android.R.string.ok, (d, w) -> once.answer(true))
        .setOnDismissListener(d -> once.answer(true))
        .setOnKeyListener(NativeDialogs::escapeCancels)
        .show();
  }

  /**
   * The page's confirm (Excalidraw's words): Continue and Cancel, verbs rather than OK, since it is
   * a choice. Back or a tap outside cancels.
   */
  void confirm(String message, JsResult result) {
    Once once = new Once(yes -> {
      if (yes) result.confirm();
      else result.cancel();
    });
    new AlertDialog.Builder(activity)
        .setMessage(message)
        .setPositiveButton(R.string.dialog_continue, (d, w) -> once.answer(true))
        .setNegativeButton(R.string.dialog_cancel, (d, w) -> once.answer(false))
        .setOnDismissListener(d -> once.answer(false))
        .setOnKeyListener(NativeDialogs::escapeCancels)
        .show();
  }

  /**
   * A question from the page with its own words. The "no" button has the keyboard's focus, so
   * Enter never confirms by accident; Back, a tap outside or Escape answer no.
   */
  void ask(String title, String body, String yes, String no, Consumer<Boolean> answer) {
    Once once = new Once(answer);
    AlertDialog dialog = new AlertDialog.Builder(activity)
        .setTitle(title)
        .setMessage(body.isEmpty() ? null : body)
        .setPositiveButton(yes, (d, w) -> once.answer(true))
        .setNegativeButton(no, (d, w) -> once.answer(false))
        .setOnDismissListener(d -> {
          if (asking == d) asking = null;
          once.answer(false);
        })
        .setOnKeyListener(NativeDialogs::escapeCancels)
        .create();
    asking = dialog;
    dialog.setOnShowListener(d -> {
      Button cancel = dialog.getButton(DialogInterface.BUTTON_NEGATIVE);
      cancel.setFocusableInTouchMode(true);
      cancel.requestFocus();
    });
    dialog.show();
  }

  /** Escape cancels a dialog, as Back does: Android's dialogs leave the key to the app. */
  private static boolean escapeCancels(DialogInterface dialog, int keyCode, KeyEvent event) {
    if (keyCode != KeyEvent.KEYCODE_ESCAPE) return false;
    if (event.getAction() == KeyEvent.ACTION_UP) dialog.cancel();
    return true;
  }

  /** Takes down the page's question when the page that asked is gone: its buttons would do nothing. */
  void dropQuestion() {
    if (asking != null) asking.dismiss();
  }

  /** Passes on the first answer only. */
  private static final class Once {
    private final Consumer<Boolean> target;
    private boolean done;

    Once(Consumer<Boolean> target) {
      this.target = target;
    }

    void answer(boolean yes) {
      if (done) return;
      done = true;
      target.accept(yes);
    }
  }
}
