package com.waselsms.app;

import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextDirectionHeuristics;
import android.text.TextPaint;
import androidx.core.content.FileProvider;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;

@CapacitorPlugin(name = "PdfShare")
public class PdfSharePlugin extends Plugin {
    private static final int PAGE_WIDTH = 595;
    private static final int PAGE_HEIGHT = 842;
    private static final int MARGIN = 36;

    // ينشئ ملف PDF متعدد الصفحات بنص عربي قابل للقراءة ثم يفتحه في نافذة المشاركة.
    @PluginMethod
    public void sharePdf(PluginCall call) {
        JSArray rows = call.getArray("rows");
        String title = call.getString("title");
        if (title == null || title.trim().isEmpty()) title = "سجل الرسائل";
        if (rows == null) rows = new JSArray();
        PdfDocument document = new PdfDocument();
        TextPaint titlePaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        titlePaint.setColor(0xff172b4d);
        titlePaint.setTextSize(19);
        titlePaint.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        TextPaint bodyPaint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        bodyPaint.setColor(0xff263650);
        bodyPaint.setTextSize(11);

        try {
            int pageNumber = 1;
            PdfDocument.Page page = startPage(document, pageNumber);
            Canvas canvas = page.getCanvas();
            int y = drawText(canvas, title, titlePaint, MARGIN, MARGIN + 10);
            y += 18;
            for (int index = 0; index < rows.length(); index++) {
                JSONObject row = rows.getJSONObject(index);
                String phone = row.optString("phone", "");
                String message = row.optString("message", "");
                String date = row.optString("date", "");
                String time = row.optString("time", "");
                String content = "رقم الهاتف: " + phone + "\nالتاريخ: " + date + "    الوقت: " + time + "\nالرسالة: " + message;
                StaticLayout layout = makeLayout(content, bodyPaint, PAGE_WIDTH - (MARGIN * 2) - 20);
                int blockHeight = layout.getHeight() + 22;
                if (y + blockHeight > PAGE_HEIGHT - MARGIN) {
                    document.finishPage(page);
                    page = startPage(document, ++pageNumber);
                    canvas = page.getCanvas();
                    y = MARGIN + 10;
                }
                Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
                border.setColor(0xffe2e8f0);
                border.setStyle(Paint.Style.STROKE);
                border.setStrokeWidth(1);
                canvas.drawRoundRect(MARGIN, y, PAGE_WIDTH - MARGIN, y + blockHeight - 7, 8, 8, border);
                canvas.save();
                canvas.translate(MARGIN + 10, y + 8);
                layout.draw(canvas);
                canvas.restore();
                y += blockHeight;
            }
            document.finishPage(page);
            File directory = new File(getContext().getCacheDir(), "shared-pdf");
            if (!directory.exists() && !directory.mkdirs()) throw new IllegalStateException("تعذر إنشاء مجلد PDF.");
            File file = new File(directory, "wasel-" + System.currentTimeMillis() + ".pdf");
            try (FileOutputStream output = new FileOutputStream(file)) {
                document.writeTo(output);
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent share = new Intent(Intent.ACTION_SEND);
            share.setType("application/pdf");
            share.putExtra(Intent.EXTRA_STREAM, uri);
            share.putExtra(Intent.EXTRA_SUBJECT, title);
            share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            share.setClipData(android.content.ClipData.newUri(getContext().getContentResolver(), title, uri));
            getActivity().startActivity(Intent.createChooser(share, "مشاركة ملف PDF"));
            JSObject result = new JSObject();
            result.put("shared", true);
            call.resolve(result);
        } catch (Exception error) {
            call.reject(error.getMessage() == null ? "تعذر إنشاء ملف PDF." : error.getMessage(), error);
        } finally {
            document.close();
        }
    }

    private PdfDocument.Page startPage(PdfDocument document, int number) {
        PdfDocument.PageInfo info = new PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, number).create();
        PdfDocument.Page page = document.startPage(info);
        Paint background = new Paint();
        background.setColor(0xffffffff);
        page.getCanvas().drawPaint(background);
        return page;
    }

    private int drawText(Canvas canvas, String text, TextPaint paint, int x, int y) {
        StaticLayout layout = makeLayout(text, paint, PAGE_WIDTH - (MARGIN * 2));
        canvas.save();
        canvas.translate(x, y);
        layout.draw(canvas);
        canvas.restore();
        return y + layout.getHeight();
    }

    private StaticLayout makeLayout(String text, TextPaint paint, int width) {
        return StaticLayout.Builder.obtain(text, 0, text.length(), paint, width)
            .setAlignment(Layout.Alignment.ALIGN_OPPOSITE)
            .setTextDirection(TextDirectionHeuristics.RTL)
            .setIncludePad(true)
            .setLineSpacing(2, 1.0f)
            .build();
    }
}