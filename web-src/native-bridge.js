import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { StatusBar, Style } from '@capacitor/status-bar';

const NativeFilesPlugin = (Capacitor && Capacitor.Plugins && Capacitor.Plugins.NativeFiles) || registerPlugin('NativeFiles');
const NativePrintPlugin = (Capacitor && Capacitor.Plugins && Capacitor.Plugins.NativePrint) || registerPlugin('NativePrint');

const isNative = () => Boolean(Capacitor && typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform());

// Mark installed APK state immediately so install banners never flash
(function markNativeAppFlagImmediately() {
  if (!isNative()) return;
  window.__IS_NATIVE_APK__ = true;
  try {
    document.documentElement.classList.add('is-native-apk');
  } catch (_) {}
  try {
    localStorage.setItem('pwa_installed', 'true');
    localStorage.setItem('hideInstallPrompt', 'true');
  } catch (_) {}
  try {
    if (!document.getElementById('native-apk-hide-install-style')) {
      const st = document.createElement('style');
      st.id = 'native-apk-hide-install-style';
      st.textContent = 'html.is-native-apk #install-guide, html.is-native-apk .install-prompt { display: none !important; }';
      (document.head || document.documentElement).appendChild(st);
    }
  } catch (_) {}
})();

function toastMsg(msg, type = 'info') {
  if (typeof window.showToast === 'function') {
    try { window.showToast(msg, type); return; } catch (_) {}
  }
  console.log('[AtvtNative]', type, msg);
}

