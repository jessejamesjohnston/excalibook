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
import java.util.concurrent.TimeUnit;

/**
 * The update check's Android side (app-standard rule 35; Bookmend's WeeklyUpdateCheck is the
 * reference): the weekly switch and the last version announced, kept in the app's own
 * preferences (Android's backup is off for the whole app), the weekly job, and its one quiet
 * notification per version. The decisions are UpdateRules', the request UpdateCheck's.
 *
 * The weekly job is scheduled only while the switch is on; turning it off cancels it, so with the
 * switch off Excalibook never asks GitHub on its own. It uses Android's job scheduler, survives a
 * restart (RECEIVE_BOOT_COMPLETED) and waits for a battery that isn't low. It asks for no network,
 * which would need ACCESS_NETWORK_STATE: a week that finds no connection waits for the next.
 */
final class Updates {
  private Updates() {}

  static final int JOB_ID = 4301;
  static final long INTERVAL_MS = TimeUnit.DAYS.toMillis(7);
  static final String CHANNEL = "updates";
  static final int NOTIFICATION_ID = 4301;

  private static final String PREFS = "updates";
  private static final String WEEKLY = "weekly";
  private static final String LAST_ANNOUNCED = "last_announced";
  private static final String ASKED = "notifications.asked";

  private static SharedPreferences prefs(Context context) {
    return context.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  /** Whether the weekly check is on (off until the person turns it on). */
  static boolean weekly(Context context) {
    return prefs(context).getBoolean(WEEKLY, false);
  }

  /** Turns the weekly check on or off, and puts the schedule in line. */
  static void setWeekly(Context context, boolean on) {
    prefs(context).edit().putBoolean(WEEKLY, on).apply();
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

  private static void sync(Context context, boolean on) {
    JobScheduler scheduler = context.getSystemService(JobScheduler.class);
    if (scheduler == null) return;
    switch (UpdateRules.sync(on, scheduler.getPendingJob(JOB_ID) != null)) {
      case CANCEL:
        scheduler.cancel(JOB_ID);
        break;
      case SCHEDULE:
        scheduler.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(context, UpdateJob.class))
            .setPeriodic(INTERVAL_MS)
            .setPersisted(true)
            .setRequiresBatteryNotLow(true)
            .build());
        break;
      case KEEP:
      default:
        break;
    }
  }

  /** The installed version's name, as the About header shows it. */
  static String installedVersion(Context context) {
    try {
      return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
    } catch (PackageManager.NameNotFoundException e) {
      return "";
    }
  }

  /** One week's check (on the job's thread): a newer version posts one quiet notification, once. */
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
    return manager != null && manager.areNotificationsEnabled()
        && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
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

  /** How notifications stand for the Settings page: on, Android would ask, or off. */
  static UpdateRules.Notifications notifications(Activity activity) {
    NotificationManager manager = activity.getSystemService(NotificationManager.class);
    boolean granted = activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
    return UpdateRules.notifications(granted, manager != null && manager.areNotificationsEnabled(),
        prefs(activity).getBoolean(ASKED, false),
        activity.shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS));
  }

  /** Records that the app asked, just before it does, so a refusal for good can be told apart. */
  static void recordAsked(Context context) {
    prefs(context).edit().putBoolean(ASKED, true).apply();
  }
}
