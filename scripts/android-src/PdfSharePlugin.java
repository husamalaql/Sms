package com.waselsms.app;

import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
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
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "PdfShare")
public class PdfSharePlugin extends Plugin {
    private static final int PAGE_WIDTH = 595;
    private static final int PAGE_HEIGHT = 842;
    private static final int MARGIN = 36;
    private static final int TABLE_TOP = 116;
    private static final int HEADER_HEIGHT = 30;
    private static final int FOOTER_LINE = PAGE_HEIGHT - MARGIN - 20;
    private static final int[] COLUMN_WIDTHS = {96, 58, 220, 104, 45};
    private static final String[] COLUMN_TITLES = {"التاريخ", "الوقت", "الرسالة", "الرقم", "تسلسل"};

    // يحوّل سجل الرسائل إلى جدول عربي منسق مع تكرار رأس الجدول وترقيم كل صفحة.
    @PluginMethod
    public void sharePdf(PluginCall call) {
        JSArray rows = call.getArray("rows");
        String title = call.getString("title");
        String startDate = formatDate(call.getString("startDate"));
        String endDate = formatDate(call.getString("endDate"));
        if (title == null || title.trim().isEmpty()) title = "سجل الرسائل";
        if (rows == null) rows = new JSArray();

        PdfDocument document = new PdfDocument();
        TextPaint titlePaint = createPaint(18, 0xff172b4d, true);
        TextPaint datePaint = createPaint(10, 0xff52617a, false);
        TextPaint headerPaint = createPaint(10, 0xff243650, true);
        TextPaint bodyPaint = createPaint(9, 0xff263650, false);
        TextPaint footerPaint = createPaint(9, 0xff66758d, false);

        try {
            List<ReportRow> reportRows = new ArrayList<>();
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                String phone = row.optString("phone", "");
                String message = row.optString("message", "");
                String date = row.optString("date", "");
                String time = row.optString("time", "");
                if (startDate.isEmpty() && i == 0) startDate = date;
                if (endDate.isEmpty()) endDate = date;
                String[] cells = {date, time, message, phone, String.valueOf(i + 1)};
                StaticLayout[] layouts = new StaticLayout[cells.length];
                int rowHeight = 0;
                for (int column = 0; column < cells.length; column++) {
                    int width = COLUMN_WIDTHS[column] - 10;
                    layouts[column] = makeLayout(cells[column], bodyPaint, width,
                        column == 2 ? Layout.Alignment.ALIGN_NORMAL : Layout.Alignment.ALIGN_CENTER,
                        column == 2 ? TextDirectionHeuristics.RTL : TextDirectionHeuristics.FIRSTSTRONG_RTL);
                    rowHeight = Math.max(rowHeight, layouts[column].getHeight());
                }
                reportRows.add(new ReportRow(layouts, rowHeight + 8));
            }

            List<List<ReportRow>> pages = paginate(reportRows);
            if (pages.isEmpty()) pages.add(new ArrayList<>());
            for (int pageIndex = 0; pageIndex < pages.size(); pageIndex++) {
                PdfDocument.Page page = document.startPage(new PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageIndex + 1).create());
                Canvas canvas = page.getCanvas();
                Paint background = new Paint();
                background.setColor(0xffffffff);
                canvas.drawPaint(background);

                drawLayout(canvas, makeLayout(title, titlePaint, PAGE_WIDTH - 2 * MARGIN,
                    Layout.Alignment.ALIGN_NORMAL, TextDirectionHeuristics.RTL), MARGIN, 30);
                String dateRange = "من " + startDate + "     إلى " + endDate;
                drawLayout(canvas, makeLayout(dateRange, datePaint, PAGE_WIDTH - 2 * MARGIN,
                    Layout.Alignment.ALIGN_OPPOSITE, TextDirectionHeuristics.RTL), MARGIN, 59);
                Paint rule = new Paint(Paint.ANTI_ALIAS_FLAG);
                rule.setColor(0xff9aa9bd);
                rule.setStrokeWidth(1.1f);
                canvas.drawLine(MARGIN, 91, PAGE_WIDTH - MARGIN, 91, rule);

                int tableBottom = TABLE_TOP + HEADER_HEIGHT;
                for (ReportRow row : pages.get(pageIndex)) tableBottom += row.height;
                Path tableClip = new Path();
                tableClip.addRoundRect(MARGIN, TABLE_TOP, PAGE_WIDTH - MARGIN, tableBottom,
                    9, 9, Path.Direction.CW);
                canvas.save();
                canvas.clipPath(tableClip);
                drawTableHeader(canvas, headerPaint);
                int y = TABLE_TOP + HEADER_HEIGHT;
                for (ReportRow row : pages.get(pageIndex)) {
                    drawTableRow(canvas, row, bodyPaint, y);
                    y += row.height;
                }
                canvas.restore();
                Paint tableBorder = new Paint(Paint.ANTI_ALIAS_FLAG);
                tableBorder.setColor(0xffcbd5e1);
                tableBorder.setStyle(Paint.Style.STROKE);
                tableBorder.setStrokeWidth(0.8f);
                canvas.drawRoundRect(MARGIN, TABLE_TOP, PAGE_WIDTH - MARGIN, tableBottom,
                    9, 9, tableBorder);
                rule.setColor(0xffd5dde8);
                rule.setStrokeWidth(0.8f);
                canvas.drawLine(MARGIN, FOOTER_LINE, PAGE_WIDTH - MARGIN, FOOTER_LINE, rule);
                drawLayout(canvas, makeLayout((pageIndex + 1) + "/" + pages.size(), footerPaint,
                    PAGE_WIDTH - 2 * MARGIN, Layout.Alignment.ALIGN_CENTER, TextDirectionHeuristics.LTR),
                    MARGIN, FOOTER_LINE + 5);
                document.finishPage(page);
            }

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

