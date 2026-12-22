package com.manpai.atvt.plugins;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

@CapacitorPlugin(name = "SecureSession")
public class SecureSessionPlugin extends Plugin {

    private static final String ANDROID_KEYSTORE = "AndroidKeyStore";
    private static final String AES_GCM_NO_PADDING = "AES/GCM/NoPadding";
    private static final int GCM_TAG_LENGTH_BITS = 128;
    private static final String KEY_SESSION_PAYLOAD = "encrypted_session_v1";

    private String getPrefsName() {
        return getContext().getPackageName() + ".secure_session";
    }

    private String getKeyAlias() {
        return "AtvtSessionKey_" + Integer.toHexString(getContext().getPackageName().hashCode());
    }

    private SecretKey getOrCreateSecretKey() throws Exception {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            KeyStore ks = KeyStore.getInstance(ANDROID_KEYSTORE);
            ks.load(null);
            String alias = getKeyAlias();
            if (ks.containsAlias(alias)) {
                KeyStore.Entry entry = ks.getEntry(alias, null);
                if (entry instanceof KeyStore.SecretKeyEntry) {
                    return ((KeyStore.SecretKeyEntry) entry).getSecretKey();
                }
            }
            KeyGenerator kg = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE);
            KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
            kg.init(spec);
            return kg.generateKey();
        }
        String seed = getContext().getPackageName() + "#AtvtKey22#Secure";
        byte[] keyBytes = new byte[16];
        byte[] src = seed.getBytes(StandardCharsets.UTF_8);
        System.arraycopy(src, 0, keyBytes, 0, Math.min(src.length, keyBytes.length));
        return new SecretKeySpec(keyBytes, "AES");
    }

    private String encrypt(String plaintext) throws Exception {
        SecretKey key = getOrCreateSecretKey();
        Cipher cipher = Cipher.getInstance(AES_GCM_NO_PADDING);
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] iv = cipher.getIV();
        byte[] encrypted = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(encrypted, Base64.NO_WRAP);
    }

    private String decrypt(String stored) throws Exception {
        if (stored == null || !stored.contains(":")) return null;
        String[] parts = stored.split(":", 2);
        byte[] iv = Base64.decode(parts[0], Base64.NO_WRAP);
        byte[] encrypted = Base64.decode(parts[1], Base64.NO_WRAP);
        SecretKey key = getOrCreateSecretKey();
        Cipher cipher = Cipher.getInstance(AES_GCM_NO_PADDING);
        cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(GCM_TAG_LENGTH_BITS, iv));
        byte[] decrypted = cipher.doFinal(encrypted);
        return new String(decrypted, StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void saveSession(PluginCall call) {
        String payload = call.getString("payload", "");
        if (payload == null || payload.isEmpty()) {
            call.reject("Missing session payload");
            return;
        }
        try {
            String sealed = encrypt(payload);
            SharedPreferences prefs = getContext().getSharedPreferences(getPrefsName(), Context.MODE_PRIVATE);
            boolean ok = prefs.edit().putString(KEY_SESSION_PAYLOAD, sealed).commit();
            JSObject ret = new JSObject();
            ret.put("saved", ok);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to encrypt session: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void loadSession(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(getPrefsName(), Context.MODE_PRIVATE);
        String sealed = prefs.getString(KEY_SESSION_PAYLOAD, null);
        JSObject ret = new JSObject();
        if (sealed == null || sealed.isEmpty()) {
            ret.put("hasSession", false);
            ret.put("payload", "");
            call.resolve(ret);
            return;
        }
        try {
            String plaintext = decrypt(sealed);
            if (plaintext == null || plaintext.isEmpty()) {
                prefs.edit().remove(KEY_SESSION_PAYLOAD).commit();
                ret.put("hasSession", false);
                ret.put("payload", "");
            } else {
                ret.put("hasSession", true);
                ret.put("payload", plaintext);
            }
            call.resolve(ret);
        } catch (Exception e) {
            prefs.edit().remove(KEY_SESSION_PAYLOAD).commit();
            ret.put("hasSession", false);
            ret.put("payload", "");
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void clearSession(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(getPrefsName(), Context.MODE_PRIVATE);
        boolean ok = prefs.edit().clear().commit();
        JSObject ret = new JSObject();
        ret.put("cleared", ok);
        call.resolve(ret);
    }
}
