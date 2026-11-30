// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.function.Supplier;

/**
 * The weekly update check's decisions, on plain values so the JVM tests cover them without
 * Android: when the job is scheduled, when a week's run asks GitHub, which version it announces,
 * and whether Android would show its notification question. {@link Updates} applies them.
 */
final class UpdateRules {
  private UpdateRules() {}

  /** What to do with the weekly job. */
  enum Step {
    /** Switch on and no job: schedule one. */
    SCHEDULE,
    /** Switch on and a job already waiting: leave it, so the week already counting stays. */
    KEEP,
    /** Switch off: cancel any job, so the app never asks GitHub on its own. */
    CANCEL,
  }

  /** The step that puts the schedule in line with the switch. Asks GitHub nothing. */
  static Step sync(boolean switchOn, boolean jobPending) {
    if (!switchOn) return Step.CANCEL;
    return jobPending ? Step.KEEP : Step.SCHEDULE;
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
    /** Refused for good, or turned off in Android's Settings. */
    OFF,
  }

  /**
   * Android asks unless the permission is granted, or the person refused it for good: asked
   * before, and Android no longer offers to ask (no rationale). The app's minimum API is 37, so
   * the question always exists.
   */
  static Notifications notifications(boolean granted, boolean enabled, boolean askedBefore, boolean rationale) {
    if (granted) return enabled ? Notifications.ON : Notifications.OFF;
    return !askedBefore || rationale ? Notifications.ASK : Notifications.OFF;
  }
}
