package com.manpai.atvt.plugins;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.pdf.PdfDocument;
import android.os.Handler;
import android.os.Looper;
import android.print.PdfPrintAdapterBridge;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name = "NativePrint")
public class NativePrintPlugin extends Plugin {

    private static final int A4_WIDTH_PX = 794;    // 210mm at 96dpi
    private static final int A4_HEIGHT_PX = 1123;  // 297mm at 96dpi
    private static final int PDF_POINT_WIDTH = 595;  // A4 at 72dpi
    private static final int PDF_POINT_HEIGHT = 842; // A4 at 72dpi
    private static final int FALLBACK_MAX_BITMAP_WIDTH = 900;

    private static final String MEASURE_JS =
        "(function(){" +
        "  var viewW = " + A4_WIDTH_PX + ";" +
        "  var innerW = Math.max(1, window.innerWidth || viewW);" +
        "  var physFactor = viewW / innerW;" +
        "  var docCssW = Math.max(innerW, document.documentElement.scrollWidth || innerW);" +
        "  var pagePxH = Math.round(innerW * (" + PDF_POINT_HEIGHT + " / " + PDF_POINT_WIDTH + "));" +
        "  var scrollTop = window.scrollY || document.documentElement.scrollTop || 0;" +
        "  var pages = [];" +
        "  var pp = document.querySelectorAll('.pp-page');" +
        "  if (pp && pp.length > 0) {" +
        "    pp.forEach(function(el){" +
        "      var r = el.getBoundingClientRect();" +
        "      var top = Math.max(0, r.top + scrollTop);" +
        "      var wCss = Math.max(docCssW, r.width || docCssW);" +
        "      if (r.height > 10) pages.push({ top: top * physFactor, height: r.height * physFactor, width: wCss * physFactor });" +
        "    });" +
        "  } else {" +
        "    var off = document.querySelectorAll('.pdf-page-one, .pdf-attachment-page');" +
        "    if (off && off.length > 0) {" +
        "      off.forEach(function(el){" +
        "        var r = el.getBoundingClientRect();" +
        "        var top = Math.max(0, r.top + scrollTop);" +
        "        var wCss = Math.max(docCssW, r.width || docCssW);" +
        "        if (r.height <= pagePxH * 1.15) {" +
        "          if (r.height > 10) pages.push({ top: top * physFactor, height: r.height * physFactor, width: wCss * physFactor });" +
        "        } else {" +
        "          var cur = top, end = top + r.height;" +
        "          while (cur < end - 8) {" +
        "            var next = Math.min(end, cur + pagePxH);" +
        "            pages.push({ top: cur * physFactor, height: Math.max(20, next - cur) * physFactor, width: wCss * physFactor });" +
        "            cur = next;" +
        "          }" +
        "        }" +
        "      });" +
        "    }" +
        "  }" +
        "  var totalCssH = Math.max(document.documentElement.scrollHeight || 0, document.body ? document.body.scrollHeight : 0, pagePxH);" +
        "  if (pages.length === 0) {" +
        "    var rowBottoms = [];" +
        "    document.querySelectorAll('tr, h2, h3, h4, hr, .pdf-page-subtotal').forEach(function(el){" +
        "      var r = el.getBoundingClientRect();" +
        "      var b = r.bottom + scrollTop;" +
        "      if (b > 20) rowBottoms.push(b);" +
        "    });" +
        "    rowBottoms.sort(function(a,b){return a-b;});" +
        "    var y = 0;" +
        "    while (y < totalCssH - 8) {" +
        "      var maxEnd = Math.min(totalCssH, y + pagePxH);" +
        "      var cut = maxEnd;" +
        "      if (maxEnd < totalCssH) {" +
        "        for (var i = 0; i < rowBottoms.length; i++) {" +
        "          var rb = rowBottoms[i];" +
        "          if (rb > y + 80 && rb <= maxEnd - 4) cut = rb;" +
        "        }" +
        "      }" +
        "      pages.push({ top: y * physFactor, height: Math.max(20, cut - y) * physFactor, width: docCssW * physFactor });" +
        "      y = cut;" +
        "    }" +
        "  }" +
        "  return JSON.stringify({ docW: Math.ceil(docCssW * physFactor), totalH: Math.ceil(totalCssH * physFactor), pages: pages });" +
        "})()";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicInteger jobSeq = new AtomicInteger(0);
    private WebView offscreenPrintWebView = null;

    private static class PageSlice {
        final float top;
        final float height;
        final float width;

