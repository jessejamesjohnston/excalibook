// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Random;

/**
 * Spec section 8: a save back is written only over the version of the file the page expects, a file
 * that can't be reached is told apart from a write that failed, and a failed write puts the old
 * bytes back.
 */
final class SaveWriteTest {
  private SaveWriteTest() {}

  /** A file in memory, which can be gone, closed for reading or writing, or fail partway through a write. */
  private static final class MemoryFile implements SaveWrite.Target {
    byte[] bytes;
    IOException readFails;
    RuntimeException readRefused;
    RuntimeException writeRefused;
    IOException replaceFails;
    boolean noStream;
    /** How many of the next writes stop after one byte. */
    int brokenWrites;
    /** How many of the next writes fail as the stream closes, as a full disk or a cloud provider can. */
    int brokenCloses;
    int writes;

    MemoryFile(String text) {
      bytes = utf8(text);
    }

    @Override
    public InputStream read() throws IOException {
      if (readFails != null) throw readFails;
      if (readRefused != null) throw readRefused;
      return noStream ? null : new ByteArrayInputStream(bytes);
    }

    @Override
    public OutputStream replace() throws IOException {
      if (writeRefused != null) throw writeRefused;
      if (replaceFails != null) throw replaceFails;
      writes++;
      boolean broken = brokenWrites > 0;
      if (broken) brokenWrites--;
      boolean brokenClose = brokenCloses > 0;
      if (brokenClose) brokenCloses--;
      bytes = new byte[0]; // opened in a truncating mode
      return new ByteArrayOutputStream() {
        @Override
        public void write(byte[] b) throws IOException {
          if (broken) {
            bytes = new byte[] {b[0]};
            throw new IOException("disk full");
          }
          super.write(b);
          bytes = toByteArray();
        }

        @Override
        public void close() throws IOException {
          if (!brokenClose) return;
          bytes = new byte[] {bytes[0]};
          throw new IOException("no space left");
        }
      };
    }

    String text() {
      return new String(bytes, StandardCharsets.UTF_8);
    }
  }

  private static byte[] utf8(String s) {
    return s.getBytes(StandardCharsets.UTF_8);
  }

  private static String version(String s) {
    return SaveWrite.version(utf8(s));
  }

  public static void aFileStillAtTheExpectedVersionIsReplacedWholeAndItsNewVersionTold() {
    MemoryFile f = new MemoryFile("the drawing as opened, longer than the new one");
    SaveWrite.Outcome o = SaveWrite.write(f, utf8("edited"), version("the drawing as opened, longer than the new one"));
    Check.equal(SaveWrite.End.SAVED, o.end, "saved");
    Check.equal("edited", f.text(), "nothing of the longer file is left");
    Check.equal(version("edited"), o.version, "the version the next save expects");
    Check.equal(SaveWrite.End.SAVED, SaveWrite.write(f, utf8("again"), o.version).end, "and the next save goes through");
  }

  public static void aFileChangedByAnythingElseIsLeftAloneAndItsVersionTold() {
    MemoryFile f = new MemoryFile("changed by someone else");
    SaveWrite.Outcome o = SaveWrite.write(f, utf8("mine"), version("as I last saved it"));
    Check.equal(SaveWrite.End.CHANGED, o.end, "changed");
    Check.equal("changed by someone else", f.text(), "not a byte written");
    Check.equal(0, f.writes, "never opened for writing");
    Check.equal(version("changed by someone else"), o.version, "what a yes would replace");
    // A yes replaces that version and no later one.
    f.bytes = utf8("changed once more");
    Check.equal(SaveWrite.End.CHANGED, SaveWrite.write(f, utf8("mine"), o.version).end, "changed again since the question");
    Check.equal("changed once more", f.text(), "still not a byte written");
  }

  public static void anExpectationThatIsNoVersionNeverMatches() {
    for (String expect : new String[] {"unknown", "ANY", "Any", " any", "0", version("other")}) {
      MemoryFile f = new MemoryFile("theirs");
      Check.equal(SaveWrite.End.CHANGED, SaveWrite.write(f, utf8("mine"), expect).end, "expecting " + expect);
      Check.equal("theirs", f.text(), "untouched");
    }
  }

  public static void aFileJustChosenInTheSaveDialogIsReplacedWhateverItHolds() {
    MemoryFile f = new MemoryFile("an older drawing the person chose to replace");
    Check.equal(SaveWrite.End.SAVED, SaveWrite.write(f, utf8("mine"), SaveWrite.ANY_VERSION).end, "saved");
    Check.equal("mine", f.text(), "replaced");
  }

  public static void aFileHoldingTheseVeryBytesIsSavedWithoutAWriteOrAQuestion() {
    MemoryFile f = new MemoryFile("mine");
    SaveWrite.Outcome o = SaveWrite.write(f, utf8("mine"), version("an older version"));
    Check.equal(SaveWrite.End.SAVED, o.end, "nothing to lose");
    Check.equal(version("mine"), o.version, "its version");
    Check.equal(0, f.writes, "nothing written");
  }

