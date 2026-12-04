// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import com.merrimentlabs.excalibook.UpdateCheck.Outcome;
import com.merrimentlabs.excalibook.UpdateCheck.Result;
import com.merrimentlabs.excalibook.UpdateRules.Notifications;
import com.merrimentlabs.excalibook.UpdateRules.Step;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

/** The weekly check's schedule, its announcements, and the notification question, on plain values. */
final class UpdateRulesTest {
  private UpdateRulesTest() {}

  public static void theScheduleFollowsTheSwitch() {
    Check.equal(Step.SCHEDULE, UpdateRules.sync(true, false), "on, no job: schedule");
    Check.equal(Step.KEEP, UpdateRules.sync(true, true), "on again: the week already counting stays");
    Check.equal(Step.CANCEL, UpdateRules.sync(false, true), "off: a job left waiting is canceled");
    Check.equal(Step.CANCEL, UpdateRules.sync(false, false), "off and untouched: nothing is scheduled");
  }

  private static Supplier<Result> counting(AtomicInteger calls, Result r) {
    return () -> {
      calls.incrementAndGet();
      return r;
    };
  }

  public static void anOlderJobIsReplacedAndACurrentOneLeftAlone() {
    long week = UpdateRules.INTERVAL_MS;
    boolean old = UpdateRules.current(week, week, false); // 0.2.0: flex the whole week, no network
    Check.that(!old, "0.2.0's job isn't current");
    Check.equal(Step.SCHEDULE, UpdateRules.sync(true, old), "switch on with 0.2.0's job: scheduled again, replacing it");
    Check.that(!UpdateRules.current(week, UpdateRules.FLEX_MS, false), "no network requirement: not current");
    Check.that(!UpdateRules.current(week, week, true), "no last-day window: not current");
    boolean now = UpdateRules.current(week, UpdateRules.FLEX_MS, true);
    Check.that(now, "the weekly period, the one-day window and a network: current");
    Check.equal(Step.KEEP, UpdateRules.sync(true, now), "a current job is left alone");
    Check.equal(Step.CANCEL, UpdateRules.sync(false, old), "switch off: either kind is canceled");
  }

  public static void withTheSwitchOffAWeeklyRunAsksNothing() {
    AtomicInteger calls = new AtomicInteger();
    Check.equal(null, UpdateRules.weekly(false, counting(calls, new Result(Outcome.AVAILABLE, "0.3.0", 200)), null, true), "nothing announced");
    Check.equal(0, calls.get(), "GitHub isn't asked");
  }

  public static void aNewerVersionIsAnnouncedOnce() {
    AtomicInteger calls = new AtomicInteger();
    Result newer = new Result(Outcome.AVAILABLE, "0.3.0", 200);
    Check.equal("0.3.0", UpdateRules.weekly(true, counting(calls, newer), null, true), "first week: announced");
    Check.equal(null, UpdateRules.weekly(true, counting(calls, newer), "0.3.0", true), "next week: not again");
    Check.equal("0.4.0", UpdateRules.weekly(true, counting(calls, new Result(Outcome.AVAILABLE, "0.4.0", 200)), "0.3.0", true),
        "a later version: announced");
    Check.equal(3, calls.get(), "one request a week");
  }

  public static void withoutNotificationsTheWeekAsksNothingAndTheVersionWaits() {
    Result newer = new Result(Outcome.AVAILABLE, "0.3.0", 200);
    AtomicInteger calls = new AtomicInteger();
    Check.equal(null, UpdateRules.weekly(true, counting(calls, newer), null, false), "not shown, so not recorded");
    Check.equal(0, calls.get(), "GitHub isn't asked when the answer couldn't be shown");
    Check.equal("0.3.0", UpdateRules.weekly(true, () -> newer, null, true), "announced once notifications can show");
  }

  public static void anythingButANewerVersionIsQuiet() {
    for (Outcome o : Outcome.values()) {
      if (o == Outcome.AVAILABLE) continue;
      Check.equal(null, UpdateRules.weekly(true, () -> Result.of(o, 0), null, true), "quiet on " + o);
    }
  }

  public static void androidAsksUntilGrantedOrRefusedForGood() {
    Check.equal(Notifications.ON, UpdateRules.notifications(true, true, true, false), "granted");
    Check.equal(Notifications.OFF, UpdateRules.notifications(true, false, true, false), "granted, but off in Android's Settings");
    Check.equal(Notifications.ASK, UpdateRules.notifications(false, false, false, false), "never asked");
    Check.equal(Notifications.ASK, UpdateRules.notifications(false, false, true, true), "refused once: Android still asks");
    Check.equal(Notifications.OFF, UpdateRules.notifications(false, false, true, false), "refused for good");
  }

  public static void aSingleRefusalStillLetsAndroidAsk() {
    // First question, Don't allow: Android now offers a rationale, so it would ask again.
    boolean once = UpdateRules.refusedForGood(false, false, false, true);
    Check.that(!once, "one refusal isn't for good");
    Check.equal(Notifications.ASK, UpdateRules.notifications(false, false, once, true), "one refusal: Allow notifications");
    // Second question, Don't allow: the rationale is gone.
    Check.that(UpdateRules.refusedForGood(false, true, true, false), "the second refusal is for good");
    // A question dismissed the first time: no rationale before or after, but nothing refused.
    Check.that(!UpdateRules.refusedForGood(false, false, false, false), "a first question dismissed isn't a refusal");
    // Asked before, already refused for good: Android answers at once; the next state is Open Settings.
    Check.that(UpdateRules.refusedForGood(false, true, false, false), "an answer with no dialog, after asking before, is for good");
    Check.that(!UpdateRules.refusedForGood(true, true, true, false), "granted is never refused");
    // Asked once and allowed, then the permission was taken back: no refusal recorded, no rationale.
    Check.equal(Notifications.ASK, UpdateRules.notifications(false, true, false, false),
        "taken back after allowing: Android would still ask, so Allow notifications, not Open Settings");
    Check.equal(Notifications.OFF, UpdateRules.notifications(false, true, true, false), "refused for good: Open Settings");
  }

