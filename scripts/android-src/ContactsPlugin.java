package com.waselsms.app;

import android.Manifest;
import android.database.Cursor;
import android.provider.ContactsContract;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;

@CapacitorPlugin(name = "Contacts", permissions = {
    @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS })
})
public class ContactsPlugin extends Plugin {
    @PluginMethod
    public void getContacts(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "contactsPermissionCallback");
            return;
        }
        readContacts(call);
    }

    @PermissionCallback
    private void contactsPermissionCallback(PluginCall call) {
        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            call.reject("لم يتم منح صلاحية الوصول إلى جهات الاتصال.");
            return;
        }
        readContacts(call);
    }

    // يقرأ أسماء جهات الاتصال وأرقامها لربط الاسم بالرقم دون تغيير رقم الإرسال.
    private void readContacts(PluginCall call) {
        JSArray contacts = new JSArray();
        String[] projection = {
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        };
        try (Cursor cursor = getContext().getContentResolver().query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            null,
            null,
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " COLLATE LOCALIZED ASC"
        )) {
            if (cursor != null) {
                int nameIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int numberIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                while (cursor.moveToNext()) {
                    String name = nameIndex >= 0 ? cursor.getString(nameIndex) : "";
                    String number = numberIndex >= 0 ? cursor.getString(numberIndex) : "";
                    if (name == null || number == null || number.trim().isEmpty()) continue;
                    JSObject item = new JSObject();
                    item.put("name", name);
                    item.put("number", number);
                    contacts.put(item);
                }
            }
            JSObject result = new JSObject();
            result.put("contacts", contacts);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("تعذر قراءة جهات الاتصال.", error);
        }
    }
}
