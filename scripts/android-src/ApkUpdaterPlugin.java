package com.waselsms.app;

import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {
    private static final String PREFS = "wasel_apk_update";
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean downloading = false;

    // ينزّل APK إلى مساحة التطبيق الخاصة ويتحقق من بصمته قبل إتاحته للتثبيت.
    @PluginMethod
    public void downloadApk(PluginCall call) {
        String url = call.getString("url");
        String sha256 = call.getString("sha256");
        String fileName = call.getString("fileName");
        String version = call.getString("version");
        int versionCode = call.getInt("versionCode", 0);
        if (url == null || !url.startsWith("https://") || sha256 == null ||
                !sha256.matches("(?i)[0-9a-f]{64}") || fileName == null ||
                !fileName.matches("sms-[0-9.]+-arm64-v8a-release\\.apk") ||
                version == null || versionCode < 1) {
            call.reject("بيانات ملف التحديث غير صالحة.");
            return;
        }
        synchronized (this) {
            if (downloading) {
                call.reject("يوجد تنزيل تحديث قيد التنفيذ.");
                return;
            }
            downloading = true;
        }
        executor.execute(() -> {
            HttpURLConnection connection = null;
            File temporary = null;
            try {
                File directory = new File(getContext().getFilesDir(), "updates");
                if (!directory.exists() && !directory.mkdirs()) {
                    throw new IllegalStateException("تعذر إنشاء مجلد التحديث.");
                }
                SharedPreferences previous = getContext().getSharedPreferences(PREFS, 0);
                String previousName = previous.getString("fileName", "");
                if (!previousName.isEmpty()) {
                    File previousApk = new File(directory, previousName);
                    if (previousApk.exists() && !previousApk.delete()) {
                        throw new IllegalStateException("تعذر حذف ملف التحديث السابق.");
                    }
                }
                previous.edit().clear().apply();
                File apk = new File(directory, fileName);
                temporary = new File(directory, fileName + ".part");
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(30000);
                connection.setInstanceFollowRedirects(true);
                connection.setRequestProperty("User-Agent", "WaselSMS-Android");
                int response = connection.getResponseCode();
                if (response < 200 || response >= 300 ||
                        !"https".equalsIgnoreCase(connection.getURL().getProtocol())) {
                    throw new IllegalStateException("تعذر تنزيل ملف APK من المصدر.");
                }
                long totalBytes = connection.getContentLength();
                if (totalBytes > 150L * 1024L * 1024L) {
                    throw new IllegalStateException("حجم ملف التحديث يتجاوز الحد المسموح.");
                }
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long downloaded = 0;
                int lastPercent = -1;
                try (InputStream input = connection.getInputStream();
                     FileOutputStream output = new FileOutputStream(temporary)) {
                    byte[] buffer = new byte[16384];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        downloaded += count;
                        if (downloaded > 150L * 1024L * 1024L) {
                            throw new IllegalStateException("حجم ملف التحديث يتجاوز الحد المسموح.");
                        }
                        output.write(buffer, 0, count);
                        digest.update(buffer, 0, count);
                        int percent = totalBytes > 0
                                ? (int) Math.min(100, downloaded * 100 / totalBytes) : 0;
                        if (percent != lastPercent) {
                            lastPercent = percent;
                            JSObject progress = new JSObject();
                            progress.put("percent", percent);
                            progress.put("downloadedBytes", downloaded);
                            progress.put("totalBytes", totalBytes);
                            notifyListeners("downloadProgress", progress);
                        }
                    }
                    output.getFD().sync();
                }
                StringBuilder actualHash = new StringBuilder();
                for (byte value : digest.digest()) {
                    actualHash.append(String.format(Locale.ROOT, "%02x", value & 0xff));
                }
                if (!actualHash.toString().equalsIgnoreCase(sha256)) {
                    throw new IllegalStateException("فشل التحقق من سلامة ملف APK.");
                }
                if (apk.exists() && !apk.delete()) {
                    throw new IllegalStateException("تعذر استبدال ملف التحديث السابق.");
                }
                if (!temporary.renameTo(apk)) {
                    throw new IllegalStateException("تعذر حفظ ملف APK بعد التنزيل.");
                }
                SharedPreferences preferences = getContext().getSharedPreferences(PREFS, 0);
                preferences.edit()
                        .putString("fileName", fileName)
                        .putString("version", version)
                        .putInt("versionCode", versionCode)
                        .putString("sha256", actualHash.toString())
                        .apply();
                JSObject result = new JSObject();
                result.put("available", true);
                result.put("fileName", fileName);
                result.put("version", version);
                result.put("versionCode", versionCode);
                result.put("size", apk.length());
                call.resolve(result);
            } catch (Exception error) {
                if (temporary != null && temporary.exists()) temporary.delete();
                call.reject(error.getMessage() == null ? "تعذر تنزيل ملف التحديث." : error.getMessage(), error);
            } finally {
                if (connection != null) connection.disconnect();
                synchronized (this) { downloading = false; }
            }
        });
    }

    // يعيد حالة ملف APK المحفوظ حتى يبقى زر التطبيق متاحاً بعد إعادة فتح التطبيق.
    @PluginMethod
    public void getDownloadedApk(PluginCall call) {
        SharedPreferences preferences = getContext().getSharedPreferences(PREFS, 0);
        String fileName = preferences.getString("fileName", "");
        File apk = new File(new File(getContext().getFilesDir(), "updates"), fileName);
        JSObject result = new JSObject();
        boolean available = !fileName.isEmpty() && apk.isFile() && apk.length() > 0;
        result.put("available", available);
        if (available) {
            result.put("fileName", fileName);
            result.put("version", preferences.getString("version", ""));
            result.put("versionCode", preferences.getInt("versionCode", 0));
            result.put("size", apk.length());
        }
        call.resolve(result);
    }

    // يفتح مثبت Android، ويطلب إذن التثبيت من هذا المصدر عند الحاجة.
    @PluginMethod
    public void installApk(PluginCall call) {
        SharedPreferences preferences = getContext().getSharedPreferences(PREFS, 0);
        String fileName = preferences.getString("fileName", "");
        File apk = new File(new File(getContext().getFilesDir(), "updates"), fileName);
        if (fileName.isEmpty() || !apk.isFile() || apk.length() == 0) {
            call.reject("ملف التحديث غير موجود. أعد تنزيله.");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getContext().getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settings);
            JSObject result = new JSObject();
            result.put("permissionRequired", true);
            call.resolve(result);
            return;
        }
        try {
            Uri uri = FileProvider.getUriForFile(getContext(),
                    getContext().getPackageName() + ".fileprovider", apk);
            Intent installer = new Intent(Intent.ACTION_INSTALL_PACKAGE);
            installer.setData(uri);
            installer.setType("application/vnd.android.package-archive");
            installer.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(installer);
            JSObject result = new JSObject();
            result.put("started", true);
            call.resolve(result);
        } catch (Exception error) {
            String reason = error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
            call.reject("تعذر فتح مثبت Android: " + reason, error);
        }
    }

    // يحذف ملف APK فقط بعد أن يؤكد النظام تثبيت رقم البناء المستهدف.
    @PluginMethod
    public void cleanupInstalledApk(PluginCall call) {
        SharedPreferences preferences = getContext().getSharedPreferences(PREFS, 0);
        int targetVersionCode = preferences.getInt("versionCode", 0);
        JSObject result = new JSObject();
        boolean deleted = false;
        try {
            PackageInfo info = getContext().getPackageManager()
                    .getPackageInfo(getContext().getPackageName(), 0);
            long installedVersionCode = Build.VERSION.SDK_INT >= 28
                    ? info.getLongVersionCode() : info.versionCode;
            if (targetVersionCode > 0 && installedVersionCode >= targetVersionCode) {
                String fileName = preferences.getString("fileName", "");
                File apk = new File(new File(getContext().getFilesDir(), "updates"), fileName);
                if (apk.exists()) deleted = apk.delete();
                if (!apk.exists()) {
                    preferences.edit().clear().apply();
                    deleted = true;
                }
            }
        } catch (Exception error) {
            call.reject("تعذر التحقق من تثبيت التحديث.", error);
            return;
        }
        result.put("deleted", deleted);
        call.resolve(result);
    }
}
