package company.hometrades.swarmcompanion;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.test.ActivityInstrumentationTestCase2;
import android.widget.TextView;

public final class MainActivityTest extends ActivityInstrumentationTestCase2<MainActivity> {
    public MainActivityTest() {
        super(MainActivity.class);
    }

    public void testStartupShowsOfflineStateAndVersion() {
        MainActivity activity = getActivity();
        TextView status = activity.findViewById(R.id.status);
        TextView version = activity.findViewById(R.id.version);
        assertTrue(status.isShown());
        assertEquals("Offline and unconnected. Sensor capture requires an explicit tap; no external devices or accounts are accessed.", status.getText().toString());
        assertTrue(version.isShown());
        assertEquals(activity.getString(R.string.build_version, BuildConfig.VERSION_NAME, BuildConfig.VERSION_CODE, BuildConfig.BUILD_TYPE), version.getText().toString());
    }

    public void testAppRequestsNoPermissions() throws Exception {
        MainActivity activity = getActivity();
        PackageInfo info = activity.getPackageManager().getPackageInfo(activity.getPackageName(), PackageManager.GET_PERMISSIONS);
        assertTrue(info.requestedPermissions == null || info.requestedPermissions.length == 0);
    }
}
