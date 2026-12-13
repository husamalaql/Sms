#!/usr/bin/env bash
set -euo pipefail
mkdir -p android/app/src/main/java/com/waselsms/app
cat > android/app/src/main/java/com/waselsms/app/BulkSmsPlugin.java <<'JAVA'
package com.waselsms.app;

import android.Manifest;
import android.content.Context;
import android.telephony.SmsManager;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;
import android.content.pm.PackageManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.util.*;

@CapacitorPlugin(name = "BulkSms", permissions = {
 @Permission(alias = "sms", strings = { Manifest.permission.SEND_SMS }),
 @Permission(alias = "phone", strings = { Manifest.permission.READ_PHONE_STATE })
})
public class BulkSmsPlugin extends Plugin {
 @PluginMethod public void requestSmsPermission(PluginCall call) {
  if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED) { call.resolve(); return; }
  requestPermissionForAlias("sms", call, "permissionCallback");
 }
 @PermissionCallback private void permissionCallback(PluginCall call) {
  if (getPermissionState("sms") == PermissionState.GRANTED) call.resolve();
  else call.reject("لم يتم منح صلاحية إرسال الرسائل SMS");
 }
 @PluginMethod public void listSims(PluginCall call) {
  if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) {
   requestPermissionForAlias("phone", call, "phonePermissionCallback"); return;
  }
  resolveSims(call);
 }
 @PermissionCallback private void phonePermissionCallback(PluginCall call) { resolveSims(call); }
 private void resolveSims(PluginCall call) {
  JSArray sims = new JSArray();
  try {
   if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED) {
    SubscriptionManager sm = (SubscriptionManager)getContext().getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);
    List<SubscriptionInfo> list = sm.getActiveSubscriptionInfoList();
    if (list != null) for (SubscriptionInfo info : list) {
     JSObject item = new JSObject(); item.put("subscriptionId", info.getSubscriptionId());
     item.put("slotIndex", info.getSimSlotIndex()); item.put("displayName", info.getDisplayName().toString()); sims.put(item);
    }
   }
   JSObject out = new JSObject(); out.put("sims", sims); call.resolve(out);
  } catch (Exception e) { call.reject("تعذر قراءة شرائح الاتصال", e); }
 }
 @PluginMethod public void send(PluginCall call) {
  String phone = call.getString("phone"), message = call.getString("message");
  int subId = call.getInt("subscriptionId", -1);
  if (phone == null || phone.trim().isEmpty() || message == null || message.isEmpty()) { call.reject("رقم الهاتف أو نص الرسالة فارغ"); return; }
  if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) { call.reject("صلاحية SMS غير ممنوحة"); return; }
  try {
   SmsManager manager;
   if (subId >= 0 && android.os.Build.VERSION.SDK_INT >= 22) manager = SmsManager.getSmsManagerForSubscriptionId(subId);
   else manager = SmsManager.getDefault();
   ArrayList<String> parts = manager.divideMessage(message);
   if (parts.size() == 1) manager.sendTextMessage(phone, null, message, null, null);
   else manager.sendMultipartTextMessage(phone, null, parts, null, null);
   JSObject result = new JSObject(); result.put("queued", true); call.resolve(result);
  } catch (Exception e) { call.reject("تعذر تسليم الرسالة لنظام Android: " + e.getMessage(), e); }
 }
}
JAVA
cat > android/app/src/main/java/com/waselsms/app/MainActivity.java <<'JAVA'
package com.waselsms.app;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
 @Override public void onCreate(Bundle savedInstanceState) {
  registerPlugin(BulkSmsPlugin.class);
  registerPlugin(SmsBackgroundPlugin.class);
  registerPlugin(FilePickerPlugin.class);
  registerPlugin(PdfSharePlugin.class);
  registerPlugin(ContactsPlugin.class);
  registerPlugin(ApkUpdaterPlugin.class);
  super.onCreate(savedInstanceState);
 }
}
JAVA
python3 - <<'PY'
p='android/app/src/main/AndroidManifest.xml'
s=open(p).read()
needle='<manifest xmlns:android="http://schemas.android.com/apk/res/android">'
perms='\n    <uses-permission android:name="android.permission.SEND_SMS" />\n    <uses-permission android:name="android.permission.READ_PHONE_STATE" />\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />'
if 'android.permission.SEND_SMS' not in s: s=s.replace(needle,needle+perms)
if 'android.permission.REQUEST_INSTALL_PACKAGES' not in s:
    s=s.replace('</manifest>', '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n</manifest>')
