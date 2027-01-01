import fs from 'node:fs';
import path from 'node:path';

const androidDir = process.argv[2] || 'android';

// 1. Lock sensorLandscape in AndroidManifest.xml
const manifestPath = path.join(androidDir, 'app/src/main/AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android:screenOrientation=')) {
  const next = manifest.replace(
    /<activity(\s)/,
    '<activity\n            android:screenOrientation="sensorLandscape"$1'
  );
  if (next === manifest) throw new Error('Could not find <activity> in AndroidManifest.xml');
  fs.writeFileSync(manifestPath, next, 'utf8');
  console.log('✓ Locked sensorLandscape in AndroidManifest.xml');
} else {
  console.log('• sensorLandscape already set in AndroidManifest.xml');
}

// 2. Patch MainActivity.java for sticky immersive fullscreen in landscape
const javaRoot = path.join(androidDir, 'app/src/main/java');
const findMainActivity = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findMainActivity(full);
      if (hit) return hit;
    } else if (entry.name === 'MainActivity.java') {
      return full;
    }
  }
  return null;
};

const mainActivityPath = findMainActivity(javaRoot);
if (!mainActivityPath) throw new Error(`MainActivity.java not found under ${javaRoot}`);

const existingJava = fs.readFileSync(mainActivityPath, 'utf8');
const pkgMatch = existingJava.match(/^\s*package\s+([^;]+);/m);
const pkg = pkgMatch ? pkgMatch[1].trim() : 'com.alpinesim.app';

const immersiveJava = `package ${pkg};

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyCutoutAndImmersiveMode();
    }

    @Override
    public void onResume() {
        super.onResume();
        hideSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
        }
    }

    private void applyCutoutAndImmersiveMode() {
        WindowManager.LayoutParams lp = getWindow().getAttributes();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            getWindow().setAttributes(lp);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        hideSystemBars();
    }

    private void hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        View decorView = getWindow().getDecorView();
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), decorView);
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }
}
`;

fs.writeFileSync(mainActivityPath, immersiveJava, 'utf8');
console.log(`✓ Patched sticky immersive mode in ${mainActivityPath}`);

// 3. Prevent startup status-bar flash in styles.xml
const stylesPath = path.join(androidDir, 'app/src/main/res/values/styles.xml');
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  const nextStyles = styles.replace(
    /(<style\s+name="AppTheme\.NoActionBar(?:Launch)?"[^>]*>)([\s\S]*?)(<\/style>)/g,
    (full, open, body, close) => {
      if (body.includes('android:windowFullscreen')) return full;
      return `${open}\n        <item name="android:windowFullscreen">true</item>${body}${close}`;
    }
  );
  if (nextStyles !== styles) {
    fs.writeFileSync(stylesPath, nextStyles, 'utf8');
    console.log('✓ Enabled windowFullscreen in styles.xml');
  } else {
    console.log('• windowFullscreen already set in styles.xml');
  }
}
