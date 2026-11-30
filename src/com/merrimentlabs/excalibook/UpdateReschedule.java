// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * After the app is updated, puts the weekly schedule back in line with the switch. Android keeps
 * persisted jobs across an update as a rule; this makes sure, and asks GitHub nothing.
 */
public final class UpdateReschedule extends BroadcastReceiver {
  @Override
  public void onReceive(Context context, Intent intent) {
    if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) Updates.syncWithSwitch(context);
  }
}
