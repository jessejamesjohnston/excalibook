// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.Manifest;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

/**
 * The update check's Android side (app-standard rule 35; Bookmend's WeeklyUpdateCheck is the
 * reference): the weekly switch and the last version announced, kept in the app's own
 * preferences (Android's backup is off for the whole app), the weekly job, and its one quiet
 * notification per version. The decisions are UpdateRules', the request UpdateCheck's.
 *
 * The weekly job is scheduled only while the switch is on; turning it off cancels it, so with the
 * switch off Excalibook never asks GitHub on its own. It uses Android's job scheduler, survives a
 * restart (persisted, which RECEIVE_BOOT_COMPLETED allows), waits for a battery that isn't low and
 * for a network connection (which needs ACCESS_NETWORK_STATE). Turning the switch on never checks
 * at once: the first run falls in the last day of the first week (UpdateRules.FLEX_MS).
 */
final class Updates {
  private Updates() {}

  static final int JOB_ID = 4301;
  static final String CHANNEL = "updates";
  static final int NOTIFICATION_ID = 4301;

  private static final String PREFS = "updates";
  private static final String WEEKLY = "weekly";
  private static final String LAST_ANNOUNCED = "last_announced";
  private static final String ASKED = "notifications.asked";
  /** Refused for good, as recorded from Android's answer to the question (UpdateRules.refusedForGood). */
  private static final String REFUSED = "notifications.refused";
  /** Whether Android offered a rationale just before the question, kept until its answer. */
  private static final String RATIONALE_BEFORE = "notifications.rationale_before";
  /** Whether the app had asked before this question, kept until its answer. */
  private static final String ASKED_BEFORE = "notifications.asked_before";
  /** Not now or Continue chosen since the switch was last turned on. */
  private static final String ANSWERED = "notifications.answered";

