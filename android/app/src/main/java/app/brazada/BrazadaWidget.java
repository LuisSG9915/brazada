package app.brazada;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Widget de inicio: espeja el último día abierto en Brazada. Tali con su ánimo, nivel y
 * accesorios, energía, racha y barras de calorías, proteína y agua. Al cambiar el día las
 * barras se vacían hasta que se abra la app. Al tocar abre la app. Solo lectura:
 * no sincroniza, no lee Health Connect y no tiene botones de escritura.
 */
public class BrazadaWidget extends AppWidgetProvider {

    private static final String ACTION_DAY_CHANGED = "app.brazada.WIDGET_DAY_CHANGED";
    /** Margen de la alarma: es el mínimo que Android respeta sin pedir permiso de alarmas exactas. */
    private static final long ALARM_WINDOW_MS = 10 * 60_000L;

    /** Desde este ancho caben Tali y las barras lado a lado (3 celdas). */
    private static final int WIDE_MIN_DP = 180;

    /** Refresca todas las instancias del widget (lo llama el plugin tras guardar el payload). */
    static void refresh(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, BrazadaWidget.class));
        if (ids.length == 0) return;
        for (int id : ids) mgr.updateAppWidget(id, render(ctx, mgr.getAppWidgetOptions(id)));
        scheduleDayChange(ctx);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (ACTION_DAY_CHANGED.equals(intent.getAction())) refresh(context);
        else super.onReceive(context, intent);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        for (int id : appWidgetIds) {
            appWidgetManager.updateAppWidget(id, render(context, appWidgetManager.getAppWidgetOptions(id)));
        }
        scheduleDayChange(context);
    }

    /** Al cambiar de tamaño puede tocar el otro diseño. */
    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager mgr, int id, Bundle options) {
        mgr.updateAppWidget(id, render(context, options));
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

    private static RemoteViews render(Context ctx, Bundle options) {
        boolean wide = options != null && options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) >= WIDE_MIN_DP;
        return render(ctx, wide, payload(ctx), System.currentTimeMillis());
    }

    static RemoteViews render(Context ctx, boolean wide, JSONObject o, long nowMs) {
        RemoteViews views = new RemoteViews(ctx.getPackageName(),
                wide ? R.layout.widget_brazada : R.layout.widget_brazada_compact);
        boolean today = WidgetDay.isToday(o.optString("date"), o.optString("tz"), nowMs);
        int level = o.optInt("level", 1);
        // El ánimo es del día guardado: en otro día Tali vuelve al neutro, con su nivel y accesorios.
        String mood = today ? o.optString("mood", "swim") : "swim";
        views.setImageViewBitmap(R.id.widget_tali, TaliBitmap.draw(mood, level, gear(o)));
        views.setContentDescription(R.id.widget_tali,
                "Tali" + (TaliBitmap.resting(mood) ? ", descansando" : "") + ", nivel " + level);

        if (today) {
            double kcal = o.optDouble("kcal_remaining");
            double protein = o.optDouble("protein_remaining_g");
            double water = o.optDouble("water_ml", 0);
            double waterTarget = o.optDouble("water_target_ml");
            bar(views, R.id.widget_kcal, R.id.widget_kcal_bar, WidgetBars.missing(kcal, ""),
                    WidgetBars.progress(kcal, o.optDouble("kcal_target")));
            bar(views, R.id.widget_protein, R.id.widget_protein_bar, WidgetBars.missing(protein, " g"),
                    WidgetBars.progress(protein, o.optDouble("protein_target_g")));
            bar(views, R.id.widget_water, R.id.widget_water_bar, WidgetBars.water(water, waterTarget),
                    WidgetBars.progress(waterTarget - water, waterTarget));
            int streak = o.optInt("streak", 0);
            views.setTextViewText(R.id.widget_energy, "Energía " + (o.isNull("energy") ? "–" : o.optInt("energy")));
            // Modo suave: sin racha ni cifras de calorías.
            views.setTextViewText(R.id.widget_note, o.optBoolean("gentle", false)
                    ? "Un día a la vez"
                    : "Racha " + streak + (streak == 1 ? " día" : " días"));
        } else {
            // Sin datos o de otro día: mejor barras vacías que cifras que ya no valen.
            bar(views, R.id.widget_kcal, R.id.widget_kcal_bar, "–", 0);
            bar(views, R.id.widget_protein, R.id.widget_protein_bar, "–", 0);
            bar(views, R.id.widget_water, R.id.widget_water_bar, "–", 0);
            views.setTextViewText(R.id.widget_note, "Abre Tali para ver hoy");
        }
        // Modo suave: sin la fila de calorías, igual que en la web (también con datos de otro día).
        boolean gentle = o.optBoolean("gentle", false);
        views.setViewVisibility(R.id.widget_kcal_row, gentle ? View.GONE : View.VISIBLE);
        if (gentle) views.setViewVisibility(R.id.widget_kcal_bar, View.GONE);
        views.setViewVisibility(R.id.widget_energy, today ? View.VISIBLE : View.GONE);

        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        views.setOnClickPendingIntent(R.id.widget_root,
                PendingIntent.getActivity(ctx, 0, intent, PendingIntent.FLAG_IMMUTABLE));
        return views;
    }

    private static void bar(RemoteViews views, int textId, int barId, String text, int progress) {
        views.setTextViewText(textId, text);
        views.setViewVisibility(barId, progress == WidgetBars.NO_BAR ? View.INVISIBLE : View.VISIBLE);
        views.setProgressBar(barId, WidgetBars.MAX, Math.max(0, progress), false);
    }

    private static List<String> gear(JSONObject o) {
        List<String> out = new ArrayList<>();
        JSONArray gear = o.optJSONArray("gear");
        for (int i = 0; gear != null && i < gear.length(); i++) out.add(gear.optString(i));
        return out;
    }
}
