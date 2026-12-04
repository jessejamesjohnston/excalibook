// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/**
 * The weekly update check's decisions, on plain values so the JVM tests cover them without
 * Android: when the job is scheduled, when a week's run asks GitHub, which version it announces,
 * and whether Android would show its notification question. {@link Updates} applies them.
 */
final class UpdateRules {
  private UpdateRules() {}

  /** The weekly job's period. */
  static final long INTERVAL_MS = TimeUnit.DAYS.toMillis(7);
  /**
   * The window at the end of each period in which the job may run. Android runs a periodic job
   * anywhere in its flex window, which is the whole period by default, so without this the first
   * run could come the moment the switch is turned on. With one day, it comes six to seven days on.
   */
  static final long FLEX_MS = TimeUnit.DAYS.toMillis(1);

  /** What to do with the weekly job. */
  enum Step {
    /** Switch on and no current job (none, or an older one): schedule one, which replaces it. */
    SCHEDULE,
    /** Switch on and a current job already waiting: leave it, so the week already counting stays. */
    KEEP,
    /** Switch off: cancel any job, so the app never asks GitHub on its own. */
    CANCEL,
  }

  /**
   * Whether a waiting job is the current kind: the weekly period, the one-day flex window and a
   * network requirement. A job scheduled by 0.2.0 has neither, so it could run offline or right
   * after it was scheduled; it counts as no job and is replaced.
   */
  static boolean current(long intervalMs, long flexMs, boolean needsNetwork) {
    return intervalMs == INTERVAL_MS && flexMs == FLEX_MS && needsNetwork;
  }

  /**
   * The step that puts the schedule in line with the switch. {@code jobPending} is whether a
   * current job ({@link #current}) is waiting. Asks GitHub nothing.
   */
  static Step sync(boolean switchOn, boolean jobPending) {
    if (!switchOn) return Step.CANCEL;
    return jobPending ? Step.KEEP : Step.SCHEDULE;
  }

  /** The three scheduler calls the weekly job needs; Updates passes Android's, the tests a stand-in. */
  interface Scheduler {
    /** Whether a current job ({@link UpdateRules#current}) is waiting. */
    boolean pending();

    void schedule();

    void cancel();
  }

  /**
   * Puts the schedule in line with the switch through {@code scheduler}. Never throws: a scheduler
   * that fails (a job limit, a system service gone) leaves the schedule as it was, the app opens
   * anyway, and the next start tries again.
   *
   * @return the scheduler's failure, or null.
   */
  static RuntimeException apply(boolean switchOn, Scheduler scheduler) {
    try {
      switch (sync(switchOn, scheduler.pending())) {
        case CANCEL:
          scheduler.cancel();
          break;
        case SCHEDULE:
          scheduler.schedule();
          break;
        case KEEP:
        default:
          break;
      }
      return null;
    } catch (RuntimeException e) {
      return e;
    }
  }

  /**
   * Whether a week's notification could show: notifications on for the app, the permission
   * granted, and the "App updates" channel not blocked. A channel not created yet (the first
   * notification creates it) isn't blocked.
   */
  static boolean canNotify(boolean enabled, boolean granted, boolean channelBlocked) {
    return enabled && granted && !channelBlocked;
  }

  /**
   * One week's run: with the switch off, or when notifications can't show (the run couldn't tell
   * the person anyway; a later week asks again), {@code check} is never called. A newer version is
   * announced once: not again when it is {@code lastAnnounced}.
   *
   * @return the version to announce, or null.
   */
  static String weekly(boolean switchOn, Supplier<UpdateCheck.Result> check, String lastAnnounced, boolean canNotify) {
    if (!switchOn || !canNotify) return null;
    UpdateCheck.Result r = check.get();
    if (r.outcome() != UpdateCheck.Outcome.AVAILABLE) return null;
    if (r.version().equals(lastAnnounced)) return null;
    return r.version();
  }

  /** How notifications stand, as the Settings page needs it. */
  enum Notifications {
    /** Granted and on. */
    ON,
    /** Not granted, and Android would show its question. */
    ASK,
    /** Refused for good, or turned off for the app in Android's Settings. */
    OFF,
  }

  /**
   * Android asks unless the permission is granted, or the person refused it for good (recorded
   * from Android's answer, {@link #refusedForGood}) and Android no longer offers to ask. Having
   * asked once is not enough: a single refusal, or a permission taken back later in Android's
   * Settings or by Android for an unused app, still lets Android ask. The app's minimum API is
   * 37, so the question always exists.
   */
  static Notifications notifications(boolean granted, boolean enabled, boolean refusedForGood, boolean rationale) {
    if (granted) return enabled ? Notifications.ON : Notifications.OFF;
    return refusedForGood && !rationale ? Notifications.OFF : Notifications.ASK;
  }

  /**
   * Whether Android's answer to the question means refused for good: not granted, Android no longer
   * offers a rationale, and either it offered one just before (the second "Don't allow") or the
   * app had asked before (Android answered without showing anything, since the refusal already
   * stood). A first question dismissed without an answer is not a refusal for good.
   */
  static boolean refusedForGood(boolean granted, boolean askedBefore, boolean rationaleBefore, boolean rationaleAfter) {
    return !granted && !rationaleAfter && (rationaleBefore || askedBefore);
  }

  /**
   * Whether the page shows its sentence before Android's question: the switch on, Android would
   * still ask, and neither Not now nor Continue chosen since the switch was last turned on. So a
   * sentence left unanswered shows again on the next visit, and turning the switch off and on
   * brings it back.
   */
  static boolean askOwed(boolean switchOn, Notifications notifications, boolean answered) {
    return switchOn && notifications == Notifications.ASK && !answered;
  }
}