  private static SharedPreferences prefs(Context context) {
    return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  /** Whether the weekly check is on (off until the person turns it on). */
  static boolean weekly(Context context) {
    return prefs(context).getBoolean(WEEKLY, false);
  }

  /** Turns the weekly check on or off, and puts the schedule in line. */
  static void setWeekly(Context context, boolean on) {
    SharedPreferences.Editor edit = prefs(context).edit().putBoolean(WEEKLY, on);
    // Turning the switch on owes the sentence again (UpdateRules.askOwed).
    if (on) edit.putBoolean(ANSWERED, false);
    edit.apply();
    sync(context, on);
  }

  /**
   * Puts the schedule in line with the switch as stored: at app start and after an update, since
   * Android can drop the job (a force stop cancels an app's jobs) while the switch still says on.
   * Asks GitHub nothing.
   */
  static void syncWithSwitch(Context context) {
    sync(context, weekly(context));
  }

  /** Never throws (UpdateRules.apply): a scheduler failure can't stop the app opening. */
  private static void sync(Context context, boolean on) {
    JobScheduler scheduler = context.getSystemService(JobScheduler.class);
    if (scheduler == null) return;
    RuntimeException failed = UpdateRules.apply(on, new UpdateRules.Scheduler() {
      @Override
      public boolean pending() {
        // An older job (0.2.0's: no flex window, no network) counts as none, so it is replaced.
        JobInfo job = scheduler.getPendingJob(JOB_ID);
        return job != null && UpdateRules.current(job.getIntervalMillis(), job.getFlexMillis(), job.getRequiredNetwork() != null);
      }

      @Override
      public void schedule() {
        // Persisted (RECEIVE_BOOT_COMPLETED): Android keeps the job across a restart.
        scheduler.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, UpdateJob.class))
            .setPeriodic(UpdateRules.INTERVAL_MS, UpdateRules.FLEX_MS)
            .setPersisted(true)
            .setRequiresBatteryNotLow(true)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .build());
      }

      @Override
      public void cancel() {
        scheduler.cancel(JOB_ID);
      }
    });
    if (failed != null) AppLog.warn("the weekly schedule couldn't be updated", LogText.error(failed));
  }

  /** The installed version's name, as the About header shows it. */
  static String installedVersion(Context context) {
    try {
      return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
    } catch (PackageManager.NameNotFoundException e) {
      return "";
    }
  }

  /**
   * One week's check (on the job's thread): a newer version posts one quiet notification, once.
   * When no notification could show (notifications off, or only the "App updates" channel
   * blocked) it asks GitHub nothing and records nothing.
   */
  static void runWeekly(Context context, UpdateCheck check) {
    String installed = installedVersion(context);
    String found = UpdateRules.weekly(weekly(context), () -> logged(check.check(installed)),
        prefs(context).getString(LAST_ANNOUNCED, null), canNotify(context));
    if (found == null) return;
    notify(context, found);
    prefs(context).edit().putString(LAST_ANNOUNCED, found).apply();
  }

  /** Logs a check's outcome by a fixed line, with GitHub's HTTP status. */
  static UpdateCheck.Result logged(UpdateCheck.Result r) {
    switch (r.outcome()) {
      case AVAILABLE:
        AppLog.info("update check: a newer release", LogValue.of(r.status()));
        break;
      case UP_TO_DATE:
        AppLog.info("update check: up to date", LogValue.of(r.status()));
        break;
      case NO_RELEASE:
        AppLog.info("update check: no release published", LogValue.of(r.status()));
        break;
      case OFFLINE:
        AppLog.warn("update check: GitHub couldn't be reached");
        break;
      case FAILED:
      default:
        AppLog.warn("update check failed", LogValue.of(r.status()));
        break;
    }
    return r;
  }

  private static boolean canNotify(Context context) {
    NotificationManager manager = context.getSystemService(NotificationManager.class);
    if (manager == null) return false;
    return UpdateRules.canNotify(manager.areNotificationsEnabled(),
        context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED,
        channelBlocked(manager));
  }

  /** Whether the "App updates" channel is blocked; one not created yet isn't. */
  private static boolean channelBlocked(NotificationManager manager) {
    NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
    return channel != null && channel.getImportance() == NotificationManager.IMPORTANCE_NONE;
  }

  private static void notify(Context context, String version) {
    NotificationManager manager = context.getSystemService(NotificationManager.class);
    if (manager.getNotificationChannel(CHANNEL) == null) {
      manager.createNotificationChannel(new NotificationChannel(CHANNEL,
          context.getString(R.string.update_notification_channel), NotificationManager.IMPORTANCE_LOW));
    }
    Intent open = Links.browserIntent(context, UpdateCheck.RELEASES_PAGE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    PendingIntent tap = PendingIntent.getActivity(context, NOTIFICATION_ID, open,
        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    manager.notify(NOTIFICATION_ID, new Notification.Builder(context, CHANNEL)
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(context.getString(R.string.update_notification_title, version))
        .setContentText(context.getString(R.string.update_notification_text))
        .setContentIntent(tap)
        .setAutoCancel(true)
        .build());
  }

  /**
   * How notifications stand for the Settings page: on, Android would ask, or off, for the app as a
   * whole. Only the "App updates" channel blocked stays on here on purpose (the person blocked
   * that category themselves, so the page adds no note); it stops only the weekly job (canNotify).
   */
  static UpdateRules.Notifications notifications(Activity activity) {
    NotificationManager manager = activity.getSystemService(NotificationManager.class);
    boolean granted = activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    // Granted since (in Android's Settings): a refusal recorded earlier no longer holds.
    if (granted && prefs(activity).getBoolean(REFUSED, false)) prefs(activity).edit().putBoolean(REFUSED, false).apply();
    return UpdateRules.notifications(granted, manager != null && manager.areNotificationsEnabled(),
        prefs(activity).getBoolean(REFUSED, false),
        activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS));
  }

  /** Whether the page owes its sentence before Android's question (UpdateRules.askOwed). */
  static boolean askOwed(Activity activity, UpdateRules.Notifications notifications) {
    return UpdateRules.askOwed(weekly(activity), notifications, prefs(activity).getBoolean(ANSWERED, false));
  }

  /** Records that the person chose Not now or Continue, so the sentence isn't shown again. */
  static void recordAnswered(Context context) {
    prefs(context).edit().putBoolean(ANSWERED, true).apply();
  }

  /**
   * Records, just before the app asks, whether it had asked before and whether Android offered a
   * rationale, so the answer can tell a refusal for good from a single one.
   */
  static void recordAsked(Activity activity) {
    SharedPreferences p = prefs(activity);
    p.edit()
        .putBoolean(ASKED_BEFORE, p.getBoolean(ASKED, false))
        .putBoolean(RATIONALE_BEFORE, activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))
        .putBoolean(ASKED, true)
        .apply();
  }

  /** Records Android's answer to the question: refused for good, or not (UpdateRules.refusedForGood). */
  static void recordAnswer(Activity activity, boolean granted) {
    SharedPreferences p = prefs(activity);
    boolean refused = UpdateRules.refusedForGood(granted, p.getBoolean(ASKED_BEFORE, false),
        p.getBoolean(RATIONALE_BEFORE, false),
        activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS));
    p.edit().putBoolean(REFUSED, refused).apply();
  }
}
