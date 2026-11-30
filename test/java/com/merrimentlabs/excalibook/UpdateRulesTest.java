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
}
