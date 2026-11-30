// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Where file work runs: one background thread, so reading and writing never freeze the window
 * and jobs finish in the order they were queued. Results come back on the main thread.
 */
final class Jobs {
  private final ExecutorService io = Executors.newSingleThreadExecutor(r -> new Thread(r, "excalibook-files"));
  private final Handler main = new Handler(Looper.getMainLooper());

  /** Runs {@code job} on the file thread. A job that throws is logged and never ends the app. */
  void background(Runnable job) {
    io.execute(() -> {
      try {
        job.run();
      } catch (RuntimeException e) {
        AppLog.warn("background job failed", LogText.error(e));
      }
    });
  }

  /** Runs {@code step} on the main thread. */
  void onMain(Runnable step) {
    main.post(step);
  }

  /** Stops taking jobs; queued ones still run. */
  void shutdown() {
    io.shutdown();
  }
}