if 'android.permission.READ_CONTACTS' not in s: s=s.replace(needle,needle+'\n    <uses-permission android:name="android.permission.READ_CONTACTS" />')
open(p,'w').write(s)
PY

mkdir -p android/app/src/main/java/com/waselsms/app
cp scripts/android-src/SmsBackgroundPlugin.java android/app/src/main/java/com/waselsms/app/SmsBackgroundPlugin.java
cp scripts/android-src/FilePickerPlugin.java android/app/src/main/java/com/waselsms/app/FilePickerPlugin.java
cp scripts/android-src/PdfSharePlugin.java android/app/src/main/java/com/waselsms/app/PdfSharePlugin.java
# ينسخ إضافة قراءة جهات الاتصال إلى مشروع Android ويسجلها في MainActivity.
cp scripts/android-src/ContactsPlugin.java android/app/src/main/java/com/waselsms/app/ContactsPlugin.java
cp scripts/android-src/ApkUpdaterPlugin.java android/app/src/main/java/com/waselsms/app/ApkUpdaterPlugin.java
python3 - <<'PY'
p='android/app/src/main/java/com/waselsms/app/MainActivity.java'
s=open(p).read()
if 'SmsBackgroundPlugin.class' not in s:
 s=s.replace('registerPlugin(BulkSmsPlugin.class);','registerPlugin(BulkSmsPlugin.class);\n  registerPlugin(SmsBackgroundPlugin.class);')
open(p,'w').write(s)
p='android/app/src/main/AndroidManifest.xml'
s=open(p).read()
if 'android.permission.FOREGROUND_SERVICE' not in s:
 s=s.replace('</manifest>','    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />\n    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_DATA_SYNC" />\n    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n</manifest>')
if 'QueueService' not in s:
 s=s.replace('</application>','    <service android:name=".SmsBackgroundPlugin$QueueService" android:exported="false" android:foregroundServiceType="dataSync" />\n    <receiver android:name=".SmsBackgroundPlugin$SentReceiver" android:exported="false" />\n</application>')
open(p,'w').write(s)
PY

# ينشئ أيقونات مشغّل متوافقة مع كثافات الشاشات وأيقونات Android التكيفية.
ICON_SOURCE="scripts/android-src/wasel-launcher.png"
if command -v magick >/dev/null 2>&1; then
  IMAGE_TOOL="magick"
elif command -v convert >/dev/null 2>&1; then
  IMAGE_TOOL="convert"
else
  echo "ImageMagick is required to generate Android launcher icon densities." >&2
  exit 1
fi
declare -A ICON_SIZES=([mdpi]=48 [hdpi]=72 [xhdpi]=96 [xxhdpi]=144 [xxxhdpi]=192)
for density in mdpi hdpi xhdpi xxhdpi xxxhdpi; do
  size="${ICON_SIZES[$density]}"
  inner_size=$((size * 78 / 100))
  directory="android/app/src/main/res/mipmap-${density}"
  mkdir -p "$directory"
  if [[ "$IMAGE_TOOL" == "magick" ]]; then
    magick "$ICON_SOURCE" -resize "${inner_size}x${inner_size}" -background none -gravity center -extent "${size}x${size}" "$directory/ic_launcher.png"
    magick "$ICON_SOURCE" -resize "${inner_size}x${inner_size}" -background none -gravity center -extent "${size}x${size}" "$directory/ic_launcher_round.png"
  else
    convert "$ICON_SOURCE" -resize "${inner_size}x${inner_size}" -background none -gravity center -extent "${size}x${size}" "$directory/ic_launcher.png"
    convert "$ICON_SOURCE" -resize "${inner_size}x${inner_size}" -background none -gravity center -extent "${size}x${size}" "$directory/ic_launcher_round.png"
  fi