        PageSlice(float top, float height, float width) {
            this.top = top;
            this.height = height;
            this.width = width;
        }
    }

    private WebView ensureOffscreenWebView() {
        if (offscreenPrintWebView != null) {
            return offscreenPrintWebView;
        }
        Context ctx = getActivity();
        WebView wv = new WebView(ctx);
        wv.setBackgroundColor(Color.WHITE);
        wv.setVerticalScrollBarEnabled(false);
        wv.setHorizontalScrollBarEnabled(false);
        wv.setClickable(false);
        wv.setFocusable(false);
        wv.setInitialScale(100);

        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(false);
        s.setTextZoom(100);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);

        ViewGroup root = getActivity().findViewById(android.R.id.content);
        if (root != null) {
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(A4_WIDTH_PX, A4_HEIGHT_PX);
            root.addView(wv, 0, lp);
        }
        offscreenPrintWebView = wv;
        return wv;
    }

    private void resetOffscreenWebViewBounds(WebView wv) {
        if (wv == null) return;
        try {
            wv.setLayerType(View.LAYER_TYPE_NONE, null);
        } catch (Throwable ignored) {}
        ViewGroup.LayoutParams lp = wv.getLayoutParams();
        if (lp != null) {
            lp.width = A4_WIDTH_PX;
            lp.height = A4_HEIGHT_PX;
            wv.setLayoutParams(lp);
        }
        wv.measure(
            View.MeasureSpec.makeMeasureSpec(A4_WIDTH_PX, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(A4_HEIGHT_PX, View.MeasureSpec.EXACTLY)
        );
        wv.layout(0, 0, A4_WIDTH_PX, A4_HEIGHT_PX);
    }

    private void loadHtmlAndPrepare(String html, String baseUrl, final int token, final Runnable onReady) {
        final WebView wv = ensureOffscreenWebView();
        resetOffscreenWebViewBounds(wv);

        final AtomicBoolean finished = new AtomicBoolean(false);
        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                if (token != jobSeq.get() || !finished.compareAndSet(false, true)) return;
                mainHandler.postDelayed(() -> {
                    if (token != jobSeq.get()) return;
                    if (onReady != null) onReady.run();
                }, 320);
            }
        });

        String resolvedBase = (baseUrl != null && !baseUrl.trim().isEmpty()) ? baseUrl.trim() : "https://localhost/";
        wv.loadDataWithBaseURL(resolvedBase, html, "text/html", "UTF-8", null);
    }

    private PrintAttributes buildA4PrintAttributes() {
        return new PrintAttributes.Builder()
            .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
            .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 300, 300))
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
            .build();
    }

    private void savePdfBytesAsync(
        final PluginCall call,
        final byte[] pdfBytes,
        final String fileName,
        final String subfolder,
        final boolean saveToPublic,
        final int pageCount,
        final String engine
    ) {
        new Thread(() -> {
            try {
                JSObject saved = NativeFilesPlugin.saveBytesPublicly(
                    getContext(),
                    pdfBytes,
                    fileName,
                    "application/pdf",
                    subfolder,
                    saveToPublic
                );
                saved.put("pageCount", Math.max(1, pageCount));
                saved.put("size", pdfBytes.length);
                saved.put("engine", engine);
                call.resolve(saved);
            } catch (Exception e) {
                call.reject("บันทึกไฟล์ PDF ไม่สำเร็จ: " + e.getMessage(), e);
            }
        }).start();
    }

    private void exportPdfFallbackCompact(
        final WebView wv,
        final int token,
        final String fileName,
        final String subfolder,
        final boolean saveToPublic,
        final PluginCall call
    ) {
        wv.evaluateJavascript(MEASURE_JS, rawJsonResult -> {
            if (token != jobSeq.get()) {
                call.reject("ยกเลิกเนื่องจากมีคำสั่งสร้าง PDF ใหม่");
                return;
            }
            PdfDocument pdf = new PdfDocument();
            try {
                int docW = A4_WIDTH_PX;
                int totalH = A4_HEIGHT_PX;
                List<PageSlice> slices = new ArrayList<>();

                try {
                    String jsonText = null;
                    if (rawJsonResult != null && !"null".equals(rawJsonResult)) {
                        Object decoded = new JSONTokener(rawJsonResult).nextValue();
                        if (decoded instanceof String) jsonText = (String) decoded;
                        else if (decoded instanceof JSONObject) jsonText = decoded.toString();
                    }
                    if (jsonText != null && !jsonText.isEmpty()) {
                        JSONObject obj = new JSONObject(jsonText);
                        docW = Math.max(A4_WIDTH_PX, obj.optInt("docW", A4_WIDTH_PX));
                        totalH = Math.max(A4_HEIGHT_PX, obj.optInt("totalH", A4_HEIGHT_PX));
                        JSONArray arr = obj.optJSONArray("pages");
                        if (arr != null) {
                            for (int i = 0; i < arr.length(); i++) {
                                JSONObject p = arr.getJSONObject(i);
                                float pt = (float) p.optDouble("top", 0);
                                float ph = (float) p.optDouble("height", A4_HEIGHT_PX);
                                float pw = (float) p.optDouble("width", docW);
                                if (ph > 5f) slices.add(new PageSlice(pt, ph, pw));
                            }
                        }
                    }
                } catch (Throwable ignored) {}

                if (slices.isEmpty()) {
                    slices.add(new PageSlice(0f, Math.min(totalH, A4_HEIGHT_PX), docW));
                }

                wv.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                wv.measure(
                    View.MeasureSpec.makeMeasureSpec(docW, View.MeasureSpec.EXACTLY),
                    View.MeasureSpec.makeMeasureSpec(totalH, View.MeasureSpec.EXACTLY)
                );
                wv.layout(0, 0, docW, totalH);

                for (int i = 0; i < slices.size(); i++) {
                    PageSlice ps = slices.get(i);
                    float scaleX = PDF_POINT_WIDTH / Math.max(1f, ps.width);
                    float scale = scaleX;
                    if (ps.height * scale > PDF_POINT_HEIGHT) {
                        scale = PDF_POINT_HEIGHT / Math.max(1f, ps.height);
                    }
                    float drawnW = ps.width * scale;
                    float drawnH = Math.min(PDF_POINT_HEIGHT, ps.height * scale);
                    float offsetX = Math.max(0f, (PDF_POINT_WIDTH - drawnW) / 2f);

                    int bmpW = Math.min(FALLBACK_MAX_BITMAP_WIDTH, Math.max(PDF_POINT_WIDTH, Math.round(ps.width)));
                    int bmpH = Math.max(1, Math.round(bmpW * (ps.height / Math.max(1f, ps.width))));
                    Bitmap pageBmp = Bitmap.createBitmap(bmpW, bmpH, Bitmap.Config.RGB_565);
                    try {
                        Canvas bmpCanvas = new Canvas(pageBmp);
                        bmpCanvas.drawColor(Color.WHITE);
                        float bmpScale = bmpW / Math.max(1f, ps.width);
                        bmpCanvas.scale(bmpScale, bmpScale);
                        bmpCanvas.translate(0f, -ps.top);
                        wv.draw(bmpCanvas);

                        PdfDocument.PageInfo pageInfo = new PdfDocument.PageInfo.Builder(PDF_POINT_WIDTH, PDF_POINT_HEIGHT, i + 1).create();
                        PdfDocument.Page page = pdf.startPage(pageInfo);
                        Canvas pdfCanvas = page.getCanvas();
                        pdfCanvas.drawColor(Color.WHITE);
                        pdfCanvas.drawBitmap(
                            pageBmp,
                            new Rect(0, 0, bmpW, bmpH),
                            new RectF(offsetX, 0f, offsetX + drawnW, drawnH),
                            null
                        );
                        pdf.finishPage(page);
                    } finally {
                        pageBmp.recycle();
                    }
                }

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                pdf.writeTo(baos);
                byte[] pdfBytes = baos.toByteArray();
                savePdfBytesAsync(call, pdfBytes, fileName, subfolder, saveToPublic, slices.size(), "compact_pdf_fallback");
            } catch (Exception e) {
                call.reject("สร้างไฟล์ PDF ไม่สำเร็จ: " + e.getMessage(), e);
            } finally {
                try { pdf.close(); } catch (Throwable ignored) {}
                resetOffscreenWebViewBounds(wv);
            }
        });
    }

    @PluginMethod
    public void printHtml(PluginCall call) {
        final String html = call.getString("html", "");
        final String baseUrl = call.getString("baseUrl", "https://localhost/");
        final String jobName = NativeFilesPlugin.sanitizeFileName(call.getString("jobName", "Document_Print"), "Document_Print");

        if (html == null || html.trim().isEmpty()) {
            printWebView(call);
            return;
        }

        final int token = jobSeq.incrementAndGet();
        getActivity().runOnUiThread(() -> {
            try {
                loadHtmlAndPrepare(html, baseUrl, token, () -> {
                    try {
                        PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        if (pm == null) {
                            call.reject("ไม่พบบริการ PrintManager บนอุปกรณ์นี้");
                            return;
                        }
                        WebView wv = ensureOffscreenWebView();
                        PrintDocumentAdapter adapter = wv.createPrintDocumentAdapter(jobName);
                        pm.print(jobName, adapter, buildA4PrintAttributes());

                        JSObject ret = new JSObject();
                        ret.put("started", true);
                        ret.put("jobName", jobName);
                        call.resolve(ret);
                    } catch (Exception e) {
                        call.reject("ไม่สามารถเปิดหน้าต่างพิมพ์ PDF ได้: " + e.getMessage(), e);
                    }
                });
            } catch (Exception e) {
                call.reject("ไม่สามารถเตรียมเอกสารสำหรับพิมพ์ได้: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void exportPdfFromHtml(PluginCall call) {
        final String html = call.getString("html", "");
        final String baseUrl = call.getString("baseUrl", "https://localhost/");
        final String rawFileName = call.getString("fileName", "report_" + System.currentTimeMillis() + ".pdf");
        final String fileName = rawFileName.toLowerCase().endsWith(".pdf") ? rawFileName : (rawFileName + ".pdf");
        final String subfolder = call.getString("subfolder", "CoManpaiAtvt");
        final boolean saveToPublic = call.getBoolean("saveToPublic", true);

        if (html == null || html.trim().isEmpty()) {
            call.reject("ไม่พบเนื้อหา HTML สำหรับสร้างไฟล์ PDF");
            return;
        }

        final int token = jobSeq.incrementAndGet();
        getActivity().runOnUiThread(() -> {
            try {
                loadHtmlAndPrepare(html, baseUrl, token, () -> {
                    if (token != jobSeq.get()) {
                        call.reject("ยกเลิกเนื่องจากมีคำสั่งสร้าง PDF ใหม่");
                        return;
                    }
                    final WebView wv = ensureOffscreenWebView();
                    final String jobName = NativeFilesPlugin.sanitizeFileName(fileName.replaceFirst("(?i)\\.pdf$", ""), "Atvt_PDF");
                    PdfPrintAdapterBridge.exportWebViewToPdfBytes(
                        getContext(),
                        wv,
                        jobName,
                        buildA4PrintAttributes(),
                        new PdfPrintAdapterBridge.Callback() {
                            @Override
                            public void onSuccess(byte[] pdfBytes, int pageCount) {
                                if (token != jobSeq.get()) {
                                    call.reject("ยกเลิกเนื่องจากมีคำสั่งสร้าง PDF ใหม่");
                                    return;
                                }
                                savePdfBytesAsync(call, pdfBytes, fileName, subfolder, saveToPublic, pageCount, "chromium_print_adapter");
                            }

                            @Override
                            public void onFailure(String reason, Throwable error) {
                                getActivity().runOnUiThread(() -> {
                                    if (token != jobSeq.get()) {
                                        call.reject("ยกเลิกเนื่องจากมีคำสั่งสร้าง PDF ใหม่");
                                        return;
                                    }
                                    exportPdfFallbackCompact(wv, token, fileName, subfolder, saveToPublic, call);
                                });
                            }
                        }
                    );
                });
            } catch (Exception e) {
                call.reject("สร้างไฟล์ PDF ไม่สำเร็จ: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void printWebView(PluginCall call) {
        final String jobName = NativeFilesPlugin.sanitizeFileName(call.getString("jobName", "Atvt_Report"), "Atvt_Report");

        getActivity().runOnUiThread(() -> {
            try {
                WebView webView = getBridge().getWebView();
                PrintManager printManager = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                if (printManager == null) {
                    call.reject("ไม่พบบริการ PrintManager บนอุปกรณ์นี้");
                    return;
                }
                PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
                printManager.print(jobName, adapter, buildA4PrintAttributes());

                JSObject ret = new JSObject();
                ret.put("started", true);
                ret.put("jobName", jobName);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("ไม่สามารถเปิดหน้าต่างพิมพ์ PDF ได้: " + e.getMessage(), e);
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (offscreenPrintWebView != null) {
            try {
                ViewGroup parent = (ViewGroup) offscreenPrintWebView.getParent();
                if (parent != null) parent.removeView(offscreenPrintWebView);
                offscreenPrintWebView.destroy();
            } catch (Throwable ignored) {}
            offscreenPrintWebView = null;
        }
        super.handleOnDestroy();
    }
}
