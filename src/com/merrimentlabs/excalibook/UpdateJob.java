// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Runs the weekly update check (Updates.runWeekly) on its own thread when the scheduler starts the job. */
public final class UpdateJob extends JobService {
  private Thread worker;

  @Override
  public boolean onStartJob(JobParameters params) {
    worker = new Thread(() -> {
      try {
        Updates.runWeekly(getApplicationContext(), UpdateCheck.network());
      } catch (RuntimeException e) {
        // Nothing here may end the app; next week asks again.
        AppLog.warn("the weekly update check failed", LogText.error(e));
      } finally {
        // A failed week isn't retried: the next one asks again.
        jobFinished(params, false);
      }
    }, "excalibook-updates");
    worker.start();
    return true;
  }

  @Override
  public boolean onStopJob(JobParameters params) {
    if (worker != null) worker.interrupt();
    return false;
  }
}
