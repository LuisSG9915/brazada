package app.brazada;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Shader;
import androidx.core.graphics.PathParser;
import java.util.List;

/**
 * Dibuja a Tali para el widget. Repite los trazos SVG de `src/web/components/Mascot.tsx`
 * (viewBox 140×132): si cambian allá, cambiarlos aquí.
 */
final class TaliBitmap {

    private static final int INK = 0xFF28221E;
    private static final int SCALE = 2;

    private final Canvas canvas;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

    private TaliBitmap(Canvas canvas) {
        this.canvas = canvas;
        paint.setStrokeCap(Paint.Cap.ROUND);
        paint.setStrokeJoin(Paint.Join.ROUND);
    }

    static boolean resting(String mood) {
        return "rest".equals(mood) || "sleepy".equals(mood);
    }

    static Bitmap draw(String mood, int level, List<String> gear) {
        Bitmap bitmap = Bitmap.createBitmap(140 * SCALE, 132 * SCALE, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.scale(SCALE, SCALE);
        new TaliBitmap(canvas).tali(mood, level, gear);
        return bitmap;
    }

    private void tali(String mood, int level, List<String> gear) {
        boolean resting = resting(mood);
        boolean gold = level >= 6;
        int aura = gold ? 0xFFF0B429 : resting ? 0xFF3D405B : 0xFF4F6F52;
        int leaf = gold ? 0xFFC99718 : 0xFF5E8D68;

        if (level >= 3) circle(70, 76, 46, alpha(aura, 0.2f));
        if (level >= 5) {
            paint.setPathEffect(new DashPathEffect(new float[] {6, 5}, 0));
            paint.setStrokeCap(Paint.Cap.BUTT);
            stroke(alpha(aura, 0.55f), 2);
            canvas.drawCircle(70, 76, 54, paint);
            paint.setPathEffect(null);
            paint.setStrokeCap(Paint.Cap.ROUND);
        }
        if (gold) {
            fill("M22 44 l2.4 4.8 4.8 2.4 -4.8 2.4 -2.4 4.8 -2.4 -4.8 -4.8 -2.4 4.8 -2.4z", 0xFFF0B429);
            fill("M118 48 l2 4 4 2 -4 2 -2 4 -2 -4 -4 -2 4 -2z", 0xFFF0B429);
        }
        oval(70, 117, 28, 5, alpha(0xFF2D2A26, 0.14f));

        fill("M49 48 C36 37, 32 25, 44 27 C52 28, 55 39, 53 47 Z", leaf);
        fill("M91 48 C104 37, 108 25, 96 27 C88 28, 85 39, 87 47 Z", leaf);
        if (level >= 2) {
            fill("M70 34 C70 22, 78 18, 84 22 C80 28, 74 30, 70 34 Z", leaf);
            fill("M70 34 C68 24, 60 22, 57 26 C62 30, 66 31, 70 34 Z", alpha(leaf, 0.85f));
        }

        String body = "M70 35 C95 35, 108 56, 106 82 C104 102, 89 112, 70 112 C51 112, 36 102, 34 82 C32 56, 45 35, 70 35 Z";
        paint.setShader(new LinearGradient(0, 35, 0, 112,
                gold ? 0xFFFFF4D4 : 0xFFFAF0E2, gold ? 0xFFF0BD5E : 0xFFE7BE96, Shader.TileMode.CLAMP));
        fill(body, Color.BLACK);
        paint.setShader(null);
        line(body, gold ? 0xFFB9770E : 0xFFC59A74, 1.8f);
        canvas.save();
        canvas.rotate(-18, 56, 49);
        oval(56, 49, 10, 4.5f, alpha(Color.WHITE, 0.45f));
        canvas.restore();
        if (level >= 4) line("M44 92 Q52 88 56 95 M96 92 Q88 88 84 95", alpha(0xFFB97A48, 0.6f), 2);

        if (resting) {
            line("M51 71 Q57 76 63 71 M77 71 Q83 76 89 71", INK, 2.6f);
        } else {
            circle(57, 70, 4.5f, INK);
            circle(83, 70, 4.5f, INK);
            circle(58.5f, 68.3f, 1.6f, Color.WHITE);
            circle(84.5f, 68.3f, 1.6f, Color.WHITE);
        }
        line(resting ? "M64 84 Q70 87 76 84" : "swim".equals(mood) ? "M64 82 Q70 86 76 82" : "M62 81 Q70 89 78 81", INK, 2.4f);
        oval(47, 79, 5.5f, 3, alpha(0xFFE8927C, 0.5f));
        oval(93, 79, 5.5f, 3, alpha(0xFFE8927C, 0.5f));

        for (String g : gear) gear(g);
    }

    /** Un accesorio que esta versión no conoce se ignora. */
    private void gear(String name) {
        canvas.save();
        switch (name) {
            case "headband":
                fill("M40 56 Q70 48 100 56 L101 62 Q70 54 39 62 Z", 0xFFC85A32);
                line("M62 54 L78 54", 0xFFFFFDF9, 1.8f);
                break;
            case "goggles":
                for (int x : new int[] {46, 74}) {
                    rect(x, 46, 20, 12, 6, alpha(0xFF7CC0D4, 0.8f));
                    stroke(0xFF2D2A26, 2);
                    canvas.drawRoundRect(x, 46, x + 20, 58, 6, 6, paint);
                }
                line("M66 52 H74", 0xFF2D2A26, 2);
                break;
            case "mask":
                fill("M43 66 Q57 62 70 67 Q83 62 97 66 L96 76 Q83 80 70 74 Q57 80 44 76 Z", 0xFF3D405B);
                line("M51 71 Q57 74 63 71 M77 71 Q83 74 89 71", 0xFFDFE1EE, 1.6f);
                break;
            case "chef":
                String hat = "M50 36 C46 24, 57 18, 63 22 C67 15, 77 15, 80 22 C88 19, 95 26, 90 36 Z";
                fill(hat, 0xFFFFFDF9);
                line(hat, 0xFFB9B09C, 1.5f);
                rect(51, 34, 38, 7, 2.5f, 0xFFFFFDF9);
                stroke(0xFFB9B09C, 1.5f);
                canvas.drawRoundRect(51, 34, 89, 41, 2.5f, 2.5f, paint);
                break;
            case "crown":
                String crown = "M53 38 L56 24 L64 31 L70 21 L76 31 L84 24 L87 38 Z";
                fill(crown, 0xFFF0B429);
                line(crown, 0xFF8A5B00, 1.5f);
                circle(70, 33, 2, 0xFFFFFDF9);
                break;
            case "coffee":
                canvas.translate(96, 82);
                String cup = "M2 8 Q2 2 10 2 Q18 2 18 8 L17 18 Q17 22 10 22 Q3 22 3 18 Z";
                fill(cup, 0xFF9A4E2F);
                line(cup, 0xFF5C2D1A, 1.5f);
                line("M18 7 C23 7, 23 15, 17 15", 0xFF5C2D1A, 1.8f);
                line("M7 -1 Q9 -5 7 -8 M12 -1 Q14 -5 12 -8", 0xFF8D8576, 1.4f);
                break;
            case "dumbbell":
                canvas.translate(18, 88);
                canvas.rotate(-18);
                rect(4, 6, 16, 4, 2, 0xFF78716C);
                rect(0, 2, 5, 12, 2, 0xFF2D2A26);
                rect(19, 2, 5, 12, 2, 0xFF2D2A26);
                break;
            default:
                break;
        }
        canvas.restore();
    }

    private void fill(String d, int color) {
        solid(color);
        canvas.drawPath(path(d), paint);
    }

    private void line(String d, int color, float width) {
        stroke(color, width);
        canvas.drawPath(path(d), paint);
    }

    private void circle(float cx, float cy, float r, int color) {
        solid(color);
        canvas.drawCircle(cx, cy, r, paint);
    }

    private void oval(float cx, float cy, float rx, float ry, int color) {
        solid(color);
        canvas.drawOval(cx - rx, cy - ry, cx + rx, cy + ry, paint);
    }

    private void rect(float x, float y, float w, float h, float r, int color) {
        solid(color);
        canvas.drawRoundRect(x, y, x + w, y + h, r, r, paint);
    }

    private void solid(int color) {
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(color);
    }

    private void stroke(int color, float width) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setColor(color);
        paint.setStrokeWidth(width);
    }

    private static Path path(String d) {
        return PathParser.createPathFromPathData(d);
    }

    private static int alpha(int color, float a) {
        return (color & 0x00FFFFFF) | (Math.round(a * 255) << 24);
    }
}