done
mkdir -p android/app/src/main/res/drawable-nodpi android/app/src/main/res/mipmap-anydpi-v26 android/app/src/main/res/values android/app/src/main/res/values-v31
if [[ "$IMAGE_TOOL" == "magick" ]]; then
  magick "$ICON_SOURCE" -resize 276x276 -background none -gravity center -extent 432x432 android/app/src/main/res/drawable-nodpi/wasel_launcher_foreground.png
  magick "$ICON_SOURCE" -resize 192x192 -background none -gravity center -extent 288x288 android/app/src/main/res/drawable-nodpi/wasel_splash_icon.png
else
  convert "$ICON_SOURCE" -resize 276x276 -background none -gravity center -extent 432x432 android/app/src/main/res/drawable-nodpi/wasel_launcher_foreground.png
  convert "$ICON_SOURCE" -resize 192x192 -background none -gravity center -extent 288x288 android/app/src/main/res/drawable-nodpi/wasel_splash_icon.png
fi
cat > android/app/src/main/res/values-v31/styles.xml <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="windowSplashScreenBackground">@color/wasel_launcher_background</item>
        <item name="windowSplashScreenAnimatedIcon">@drawable/wasel_splash_icon</item>
        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>
    </style>
</resources>
XML
cat > android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/wasel_launcher_background" />
    <foreground android:drawable="@drawable/wasel_launcher_foreground" />
</adaptive-icon>
XML
cat > android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/wasel_launcher_background" />
    <foreground android:drawable="@drawable/wasel_launcher_foreground" />
</adaptive-icon>
XML
cat > android/app/src/main/res/values/wasel_launcher_colors.xml <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="wasel_launcher_background">#0755C9</color>
</resources>
XML

# إعداد مشاركة ملفات PDF عبر مزود ملفات آمن دون كشف مسارات التطبيق.
mkdir -p android/app/src/main/res/xml
cat > android/app/src/main/res/xml/wasel_file_paths.xml <<'XML'
<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="shared_pdf" path="shared-pdf/" />
    <files-path name="apk_updates" path="updates/" />
</paths>
XML
python3 - <<'PY'
import xml.etree.ElementTree as ET

# يضمن أن مزود الملفات المستخدم فعلياً في Android يسمح بمشاركة ملفات التحديث.
manifest_path = 'android/app/src/main/AndroidManifest.xml'
resource_path = 'android/app/src/main/res/xml/wasel_file_paths.xml'
android_ns = 'http://schemas.android.com/apk/res/android'
ET.register_namespace('android', android_ns)
android_name = '{' + android_ns + '}name'
android_authorities = '{' + android_ns + '}authorities'
android_resource = '{' + android_ns + '}resource'

tree = ET.parse(manifest_path)
root = tree.getroot()
application = root.find('application')
if application is None:
    raise SystemExit('AndroidManifest.xml does not contain an application element.')

providers = [
    item for item in application.findall('provider')
    if item.get(android_name) == 'androidx.core.content.FileProvider'
]
provider = next(
    (item for item in providers
     if item.get(android_authorities) == 'com.waselsms.app.fileprovider'),
    providers[0] if providers else None
)

if provider is None:
    provider = ET.SubElement(application, 'provider', {
        android_name: 'androidx.core.content.FileProvider',
        android_authorities: 'com.waselsms.app.fileprovider',
        '{' + android_ns + '}exported': 'false',
        '{' + android_ns + '}grantUriPermissions': 'true',
    })
else:
    provider.set(android_authorities, 'com.waselsms.app.fileprovider')

paths_metadata_name = 'android.support.FILE_PROVIDER_PATHS'
metadata = next(
    (item for item in provider.findall('meta-data')
     if item.get(android_name) == paths_metadata_name),
    None
)
if metadata is None:
    metadata = ET.SubElement(provider, 'meta-data', {android_name: paths_metadata_name})
metadata.set(android_resource, '@xml/wasel_file_paths')
tree.write(manifest_path, encoding='utf-8', xml_declaration=True)

# يتحقق من وجود مسار مجلد APK داخل ملف موارد المشاركة.
paths_tree = ET.parse(resource_path)
paths_root = paths_tree.getroot()
updates_path = next(
    (item for item in paths_root.findall('files-path')
     if item.get(android_name) == 'apk_updates'
     and item.get('{'+android_ns+'}path') == 'updates/'),
    None
)
if updates_path is None:
    raise SystemExit('FileProvider resource is missing files/updates path.')
PY
