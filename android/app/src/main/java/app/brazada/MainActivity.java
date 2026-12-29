package app.brazada;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.SystemBarStyle;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginHandle;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;

public class MainActivity extends BridgeActivity {

    /** Límite de lo que se lee de otra app antes de reducir la imagen. */
    private static final int MAX_SHARED_BYTES = 10 * 1024 * 1024;
    /** Lado mayor de la imagen que se entrega a la web (igual que la compresión de fotos de comida). */
    private static final int MAX_DIM = 1600;
    private static final int MAX_TEXT = 500;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ShareIntentPlugin.class);
        registerPlugin(ExportPlugin.class);
        registerPlugin(WidgetPlugin.class);
        registerPlugin(HealthBgPlugin.class);
        registerPlugin(RestTimerPlugin.class);
        registerPlugin(HeartRatePlugin.class);
        registerPlugin(VibrationPlugin.class);
        registerPlugin(AudioEnginePlugin.class);
        super.onCreate(savedInstanceState);
        handleShareIntent(getIntent());
        // Passkeys dentro del WebView: el dominio debe listar esta app en /.well-known/assetlinks.json.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(
                getBridge().getWebView().getSettings(),
                WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP
            );
        }
        EdgeToEdge.enable(
            this,
            SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT)
        );

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    finish();
                    return;
                }
                webView.evaluateJavascript(
                    "window.__brazadaBack ? window.__brazadaBack() : 'fallback'",
                    result -> {
                        if ("\"handled\"".equals(result)) {
                            return;
                        }
                        if ("\"exit\"".equals(result)) {
                            finish();
                            return;
                        }
                        if (webView.canGoBack()) {
                            webView.goBack();
                        } else {
                            finish();
                        }
                    }
                );
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleShareIntent(intent);
    }

    /** ACTION_SEND de texto o imagen: se valida aquí (tipo, tamaño) y se deja listo para que la web lo consuma. */
    private void handleShareIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        final String type = intent.getType();
        final String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        final Uri uri = streamUri(intent);
        // No reprocesar el mismo intent al recrear la actividad.
        setIntent(new Intent(Intent.ACTION_MAIN));
        if (type == null) return;
        new Thread(() -> {
            JSObject data = null;
            try {
                if (type.startsWith("image/") && uri != null) {
                    String dataUrl = readImageAsJpegDataUrl(uri);
                    if (dataUrl != null) {
                        data = new JSObject();
                        data.put("kind", "image");
                        data.put("dataUrl", dataUrl);
                    }
                } else if ("text/plain".equals(type) && text != null) {
                    String t = text.trim();
                    if (!t.isEmpty()) {
                        data = new JSObject();
                        data.put("kind", "text");
                        data.put("text", t.length() > MAX_TEXT ? t.substring(0, MAX_TEXT) : t);
                    }
                }
            } catch (Exception ignored) {
                data = null;
            }
            if (data == null) return;
            ShareIntentPlugin.setPending(data);
            runOnUiThread(() -> {
                if (getBridge() == null) return;
                PluginHandle handle = getBridge().getPlugin("ShareIntent");
                if (handle != null && handle.getInstance() instanceof ShareIntentPlugin) {
                    ((ShareIntentPlugin) handle.getInstance()).notifyShared();
                }
            });
        }).start();
    }

    @SuppressWarnings("deprecation")
    private static Uri streamUri(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) return intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri.class);
        Object o = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        return o instanceof Uri ? (Uri) o : null;
    }

    /** Lee la imagen (máx. 10 MB), comprueba que decodifica como imagen y la reduce a JPEG ≤1600 px. */
    private String readImageAsJpegDataUrl(Uri uri) throws Exception {
        if (!"content".equals(uri.getScheme())) return null;
        String mime = getContentResolver().getType(uri);
        if (mime == null || !mime.startsWith("image/")) return null;
        byte[] bytes;
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) return null;
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[64 * 1024];
            int total = 0;
            int n;
            while ((n = in.read(chunk)) != -1) {
                total += n;
                if (total > MAX_SHARED_BYTES) return null;
                buf.write(chunk, 0, n);
            }
            bytes = buf.toByteArray();
        }
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
        int sample = 1;
        while (Math.max(bounds.outWidth, bounds.outHeight) / (sample * 2) >= MAX_DIM) sample *= 2;
        BitmapFactory.Options opts = new BitmapFactory.Options();
        opts.inSampleSize = sample;
        Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
        if (bmp == null) return null;
        int w = bmp.getWidth();
        int h = bmp.getHeight();
        float scale = Math.min(1f, (float) MAX_DIM / Math.max(w, h));
        if (scale < 1f) {
            Bitmap scaled = Bitmap.createScaledBitmap(bmp, Math.round(w * scale), Math.round(h * scale), true);
            if (scaled != bmp) bmp.recycle();
            bmp = scaled;
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, 85, out);
        bmp.recycle();
        return "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
    }
}
