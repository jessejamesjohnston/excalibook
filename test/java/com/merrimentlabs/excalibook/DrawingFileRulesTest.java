// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.List;
import java.util.Random;

/**
 * The shell's side of the drawing's file, generated both ways: which addresses it takes (only
 * content:), which files may get a token and so become a link (only content files with write
 * access), which request ids it accepts, and that a dialog's answer goes only to the id still
 * awaited, once, over thousands of random request sequences checked against a reference.
 */
final class DrawingFileRulesTest {
  private DrawingFileRulesTest() {}

  private static final List<String> REFUSED_SCHEMES = List.of("file", "http", "https", "android.resource", "data",
      "contents", "conten", "content:", " content", "content ", "ftp", "intent", "", "c0ntent");

  public static void onlyContentAddressesAreTaken() {
    for (String accepted : List.of("content", "CONTENT", "Content")) {
      Check.that(FileRules.isContentScheme(accepted), accepted + " is taken");
    }
    for (String refused : REFUSED_SCHEMES) Check.that(!FileRules.isContentScheme(refused), refused + " is refused");
    Check.that(!FileRules.isContentScheme(null), "no scheme is refused");
  }

  public static void onlyAContentFileWithWriteAccessMayBecomeALink() {
    for (boolean write : new boolean[] {true, false}) {
      Check.equal(write, FileRules.mayLink("content", write), "content, write " + write);
      for (String refused : REFUSED_SCHEMES) Check.that(!FileRules.mayLink(refused, write), refused + " never links");
      Check.that(!FileRules.mayLink(null, write), "no scheme never links");
    }
  }

  public static void requestIdsAreShortPlainAndPresent() {
    for (String ok : List.of("a", "0f3a9c", "pick-1", "Z".repeat(64), "1a2b3c4d5e6f7a8b9c0d1e2f")) {
      Check.that(FileRules.isRequestId(ok), "accepts " + ok);
    }
    for (String bad : List.of("", "x".repeat(65), "a b", "a/b", "a\"b", "id;drop", "é", "a\nb", "a_b")) {
      Check.that(!FileRules.isRequestId(bad), "refuses " + bad.replace("\n", "\\n"));
    }
    Check.that(!FileRules.isRequestId(null), "refuses none");
  }

  public static void launchFilesAreTakenOnlyOnAFreshStart() {
    Check.that(FileRules.takesLaunchFiles(false, false), "a fresh start takes them");
    Check.that(!FileRules.takesLaunchFiles(true, false), "a window Android recreated doesn't");
    Check.that(!FileRules.takesLaunchFiles(false, true), "a return from Recents doesn't");
    Check.that(!FileRules.takesLaunchFiles(true, true), "neither both");
  }

  public static void writeAccessComesBackOnlyForAKeptGrantToAFileStillThere() {
    for (boolean kept : new boolean[] {true, false}) {
      for (boolean found : new boolean[] {true, false}) {
        Check.equal(kept && found, FileRules.mayResume("content", kept, found), "content kept=" + kept + " found=" + found);
        for (String refused : REFUSED_SCHEMES) Check.that(!FileRules.mayResume(refused, kept, found), refused + " never");
      }
    }
  }

  /** The ledger names the request code of the dialog awaited (what a page crash loses), and none once it is answered or cleared. */
  public static void theLedgerNamesTheCodeOfTheDialogAwaited() {
    PickLedger ledger = new PickLedger();
    Check.equal(-1, ledger.code(), "nothing awaited");
    ledger.begin("p1", PickLedger.code(false, 7));
    Check.equal(PickLedger.code(false, 7), ledger.code(), "the open dialog's code");
    ledger.take(PickLedger.code(false, 7));
    Check.equal(-1, ledger.code(), "answered");
    ledger.begin("p2", PickLedger.code(true, 3));
    ledger.clear();
    Check.equal(-1, ledger.code(), "cleared");
  }

  /**
   * A dialog's request code tells Open from Save as, so an answer that arrives after Android closed
   * the app can say which to do again: every code made for a kind reads back as that kind, and no
   * other code (the web view's chooser, anything outside the drawing's ranges) reads as either.
   */
  public static void requestCodesTellOpenFromSaveAndNothingElse() {
    for (int n = 0; n < 5000; n++) {
      Check.equal("open", PickLedger.kindOf(PickLedger.code(false, n)), "open #" + n);
      Check.equal("save", PickLedger.kindOf(PickLedger.code(true, n)), "save #" + n);
    }
    Random random = new Random(7);
    for (int i = 0; i < 20000; i++) {
      int code = random.nextInt(0x10000) - 0x100;
      boolean inside = code >= PickLedger.OPEN_CODES && code < PickLedger.SAVE_CODES + (PickLedger.SAVE_CODES - PickLedger.OPEN_CODES);
      if (!inside) Check.equal(null, PickLedger.kindOf(code), "code " + code);
    }
    Check.equal(null, PickLedger.kindOf(PickLedger.CHOOSER_REQUEST), "the web view's chooser");
  }

  /**
   * Thousands of random request and answer sequences against a reference: an answer is taken only
   * from the dialog opened for the request still awaited (its request code), and only once.
   */
  public static void answersGoOnlyToTheAwaitedDialogOnce() {
    Random random = new Random(20261126);
    for (int run = 0; run < 3000; run++) {
      PickLedger ledger = new PickLedger();
      String awaited = null;
      int awaitedCode = -1;
      int nextCode = 0;
      for (int step = 0; step < 30; step++) {
        int what = random.nextInt(5);
        if (what <= 1) {
          String id = random.nextInt(10) == 0 ? "bad id" : "p" + random.nextInt(1000);
          int code = nextCode++;
          String replaced = ledger.begin(id, code);
          if (!FileRules.isRequestId(id)) {
            Check.equal(id, replaced, "a bad id is refused at once");
            Check.that(!ledger.awaits(id), "a bad id is never awaited");
            continue;
          }
          Check.equal(awaited, replaced, "begin hands back the id it replaces");
          awaited = id;
          awaitedCode = code;
        } else if (what == 2) {
          // An answer from some dialog: the awaited one, or a stale one opened before it.
          int code = random.nextBoolean() || nextCode == 0 ? awaitedCode : random.nextInt(nextCode);
          String got = ledger.take(code);
          String want = awaited != null && code == awaitedCode ? awaited : null;
          Check.equal(want, got, "an answer goes only to the dialog awaited");
          if (want != null) {
            awaited = null;
            awaitedCode = -1;
            Check.equal(null, ledger.take(code), "and only once");
          }
        } else if (what == 3) {
          Check.equal(awaited, ledger.retire(), "retiring hands back the awaited id");
          awaited = null;
          awaitedCode = -1;
        } else {
          String stranger = "p" + random.nextInt(1000);
          Check.equal(stranger.equals(awaited), ledger.awaits(stranger), "awaits only the latest id");
        }
      }
    }
  }
}
