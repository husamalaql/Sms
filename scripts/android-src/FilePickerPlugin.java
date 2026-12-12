package com.waselsms.app;

import android.content.Intent;
import androidx.activity.result.ActivityResult;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

@CapacitorPlugin(name = "FilePicker")
public class FilePickerPlugin extends Plugin {
    private static final int MAX_FILE_BYTES = 40 * 1024 * 1024;

    // يفتح منتقي مستندات Android لاختيار ملفات الرسائل وقواعد SQLite من التخزين.
    @PluginMethod
    public void pickFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
            "text/csv",
            "application/vnd.ms-excel",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            "application/octet-stream",
            "application/x-sqlite3",
            "application/vnd.sqlite3"
        });
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(call, intent, "handleFileResult");
    }

    // يقرأ المستند المختار من URI مباشرة، بما في ذلك الملفات التي يعرضها مزود المستندات.
    @ActivityCallback
    private void handleFileResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("تم إلغاء اختيار الملف");
            return;
        }
        Uri uri = result.getData().getData();
        try {
            String fileName = "import-file";
            String mimeType = getContext().getContentResolver().getType(uri);
            Cursor cursor = getContext().getContentResolver().query(uri, null, null, null, null);
            if (cursor != null) {
                try {
                    int nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                    if (cursor.moveToFirst() && nameIndex >= 0) fileName = cursor.getString(nameIndex);
                } finally {
                    cursor.close();
                }
            }
            try (InputStream input = getContext().getContentResolver().openInputStream(uri);
                 ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                if (input == null) throw new IllegalStateException("تعذر فتح الملف المحدد.");
                byte[] buffer = new byte[8192];
                int count;
                int total = 0;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > MAX_FILE_BYTES) throw new IllegalArgumentException("حجم الملف يتجاوز الحد المسموح وهو 40 ميجابايت.");
                    output.write(buffer, 0, count);
                }
                JSObject response = new JSObject();
                response.put("fileName", fileName);
                response.put("mimeType", mimeType == null ? "" : mimeType);
                response.put("base64", Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP));
                call.resolve(response);
            }
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "تعذر قراءة الملف المحدد." : error.getMessage(), error);
        }
    }
}