package app.brazada;

import android.content.Context;
import android.content.SharedPreferences;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Recibe el estado del día como JSON desde la web, lo guarda en SharedPreferences
 * y pide el refresco de BrazadaWidget. El widget es un espejo de lectura:
 * no sincroniza datos ni lee Health Connect.
 */
@CapacitorPlugin(name = "Widget")
public class WidgetPlugin extends Plugin {

    static final String PREFS = "brazada_widget";
    static final String KEY_PAYLOAD = "payload";

    @PluginMethod
    public void update(PluginCall call) {
        String payload = call.getString("payload");
        if (payload == null || payload.trim().isEmpty()) {
            call.reject("payload_vacio");
            return;
        }
        Context ctx = getActivity() != null ? getActivity() : getContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_PAYLOAD, payload).apply();
        BrazadaWidget.refresh(ctx);
        call.resolve();
    }

    /** Borra el estado guardado (cerrar sesión o eliminar la cuenta); el widget vuelve a los guiones. */
    @PluginMethod
    public void clear(PluginCall call) {
        Context ctx = getActivity() != null ? getActivity() : getContext();
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY_PAYLOAD).apply();
        BrazadaWidget.refresh(ctx);
        call.resolve();
    }
}