  public static void afterOneRefusalOrNotNowTheNoteCanStillAsk() {
    // Continue, then Don't allow once: asked before, and Android still offers to ask.
    Notifications refusedOnce = UpdateRules.notifications(false, false, true, true);
    Check.equal(Notifications.ASK, refusedOnce, "one refusal: Allow notifications");
    Check.that(!UpdateRules.askOwed(true, refusedOnce, true), "the sentence was answered, so the note speaks");
    // Not now: never asked.
    Notifications notNow = UpdateRules.notifications(false, false, false, false);
    Check.equal(Notifications.ASK, notNow, "Not now: Allow notifications");
    Check.that(!UpdateRules.askOwed(true, notNow, true), "Not now answered the sentence");
  }

  public static void aBlockedUpdatesChannelMeansNoRequestAndNothingRecorded() {
    Check.that(UpdateRules.canNotify(true, true, false), "on, granted, channel open or not created yet");
    Check.that(!UpdateRules.canNotify(true, true, true), "only the App updates channel blocked");
    Check.that(!UpdateRules.canNotify(false, true, false), "notifications off for the app");
    Check.that(!UpdateRules.canNotify(true, false, false), "not granted");
    AtomicInteger calls = new AtomicInteger();
    Check.equal(null, UpdateRules.weekly(true, counting(calls, new Result(Outcome.AVAILABLE, "0.3.0", 200)), null,
        UpdateRules.canNotify(true, true, true)), "nothing to record as announced");
    Check.equal(0, calls.get(), "GitHub isn't asked into a blocked channel");
    // Settings reads app-level notifications only: a blocked channel alone stays silent, no note.
    Check.equal(Notifications.ON, UpdateRules.notifications(true, true, true, false), "granted and on: no note");
  }

  public static void theSentenceIsOwedUntilAnsweredAndAgainAfterTheSwitchComesOn() {
    Check.that(UpdateRules.askOwed(true, Notifications.ASK, false), "on, Android would ask, left unanswered: shown again");
    Check.that(!UpdateRules.askOwed(true, Notifications.ASK, true), "Not now or Continue chosen");
    Check.that(!UpdateRules.askOwed(false, Notifications.ASK, false), "switch off");
    Check.that(!UpdateRules.askOwed(true, Notifications.ON, false), "already on");
    Check.that(!UpdateRules.askOwed(true, Notifications.OFF, false), "refused for good: the note speaks instead");
  }

  /** A scheduler stand-in that can fail at any of its three calls. */
  private static final class FakeScheduler implements UpdateRules.Scheduler {
    final String failAt;
    boolean pending;
    final StringBuilder calls = new StringBuilder();

    FakeScheduler(String failAt, boolean pending) {
      this.failAt = failAt;
      this.pending = pending;
    }

    private void call(String name) {
      calls.append(name).append(' ');
      if (name.equals(failAt)) throw new IllegalStateException("scheduler failed at " + name);
    }

    @Override
    public boolean pending() {
      call("pending");
      return pending;
    }

    @Override
    public void schedule() {
      call("schedule");
      pending = true;
    }

    @Override
    public void cancel() {
      call("cancel");
      pending = false;
    }
  }

  public static void theWeeklyJobWaitsForANetworkAndNeverRunsWhenTheSwitchComesOn() throws java.io.IOException {
    Check.that(UpdateRules.FLEX_MS > 0 && UpdateRules.FLEX_MS < UpdateRules.INTERVAL_MS, "a flex window shorter than the week");
    Check.that(UpdateRules.INTERVAL_MS - UpdateRules.FLEX_MS >= java.util.concurrent.TimeUnit.DAYS.toMillis(6),
        "the first run is at least six days after the switch comes on");
    java.nio.file.Path root = java.nio.file.Path.of(System.getProperty("excalibook.root", "."));
    String updates = java.nio.file.Files.readString(root.resolve("src/com/merrimentlabs/excalibook/Updates.java"));
    Check.that(updates.contains(".setPeriodic(UpdateRules.INTERVAL_MS, UpdateRules.FLEX_MS)"), "the job is scheduled with the flex window");
    Check.that(updates.contains(".setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)"), "the job waits for a connection");
    String manifest = java.nio.file.Files.readString(root.resolve("AndroidManifest.xml"));
    Check.that(manifest.contains("android.permission.ACCESS_NETWORK_STATE"), "which needs ACCESS_NETWORK_STATE");
  }

  public static void aSchedulerFailureNeverReachesAppStart() {
    FakeScheduler ok = new FakeScheduler("", false);
    Check.equal(null, UpdateRules.apply(true, ok), "schedules");
    Check.that(ok.pending, "the job is waiting");
    Check.equal(null, UpdateRules.apply(false, ok), "cancels");
    Check.that(!ok.pending, "the job is gone");
    String[][] cases = {{"pending", "true"}, {"schedule", "true"}, {"cancel", "false"}};
    for (String[] c : cases) {
      FakeScheduler failing = new FakeScheduler(c[0], !Boolean.parseBoolean(c[1]));
      RuntimeException e = UpdateRules.apply(Boolean.parseBoolean(c[1]), failing);
      Check.that(e instanceof IllegalStateException, "a failure at " + c[0] + " is handed back, not thrown");
      Check.that(failing.calls.toString().contains(c[0]), c[0] + " was called");
    }
  }
}
