package software.getrelay.android;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.util.AttributeSet;
import android.view.Gravity;
import android.widget.FrameLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Drop-in one-touch Andon button widget for Android industrial HMI layouts.
 *
 * Usage in XML layout:
 *
 *   <software.getrelay.android.RelayAndonButton
 *     android:id="@+id/btnMachineDown"
 *     android:layout_width="160dp"
 *     android:layout_height="80dp" />
 *
 * Usage in code:
 *
 *   RelayAndonButton btn = findViewById(R.id.btnMachineDown);
 *   btn.setup(relayClient, "machine_down", "Line 3", "Machine Down");
 *
 * The button handles duplicate prevention (3-second cooldown after a successful
 * press) and shows inline spinner + status feedback.
 */
public class RelayAndonButton extends FrameLayout {

    private RelayClient client;
    private String category;
    private String machine;

    private TextView label;
    private ProgressBar spinner;

    private boolean busy = false;
    private long lastSuccessMs = 0L;
    private static final long COOLDOWN_MS = 3_000L;

    // ── Constructors ──────────────────────────────────────────────────────────

    public RelayAndonButton(Context context) {
        super(context);
        init(context);
    }

    public RelayAndonButton(Context context, AttributeSet attrs) {
        super(context, attrs);
        init(context);
    }

    public RelayAndonButton(Context context, AttributeSet attrs, int defStyleAttr) {
        super(context, attrs, defStyleAttr);
        init(context);
    }

    private void init(Context context) {
        setBackgroundColor(0xFF1D4ED8); // Relay blue
        setClickable(true);
        setFocusable(true);

        label = new TextView(context);
        label.setTextColor(Color.WHITE);
        label.setTextSize(16f);
        label.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
            LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT);
        addView(label, lp);

        spinner = new ProgressBar(context);
        spinner.setIndeterminate(true);
        spinner.setVisibility(INVISIBLE);
        // ColorStateList.valueOf(int) requires API 23; use constructor for API 21 compatibility
        spinner.setIndeterminateTintList(
            new ColorStateList(new int[][] { new int[]{} }, new int[]{ Color.WHITE }));
        FrameLayout.LayoutParams slp = new FrameLayout.LayoutParams(48, 48, Gravity.CENTER);
        addView(spinner, slp);

        setOnClickListener(v -> handlePress());
    }

    // ── Public API ────────────────────────────────────────────────────────────

    /**
     * Configure the button. Call once after inflation.
     *
     * @param client    Initialized RelayClient instance
     * @param category  Request category (e.g. "machine_down", "maintenance")
     * @param machine   Machine or station name
     * @param buttonLabel Text shown on the button
     */
    public void setup(RelayClient client, String category, String machine, String buttonLabel) {
        this.client   = client;
        this.category = category;
        this.machine  = machine;
        label.setText(buttonLabel != null ? buttonLabel : category);
    }

    // ── Press handler ─────────────────────────────────────────────────────────

    private void handlePress() {
        if (client == null) return;
        if (busy) return;
        if ((System.currentTimeMillis() - lastSuccessMs) < COOLDOWN_MS) {
            Toast.makeText(getContext(), "Request already sent — please wait.", Toast.LENGTH_SHORT).show();
            return;
        }

        busy = true;
        label.setVisibility(INVISIBLE);
        spinner.setVisibility(VISIBLE);
        setBackgroundColor(0xFF1E3A8A);

        client.report(category, machine, null, new RelayClient.ReportCallback() {
            @Override
            public void onSuccess() {
                lastSuccessMs = System.currentTimeMillis();
                busy = false;
                spinner.setVisibility(INVISIBLE);
                label.setText("✓ Sent");
                label.setVisibility(VISIBLE);
                setBackgroundColor(0xFF15803D);
                postDelayed(() -> {
                    setBackgroundColor(0xFF1D4ED8);
                    if (label.getText().toString().startsWith("✓")) {
                        label.setText(category);
                    }
                }, 2500);
            }

            @Override
            public void onFailure(String message) {
                busy = false;
                spinner.setVisibility(INVISIBLE);
                label.setVisibility(VISIBLE);
                setBackgroundColor(0xFFB91C1C);
                Toast.makeText(getContext(),
                    "Report failed: " + message, Toast.LENGTH_LONG).show();
                postDelayed(() -> setBackgroundColor(0xFF1D4ED8), 3000);
            }
        });
    }
}
