package com.earcard.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * 纯 Java 备份插件：
 * - 分片写入 cache/backups（避免大备份突破 Bridge 单次调用上限）
 * - 通过系统 SAF ACTION_CREATE_DOCUMENT 另存到手机任意目录（免存储权限）
 * - 通过 FileProvider 拉起系统分享面板发送到微信/网盘/电脑
 */
@CapacitorPlugin(name = "BackupPlugin")
public class BackupPlugin extends Plugin {

    private String sanitizeName(String raw) {
        if (raw == null || raw.trim().isEmpty()) return "earcard-backup.earcard.zip";
        String name = new File(raw).getName().replaceAll("[\\\\/:*?\"<>|]", "_");
        return name.isEmpty() ? "earcard-backup.earcard.zip" : name;
    }

    private File getBackupsDir() throws Exception {
        File dir = new File(getContext().getCacheDir(), "backups");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new Exception("cannot create backups cache dir");
        }
        return dir;
    }

    @PluginMethod
    public void beginWrite(PluginCall call) {
        String name = sanitizeName(call.getString("name", "earcard-backup.earcard.zip"));
        try {
            File dir = getBackupsDir();
            // 顺手清理超过 24 小时的旧缓存备份，避免堆积
            long cutoff = System.currentTimeMillis() - 24L * 60L * 60L * 1000L;
            File[] old = dir.listFiles();
            if (old != null) {
                for (File f : old) {
                    if (f.isFile() && f.lastModified() < cutoff) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
            File file = new File(dir, name);
            if (file.exists()) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
            try (FileOutputStream out = new FileOutputStream(file, false)) {
                out.flush();
            }
            JSObject ret = new JSObject();
            ret.put("path", file.getAbsolutePath());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("beginWrite failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void appendChunk(PluginCall call) {
        String path = call.getString("path");
        String data = call.getString("data");
        if (path == null || path.isEmpty() || data == null) {
            call.reject("missing path or data");
            return;
        }
        try {
            File dir = getBackupsDir().getCanonicalFile();
            File file = new File(path).getCanonicalFile();
            if (!file.getPath().startsWith(dir.getPath() + File.separator)) {
                call.reject("invalid backup path");
                return;
            }
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            try (FileOutputStream out = new FileOutputStream(file, true)) {
                out.write(bytes);
            }
            JSObject ret = new JSObject();
            ret.put("written", bytes.length);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("appendChunk failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void saveToDevice(PluginCall call) {
        String path = call.getString("path");
        String name = sanitizeName(call.getString("name", "earcard-backup.earcard.zip"));
        if (path == null || path.isEmpty()) {
            call.reject("missing path");
            return;
        }
        File file = new File(path);
        if (!file.exists()) {
            call.reject("backup file not found");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("application/zip");
        intent.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "handleSaveResult");
    }

    @ActivityCallback
    private void handleSaveResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject ret = new JSObject();
            ret.put("saved", false);
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        Uri uri = result.getData().getData();
        String path = call.getString("path");
        if (uri == null || path == null || path.isEmpty()) {
            call.reject("missing target uri or source path");
            return;
        }
        File src = new File(path);
        if (!src.exists()) {
            call.reject("backup file not found");
            return;
        }
        new Thread(() -> {
            try (InputStream in = new FileInputStream(src);
                 OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
                if (out == null) {
                    call.reject("cannot open target output stream");
                    return;
                }
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) >= 0) {
                    out.write(buf, 0, n);
                }
                out.flush();
                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("uri", uri.toString());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("save failed: " + e.getMessage());
            }
        }).start();
    }

    @PluginMethod
    public void shareBackup(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            call.reject("missing path");
            return;
        }
        File file = new File(path);
        if (!file.exists()) {
            call.reject("backup file not found");
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                file
            );
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType("application/zip");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "分享 EarCard 备份");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(chooser);
            call.resolve();
        } catch (Exception e) {
            call.reject("share failed: " + e.getMessage());
        }
    }
}