    private List<List<ReportRow>> paginate(List<ReportRow> rows) {
        List<List<ReportRow>> pages = new ArrayList<>();
        List<ReportRow> page = new ArrayList<>();
        int y = TABLE_TOP + HEADER_HEIGHT;
        int bottom = FOOTER_LINE - 8;
        for (ReportRow row : rows) {
            if (!page.isEmpty() && y + row.height > bottom) {
                pages.add(page);
                page = new ArrayList<>();
                y = TABLE_TOP + HEADER_HEIGHT;
            }
            page.add(row);
            y += row.height;
        }
        if (!page.isEmpty()) pages.add(page);
        return pages;
    }

    private void drawTableHeader(Canvas canvas, TextPaint paint) {
        int x = MARGIN;
        Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
        fill.setColor(0xffedf2f8);
        Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
        border.setColor(0xffcbd5e1);
        border.setStyle(Paint.Style.STROKE);
        border.setStrokeWidth(0.8f);
        for (int i = 0; i < COLUMN_WIDTHS.length; i++) {
            int width = COLUMN_WIDTHS[i];
            canvas.drawRect(x, TABLE_TOP, x + width, TABLE_TOP + HEADER_HEIGHT, fill);
            canvas.drawRect(x, TABLE_TOP, x + width, TABLE_TOP + HEADER_HEIGHT, border);
            StaticLayout label = makeLayout(COLUMN_TITLES[i], paint, width - 6,
                Layout.Alignment.ALIGN_CENTER, TextDirectionHeuristics.RTL);
            drawLayout(canvas, label, x + 3, TABLE_TOP + (HEADER_HEIGHT - label.getHeight()) / 2);
            x += width;
        }
    }

    private void drawTableRow(Canvas canvas, ReportRow row, TextPaint paint, int y) {
        int x = MARGIN;
        Paint border = new Paint(Paint.ANTI_ALIAS_FLAG);
        border.setColor(0xffdce3ed);
        border.setStyle(Paint.Style.STROKE);
        border.setStrokeWidth(0.65f);
        for (int i = 0; i < COLUMN_WIDTHS.length; i++) {
            int width = COLUMN_WIDTHS[i];
            canvas.drawRect(x, y, x + width, y + row.height, border);
            StaticLayout layout = row.cells[i];
            int textY = y + (row.height - layout.getHeight()) / 2;
            canvas.save();
            canvas.clipRect(x + 4, y + 2, x + width - 4, y + row.height - 2);
            drawLayout(canvas, layout, x + 5, textY);
            canvas.restore();
            x += width;
        }
    }

    private TextPaint createPaint(float size, int color, boolean bold) {
        TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(color);
        paint.setTextSize(size);
        paint.setTypeface(Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
        return paint;
    }

    private StaticLayout makeLayout(String text, TextPaint paint, int width,
            Layout.Alignment alignment, android.text.TextDirectionHeuristic direction) {
        String value = text == null ? "" : text;
        return StaticLayout.Builder.obtain(value, 0, value.length(), paint, Math.max(1, width))
            .setAlignment(alignment)
            .setTextDirection(direction)
            .setIncludePad(true)
            .setLineSpacing(1, 1.0f)
            .build();
    }

    private void drawLayout(Canvas canvas, StaticLayout layout, int x, int y) {
        canvas.save();
        canvas.translate(x, y);
        layout.draw(canvas);
        canvas.restore();
    }

    private String formatDate(String value) {
        if (value == null) return "";
        String date = value.trim();
        if (date.matches("\\d{4}-\\d{2}-\\d{2}")) {
            return date.substring(8, 10) + "/" + date.substring(5, 7) + "/" + date.substring(0, 4);
        }
        return date;
    }

    private static class ReportRow {
        final StaticLayout[] cells;
        final int height;
        ReportRow(StaticLayout[] cells, int height) {
            this.cells = cells;
            this.height = height;
        }
    }
}
