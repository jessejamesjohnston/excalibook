// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import java.io.IOException;
import java.util.List;

/**
 * What the shell asks of a content provider about a file, in one place: whether an address is
 * a file it may take at all, the name and size the provider reports, and the folder it is in.
 */
final class ProviderFiles {
  private ProviderFiles() {}

  /** Whether the provider knows the file, its name ("" when it reports none) and size (-1 when it reports none). */
  static final class Facts {
    final boolean found;
    final String name;
    final long size;

    Facts(boolean found, String name, long size) {
      this.found = found;
      this.name = name;
      this.size = size;
    }
  }

  /** Whether the shell takes a file at this address: only content: URIs, never anything else. */
  static boolean isContentFile(Uri uri) {
    return uri != null && FileRules.isContentScheme(uri.getScheme());
  }

  /**
   * The name of the folder a file is in, as the system reports it, for the toast after a save
   * ("Saved to plan.excalidraw in Download"); "" when the provider doesn't say. Asks the document's
   * path first (a provider that lets the app read the folder answers it), then the media store's
   * relative path for the same file (the device's storage and Downloads), then a media file's own.
   */
  static String place(Context context, Uri uri) {
    ContentResolver resolver = context.getContentResolver();
    try {
      DocumentsContract.Path path = DocumentsContract.findDocumentPath(resolver, uri);
      List<String> ids = path == null ? null : path.getPath();
      if (ids != null && ids.size() >= 2) {
        String name = facts(resolver, DocumentsContract.buildDocumentUri(uri.getAuthority(), ids.get(ids.size() - 2))).name;
        if (!name.isEmpty()) return name;
      }
    } catch (IOException | RuntimeException e) {
      // Not a document this provider can place; try the media columns.
    }
    Uri media = mediaUri(context, uri);
    return media == null ? "" : lastFolder(resolver, media);
  }

  /** The media store's address for a file, or null for one it doesn't know. */
  private static Uri mediaUri(Context context, Uri uri) {
    if (!DocumentsContract.isDocumentUri(context, uri)) return uri;
    try {
      return MediaStore.getMediaUri(context, uri);
    } catch (RuntimeException e) {
      return null;
    }
  }

  /**
   * Whether a file is in the system's trash. The media store still opens a trashed file by its
   * number, for reading and writing, and empties it 30 days later: a save there would say it was
   * saved and then be deleted. False for a file the media store can't be asked about, such as one
   * picked under Downloads in the Open dialog (getMediaUri doesn't take that provider's addresses).
   */
  static boolean inTrash(Context context, Uri uri) {
    Uri media = mediaUri(context, uri);
    if (media == null) return false;
    try (Cursor c = context.getContentResolver().query(media, new String[] {MediaStore.MediaColumns.IS_TRASHED}, null,
        null, null)) {
      if (c == null || !c.moveToFirst()) return false;
      int column = c.getColumnIndex(MediaStore.MediaColumns.IS_TRASHED);
      return column >= 0 && c.getInt(column) == 1;
    } catch (RuntimeException e) {
      return false; // The provider has no such column, or refuses.
    }
  }

  /** The last folder of a media file's relative path ("Download/plans/" gives "plans"), or "". */
  private static String lastFolder(ContentResolver resolver, Uri media) {
    try (Cursor c = resolver.query(media, new String[] {MediaStore.MediaColumns.RELATIVE_PATH}, null, null, null)) {
      if (c != null && c.moveToFirst() && !c.isNull(0)) {
        String folders = c.getString(0);
        while (folders.endsWith("/")) folders = folders.substring(0, folders.length() - 1);
        return folders.substring(folders.lastIndexOf('/') + 1);
      }
    } catch (RuntimeException e) {
      // The provider has no such column, or refuses.
    }
    return "";
  }

  /** Keeps write access to a file across restarts where the provider offers it; false when it doesn't. */
  static boolean keepAccess(ContentResolver resolver, Uri uri) {
    try {
      resolver.takePersistableUriPermission(uri,
          android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION | android.content.Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
      return true;
    } catch (SecurityException e) {
      return false;
    }
  }

  /**
   * The name and size the provider reports. Throws whatever the provider throws (a provider can
   * refuse with a SecurityException or fail in other ways); callers decide what that means.
   */
  static Facts facts(ContentResolver resolver, Uri uri) {
    try (Cursor c = resolver.query(uri, new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null,
        null, null)) {
      if (c == null || !c.moveToFirst()) return new Facts(false, "", -1);
      return new Facts(true, c.isNull(0) ? "" : c.getString(0), c.isNull(1) ? -1 : c.getLong(1));
    }
  }
}
