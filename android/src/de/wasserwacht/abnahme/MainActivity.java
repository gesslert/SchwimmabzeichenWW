package de.wasserwacht.abnahme;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;

/**
 * Hülle für die Web-App: lädt die Dateien aus den APK-Assets unter einer festen
 * https-Adresse (damit localStorage dauerhaft bleibt) und ergänzt Speichern/Teilen.
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final String PDF_LIB_URL = "https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
    private static final int REQ_FILE = 1;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(0xFFD6001C);

        web = new WebView(this);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);

        web.addJavascriptInterface(new Bridge(), "AndroidBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return serve(req.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (ActivityNotFoundException ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                try {
                    startActivityForResult(Intent.createChooser(i, "Datei wählen"), REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        if (state == null || web.restoreState(state) == null) web.loadUrl(START_URL);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        if (req == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            fileCallback = null;
            return;
        }
        super.onActivityResult(req, result, data);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    // ---- Dateien aus den Assets ausliefern ---------------------------------

    private WebResourceResponse serve(Uri uri) {
        String path;
        if (uri.toString().startsWith(PDF_LIB_URL)) {
            path = "vendor/pdf-lib.min.js";
        } else if (HOST.equals(uri.getHost())) {
            path = uri.getPath() == null ? "" : uri.getPath();
            while (path.startsWith("/")) path = path.substring(1);
            if (path.isEmpty() || path.endsWith("/")) path += "index.html";
        } else {
            return null;
        }

        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-cache");

        if (path.contains("..")) return notFound(headers);
        try {
            InputStream in = getAssets().open("www/" + path);
            if (path.equals("index.html")) {
                String html = new String(readAll(in), StandardCharsets.UTF_8);
                html = html.replace("</head>", "  <script src=\"android-shim.js\"></script>\n</head>");
                in = new ByteArrayInputStream(html.getBytes(StandardCharsets.UTF_8));
            }
            return new WebResourceResponse(mimeFor(path), "UTF-8", 200, "OK", headers, in);
        } catch (IOException e) {
            return notFound(headers);
        }
    }

    private static WebResourceResponse notFound(Map<String, String> headers) {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", headers,
                new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeFor(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".webmanifest")) return "application/manifest+json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".jpg") || p.endsWith(".jpeg")) return "image/jpeg";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".pdf")) return "application/pdf";
        return "application/octet-stream";
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    private static String safeName(String name) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\x00-\\x1f]", "_").trim();
        return n.isEmpty() ? "datei" : n;
    }

    private void toast(final String msg) {
        runOnUiThread(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show());
    }

    // ---- Brücke für die Web-App (siehe shim.js) ---------------------------

    private class Bridge {
        /** Speichert eine Datei im Ordner "Downloads". */
        @JavascriptInterface
        public void saveFile(String name, String mime, String base64) {
            String fileName = safeName(name);
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            if (Build.VERSION.SDK_INT < 29) {
                // Ältere Android-Versionen: statt Downloads-Ordner den Teilen-Dialog anbieten
                share(new String[]{fileName}, new String[]{mime}, new byte[][]{data}, fileName);
                return;
            }
            ContentResolver cr = getContentResolver();
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (uri == null) { toast("Speichern fehlgeschlagen"); return; }
            try (OutputStream out = cr.openOutputStream(uri)) {
                out.write(data);
                toast("Gespeichert unter Downloads: " + fileName);
            } catch (Exception e) {
                cr.delete(uri, null, null);
                toast("Speichern fehlgeschlagen: " + e.getMessage());
            }
        }

        /** Öffnet den Android-Teilen-Dialog für eine oder mehrere Dateien. */
        @JavascriptInterface
        public void shareFiles(String json, String title) {
            try {
                JSONArray arr = new JSONArray(json);
                String[] names = new String[arr.length()];
                String[] mimes = new String[arr.length()];
                byte[][] data = new byte[arr.length()][];
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.getJSONObject(i);
                    names[i] = safeName(o.getString("name"));
                    mimes[i] = o.optString("mime", "application/octet-stream");
                    data[i] = Base64.decode(o.getString("data"), Base64.DEFAULT);
                }
                share(names, mimes, data, title);
            } catch (Exception e) {
                toast("Teilen fehlgeschlagen: " + e.getMessage());
            }
        }
    }

    private void share(String[] names, String[] mimes, byte[][] data, String title) {
        try {
            File dir = FileShareProvider.shareDir(this);
            File[] old = dir.listFiles();
            if (old != null) for (File f : old) f.delete();

            ArrayList<Uri> uris = new ArrayList<>();
            for (int i = 0; i < names.length; i++) {
                try (FileOutputStream out = new FileOutputStream(new File(dir, names[i]))) {
                    out.write(data[i]);
                }
                uris.add(FileShareProvider.uriFor(names[i]));
            }
            String type = mimes.length > 0 ? mimes[0] : "application/octet-stream";
            for (String m : mimes) if (!m.equals(type)) type = "*/*";

            Intent send;
            if (uris.size() == 1) {
                send = new Intent(Intent.ACTION_SEND);
                send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            } else {
                send = new Intent(Intent.ACTION_SEND_MULTIPLE);
                send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            }
            send.setType(type);
            if (title != null && !title.isEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title);
            ClipData clip = ClipData.newRawUri(names[0], uris.get(0));
            for (int i = 1; i < uris.size(); i++) clip.addItem(new ClipData.Item(uris.get(i)));
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

            final Intent chooser = Intent.createChooser(send, "Teilen");
            runOnUiThread(() -> startActivity(chooser));
        } catch (Exception e) {
            toast("Teilen fehlgeschlagen: " + e.getMessage());
        }
    }
}
