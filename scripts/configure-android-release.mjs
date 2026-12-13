import { readFile, writeFile } from "node:fs/promises";

// يضبط إصدار APK وتوقيعه، مع إمكانية تعطيل R8 في بناء التشخيص فقط.
const gradlePath = "android/app/build.gradle";
const version = process.env.APP_VERSION;
const diagnosticBuild = process.env.DIAGNOSTIC_BUILD === "true";
const minifyEnabled = diagnosticBuild ? "false" : "true";
const shrinkResources = diagnosticBuild ? "false" : "true";
const versionCode = Number(process.env.ANDROID_VERSION_CODE);
if (!/^\\d+\\.\\d+\\.\\d+$/.test(version || "") || !Number.isSafeInteger(versionCode) || versionCode < 1) {
  throw new Error("إصدار التطبيق أو رقم البناء غير صالح.");
}

let gradle = await readFile(gradlePath, "utf8");
if (!/versionCode\\s+\\d+/.test(gradle) || !/versionName\\s+"[^"]+"/.test(gradle)) {
  throw new Error("لم يتم العثور على versionCode وversionName في إعدادات Android.");
}
gradle = gradle
  .replace(/versionCode\\s+\\d+/, "versionCode " + versionCode)
  .replace(/versionName\\s+"[^"]+"/, 'versionName "' + version + '"');

if (!gradle.includes("signingConfigs")) {
  gradle += '\\nandroid {\\n    signingConfigs {\\n        release {\\n            storeFile file("sms-release.jks")\\n            storePassword System.getenv("KEYSTORE_PASSWORD")\\n            keyAlias System.getenv("KEY_ALIAS")\\n            keyPassword System.getenv("KEY_PASSWORD")\\n        }\\n    }\\n}\\n';
}
if (!gradle.includes("minifyEnabled true")) {
  gradle += `
android {
    buildTypes {
        release {
            signingConfig signingConfigs.release
            minifyEnabled ${minifyEnabled}
            shrinkResources ${shrinkResources}
            proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"
        }
    }
    splits {
        abi {
            enable true
            reset()
            include "arm64-v8a"
            universalApk false
        }
    }
}
`;
}
await writeFile(gradlePath, gradle, "utf8");

const rules = '-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod\\n' +
  '-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }\\n' +
  '-keep class com.waselsms.app.** { *; }\\n' +
  '-keep class com.getcapacitor.** { *; }\\n' +
  '-keep class org.sqlite.** { *; }\\n' +
  '-dontwarn org.sqlite.**\\n' +
  '-dontwarn com.google.errorprone.annotations.**\\n';
await writeFile("android/app/proguard-rules.pro", rules, "utf8");

const propertiesPath = "android/gradle.properties";
let properties = await readFile(propertiesPath, "utf8");
if (!properties.includes("org.gradle.caching=true")) properties += "org.gradle.caching=true\\n";
await writeFile(propertiesPath, properties, "utf8");
console.log("تم إعداد APK " + (diagnosticBuild ? "تشخيصي دون R8" : "Release") + " بإصدار " + version + " ومعمارية arm64-v8a. minifyEnabled=" + minifyEnabled + ", shrinkResources=" + shrinkResources);
