package company.hometrades.swarmcompanion;

import android.app.Activity;
import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** One user-started sample; no network, background service or automatic export. */
public final class MainActivity extends Activity implements SensorEventListener {
    private final Handler handler = new Handler(Looper.getMainLooper());
    private SensorManager manager;
    private Sensor magnetic;
    private TextView reading;
    private Button capture, stop, save, erase;
    private boolean armed;
    private String pending;
    private final Runnable timeout = () -> finishCapture("No reliable magnetic sample received.");
    private static final String FILE = "atman-local-sample.json";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        TextView version = findViewById(R.id.version);
        version.setText(getString(R.string.build_version, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE, BuildConfig.BUILD_TYPE));
        manager = (SensorManager) getSystemService(Context.SENSOR_SERVICE);
        magnetic = manager == null ? null : manager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD);
        LinearLayout root = (LinearLayout) version.getParent();
        reading = new TextView(this);
        reading.setText(magnetic == null ? "Magnetometer unavailable." :
            "Atman: capture one ambient magnetic vector (µT), device axes and UTC time. No location or personal-state inference. Offline.");
        root.addView(reading);
        capture = button(root, "Consent and capture one sample");
        stop = button(root, "Cancel capture");
        save = button(root, "Save sample privately for USB transfer");
        erase = button(root, "Discard saved sample");
        capture.setEnabled(magnetic != null);
        stop.setEnabled(false);
        save.setEnabled(false);
        save.setVisibility(BuildConfig.DEBUG ? android.view.View.VISIBLE : android.view.View.GONE);
        capture.setOnClickListener(v -> startCapture());
        stop.setOnClickListener(v -> finishCapture("Capture cancelled."));
        save.setOnClickListener(v -> {
            if (!BuildConfig.DEBUG || pending == null || armed) return;
            try (java.io.FileOutputStream out = openFileOutput(FILE, MODE_PRIVATE)) {
                out.write(pending.getBytes(StandardCharsets.UTF_8));
                reading.setText("One sample saved in app-private storage for explicit USB transfer. Discard it after import.");
                pending = null;
                save.setEnabled(false);
            } catch (Exception ex) { reading.setText("Local save failed."); }
        });
        erase.setOnClickListener(v -> {
            finishCapture("Sample discarded.");
            deleteFile(FILE);
        });
    }

    private Button button(LinearLayout root, String label) {
        Button b = new Button(this);
        b.setText(label);
        root.addView(b);
        return b;
    }

    private void startCapture() {
        if (armed || magnetic == null) return;
        // A new capture replaces any previously saved sample only by user action.
        pending = null;
        save.setEnabled(false);
        armed = true;
        capture.setEnabled(false);
        stop.setEnabled(true);
        reading.setText("Capturing one sample… tap Cancel to stop.");
        if (!manager.registerListener(this, magnetic, SensorManager.SENSOR_DELAY_NORMAL)) {
            finishCapture("Magnetometer registration failed.");
            return;
        }
        handler.postDelayed(timeout, 5000);
    }

    private void finishCapture(String status) {
        armed = false;
        handler.removeCallbacks(timeout);
        if (manager != null) manager.unregisterListener(this);
        pending = null;
        if (reading != null) {
            reading.setText(status);
            capture.setEnabled(magnetic != null);
            stop.setEnabled(false);
            save.setEnabled(false);
        }
    }

    @Override public void onSensorChanged(SensorEvent event) {
        if (!armed || event.sensor.getType() != Sensor.TYPE_MAGNETIC_FIELD ||
            event.accuracy <= SensorManager.SENSOR_STATUS_UNRELIABLE || event.values.length < 3) return;
        for (int i = 0; i < 3; i++) {
            float x = event.values[i];
            if (Float.isNaN(x) || Float.isInfinite(x) || Math.abs(x) > 100000) return;
        }
        long age = SystemClock.elapsedRealtimeNanos() - event.timestamp;
        if (age < 0 || age > 5_000_000_000L) return;
        long wall = System.currentTimeMillis() - age / 1_000_000L;
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        try {
            JSONObject sample = new JSONObject();
            sample.put("sequence", 1);
            sample.put("t", fmt.format(new Date(wall)));
            sample.put("x", (double) event.values[0]);
            sample.put("y", (double) event.values[1]);
            sample.put("z", (double) event.values[2]);
            JSONObject envelope = new JSONObject();
            envelope.put("contract", "atman-phone-sample/v1");
            envelope.put("frame", "device-frame");
            envelope.put("unit", "microtesla");
            envelope.put("accuracy", event.accuracy);
            envelope.put("sample", sample);
            String payload = envelope.toString();
            finishCapture("One sample captured; UTC is estimated from the device clock.\n" + sample.toString());
            pending = payload;
            save.setEnabled(BuildConfig.DEBUG);
        } catch (Exception ex) {
            finishCapture("Sample could not be encoded.");
        }
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) { }
    @Override protected void onPause() {
        super.onPause();
        finishCapture("Capture stopped. No background collection.");
    }
}
