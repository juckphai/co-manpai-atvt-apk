package android.print;

import android.content.Context;
import android.graphics.pdf.PdfRenderer;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.webkit.WebView;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Generates an identical Chromium vector PDF directly from WebView.createPrintDocumentAdapter
 * without launching the interactive system Print dialog.
 */
public final class PdfPrintAdapterBridge {

    public interface Callback {
        void onSuccess(byte[] pdfBytes, int pageCount);
        void onFailure(String reason, Throwable error);
    }

    private PdfPrintAdapterBridge() {}

    public static void exportWebViewToPdfBytes(
        final Context context,
        final WebView webView,
        final String jobName,
        final PrintAttributes attributes,
        final Callback callback
    ) {
        final Handler mainHandler = new Handler(Looper.getMainLooper());
        final AtomicBoolean completed = new AtomicBoolean(false);
        final File tempFile = new File(context.getCacheDir(), "chromium_print_" + System.nanoTime() + ".pdf");
        final CancellationSignal layoutSignal = new CancellationSignal();
        final CancellationSignal writeSignal = new CancellationSignal();

        final Runnable timeoutTask = () -> {
            if (completed.compareAndSet(false, true)) {
                try { layoutSignal.cancel(); } catch (Throwable ignored) {}
                try { writeSignal.cancel(); } catch (Throwable ignored) {}
                try { tempFile.delete(); } catch (Throwable ignored) {}
                callback.onFailure("PrintDocumentAdapter timeout", null);
            }
        };
        mainHandler.postDelayed(timeoutTask, 20000L);

        try {
            final PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
            final PrintAttributes emptyOld = new PrintAttributes.Builder().build();
            adapter.onStart();
            adapter.onLayout(emptyOld, attributes, layoutSignal, new PrintDocumentAdapter.LayoutResultCallback() {
                @Override
                public void onLayoutFinished(final PrintDocumentInfo info, final boolean changed) {
                    if (completed.get()) return;
                    final int infoPages = (info != null && info.getPageCount() > 0) ? info.getPageCount() : -1;
                    final ParcelFileDescriptor pfd;
                    try {
                        pfd = ParcelFileDescriptor.open(
                            tempFile,
                            ParcelFileDescriptor.MODE_CREATE
                                | ParcelFileDescriptor.MODE_TRUNCATE
                                | ParcelFileDescriptor.MODE_READ_WRITE
                        );
                    } catch (Throwable openErr) {
                        mainHandler.removeCallbacks(timeoutTask);
                        try { adapter.onFinish(); } catch (Throwable ignored) {}
                        try { tempFile.delete(); } catch (Throwable ignored) {}
                        if (completed.compareAndSet(false, true)) {
                            callback.onFailure("Cannot open temp PDF fd: " + openErr.getMessage(), openErr);
                        }
                        return;
                    }

                    try {
                        adapter.onWrite(new PageRange[]{ PageRange.ALL_PAGES }, pfd, writeSignal, new PrintDocumentAdapter.WriteResultCallback() {
                            @Override
                            public void onWriteFinished(final PageRange[] pages) {
                                mainHandler.removeCallbacks(timeoutTask);
                                try { pfd.close(); } catch (Throwable ignored) {}
                                try { adapter.onFinish(); } catch (Throwable ignored) {}

                                new Thread(() -> {
                                    try {
                                        byte[] data = readAllBytes(tempFile);
                                        if (data.length < 16 || data[0] != '%' || data[1] != 'P' || data[2] != 'D' || data[3] != 'F') {
                                            throw new IllegalStateException("Invalid PDF header or empty output (" + data.length + " bytes)");
                                        }
                                        int pageCount = countPdfPages(tempFile, infoPages);
                                        try { tempFile.delete(); } catch (Throwable ignored) {}
                                        if (completed.compareAndSet(false, true)) {
                                            mainHandler.post(() -> callback.onSuccess(data, Math.max(1, pageCount)));
                                        }
                                    } catch (Throwable readErr) {
                                        try { tempFile.delete(); } catch (Throwable ignored) {}
                                        if (completed.compareAndSet(false, true)) {
                                            mainHandler.post(() -> callback.onFailure("Read printed PDF failed: " + readErr.getMessage(), readErr));
                                        }
                                    }
                                }).start();
                            }

                            @Override
                            public void onWriteFailed(final CharSequence error) {
                                mainHandler.removeCallbacks(timeoutTask);
                                try { pfd.close(); } catch (Throwable ignored) {}
                                try { adapter.onFinish(); } catch (Throwable ignored) {}
                                try { tempFile.delete(); } catch (Throwable ignored) {}
                                if (completed.compareAndSet(false, true)) {
                                    callback.onFailure("onWriteFailed: " + error, null);
                                }
                            }

                            @Override
                            public void onWriteCancelled() {
                                mainHandler.removeCallbacks(timeoutTask);
                                try { pfd.close(); } catch (Throwable ignored) {}
                                try { adapter.onFinish(); } catch (Throwable ignored) {}
                                try { tempFile.delete(); } catch (Throwable ignored) {}
                                if (completed.compareAndSet(false, true)) {
                                    callback.onFailure("onWriteCancelled", null);
                                }
                            }
                        });
                    } catch (Throwable writeCallErr) {
                        mainHandler.removeCallbacks(timeoutTask);
                        try { pfd.close(); } catch (Throwable ignored) {}
                        try { adapter.onFinish(); } catch (Throwable ignored) {}
                        try { tempFile.delete(); } catch (Throwable ignored) {}
                        if (completed.compareAndSet(false, true)) {
                            callback.onFailure("onWrite call threw: " + writeCallErr.getMessage(), writeCallErr);
                        }
                    }
                }

                @Override
                public void onLayoutFailed(final CharSequence error) {
                    mainHandler.removeCallbacks(timeoutTask);
                    try { adapter.onFinish(); } catch (Throwable ignored) {}
                    try { tempFile.delete(); } catch (Throwable ignored) {}
                    if (completed.compareAndSet(false, true)) {
                        callback.onFailure("onLayoutFailed: " + error, null);
                    }
                }

                @Override
                public void onLayoutCancelled() {
                    mainHandler.removeCallbacks(timeoutTask);
                    try { adapter.onFinish(); } catch (Throwable ignored) {}
                    try { tempFile.delete(); } catch (Throwable ignored) {}
                    if (completed.compareAndSet(false, true)) {
                        callback.onFailure("onLayoutCancelled", null);
                    }
                }
            }, new Bundle());
        } catch (Throwable t) {
            mainHandler.removeCallbacks(timeoutTask);
            try { tempFile.delete(); } catch (Throwable ignored) {}
            if (completed.compareAndSet(false, true)) {
                callback.onFailure("PrintDocumentAdapter threw: " + t.getMessage(), t);
            }
        }
    }

    private static byte[] readAllBytes(File file) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream((int) Math.max(4096, Math.min(file.length(), 16 * 1024 * 1024)));
        byte[] buf = new byte[16384];
        try (FileInputStream fis = new FileInputStream(file)) {
            int n;
            while ((n = fis.read(buf)) != -1) {
                baos.write(buf, 0, n);
            }
        }
        return baos.toByteArray();
    }

    private static int countPdfPages(File file, int fallbackCount) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            ParcelFileDescriptor ro = null;
            PdfRenderer renderer = null;
            try {
                ro = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
                renderer = new PdfRenderer(ro);
                int cnt = renderer.getPageCount();
                if (cnt > 0) return cnt;
            } catch (Throwable ignored) {
            } finally {
                if (renderer != null) {
                    try { renderer.close(); } catch (Throwable ignored) {}
                }
                if (ro != null) {
                    try { ro.close(); } catch (Throwable ignored) {}
                }
            }
        }
        return fallbackCount > 0 ? fallbackCount : 1;
    }
}
