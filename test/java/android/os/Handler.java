// SPDX-License-Identifier: MIT
package android.os;

/** A stand-in for Android's Handler, so the JVM tests can run Jobs, which names it, without Android. */
public final class Handler {
  public Handler(Looper looper) {}

  /** Runs the step at once, on the calling thread: these tests have no main thread to post to. */
  public boolean post(Runnable step) {
    step.run();
    return true;
  }
}