function sanitizeFileName(name) {
  return String(name || `atvt_export_${Date.now()}.dat`).replace(/[\\/:*?"<>|\r\n]+/g, '_').replace(/\s+/g, '_');
}

function guessMimeType(fileName, fallback = 'application/octet-stream') {
  const lower = String(fileName || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.json')) return 'application/json';
  return fallback || 'application/octet-stream';
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

// Track created blob URLs so synchronous revokeObjectURL cannot invalidate async reads
const _blobCache = new Map();
function installBlobUrlHooks() {
  if (!isNative() || typeof URL === 'undefined' || !URL.createObjectURL || URL.__nativeHooked) return;
  const origCreate = URL.createObjectURL.bind(URL);
  const origRevoke = URL.revokeObjectURL ? URL.revokeObjectURL.bind(URL) : null;

  URL.createObjectURL = function (obj) {
    const url = origCreate(obj);
    if (obj && (obj instanceof Blob || typeof obj.arrayBuffer === 'function')) {
      _blobCache.set(url, { blob: obj, ts: Date.now() });
      if (_blobCache.size > 40) {
        const cutoff = Date.now() - 60000;
        for (const [k, v] of _blobCache.entries()) {
          if (v.ts < cutoff) _blobCache.delete(k);
        }
      }
    }
    return url;
  };

  if (origRevoke) {
    URL.revokeObjectURL = function (url) {
      setTimeout(() => {
        _blobCache.delete(url);
        try { origRevoke(url); } catch (_) {}
      }, 3000);
    };
  }
  URL.__nativeHooked = true;
}

async function resolveHrefToBase64(href, mimeHint = 'application/octet-stream') {
  if (href.startsWith('data:')) {
    const commaIdx = href.indexOf(',');
    const meta = commaIdx > -1 ? href.slice(5, commaIdx) : '';
    const body = commaIdx > -1 ? href.slice(commaIdx + 1) : '';
    const mime = (meta.split(';')[0] || '').trim() || mimeHint;
    if (meta.includes(';base64')) {
      return { base64Data: body, mimeType: mime };
    }
    const decoded = decodeURIComponent(body);
    const encoded = new TextEncoder().encode(decoded);
    return { base64Data: arrayBufferToBase64(encoded.buffer), mimeType: mime };
  }
  const cached = _blobCache.get(href);
  if (cached && cached.blob) {
    const b64 = await blobToBase64(cached.blob);
    return { base64Data: b64, mimeType: cached.blob.type || mimeHint };
  }
  const resp = await fetch(href);
  const blob = await resp.blob();
  const b64 = await blobToBase64(blob);
  return { base64Data: b64, mimeType: blob.type || mimeHint };
}

async function saveFileNatively(fileName, base64Data, mimeType) {
  const safeName = sanitizeFileName(fileName);
  const resolvedMime = guessMimeType(safeName, mimeType);

  if (NativeFilesPlugin && typeof NativeFilesPlugin.savePublicFile === 'function') {
    const res = await NativeFilesPlugin.savePublicFile({
      fileName: safeName,
      base64Data,
      mimeType: resolvedMime,
      subfolder: 'CoManpaiAtvt'
    });
    const where = res && res.publicPath ? res.publicPath : safeName;
    toastMsg(`💾 บันทึกไฟล์เรียบร้อย: ${where}`, 'success');
    return res;
  }

  await Filesystem.mkdir({ path: 'CoManpaiAtvt', directory: Directory.Documents, recursive: true }).catch(() => {});
  const res = await Filesystem.writeFile({
    path: `CoManpaiAtvt/${safeName}`,
    data: base64Data,
    directory: Directory.Documents,
    recursive: true
  });
  toastMsg(`💾 บันทึกไฟล์แล้ว: Documents/CoManpaiAtvt/${safeName}`, 'success');
  return { saved: true, uri: res.uri, publicPath: `Documents/CoManpaiAtvt/${safeName}`, fileName: safeName, mimeType: resolvedMime };
}

async function shareFileNatively(fileName, base64Data, mimeType, title, text) {
  const safeName = sanitizeFileName(fileName);
  const resolvedMime = guessMimeType(safeName, mimeType);
  const isImg = String(resolvedMime || '').startsWith('image/');
  const shareTitle = isImg ? '' : (title || '');
  const shareText = isImg ? '' : (text || '');

  if (NativeFilesPlugin && typeof NativeFilesPlugin.shareFile === 'function') {
    return await NativeFilesPlugin.shareFile({
      fileName: safeName,
      base64Data,
      mimeType: resolvedMime,
      title: shareTitle,
      text: shareText
    });
  }

  const res = await Filesystem.writeFile({
    path: safeName,
    data: base64Data,
    directory: Directory.Cache,
    recursive: true
  });
  return await Share.share({
    ...(shareTitle ? { title: shareTitle, dialogTitle: shareTitle } : {}),
    ...(shareText ? { text: shareText } : {}),
    url: res.uri
  });
}

function hideInstallGuideDom() {
  try {
    localStorage.setItem('pwa_installed', 'true');
    localStorage.setItem('hideInstallPrompt', 'true');
  } catch (_) {}
  const el = document.getElementById('install-guide');
  if (el) el.style.display = 'none';
  if (typeof window.hideInstallPrompt === 'function') {
    try { window.hideInstallPrompt(); } catch (_) {}
  }
}

function collectPrintStylesCss(isPaginatedPp) {
  const chunks = [];
  for (const sheet of Array.from(document.styleSheets || [])) {
    try {
      const rules = sheet.cssRules || [];
      for (const r of Array.from(rules)) {
        if (r.type === CSSRule.MEDIA_RULE) {
          const mediaText = (r.conditionText || (r.media && r.media.mediaText) || '');
          chunks.push(r.cssText);
          if (/print/i.test(mediaText)) {
            for (const sub of Array.from(r.cssRules || [])) {
              const sel = sub.selectorText || '';
              if (!sel || sel === 'body *' || sel.includes(':not(#print-container)')) continue;
              chunks.push(sub.cssText);
            }
          }
        } else {
          chunks.push(r.cssText);
        }
      }
    } catch (_) {}
  }

  const paddingRule = isPaginatedPp
    ? 'padding: 0 !important;'
    : 'box-sizing: border-box !important; padding: 10mm 8mm !important;';
  const pageRule = isPaginatedPp ? '@page { size: A4; margin: 0; }' : '';

  chunks.push(`
    ${pageRule}
    html, body {
      width: 100% !important;
      min-width: 0 !important;
      height: auto !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
      overflow: visible !important;
      font-family: Tahoma, Arial, 'Sarabun', sans-serif;
    }
    #print-container {
      display: block !important;
      position: static !important;
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      ${paddingRule}
      visibility: visible !important;
      background: #ffffff !important;
    }
    #print-container * { visibility: visible !important; }
    .toast-notification { display: none !important; }
  `);
  return chunks.join('\n');
}

function buildStandalonePrintHtml(innerHtml, titleText, isPaginatedPp) {
  const safeTitle = String(titleText || 'Activity_Summary').replace(/[<>&"]/g, '');
  const css = collectPrintStylesCss(isPaginatedPp);
  return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=794, user-scalable=no">
<title>${safeTitle}</title>
<style>${css}</style>
</head>
<body>
<div id="print-container">${innerHtml}</div>
</body>
</html>`;
}

// In-App Fullscreen Lightbox Viewer for data:/blob: images
function showNativeImageLightbox(srcUrl) {
  let modal = document.getElementById('native-image-lightbox');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'native-image-lightbox';
    modal.style.cssText = 'position:fixed;inset:0;z-index:100020;background:rgba(0,0,0,0.92);display:flex;flex-direction:column;justify-content:space-between;padding:12px;box-sizing:border-box;';
    modal.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <span style="color:#fff;font-weight:700;font-size:15px;">🖼️ ดูรูปภาพขนาดเต็ม</span>
        <button type="button" id="nativeLightboxCloseBtn" style="background:#ef4444;color:#fff;border:none;border-radius:8px;padding:8px 14px;font-weight:700;font-size:14px;cursor:pointer;">❌ ปิด</button>
      </div>
      <div style="flex:1;overflow:auto;display:flex;align-items:center;justify-content:center;padding:8px 0;">
        <img id="nativeLightboxImg" alt="preview" style="max-width:100%;max-height:100%;object-fit:contain;border-radius:8px;background:#fff;" />
      </div>
      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;padding-bottom:6px;">
        <button type="button" id="nativeLightboxSaveBtn" style="background:#16a34a;color:#fff;border:none;border-radius:10px;padding:10px 18px;font-weight:700;font-size:14px;cursor:pointer;">💾 บันทึกรูป</button>
        <button type="button" id="nativeLightboxShareBtn" style="background:#0284c7;color:#fff;border:none;border-radius:10px;padding:10px 18px;font-weight:700;font-size:14px;cursor:pointer;">📤 แชร์รูป</button>
      </div>
    `;
    document.body.appendChild(modal);
    modal.querySelector('#nativeLightboxCloseBtn').addEventListener('click', () => {
      modal.style.display = 'none';
    });
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.style.display = 'none';
    });
    modal.querySelector('#nativeLightboxSaveBtn').addEventListener('click', async () => {
      const img = modal.querySelector('#nativeLightboxImg');
      if (!img || !img.src) return;
      try {
        const { base64Data, mimeType } = await resolveHrefToBase64(img.src, 'image/png');
        const ext = mimeType.includes('jpeg') ? 'jpg' : 'png';
        await saveFileNatively(`activity_${Date.now()}.${ext}`, base64Data, mimeType);
      } catch (e) {
        toastMsg('❌ บันทึกรูปไม่สำเร็จ: ' + (e.message || e), 'error');
      }
    });
    modal.querySelector('#nativeLightboxShareBtn').addEventListener('click', async () => {
      const img = modal.querySelector('#nativeLightboxImg');
      if (!img || !img.src) return;
      try {
        const { base64Data, mimeType } = await resolveHrefToBase64(img.src, 'image/png');
        const ext = mimeType.includes('jpeg') ? 'jpg' : 'png';
        await shareFileNatively(`activity_${Date.now()}.${ext}`, base64Data, mimeType, 'แชร์รูปสรุปกิจกรรม');
      } catch (e) {
        toastMsg('❌ แชร์รูปไม่สำเร็จ: ' + (e.message || e), 'error');
      }
    });
  }
  const imgEl = modal.querySelector('#nativeLightboxImg');
  if (imgEl) imgEl.src = srcUrl;
  modal.style.display = 'flex';
}

// Native PDF Action Modal (Download PDF, View PDF, Share PDF, Android Print/Save as PDF)
let _activePdfState = null;
function ensurePdfActionModal() {
  let modal = document.getElementById('native-pdf-action-modal');
  if (modal) return modal;

  modal = document.createElement('div');
  modal.id = 'native-pdf-action-modal';
  modal.style.cssText = 'position:fixed;inset:0;z-index:100010;background:rgba(15,23,42,0.72);display:none;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
  modal.innerHTML = `
    <div style="background:#fff;border-radius:16px;max-width:420px;width:100%;padding:20px;box-shadow:0 20px 50px rgba(0,0,0,0.35);text-align:center;color:#0f172a;font-family:inherit;">
      <h3 style="margin:0 0 6px;font-size:18px;color:#1b5e20;">📄 จัดการเอกสาร PDF</h3>
      <p id="nativePdfModalSub" style="margin:0 0 14px;font-size:13.5px;color:#475569;word-break:break-word;">เอกสารพร้อมใช้งานแล้ว กรุณาเลือกรายการ</p>
      <div id="nativePdfStatusText" style="display:none;margin:0 0 12px;padding:8px 10px;border-radius:8px;font-size:13px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;"></div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        <button type="button" id="btnNativePdfDownload" style="background:#16a34a;color:#fff;border:none;border-radius:10px;padding:12px 14px;font-size:15px;font-weight:700;cursor:pointer;">💾 ดาวน์โหลดเป็นไฟล์ PDF (ลงเครื่อง)</button>
        <button type="button" id="btnNativePdfView" style="background:#2563eb;color:#fff;border:none;border-radius:10px;padding:12px 14px;font-size:15px;font-weight:700;cursor:pointer;">👁️ เปิดดูไฟล์ PDF</button>
        <button type="button" id="btnNativePdfShare" style="background:#0284c7;color:#fff;border:none;border-radius:10px;padding:12px 14px;font-size:15px;font-weight:700;cursor:pointer;">📤 แชร์ไฟล์ PDF</button>
        <button type="button" id="btnNativePdfPrint" style="background:#6d28d9;color:#fff;border:none;border-radius:10px;padding:12px 14px;font-size:15px;font-weight:700;cursor:pointer;">🖨️ สั่งพิมพ์ / บันทึกผ่านระบบ Android</button>
        <button type="button" id="btnNativePdfClose" style="background:#e2e8f0;color:#1e293b;border:none;border-radius:10px;padding:10px 14px;font-size:14px;font-weight:700;cursor:pointer;margin-top:2px;">❌ ปิดหน้าต่าง</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const statusEl = modal.querySelector('#nativePdfStatusText');
  const setStatus = (msg, isErr = false) => {
    statusEl.textContent = msg;
    statusEl.style.display = 'block';
    statusEl.style.background = isErr ? '#fef2f2' : '#ecfdf5';
    statusEl.style.color = isErr ? '#991b1b' : '#065f46';
    statusEl.style.border = isErr ? '1px solid #fecaca' : '1px solid #a7f3d0';
  };

  async function ensureGeneratedPdf(saveToPublic) {
    if (!_activePdfState) throw new Error('ไม่พบข้อมูลเอกสาร');
    if (_activePdfState.generated && (!saveToPublic || _activePdfState.savedPublic)) {
      return _activePdfState.generated;
    }
    setStatus('⏳ กำลังสร้างไฟล์ PDF โปรดรอสักครู่...');
    const res = await NativePrintPlugin.exportPdfFromHtml({
      html: _activePdfState.html,
      baseUrl: window.location.origin + '/',
      fileName: _activePdfState.fileName,
      subfolder: 'CoManpaiAtvt',
      saveToPublic: !!saveToPublic
    });
    _activePdfState.generated = res;
    if (saveToPublic) _activePdfState.savedPublic = true;
    return res;
  }

  const formatPdfSize = (bytes) => {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n >= 1024 * 1024) return ` • ${(n / (1024 * 1024)).toFixed(2)} MB`;
    return ` • ${Math.max(1, Math.round(n / 1024))} KB`;
  };

  modal.querySelector('#btnNativePdfDownload').addEventListener('click', async () => {
    try {
      const res = await ensureGeneratedPdf(true);
      const msg = `✅ ดาวน์โหลด PDF สำเร็จ (${res.pageCount || 1} หน้า${formatPdfSize(res.size)}): ${res.publicPath || res.fileName}`;
      setStatus(msg);
      toastMsg(msg, 'success');
    } catch (e) {
      setStatus('❌ สร้างไฟล์ PDF ไม่สำเร็จ: ' + (e.message || e), true);
      toastMsg('❌ สร้างไฟล์ PDF ไม่สำเร็จ', 'error');
    }
  });

  modal.querySelector('#btnNativePdfView').addEventListener('click', async () => {
    try {
      const res = await ensureGeneratedPdf(true);
      setStatus(`📄 กำลังเปิดดูไฟล์ (${res.pageCount || 1} หน้า${formatPdfSize(res.size)})...`);
      await NativeFilesPlugin.openFile({
        uri: res.uri,
        fileName: res.fileName,
        mimeType: 'application/pdf'
      });
    } catch (e) {
      setStatus('⚠️ ' + (e.message || e), true);
      toastMsg(e.message || 'เปิดดู PDF ไม่สำเร็จ', 'warning');
    }
  });

  modal.querySelector('#btnNativePdfShare').addEventListener('click', async () => {
    try {
      const res = await ensureGeneratedPdf(false);
      setStatus(`📤 เปิดหน้าต่างแชร์ PDF (${res.pageCount || 1} หน้า${formatPdfSize(res.size)})...`);
      await NativeFilesPlugin.shareFile({
        uri: res.uri,
        fileName: res.fileName,
        mimeType: 'application/pdf',
        title: res.fileName
      });
    } catch (e) {
      setStatus('❌ แชร์ PDF ไม่สำเร็จ: ' + (e.message || e), true);
      toastMsg('❌ แชร์ PDF ไม่สำเร็จ', 'error');
    }
  });

  modal.querySelector('#btnNativePdfPrint').addEventListener('click', async () => {
    if (!_activePdfState) return;
    try {
      setStatus('🖨️ กำลังเปิดหน้าต่างพิมพ์ Android...');
      await NativePrintPlugin.printHtml({
        html: _activePdfState.html,
        baseUrl: window.location.origin + '/',
        jobName: _activePdfState.fileName.replace(/\.pdf$/i, '')
      });
    } catch (e) {
      setStatus('❌ เปิดหน้าต่างพิมพ์ไม่สำเร็จ: ' + (e.message || e), true);
      toastMsg('❌ เปิดหน้าต่างพิมพ์ไม่สำเร็จ', 'error');
    }
  });

  modal.querySelector('#btnNativePdfClose').addEventListener('click', () => {
    modal.style.display = 'none';
  });
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.style.display = 'none';
  });

  return modal;
}

function showNativePdfOptions({ html, fileName, title } = {}) {
  const safeName = sanitizeFileName(fileName || `สรุปกิจกรรม_${Date.now()}.pdf`);
  const fullHtml = html || '';
  if (!fullHtml.trim()) {
    toastMsg('❌ ไม่พบเนื้อหาเอกสารสำหรับพิมพ์/PDF', 'error');
    return false;
  }
  _activePdfState = {
    html: fullHtml,
    fileName: safeName.toLowerCase().endsWith('.pdf') ? safeName : `${safeName}.pdf`,
    generated: null,
    savedPublic: false
  };
  const modal = ensurePdfActionModal();
  const sub = modal.querySelector('#nativePdfModalSub');
  const st = modal.querySelector('#nativePdfStatusText');
  if (sub) sub.textContent = title ? `${title} (${_activePdfState.fileName})` : `ไฟล์: ${_activePdfState.fileName}`;
  if (st) st.style.display = 'none';
  modal.style.display = 'flex';
  return true;
}

function openNativePdfActionSheet(containerEl) {
  const innerHtml = containerEl ? containerEl.innerHTML : '';
  if (!innerHtml || !innerHtml.trim()) {
    toastMsg('❌ ไม่พบเนื้อหาเอกสารสำหรับพิมพ์/PDF', 'error');
    return false;
  }
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const titleEl = containerEl.querySelector('h2, h3');
  const cleanHeading = titleEl ? sanitizeFileName(titleEl.textContent).slice(0, 40) : 'สรุปกิจกรรม';
  const fileName = `${cleanHeading}_${stamp}.pdf`;
  const fullHtml = buildStandalonePrintHtml(innerHtml, cleanHeading, false);

  containerEl.innerHTML = '';
  containerEl.style.display = 'none';

  return showNativePdfOptions({ html: fullHtml, fileName, title: titleEl ? titleEl.textContent : '' });
}

function findOpenModalCloseFn() {
  const lightbox = document.getElementById('native-image-lightbox');
  if (lightbox && lightbox.style.display !== 'none') {
    lightbox.style.display = 'none';
    return true;
  }
  const pdfModal = document.getElementById('native-pdf-action-modal');
  if (pdfModal && pdfModal.style.display !== 'none') {
    pdfModal.style.display = 'none';
    return true;
  }
  const candidates = Array.from(document.querySelectorAll('.modal, .modal-overlay, [id$="Modal"]'));
  for (let i = candidates.length - 1; i >= 0; i--) {
    const el = candidates[i];
    if (!el || el.id === 'login-overlay' || el.id === 'auth-boot-screen') continue;
    const cs = window.getComputedStyle(el);
    if (cs && cs.display !== 'none' && cs.visibility !== 'hidden') {
      const closeBtn = el.querySelector('.close, .close-btn, [data-close], button[onclick*="close"], .modal-close-btn, .btn-cancel');
      if (closeBtn && typeof closeBtn.click === 'function') {
        closeBtn.click();
        return true;
      }
      el.style.display = 'none';
      return true;
    }
  }
  return false;
}

function patchXlsxWriteFile() {
  if (!isNative() || !window.XLSX || typeof window.XLSX.writeFile !== 'function' || window.XLSX.__nativeWritePatched) return;
  const origXlsxWriteFile = window.XLSX.writeFile.bind(window.XLSX);
  window.XLSX.writeFile = function nativeXlsxWriteFile(wb, filename, opts) {
    try {
      const ext = String(filename || '').toLowerCase().endsWith('.csv') ? 'csv' : 'xlsx';
      const base64 = window.XLSX.write(wb, Object.assign({}, opts || {}, { bookType: ext, type: 'base64' }));
      saveFileNatively(filename || `report.${ext}`, base64, guessMimeType(`.${ext}`))
        .catch((e) => {
          console.warn('Native XLSX save failed, fallback:', e);
          origXlsxWriteFile(wb, filename, opts);
        });
    } catch (err) {
      console.warn('XLSX write conversion error, fallback:', err);
      origXlsxWriteFile(wb, filename, opts);
    }
  };
  window.XLSX.__nativeWritePatched = true;
}

let _bridgeInitialized = false;
function initAtvtNativeBridge() {
  if (_bridgeInitialized || !isNative()) return;
  _bridgeInitialized = true;

  installBlobUrlHooks();
  hideInstallGuideDom();

  window.__nativeShowPdfOptions = showNativePdfOptions;

  StatusBar.setBackgroundColor({ color: '#1a4a1a' }).catch(() => {});
  StatusBar.setStyle({ style: Style.Dark }).catch(() => {});

  App.addListener('backButton', ({ canGoBack }) => {
    if (findOpenModalCloseFn()) return;
    if (canGoBack) {
      window.history.back();
      return;
    }
    App.minimizeApp().catch(() => {});
  }).catch(() => {});

  if (typeof navigator !== 'undefined') {
    const origCanShare = typeof navigator.canShare === 'function' ? navigator.canShare.bind(navigator) : null;
    navigator.canShare = function nativeCanShare(data) {
      if (!data) return false;
      if ((Array.isArray(data.files) && data.files.length > 0) || data.url || data.text || data.title) {
        return true;
      }
      return origCanShare ? origCanShare(data) : false;
    };

    navigator.share = async function nativeShare(data) {
      if (!data) throw new Error('No share data');
      if (Array.isArray(data.files) && data.files.length > 0) {
        const f = data.files[0];
        const mime = f.type || 'image/png';
        const isImg = String(mime).startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(String(f.name || ''));
        const base64Data = await blobToBase64(f);
        return await shareFileNatively(
          f.name || `atvt_share_${Date.now()}.png`,
          base64Data,
          mime,
          isImg ? '' : (data.title || f.name || ''),
          isImg ? '' : (data.text || '')
        );
      }
      if (NativeFilesPlugin && typeof NativeFilesPlugin.shareFile === 'function') {
        return await NativeFilesPlugin.shareFile({
          title: data.title || 'แชร์ข้อมูล',
          text: [data.text, data.url].filter(Boolean).join('\n'),
          mimeType: 'text/plain'
        });
      }
      return await Share.share({
        title: data.title || '',
        text: data.text || '',
        url: data.url || ''
      });
    };
  }

  const origOpen = window.open ? window.open.bind(window) : null;
  window.open = function nativeWindowOpen(url, target, features) {
    const u = String(url || '').trim();
    if (!u) return origOpen ? origOpen(url, target, features) : null;
    if (u.startsWith('data:image/') || u.startsWith('blob:')) {
      showNativeImageLightbox(u);
      return { closed: false, close() { const m = document.getElementById('native-image-lightbox'); if (m) m.style.display = 'none'; } };
    }
    if (/^https?:\/\//i.test(u) && target === '_blank' && NativeFilesPlugin && typeof NativeFilesPlugin.openExternalUrl === 'function') {
      NativeFilesPlugin.openExternalUrl({ url: u }).catch(() => {
        if (origOpen) origOpen(u, target, features);
      });
      return null;
    }
    return origOpen ? origOpen(url, target, features) : null;
  };

  const origPrint = window.print ? window.print.bind(window) : null;
  window.print = function nativePrintOverride() {
    if (window.__lastPrintableSummary && window.__lastPrintableSummary.html) {
      showNativePdfOptions(window.__lastPrintableSummary);
      return;
    }
    const printContainer = document.getElementById('print-container');
    if (printContainer && printContainer.innerHTML.trim()) {
      openNativePdfActionSheet(printContainer);
      return;
    }
    if (NativePrintPlugin && typeof NativePrintPlugin.printWebView === 'function') {
      NativePrintPlugin.printWebView({ jobName: `Atvt_Report_${new Date().toISOString().slice(0, 10)}` }).catch(() => {
        if (origPrint) origPrint();
      });
      return;
    }
    if (origPrint) origPrint();
  };

  patchXlsxWriteFile();

  const origAnchorClick = HTMLAnchorElement.prototype.click;
  const handleAnchorDownload = (anchor) => {
    try {
      const href = anchor.getAttribute('href') || anchor.href || '';
      const dl = anchor.getAttribute('download') || anchor.download || '';
      if (!dl && !href.startsWith('data:image/') && !href.startsWith('blob:')) return false;
      if (href.startsWith('blob:') || href.startsWith('data:')) {
        const fileName = sanitizeFileName(dl || `atvt_${Date.now()}.dat`);
        resolveHrefToBase64(href, guessMimeType(fileName))
          .then(({ base64Data, mimeType }) => saveFileNatively(fileName, base64Data, mimeType))
          .catch((err) => {
            console.warn('Native anchor download failed:', err);
            toastMsg('❌ บันทึกไฟล์ไม่สำเร็จ: ' + (err.message || err), 'error');
          });
        return true;
      }
    } catch (_) {}
    return false;
  };

  HTMLAnchorElement.prototype.click = function nativeAnchorClickIntercept() {
    if (this.hasAttribute('download') || this.download) {
      if (handleAnchorDownload(this)) return;
    }
    return origAnchorClick.apply(this, arguments);
  };

  document.addEventListener('click', (ev) => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[download]') : null;
    if (!a) return;
    if (handleAnchorDownload(a)) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);

  window.NativeBridge = {
    isNative,
    saveFileNatively,
    shareFileNatively,
    showNativePdfOptions,
    openNativePdfActionSheet,
    showNativeImageLightbox,
    hideInstallGuideDom
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initAtvtNativeBridge);
} else {
  initAtvtNativeBridge();
}
window.addEventListener('load', () => {
  if (isNative()) {
    hideInstallGuideDom();
    patchXlsxWriteFile();
  }
});
