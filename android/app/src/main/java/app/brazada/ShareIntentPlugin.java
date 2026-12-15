package app.brazada;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Entrega a la web lo que otra app compartió con Brazada (ACTION_SEND).
 * MainActivity valida y normaliza el contenido; aquí solo se guarda hasta que la web lo consume una vez.
 * Los datos viajan como JSON del puente de Capacitor, nunca concatenados en JavaScript.
 */
@CapacitorPlugin(name = "ShareIntent")
public class ShareIntentPlugin extends Plugin {

    private static JSObject pending;

    static synchronized void setPending(JSObject data) {
        pending = data;
    }

    private static synchronized JSObject take() {
        JSObject r = pending;
        pending = null;
        return r;
    }

    /** Avisa a la web (si ya cargó) que hay algo compartido esperando. */
    void notifyShared() {
        notifyListeners("shared", new JSObject(), true);
    }

    @PluginMethod
    public void consume(PluginCall call) {
        JSObject r = take();
        call.resolve(r == null ? new JSObject() : r);
    }
}
