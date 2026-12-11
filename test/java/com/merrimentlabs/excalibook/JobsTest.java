// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * The file thread's two promises around a closing window: work queued before it closes still
 * finishes, and work asked for after it closes is dropped quietly. The second matters because a
 * step already posted to the main thread (the end of a batch of arriving files) can ask for more
 * work after the window is gone. The Android classes Jobs names are stand-ins (test/java/android).
 */
final class JobsTest {
  private JobsTest() {}

  public static void aJobHandedOverAfterShutdownIsDroppedWithoutThrowing() {
    Jobs jobs = new Jobs();
    jobs.shutdown();
    boolean[] ran = {false};
    jobs.background(() -> ran[0] = true);
    Check.that(!ran[0], "a job handed over after shutdown doesn't run");
  }

  public static void aJobQueuedBeforeShutdownStillRuns() throws InterruptedException {
    Jobs jobs = new Jobs();
    CountDownLatch hold = new CountDownLatch(1);
    CountDownLatch ran = new CountDownLatch(1);
    jobs.background(() -> {
      try {
        hold.await();
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
      }
    });
    jobs.background(ran::countDown);
    jobs.shutdown();
    hold.countDown();
    Check.that(ran.await(10, TimeUnit.SECONDS), "the job queued before shutdown ran");
  }
}
