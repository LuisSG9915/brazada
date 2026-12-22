package app.brazada;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.webkit.CookieManager;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Pattern;

/**
 * Descarga una exportación (/api/export/...) con la cookie de la sesión del WebView
 * y la comparte con el selector de Android para guardarla o enviarla.
 */
@CapacitorPlugin(name = "Export")
public class ExportPlugin extends Plugin {

    private static final Pattern ALLOWED_PATH =
        Pattern.compile("^/api/(export/(report/\\d{4}-\\d{2}-\\d{2}|data\\.json|csv/[a-z_]+)|progress-photos/[A-Za-z0-9_-]{1,64}/image)$");
    private static final Pattern SAFE_NAME = Pattern.compile("^[A-Za-z0-9._-]{1,80}$");
    private static final long MAX_BYTES = 25L * 1024 * 1024;

    private void reject(PluginCall call, String message) {
        if (getActivity() != null) getActivity().runOnUiThread(() -> call.reject(message));
        else call.reject(message);
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        String path = call.getString("path");
        String filename = call.getString("filename");
        String mimeType = call.getString("mimeType");
        if (path == null || !ALLOWED_PATH.matcher(path).matches()) {
            call.reject("ruta_invalida");
            return;
        }
        if (filename == null || !SAFE_NAME.matcher(filename).matches()) {
            call.reject("nombre_invalido");
            return;
        }
        if (mimeType == null || !("application/json".equals(mimeType) || "text/csv".equals(mimeType) || "text/html".equals(mimeType)
            || "image/webp".equals(mimeType) || "image/jpeg".equals(mimeType) || "image/png".equals(mimeType))) {
            call.reject("tipo_invalido");
            return;
        }

        final String base = getBridge().getServerUrl();
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(new URL(base), path);
                URL server = new URL(base);
                boolean sameOrigin = url.getHost().equalsIgnoreCase(server.getHost())
                    && url.getPort() == server.getPort()
                    && url.getProtocol().equalsIgnoreCase(server.getProtocol());
                if (!sameOrigin) {
                    reject(call, "origen_invalido");
                    return;
                }
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(30000);
                String cookie = CookieManager.getInstance().getCookie(base);
                if (cookie != null && !cookie.isEmpty()) conn.setRequestProperty("Cookie", cookie);
                int status = conn.getResponseCode();
                if (status != 200) {
                    reject(call, "No se pudo exportar (" + status + ")");
                    return;
                }
                File dir = new File(getContext().getCacheDir(), "exports");
                if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("sin_espacio");
                File file = new File(dir, filename);
                try (InputStream in = conn.getInputStream(); FileOutputStream out = new FileOutputStream(file)) {
                    byte[] buf = new byte[16384];
                    long total = 0;
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        total += n;
                        if (total > MAX_BYTES) throw new IllegalStateException("archivo_demasiado_grande");
                        out.write(buf, 0, n);
                    }
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                if (getActivity() == null) {
                    reject(call, "sin_actividad");
                    return;
                }
                getActivity().runOnUiThread(() -> {
                    try {
                        Intent send = new Intent(Intent.ACTION_SEND);
                        send.setType(mimeType);
                        send.putExtra(Intent.EXTRA_STREAM, uri);
                        send.putExtra(Intent.EXTRA_SUBJECT, filename);
                        send.setClipData(ClipData.newUri(getContext().getContentResolver(), filename, uri));
                        send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        Intent chooser = Intent.createChooser(send, "Compartir exportación");
                        chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        getActivity().startActivity(chooser);
                        JSObject ret = new JSObject();
                        ret.put("shared", true);
                        call.resolve(ret);
                    } catch (Exception e) {
                        call.reject("No se pudo compartir", e);
                    }
                });
            } catch (Exception e) {
                reject(call, "No se pudo exportar");
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }
}
