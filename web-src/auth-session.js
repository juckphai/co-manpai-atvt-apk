// Shared Authentication & Persistent Session Manager for co-manpai-atvt
// Supports Web PWA + Capacitor Android APK (Android Keystore AES-256-GCM backup via SecureSession)
(function (global) {
  "use strict";

  const REMEMBER_KEY = "atvt_remember_enabled";
  const PROFILE_KEY = "atvt_session_profile";
  const LAST_EMAIL_KEY = "atvt_last_login_email";
  const TAB_ACTIVE_KEY = "atvt_tab_session_active";

  // Any legacy keys that might ever have held credentials in older variants
  const LEGACY_PLAINTEXT_KEYS = [
    "savedPassword",
    "userPassword",
    "loginPassword",
    "savedEmail",
    "savedCredentials",
    "rememberedPassword",
    "atvt_saved_password"
  ];

  const FATAL_TOKEN_ERROR_CODES = new Set([
    "auth/user-disabled",
    "auth/user-not-found",
    "auth/invalid-user-token",
    "auth/user-token-expired",
    "auth/token-expired"
  ]);

  function getFirebaseConfig() {
    if (global.__FIREBASE_CONFIG__ && global.__FIREBASE_CONFIG__.apiKey) {
      return global.__FIREBASE_CONFIG__;
    }
    return {};
  }

  function getApiKey() {
    const k = String(getFirebaseConfig().apiKey || "");
    if (k) return k;
    try {
      for (let i = 0; i < global.localStorage.length; i++) {
        const keyName = global.localStorage.key(i) || "";
        if (keyName.startsWith("firebase:authUser:") && keyName.endsWith(":[DEFAULT]")) {
          return keyName.slice("firebase:authUser:".length, -":[DEFAULT]".length);
        }
      }
    } catch (_) {}
    return "";
  }

  function getProjectId() {
    return String(getFirebaseConfig().projectId || global.__FIREBASE_PROJECT_ID__ || "co-manpai-atvt");
  }

  function getFirebaseAuthStorageKey(apiKey) {
    const key = apiKey || getApiKey();
    return key ? "firebase:authUser:" + key + ":[DEFAULT]" : "";
  }

  function getNativePlugin() {
    try {
      return (global.Capacitor && global.Capacitor.Plugins && global.Capacitor.Plugins.SecureSession) || null;
    } catch (_) {
      return null;
    }
  }

  function isColdLaunch() {
    try {
      return global.sessionStorage.getItem(TAB_ACTIVE_KEY) !== "1";
    } catch (_) {
      return true;
    }
  }

  function markTabActive() {
    try {
      global.sessionStorage.setItem(TAB_ACTIVE_KEY, "1");
    } catch (_) {}
  }

  function isRememberEnabled() {
    try {
      return global.localStorage.getItem(REMEMBER_KEY) === "1";
    } catch (_) {
      return false;
    }
  }

  function getRememberPreference() {
    try {
      const v = global.localStorage.getItem(REMEMBER_KEY);
      if (v === "0") return false;
      return true;
    } catch (_) {
      return true;
    }
  }

  function getSavedProfile() {
    try {
      const raw = global.localStorage.getItem(PROFILE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function getLastEmail() {
    try {
      const saved = getSavedProfile();
      if (saved && saved.email) return String(saved.email);
      return String(global.localStorage.getItem(LAST_EMAIL_KEY) || "");
    } catch (_) {
      return "";
    }
  }

  function scrubPlaintextSecrets() {
    try {
      for (const k of LEGACY_PLAINTEXT_KEYS) {
        try { global.localStorage.removeItem(k); } catch (_) {}
        try { global.sessionStorage.removeItem(k); } catch (_) {}
      }
    } catch (_) {}
  }

  async function loadNativeSession() {
    const plugin = getNativePlugin();
    if (!plugin || typeof plugin.loadSession !== "function") return null;
    try {
      const res = await plugin.loadSession();
      if (!res || !res.hasSession || !res.payload) return null;
      const parsed = JSON.parse(res.payload);
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (err) {
      console.warn("SecureSession load failed:", err);
      return null;
    }
  }

  async function clearNativeSession() {
    const plugin = getNativePlugin();
    if (!plugin || typeof plugin.clearSession !== "function") return;
    try {
      await plugin.clearSession();
    } catch (err) {
      console.warn("SecureSession clear failed:", err);
    }
  }

  function sanitizeStsTokenManager(user) {
    try {
      const json = typeof user.toJSON === "function" ? user.toJSON() : user;
      const sts = (json && json.stsTokenManager) || user.stsTokenManager || null;
      if (!sts || !sts.refreshToken) return null;
      return {
        refreshToken: String(sts.refreshToken),
        accessToken: sts.accessToken ? String(sts.accessToken) : "",
        expirationTime: Number(sts.expirationTime || 0)
      };
    } catch (_) {
      return null;
    }
  }

  async function saveSession(firebaseUser, role, rememberMe) {
    markTabActive();
    scrubPlaintextSecrets();
    const ls = global.localStorage;
    if (!rememberMe) {
      try {
        ls.setItem(REMEMBER_KEY, "0");
        ls.removeItem(PROFILE_KEY);
      } catch (_) {}
      await clearNativeSession();
      return { remembered: false };
    }

    const apiKey = getApiKey();
    const projectId = getProjectId();
    const fbKey = getFirebaseAuthStorageKey(apiKey);
    const email = (firebaseUser && firebaseUser.email) ? String(firebaseUser.email) : "";

    const safeProfile = {
      uid: firebaseUser.uid,
      email,
      role: role || "",
      projectId,
      rememberMe: true,
      savedAt: Date.now()
    };

    try {
      // Never store plaintext passwords anywhere
      ls.setItem(REMEMBER_KEY, "1");
      ls.setItem(PROFILE_KEY, JSON.stringify(safeProfile));
      if (email) ls.setItem(LAST_EMAIL_KEY, email);
    } catch (_) {}

    const plugin = getNativePlugin();
    if (plugin && typeof plugin.saveSession === "function") {
      try {
        const fbAuthRaw = fbKey ? ls.getItem(fbKey) : null;
        const stsTokenManager = sanitizeStsTokenManager(firebaseUser);
        const nativePayload = {
          apiKey,
          projectId,
          uid: firebaseUser.uid,
          email,
          role: role || "",
          rememberMe: true,
          savedAt: Date.now(),
          stsTokenManager,
          fbAuthRaw: fbAuthRaw || null
        };
        await plugin.saveSession({ payload: JSON.stringify(nativePayload) });
      } catch (err) {
        console.warn("SecureSession save failed:", err);
      }
    }

    return { remembered: true, profile: safeProfile };
  }

  function purgeFirebaseAuthStorage(targetApiKey) {
    const storages = [global.localStorage, global.sessionStorage];
    const prefix = targetApiKey ? "firebase:authUser:" + targetApiKey + ":[DEFAULT]" : "firebase:authUser:";
    for (const store of storages) {
      if (!store) continue;
      try {
        const toRemove = [];
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          if (!k) continue;
          if (k.startsWith(prefix) || k.startsWith("firebase:persistence:") || k.startsWith("firebase:redirectEvent:")) {
            toRemove.push(k);
          }
        }
        toRemove.forEach((k) => store.removeItem(k));
      } catch (_) {}
    }
  }

  function clearDomLoginInputs(options) {
    const opts = options || {};
    if (typeof global.document === "undefined") return;
    const doc = global.document;
    const emailInp = doc.getElementById("loginEmail");
    const passInp = doc.getElementById("loginPassword");
    const rememberCb = doc.getElementById("rememberMe");
    const errEl = doc.getElementById("loginError");
    const statusEl = doc.getElementById("current-user-display");

    if (emailInp && !opts.preserveEmail) emailInp.value = "";
    if (passInp) {
      passInp.value = "";
      passInp.type = "password";
    }
    if (rememberCb && !opts.preserveRememberCheckbox) {
      rememberCb.checked = true;
    }
    if (errEl && !opts.keepErrorMsg) {
      errEl.textContent = "";
    }
    if (statusEl) statusEl.textContent = "-";
  }

  async function clearAllSessionData(options) {
    const opts = options || {};
    const apiKey = getApiKey();
    scrubPlaintextSecrets();
    try {
      global.localStorage.removeItem(REMEMBER_KEY);
      global.localStorage.removeItem(PROFILE_KEY);
      global.localStorage.removeItem("currentUser");
    } catch (_) {}

    try {
      global.sessionStorage.removeItem("currentUser");
      if (!opts.keepTabSession) {
        global.sessionStorage.removeItem(TAB_ACTIVE_KEY);
      }
    } catch (_) {}

    purgeFirebaseAuthStorage(apiKey);
    await clearNativeSession();
    clearDomLoginInputs(opts);
  }

  function buildFirebaseUserStorageJson(nativeSession, apiKey) {
    if (nativeSession.fbAuthRaw && typeof nativeSession.fbAuthRaw === "string") {
      try {
        const parsed = JSON.parse(nativeSession.fbAuthRaw);
        if (parsed && parsed.uid && parsed.stsTokenManager && parsed.stsTokenManager.refreshToken) {
          parsed.stsTokenManager.expirationTime = 0;
          return JSON.stringify(parsed);
        }
      } catch (_) {}
    }
    return JSON.stringify({
      uid: nativeSession.uid,
      email: nativeSession.email || "",
      emailVerified: false,
      isAnonymous: false,
      providerData: [
        {
          providerId: "password",
          uid: nativeSession.email || "",
          displayName: null,
          email: nativeSession.email || "",
          phoneNumber: null,
          photoURL: null
        }
      ],
      stsTokenManager: {
        refreshToken: nativeSession.stsTokenManager.refreshToken,
        accessToken: nativeSession.stsTokenManager.accessToken || "",
        expirationTime: 0
      },
      createdAt: String(nativeSession.savedAt || Date.now()),
      lastLoginAt: String(Date.now()),
      apiKey,
      appName: "[DEFAULT]"
    });
  }

  async function prepareAuthStorageBeforeInit(firebaseConfig) {
    if (firebaseConfig && firebaseConfig.apiKey) {
      global.__FIREBASE_CONFIG__ = firebaseConfig;
      global.__FIREBASE_PROJECT_ID__ = firebaseConfig.projectId || "co-manpai-atvt";
    }
    scrubPlaintextSecrets();
    const apiKey = String((firebaseConfig && firebaseConfig.apiKey) || getApiKey() || "");
    const fbKey = getFirebaseAuthStorageKey(apiKey);
    const cold = isColdLaunch();
    const lsRemember = (() => {
      try {
        return global.localStorage.getItem(REMEMBER_KEY);
      } catch (_) {
        return null;
      }
    })();

    const hasFbLocal = Boolean(fbKey && global.localStorage && global.localStorage.getItem(fbKey));
    const nativeSession = await loadNativeSession();
    const nativeValid = Boolean(
      nativeSession &&
      nativeSession.rememberMe === true &&
      nativeSession.apiKey === apiKey &&
      nativeSession.stsTokenManager &&
      nativeSession.stsTokenManager.refreshToken
    );

    if (lsRemember === "0" && cold) {
      await clearAllSessionData({ keepTabSession: false, preserveEmail: true });
      return { shouldAutoLogin: false, reason: "unremembered_cold_launch" };
    }

    if (lsRemember === null && !hasFbLocal && !nativeValid) {
      await clearNativeSession();
      clearDomLoginInputs({ keepErrorMsg: true, preserveEmail: true });
      return { shouldAutoLogin: false, reason: "no_remembered_session" };
    }

    try {
      global.localStorage.setItem(REMEMBER_KEY, "1");
      if (!hasFbLocal && nativeValid && fbKey) {
        global.localStorage.setItem(fbKey, buildFirebaseUserStorageJson(nativeSession, apiKey));
      }
      if (!global.localStorage.getItem(PROFILE_KEY) && nativeValid) {
        global.localStorage.setItem(
          PROFILE_KEY,
          JSON.stringify({
            uid: nativeSession.uid,
            email: nativeSession.email || "",
            role: nativeSession.role || "",
            projectId: nativeSession.projectId || "co-manpai-atvt",
            rememberMe: true,
            savedAt: nativeSession.savedAt || Date.now()
          })
        );
      }
    } catch (_) {}

    return { shouldAutoLogin: true, restoredFromNative: !hasFbLocal && nativeValid };
  }

  async function verifyFirebaseUserToken(user, timeoutMs) {
    if (!user || typeof user.getIdToken !== "function") {
      return { ok: false, fatal: true, code: "auth/invalid-user-token", reason: "invalid_user" };
    }
    if (typeof global.navigator !== "undefined" && global.navigator.onLine === false) {
      return { ok: true, offline: true };
    }
    const waitMs = typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : 6000;
    try {
      await Promise.race([
        user.getIdToken(true),
        new Promise((_, reject) => setTimeout(() => reject({ code: "auth/timeout", message: "token_timeout" }), waitMs))
      ]);
      return { ok: true, verified: true };
    } catch (err) {
      const code = String((err && err.code) || "");
      if (FATAL_TOKEN_ERROR_CODES.has(code)) {
        return {
          ok: false,
          fatal: true,
          code,
          reason: code === "auth/user-disabled" ? "disabled" : "expired"
        };
      }
      return { ok: true, offline: true, warn: (err && err.message) || code };
    }
  }

  function showBootScreen() {
    if (typeof global.document === "undefined") return;
    const boot = global.document.getElementById("auth-boot-screen");
    const login = global.document.getElementById("login-overlay");
    if (boot) {
      boot.classList.remove("hidden");
      boot.style.display = "flex";
    }
    if (login) {
      login.classList.add("hidden");
      login.style.display = "none";
    }
  }

  function hideBootScreen() {
    if (typeof global.document === "undefined") return;
    const boot = global.document.getElementById("auth-boot-screen");
    if (boot) {
      boot.classList.add("hidden");
      boot.style.display = "none";
    }
  }

  function showLoginOverlay() {
    if (typeof global.document === "undefined") return;
    hideBootScreen();
    const login = global.document.getElementById("login-overlay");
    if (login) {
      login.classList.remove("hidden");
      login.style.display = "flex";
    }
    const emailInp = global.document.getElementById("loginEmail");
    const passInp = global.document.getElementById("loginPassword");
    const rememberCb = global.document.getElementById("rememberMe");
    const btn = global.document.querySelector("#login-overlay .login-btn");
    if (btn) {
      btn.disabled = false;
      btn.textContent = "🚀 เข้าสู่ระบบ";
    }
    if (emailInp && !emailInp.value) {
      const lastEmail = getLastEmail();
      if (lastEmail) emailInp.value = lastEmail;
    }
    if (passInp) {
      passInp.value = "";
      passInp.type = "password";
    }
    if (rememberCb) {
      rememberCb.checked = getRememberPreference();
    }
  }

  function hideLoginOverlay() {
    if (typeof global.document === "undefined") return;
    hideBootScreen();
    const login = global.document.getElementById("login-overlay");
    if (login) {
      login.classList.add("hidden");
      login.style.display = "none";
    }
  }

  const AuthSession = {
    REMEMBER_KEY,
    PROFILE_KEY,
    LAST_EMAIL_KEY,
    TAB_ACTIVE_KEY,
    FATAL_TOKEN_ERROR_CODES,
    getApiKey,
    getProjectId,
    getFirebaseAuthStorageKey,
    isColdLaunch,
    markTabActive,
    isRememberEnabled,
    getRememberPreference,
    getSavedProfile,
    getLastEmail,
    scrubPlaintextSecrets,
    loadNativeSession,
    clearNativeSession,
    saveSession,
    clearAllSessionData,
    clearDomLoginInputs,
    purgeFirebaseAuthStorage,
    buildFirebaseUserStorageJson,
    prepareAuthStorageBeforeInit,
    verifyFirebaseUserToken,
    showBootScreen,
    hideBootScreen,
    showLoginOverlay,
    hideLoginOverlay
  };

  global.AuthSession = AuthSession;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = AuthSession;
  }
})(typeof window !== "undefined" ? window : globalThis);
