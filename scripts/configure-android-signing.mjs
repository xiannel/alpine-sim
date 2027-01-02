import fs from 'node:fs';
import path from 'node:path';

const androidDir = process.argv[2] || 'android';
const versionCodeArg = Number(process.argv[3]);
const gradlePath = path.join(androidDir, 'app/build.gradle');

if (!fs.existsSync(gradlePath)) {
  throw new Error(`Android build.gradle not found at ${gradlePath}`);
}

let gradle = fs.readFileSync(gradlePath, 'utf8');

// 1. Ensure monotonic versionCode so Android allows seamless in-place updates
if (Number.isFinite(versionCodeArg) && versionCodeArg > 0) {
  const nextVersion = Math.floor(versionCodeArg);
  const patched = gradle.replace(/(\bversionCode\s*=?\s*)\d+/, `$1${nextVersion}`);
  if (patched !== gradle) {
    gradle = patched;
    console.log(`✓ Set Android versionCode = ${nextVersion}`);
  }
}

// 2. Inject release signingConfigs backed by CI environment variables
if (!gradle.includes('signingConfigs {')) {
  const signingBlock = `    signingConfigs {
        release {
            storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
    }

    buildTypes {`;
  const patched = gradle.replace(/\bbuildTypes\s*\{/, signingBlock);
  if (patched === gradle) {
    throw new Error('Could not find buildTypes { block in android/app/build.gradle');
  }
  gradle = patched;
  console.log('✓ Added release signingConfigs to android/app/build.gradle');
} else {
  console.log('• signingConfigs already present in android/app/build.gradle');
}

// 3. Attach signingConfig to buildTypes.release
if (!gradle.includes('signingConfig signingConfigs.release')) {
  const patched = gradle.replace(
    /(buildTypes\s*\{[\s\S]*?\brelease\s*\{)/,
    '$1\n            signingConfig signingConfigs.release'
  );
  if (patched === gradle) {
    throw new Error('Could not find release { block inside buildTypes in android/app/build.gradle');
  }
  gradle = patched;
  console.log('✓ Wired signingConfig signingConfigs.release in buildTypes.release');
}

fs.writeFileSync(gradlePath, gradle, 'utf8');
