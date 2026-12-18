package app.brazada;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import org.json.JSONObject;

/**
 * Widget de inicio: espeja el último día abierto en Brazada (kcal y proteína restantes,
 * agua, racha, nivel de la mascota y energía). Al cambiar el día pasa a guiones hasta que
 * se abra la app. Al tocar abre la app. Solo lectura:
 * no sincroniza, no lee Health Connect y no tiene botones de escritura.
 */
public class BrazadaWidget extends AppWidgetProvider {

    private static final String ACTION_DAY_CHANGED = "app.brazada.WIDGET_DAY_CHANGED";
    /** Margen de la alarma: es el mínimo que Android respeta sin pedir permiso de alarmas exactas. */
    private static final long ALARM_WINDOW_MS = 10 * 60_000L;

    /** Refresca todas las instancias del widget (lo llama el plugin tras guardar el payload). */
    static void refresh(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, BrazadaWidget.class));
        if (ids.length == 0) return;
        mgr.updateAppWidget(ids, render(ctx));
        scheduleDayChange(ctx);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION_DAY_CHANGED.equals(intent.getAction())) refresh(context);
        else super.onReceive(context, intent);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        appWidgetManager.updateAppWidget(appWidgetIds, render(context));
        scheduleDayChange(context);
    }

    @Override
    public void onDisabled(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms != null) alarms.cancel(dayChangeIntent(context));
    }

    /** Repinta al empezar el día siguiente. No despierta el teléfono: si duerme, corre al encenderse. */
    private static void scheduleDayChange(Context ctx) {
        AlarmManager alarms = ctx.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        long at = WidgetDay.nextMidnight(payload(ctx).optString("tz"), System.currentTimeMillis());
        alarms.setWindow(AlarmManager.RTC, at, ALARM_WINDOW_MS, dayChangeIntent(ctx));
    }

    private static PendingIntent dayChangeIntent(Context ctx) {
        Intent intent = new Intent(ctx, BrazadaWidget.class).setAction(ACTION_DAY_CHANGED);
        return PendingIntent.getBroadcast(ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Último estado guardado; vacío si no hay o no se puede leer. */
    private static JSONObject payload(Context ctx) {
        try {
            String json = ctx.getSharedPreferences(WidgetPlugin.PREFS, Context.MODE_PRIVATE)
                    .getString(WidgetPlugin.KEY_PAYLOAD, null);
            return json == null ? new JSONObject() : new JSONObject(json);
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static RemoteViews render(Context ctx) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(), R.layout.widget_brazada);
        String kcal = "– kcal";
        String protein = "– proteína";
        String water = "– agua";
        String stats = "";
        JSONObject o = payload(ctx);
        if (WidgetDay.isToday(o.optString("date"), o.optString("tz"), System.currentTimeMillis())) {
            kcal = remaining(o, "kcal_remaining", "kcal");
            protein = remaining(o, "protein_remaining_g", "g proteína");
            water = water(o);
            stats = stats(o);
        } else if (o.length() > 0) {
            // Datos de otro día: mejor guiones que cifras que ya no valen.
            stats = "Abre Tali para ver hoy";
        }
        views.setTextViewText(R.id.widget_kcal, kcal);
        views.setTextViewText(R.id.widget_protein, protein);
        views.setTextViewText(R.id.widget_water, water);
        views.setTextViewText(R.id.widget_stats, stats);
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(R.id.widget_root,
                PendingIntent.getActivity(ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE));
        return views;
    }

    /** Restantes con palomita si la meta ya se cumplió; guion si el dato falta. */
    private static String remaining(JSONObject o, String key, String suffix) {
        try {
            if (o.isNull(key)) return "– " + suffix;
            double v = o.getDouble(key);
            return (v <= 0 ? "✓ " : Math.round(v) + " ") + suffix;
        } catch (Exception e) {
            return "– " + suffix;
        }
    }

    private static String water(JSONObject o) {
        try {
            long ml = Math.round(o.optDouble("water_ml", 0));
            if (o.isNull("water_target_ml")) return ml + " ml";
            return ml + " / " + Math.round(o.getDouble("water_target_ml")) + " ml";
        } catch (Exception e) {
            return "– agua";
        }
    }

    private static String stats(JSONObject o) {
        try {
            int streak = o.optInt("streak", 0);
            int level = o.optInt("level", 1);
            StringBuilder sb = new StringBuilder();
            sb.append(streak).append(streak == 1 ? " día" : " días");
            sb.append(" · Nv ").append(level);
            if (!o.isNull("energy")) sb.append(" · Energía ").append(o.optInt("energy"));
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