  public static void aFileGoneOrClosedIsLostAndNothingIsWritten() {
    MemoryFile gone = new MemoryFile("x");
    gone.readFails = new FileNotFoundException("no such document");
    Check.equal(SaveWrite.End.LOST, SaveWrite.write(gone, utf8("mine"), version("x")).end, "deleted or moved");
    MemoryFile revoked = new MemoryFile("x");
    revoked.readRefused = new SecurityException("no grant");
    Check.equal(SaveWrite.End.LOST, SaveWrite.write(revoked, utf8("mine"), version("x")).end, "permission taken back");
    MemoryFile readOnly = new MemoryFile("x");
    readOnly.writeRefused = new SecurityException("read only now");
    Check.equal(SaveWrite.End.LOST, SaveWrite.write(readOnly, utf8("mine"), version("x")).end, "no longer writable");
    for (MemoryFile f : new MemoryFile[] {gone, revoked, readOnly}) {
      Check.equal(0, f.writes, "nothing written");
      Check.equal("x", f.text(), "the file as it was");
    }
  }

  public static void lookingAtAFileGivesItsBytesOrSaysWhyNotAndWritesNothing() {
    MemoryFile f = new MemoryFile("theirs");
    Check.equal("theirs", new String(SaveWrite.look(f).bytes, StandardCharsets.UTF_8), "its bytes");
    MemoryFile empty = new MemoryFile("");
    Check.equal(0, SaveWrite.look(empty).bytes.length, "an empty file is found, not lost");
    MemoryFile gone = new MemoryFile("x");
    gone.readFails = new FileNotFoundException("no such document");
    MemoryFile revoked = new MemoryFile("x");
    revoked.readRefused = new SecurityException("no grant");
    for (MemoryFile lost : new MemoryFile[] {gone, revoked}) {
      Check.equal(null, SaveWrite.look(lost).bytes, "no bytes");
      Check.that(SaveWrite.look(lost).lost, "lost");
    }
    MemoryFile broken = new MemoryFile("x");
    broken.readFails = new IOException("network");
    Check.equal(null, SaveWrite.look(broken).bytes, "no bytes");
    Check.that(!SaveWrite.look(broken).lost, "an error, not a loss");
    for (MemoryFile each : new MemoryFile[] {f, empty, gone, revoked, broken}) Check.equal(0, each.writes, "nothing written");
  }

  public static void aProviderThatFailsAnyOtherWayFailsTheSaveWithoutAWrite() {
    MemoryFile broken = new MemoryFile("x");
    broken.readFails = new IOException("network");
    MemoryFile odd = new MemoryFile("x");
    odd.readRefused = new IllegalStateException("provider bug");
    MemoryFile none = new MemoryFile("x");
    none.noStream = true;
    MemoryFile noTruncate = new MemoryFile("x");
    noTruncate.replaceFails = new FileNotFoundException("unsupported mode");
    for (MemoryFile f : new MemoryFile[] {broken, odd, none, noTruncate}) {
      Check.equal(SaveWrite.End.FAILED, SaveWrite.write(f, utf8("mine"), version("x")).end, "failed");
      Check.equal("x", f.text(), "the file as it was");
    }
  }

  public static void aWriteThatFailsPartwayPutsTheOldBytesBackOrSaysTheFileMayBeDamaged() {
    MemoryFile once = new MemoryFile("the old drawing");
    once.brokenWrites = 1;
    Check.equal(SaveWrite.End.FAILED, SaveWrite.write(once, utf8("mine"), version("the old drawing")).end, "failed");
    Check.equal("the old drawing", once.text(), "put back");
    MemoryFile twice = new MemoryFile("the old drawing");
    twice.brokenWrites = 2;
    Check.equal(SaveWrite.End.DAMAGED, SaveWrite.write(twice, utf8("mine"), version("the old drawing")).end, "damaged");
    MemoryFile closing = new MemoryFile("the old drawing");
    closing.brokenCloses = 1;
    Check.equal(SaveWrite.End.FAILED, SaveWrite.write(closing, utf8("mine"), version("the old drawing")).end,
        "a failure as the file closes is a failed save");
    Check.equal("the old drawing", closing.text(), "put back");
  }

  /**
   * Random runs of two writers on one file, each knowing only what it last read or wrote: neither
   * ever replaces content it hasn't seen.
   */
  public static void twoWritersNeverReplaceWhatTheyHaveNotSeen() {
    Random random = new Random(20261222);
    for (int run = 0; run < 2000; run++) {
      MemoryFile f = new MemoryFile("start");
      String[] seen = {"start", "start"};
      for (int step = 0; step < 12; step++) {
        int who = random.nextInt(2);
        String before = f.text();
        if (random.nextInt(3) == 0) {
          seen[who] = before; // opens it
          continue;
        }
        String mine = "writer " + who + " step " + step;
        SaveWrite.Outcome o = SaveWrite.write(f, utf8(mine), version(seen[who]));
        if (seen[who].equals(before)) {
          Check.equal(SaveWrite.End.SAVED, o.end, "its own version goes through");
          Check.equal(mine, f.text(), "written");
          seen[who] = mine;
        } else {
          Check.equal(SaveWrite.End.CHANGED, o.end, "the other's version is asked about");
          Check.equal(before, f.text(), "and kept");
        }
      }
    }
  }

  public static void aVersionIsTheSha256OfTheBytes() {
    Check.equal("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", version(""), "of nothing");
    Check.equal("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", version("abc"), "of abc");
  }
}
