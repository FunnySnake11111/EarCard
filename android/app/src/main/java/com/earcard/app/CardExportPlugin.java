package com.earcard.app;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** 纯 Java 导出插件：把 PNG 落到缓存并发起系统分享，同时尽力写入相册。 */
@CapacitorPlugin(name = "CardExport")
public class CardExportPlugin extends Plugin {

    @PluginMethod
    public void save(PluginCall call) {
        String data = call.getString("data");
        String name = call.getString("name", "earcard.png");
        if (data == null || data.isEmpty()) {
            call.reject("missing image data");
            return;
        }
        int comma = data.indexOf(',');
        String b64 = comma >= 0 ? data.substring(comma + 1) : data;
        byte[] bytes;
        try {
            bytes = Base64.decode(b64, Base64.DEFAULT);
        } catch (Exception e) {
            call.reject("bad base64: " + e.getMessage());
            return;
        }

        File dir = new File(getContext().getCacheDir(), "exports");
        if (!dir.exists() && !dir.mkdirs()) {
            call.reject("cannot create cache dir");
            return;
        }
        File file = new File(dir, name);
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(bytes);
        } catch (Exception e) {
            call.reject("write failed: " + e.getMessage());
            return;
        }

        JSObject ret = new JSObject();
        ret.put("path", file.getAbsolutePath());
        call.resolve(ret);
    }

    @PluginMethod
    public void gallery(PluginCall call) {
        String data = call.getString("data");
        String name = call.getString("name", "earcard.png");
        if (data == null || data.isEmpty()) {
            call.reject("missing image data");
            return;
        }
        int comma = data.indexOf(',');
        String b64 = comma >= 0 ? data.substring(comma + 1) : data;
        boolean ok = false;
        try {
            byte[] bytes = Base64.decode(b64, Base64.DEFAULT);
            ok = saveToGallery(bytes, name);
        } catch (Exception e) {
            call.reject("gallery failed: " + e.getMessage());
            return;
        }
        JSObject ret = new JSObject();
        ret.put("saved", ok);
        call.resolve(ret);
    }

    private boolean saveToGallery(byte[] bytes, String name) throws Exception {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, name);
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/png");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/earcard");
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
        }
        Uri uri = getContext().getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) return false;
        try (OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
            if (out == null) return false;
            out.write(bytes);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues done = new ContentValues();
            done.put(MediaStore.Images.Media.IS_PENDING, 0);
            getContext().getContentResolver().update(uri, done, null, null);
        }
        return true;
    }

    @PluginMethod
    public void share(PluginCall call) {
        String path = call.getString("path");
        if (path == null || path.isEmpty()) {
            call.reject("missing path");
            return;
        }
        File file = new File(path);
        if (!file.exists()) {
            call.reject("file not found");
            return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
        Intent send = new Intent(Intent.ACTION_SEND);
        send.setType("image/png");
        send.putExtra(Intent.EXTRA_STREAM, uri);
        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(send, "分享评测卡");
        chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(chooser);
        call.resolve();
    }
}
