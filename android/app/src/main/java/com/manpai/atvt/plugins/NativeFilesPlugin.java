package com.manpai.atvt.plugins;

import android.Manifest;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

@CapacitorPlugin(
    name = "NativeFiles",
    permissions = {
        @Permission(
            alias = "storage",
            strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }
        )
    }
)
public class NativeFilesPlugin extends Plugin {

    public static String sanitizeFileName(String raw, String fallback) {
        String base = (raw == null || raw.trim().isEmpty()) ? fallback : raw.trim();
        base = base.replaceAll("[\\\\/:*?\"<>|\\r\\n]+", "_").replaceAll("\\s+", "_");
        if (base.isEmpty()) base = fallback;
        return base;
    }

    public static String guessMimeType(String fileName, String providedMime) {
        if (providedMime != null && !providedMime.trim().isEmpty() && !"application/octet-stream".equalsIgnoreCase(providedMime.trim())) {
            return providedMime.trim();
        }
        String lower = fileName != null ? fileName.toLowerCase() : "";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".xlsx")) return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
        if (lower.endsWith(".csv")) return "text/csv";
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    public static File writeCacheFile(Context ctx, String safeName, byte[] data) throws Exception {
        File cacheDir = new File(ctx.getCacheDir(), "shared");
        if (!cacheDir.exists()) cacheDir.mkdirs();
        File outFile = new File(cacheDir, safeName);
        try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
            fos.write(data);
            fos.flush();
        }
        return outFile;
    }

    public static Uri getFileProviderUri(Context ctx, File file) {
        return FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
    }

    public static JSObject saveBytesPublicly(Context ctx, byte[] bytes, String rawFileName, String providedMime, String subfolder, boolean allowLegacyPublicDir) throws Exception {
        String safeName = sanitizeFileName(rawFileName, "export_" + System.currentTimeMillis());
        String mime = guessMimeType(safeName, providedMime);
        String sub = sanitizeFileName((subfolder == null || subfolder.trim().isEmpty()) ? "CoManpaiAtvt" : subfolder, "CoManpaiAtvt");
        boolean isImage = mime.startsWith("image/");

        File cacheCopy = writeCacheFile(ctx, safeName, bytes);
        Uri cacheContentUri = getFileProviderUri(ctx, cacheCopy);

        String mediaUriStr = "";
        String publicPath = "";

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                ContentResolver resolver = ctx.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                String baseRel = isImage ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS;
                String relDir = baseRel + "/" + sub;
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, relDir);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                Uri collection = isImage
                    ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                    : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                Uri inserted = resolver.insert(collection, values);
                if (inserted != null) {
                    try (OutputStream os = resolver.openOutputStream(inserted)) {
                        if (os != null) {
                            os.write(bytes);
                            os.flush();
                        }
                    }
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(inserted, done, null, null);
                    mediaUriStr = inserted.toString();
                    publicPath = relDir + "/" + safeName;
                }
            } catch (Throwable ignored) {}
        } else if (allowLegacyPublicDir) {
            try {
                String baseType = isImage ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS;
                File pubBase = Environment.getExternalStoragePublicDirectory(baseType);
                File targetDir = new File(pubBase, sub);
                if (!targetDir.exists()) targetDir.mkdirs();
                File outFile = new File(targetDir, safeName);
                if (outFile.exists()) {
                    String dotName = safeName;
                    int dot = dotName.lastIndexOf('.');
                    String stem = dot > 0 ? dotName.substring(0, dot) : dotName;
                    String ext = dot > 0 ? dotName.substring(dot) : "";
                    outFile = new File(targetDir, stem + "_" + System.currentTimeMillis() + ext);
                }
                try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                    fos.write(bytes);
                    fos.flush();
                }
                MediaScannerConnection.scanFile(ctx, new String[]{ outFile.getAbsolutePath() }, new String[]{ mime }, null);
                mediaUriStr = getFileProviderUri(ctx, outFile).toString();
                publicPath = (isImage ? "Pictures/" : "Downloads/") + sub + "/" + outFile.getName();
            } catch (Throwable ignored) {}
        }

        if (publicPath.isEmpty()) {
            try {
                File extDir = ctx.getExternalFilesDir(isImage ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOCUMENTS);
                if (extDir != null) {
                    File targetDir = new File(extDir, sub);
                    if (!targetDir.exists()) targetDir.mkdirs();
                    File outFile = new File(targetDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile, false)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    Uri extUri = getFileProviderUri(ctx, outFile);
                    cacheContentUri = extUri;
                    if (mediaUriStr.isEmpty()) mediaUriStr = extUri.toString();
                    publicPath = "Android/data/" + sub + "/" + safeName;
                }
            } catch (Throwable ignored) {}
        }

        if (publicPath.isEmpty()) {
            publicPath = safeName;
        }

        JSObject ret = new JSObject();
        ret.put("saved", true);
        ret.put("fileName", safeName);
        ret.put("mimeType", mime);
        ret.put("uri", cacheContentUri.toString());
        ret.put("mediaUri", mediaUriStr.isEmpty() ? cacheContentUri.toString() : mediaUriStr);
        ret.put("publicPath", publicPath);
        ret.put("size", bytes.length);
        return ret;
    }

    @PluginMethod
    public void savePublicFile(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "onSaveStoragePermission");
            return;
        }
        performSavePublicFile(call, true);
    }

    @PermissionCallback
    private void onSaveStoragePermission(PluginCall call) {
        boolean granted = getPermissionState("storage") == PermissionState.GRANTED;
        performSavePublicFile(call, granted);
    }

    private void performSavePublicFile(PluginCall call, boolean allowLegacyPublic) {
        String fileName = call.getString("fileName", "");
        String base64Data = call.getString("base64Data", "");
        String mimeType = call.getString("mimeType", "application/octet-stream");
        String subfolder = call.getString("subfolder", "CoManpaiAtvt");

        if (base64Data == null || base64Data.isEmpty()) {
            call.reject("Missing file data");
            return;
        }

        try {
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            JSObject ret = saveBytesPublicly(getContext(), bytes, fileName, mimeType, subfolder, allowLegacyPublic);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("เธเธฑเธเธ—เธถเธเนเธเธฅเนเนเธกเนเธชเธณเน€เธฃเนเธ: " + e.getMessage(), e);
        }
    }

    private Uri resolveShareOrViewUri(String uriStr, String base64Data, String safeName) throws Exception {
        Context ctx = getContext();
        if (base64Data != null && !base64Data.isEmpty()) {
            byte[] bytes = Base64.decode(base64Data, Base64.DEFAULT);
            File f = writeCacheFile(ctx, safeName, bytes);
            return getFileProviderUri(ctx, f);
        }
        if (uriStr != null && !uriStr.trim().isEmpty()) {
            Uri parsed = Uri.parse(uriStr.trim());
            if ("file".equalsIgnoreCase(parsed.getScheme()) && parsed.getPath() != null) {
                return getFileProviderUri(ctx, new File(parsed.getPath()));
            }
            return parsed;
        }
        return null;
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String fileName = sanitizeFileName(call.getString("fileName", "share_" + System.currentTimeMillis()), "share.bin");
        String mimeType = guessMimeType(fileName, call.getString("mimeType", "application/octet-stream"));
        String base64Data = call.getString("base64Data", "");
        String uriStr = call.getString("uri", "");
        String title = call.getString("title", "");
        String text = call.getString("text", "");
        boolean isImage = mimeType != null && mimeType.startsWith("image/");

        try {
            Uri shareUri = resolveShareOrViewUri(uriStr, base64Data, fileName);
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            if (shareUri != null) {
                sendIntent.setType(mimeType);
                sendIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                sendIntent.setClipData(ClipData.newUri(getContext().getContentResolver(), fileName, shareUri));
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } else {
                sendIntent.setType("text/plain");
            }
            if (!isImage && title != null && !title.isEmpty()) {
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
            }
            String bodyText = (text != null && !text.isEmpty()) ? text : call.getString("url", "");
            if (!isImage && bodyText != null && !bodyText.isEmpty()) {
                sendIntent.putExtra(Intent.EXTRA_TEXT, bodyText);
            }

            Intent chooser = Intent.createChooser(sendIntent, title != null && !title.isEmpty() ? title : "เนเธเธฃเนเนเธเธฅเน");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(chooser);

            JSObject ret = new JSObject();
            ret.put("shared", true);
            ret.put("uri", shareUri != null ? shareUri.toString() : "");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("เนเธเธฃเนเนเธเธฅเนเนเธกเนเธชเธณเน€เธฃเนเธ: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        String fileName = sanitizeFileName(call.getString("fileName", "document.pdf"), "document.pdf");
        String mimeType = guessMimeType(fileName, call.getString("mimeType", ""));
        String base64Data = call.getString("base64Data", "");
        String uriStr = call.getString("uri", "");

        try {
            Uri viewUri = resolveShareOrViewUri(uriStr, base64Data, fileName);
            if (viewUri == null) {
                call.reject("เนเธกเนเธเธเนเธเธฅเนเธ—เธตเนเธ•เนเธญเธเธเธฒเธฃเน€เธเธดเธ”");
                return;
            }
            Intent viewIntent = new Intent(Intent.ACTION_VIEW);
            viewIntent.setDataAndType(viewUri, mimeType);
            viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(viewIntent);

            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (ActivityNotFoundException anf) {
            call.reject("เนเธกเนเธเธเนเธญเธเธชเธณเธซเธฃเธฑเธเน€เธเธดเธ”เนเธเธฅเนเธเธตเนเธเธเธญเธธเธเธเธฃเธ“เน (เนเธเธฐเธเธณเน€เธเธดเธ”เนเธญเธเธเนเธฒเธเธ•เธฑเธงเธเธฑเธ”เธเธฒเธฃเนเธเธฅเนเธซเธฃเธทเธญเนเธเธฃเนเธญเธญเธเนเธ—เธ)");
        } catch (Exception e) {
            call.reject("เน€เธเธดเธ”เนเธเธฅเนเนเธกเนเธชเธณเน€เธฃเนเธ: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || url.trim().isEmpty()) {
            call.reject("Missing url");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url.trim()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getActivity().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("เนเธกเนเธชเธฒเธกเธฒเธฃเธ–เน€เธเธดเธ”เธฅเธดเธเธเนเธ เธฒเธขเธเธญเธเนเธ”เน: " + e.getMessage(), e);
        }
    }
}
