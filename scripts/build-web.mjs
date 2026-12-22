import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const WEB_SRC = path.join(ROOT, 'web-src');
const WWW = path.join(ROOT, 'www');
const VENDOR = path.join(WWW, 'vendor');

function ensureCleanDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

ensureCleanDir(WWW);
fs.mkdirSync(VENDOR, { recursive: true });

// 1. Copy core web files from web-src/ into www/
for (const f of ['style.css', 'script.js', 'auth-session.js', 'datetime-combo.js', 'service-worker.js', 'manifest.json', '192.png', '512.png']) {
  const src = path.join(WEB_SRC, f);
  if (!fs.existsSync(src)) throw new Error(`Missing web-src/${f}`);
  fs.copyFileSync(src, path.join(WWW, f));
}

// 2. Copy local vendor libraries from node_modules for 100% offline Capacitor execution
const vendorCopies = [
  ['node_modules/html2canvas/dist/html2canvas.min.js', 'html2canvas.min.js'],
  ['node_modules/xlsx/dist/xlsx.full.min.js', 'xlsx.full.min.js'],
];
for (const [relSrc, outName] of vendorCopies) {
  const absSrc = path.join(ROOT, relSrc);
  if (!fs.existsSync(absSrc)) {
    throw new Error(`Missing dependency file ${relSrc} — run npm install first`);
  }
  fs.copyFileSync(absSrc, path.join(VENDOR, outName));
}

// 3. Bundle Firebase Modular SDK v10.8.0 into www/vendor/firebase-bundle.js
await esbuild.build({
  entryPoints: [path.join(WEB_SRC, 'firebase-entry.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  globalName: '__FirebaseSDK__',
  target: ['es2020', 'chrome100'],
  outfile: path.join(VENDOR, 'firebase-bundle.js'),
});

// 4. Bundle native-bridge.js + @capacitor/* into www/native-bridge.js
await esbuild.build({
  entryPoints: [path.join(WEB_SRC, 'native-bridge.js')],
  bundle: true,
  minify: false,
  format: 'iife',
  target: ['chrome100'],
  outfile: path.join(WWW, 'native-bridge.js'),
});

// 5. Rewrite www/index.html to load local offline vendor bundles + native-bridge.js
let html = fs.readFileSync(path.join(WEB_SRC, 'index.html'), 'utf8');

const html2canvasTag = '<script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js" defer></script>';
const xlsxTag = '<script src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js" defer></script>';
if (!html.includes(html2canvasTag)) throw new Error('Missing html2canvas CDN tag in web-src/index.html');
if (!html.includes(xlsxTag)) throw new Error('Missing xlsx CDN tag in web-src/index.html');

html = html.replace(html2canvasTag, '<script src="./vendor/html2canvas.min.js" defer></script>');
html = html.replace(xlsxTag, '<script src="./vendor/xlsx.full.min.js" defer></script>');

const authSessionTag = '<script src="auth-session.js?v=20261222b"></script>';
if (!html.includes(authSessionTag)) throw new Error('Missing auth-session.js script tag in web-src/index.html');
html = html.replace(authSessionTag, `<script src="./native-bridge.js"></script>\n  ${authSessionTag}`);

// Replace gstatic ESM imports inside <script type="module"> with local window.__FirebaseSDK__ bundle
const firebaseImportRegex = /\/\/\s*1\.\s*Import Firebase Modular SDK[\s\S]*?from\s+"https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+\/firebase-firestore\.js";/;
if (!firebaseImportRegex.test(html)) {
  throw new Error('Could not locate Firebase CDN ESM imports in web-src/index.html');
}
html = html.replace(
  firebaseImportRegex,
  `// 1. Load bundled Firebase Modular SDK (100% offline-capable inside APK)
    const {
      initializeApp,
      getAuth,
      initializeAuth,
      browserLocalPersistence,
      indexedDBLocalPersistence,
      browserSessionPersistence,
      setPersistence,
      signInWithEmailAndPassword,
      signOut,
      onAuthStateChanged,
      EmailAuthProvider,
      reauthenticateWithCredential,
      createUserWithEmailAndPassword,
      updateEmail,
      updatePassword,
      deleteUser,
      getFirestore,
      initializeFirestore,
      persistentLocalCache,
      persistentMultipleTabManager,
      enableMultiTabIndexedDbPersistence,
      collection,
      onSnapshot,
      addDoc,
      updateDoc,
      deleteDoc,
      doc,
      query,
      orderBy,
      where,
      getDocs,
      getDoc,
      runTransaction,
      writeBatch,
      setDoc,
      serverTimestamp,
      deleteField,
      limit
    } = window.__FirebaseSDK__;`
);

const moduleMarker = '<script type="module">';
if (!html.includes(moduleMarker)) throw new Error('Missing <script type="module"> in web-src/index.html');
html = html.replace(moduleMarker, `<script src="./vendor/firebase-bundle.js"></script>\n  ${moduleMarker}`);

fs.writeFileSync(path.join(WWW, 'index.html'), html, 'utf8');
console.log('✅ Built www/ bundle cleanly from web-src/ (with offline Firebase + native-bridge.js)');
