/* ==========================================================================
   datetime-combo.js
   ทำให้ช่อง <input type="date"> และ <input type="time"> "พิมพ์ได้" และ "เลือกได้" ในช่องเดียว

   หลักการทำงาน (ไม่ต้องแก้ script.js เดิมเลย):
   - input เดิมยังอยู่ครบ (id เดิม / .value เดิม / event เดิม) แต่ถูกซ่อนไว้ ใช้เป็นตัวเก็บค่า + เปิดตัวเลือกของเบราว์เซอร์
   - เพิ่มช่องพิมพ์ (type="text") ทับด้านบน + ปุ่ม 📅/🕒 สำหรับเปิดตัวเลือกวันที่/เวลา
   - ดักการเขียน .value ของ input เดิม ดังนั้นโค้ดเดิมที่สั่ง el.value = '...' ยังทำให้ช่องพิมพ์อัปเดตตาม
   - ค่าที่เก็บ/อ่านจริงยังเป็นรูปแบบเดิม (วันที่ YYYY-MM-DD ค.ศ., เวลา HH:MM)

   รูปแบบที่พิมพ์ได้:
   - วันที่: วว/ดด/ปปปป เป็น พ.ศ. (เช่น 30/09/2569) — รองรับ ค.ศ. (30/09/2026), พิมพ์ติดกัน 30092569,
             ปี 2 หลัก (30/09/69 = พ.ศ. 2569) และรูปแบบ 2026-09-30
   - เวลา:   ชช:นน (เช่น 14:30) — รองรับ 1430, 14.30, 930 และ "9" (= 09:00)
   ========================================================================== */
(function () {
    'use strict';

    // ใช้กับทุกช่องวันที่/เวลาในแอป (ถ้าไม่ต้องการช่องไหน ให้ใส่ data-no-combo="1" ที่ช่องนั้น)
    var SELECTOR = 'input[type="date"]:not([data-no-combo]), input[type="time"]:not([data-no-combo])';

    var pad = function (n) { return String(n).padStart(2, '0'); };

    // ---------- ตัวช่วยแปลง/ตรวจรูปแบบ ----------
    function normalize(s) {
        return String(s == null ? '' : s)
            .replace(/[๐-๙]/g, function (c) { return String(c.charCodeAt(0) - 0x0E50); }); // เลขไทย -> เลขอารบิก
    }

    // ISO (YYYY-MM-DD ค.ศ.) -> วว/ดด/ปปปป (พ.ศ.)
    function formatDate(iso) {
        var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
        return m ? (m[3] + '/' + m[2] + '/' + (Number(m[1]) + 543)) : '';
    }

    // ข้อความที่พิมพ์ -> ISO | '' (ว่าง) | null (ไม่ถูกต้อง)
    // strict = true ใช้ตอนพิมพ์สดๆ (ต้องครบ 4 หลักปีถึงจะนับ) / false ใช้ตอนกดออกจากช่อง (ผ่อนปรนกว่า)
    function parseDate(text, strict) {
        var s = normalize(text).trim();
        if (!s) return '';
        var parts = s.split(/\D+/).filter(Boolean);
        var d, m, y;
        if (parts.length === 1 && /^\d{8}$/.test(parts[0])) {
            d = parts[0].slice(0, 2); m = parts[0].slice(2, 4); y = parts[0].slice(4);
        } else if (parts.length === 3) {
            if (parts[0].length === 4) { y = parts[0]; m = parts[1]; d = parts[2]; } // YYYY-MM-DD
            else { d = parts[0]; m = parts[1]; y = parts[2]; }                        // DD/MM/YYYY
        } else {
            return null;
        }
        if (d.length > 2 || m.length > 2) return null;
        if (y.length !== 4) {
            if (strict || y.length !== 2) return null;
            y = String(2500 + Number(y)); // ปี 2 หลัก ถือเป็น พ.ศ. 25xx
        }
        var Y = Number(y);
        if (Y >= 2400) Y -= 543;          // พ.ศ. -> ค.ศ.
        var M = Number(m), D = Number(d);
        if (Y < 1900 || Y > 2200 || M < 1 || M > 12 || D < 1) return null;
        var dt = new Date(Y, M - 1, D);
        if (dt.getFullYear() !== Y || dt.getMonth() !== M - 1 || dt.getDate() !== D) return null;
        return Y + '-' + pad(M) + '-' + pad(D);
    }

    function formatTime(v) {
        var m = /^(\d{2}):(\d{2})/.exec(v || '');
        return m ? (m[1] + ':' + m[2]) : '';
    }

    function parseTime(text, strict) {
        var s = normalize(text).trim();
        if (!s) return '';
        var parts = s.split(/\D+/).filter(Boolean);
        var h, m;
        if (parts.length === 1) {
            var p = parts[0];
            if (p.length === 4) { h = p.slice(0, 2); m = p.slice(2); }
            else if (!strict && p.length === 3) { h = p.slice(0, 1); m = p.slice(1); }
            else if (!strict && p.length <= 2) { h = p; m = '00'; }
            else return null;
        } else if (parts.length === 2) {
            h = parts[0]; m = parts[1];
            if (h.length > 2 || m.length > 2) return null;
            if (strict && m.length !== 2) return null;
        } else {
            return null;
        }
        var H = Number(h), Mi = Number(m);
        if (H < 0 || H > 23 || Mi < 0 || Mi > 59) return null;
        return pad(H) + ':' + pad(Mi);
    }

    var KINDS = {
        date: {
            icon: '📅', placeholder: 'วว/ดด/ปปปป', title: 'พิมพ์วันที่ (พ.ศ.) หรือกดปุ่มเพื่อเลือกจากปฏิทิน',
            format: formatDate, parse: parseDate, example: '30/09/2569', label: 'วันที่',
            // เติม "/" ให้อัตโนมัติหลังพิมพ์วัน และเดือนครบ 2 หลัก
            autoSep: function (v) {
                var a = /^(\d{2})$/.exec(v);
                if (a && Number(a[1]) >= 1 && Number(a[1]) <= 31) return v + '/';
                var b = /^(\d{2})\/(\d{2})$/.exec(v);
                if (b && Number(b[1]) >= 1 && Number(b[1]) <= 31 && Number(b[2]) >= 1 && Number(b[2]) <= 12) return v + '/';
                return v;
            }
        },
        time: {
            icon: '🕒', placeholder: 'ชช:นน', title: 'พิมพ์เวลา (เช่น 14:30) หรือกดปุ่มเพื่อเลือก',
            format: formatTime, parse: parseTime, example: '14:30', label: 'เวลา',
            autoSep: function (v) {
                var a = /^(\d{2})$/.exec(v);
                if (a && Number(a[1]) <= 23) return v + ':';
                return v;
            }
        }
    };

    var valueDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

    // ---------- ทำให้ input หนึ่งช่องพิมพ์ได้ + เลือกได้ ----------
    function enhance(native) {
        if (!native || native.dataset.dtEnhanced === '1') return;
        var kind = KINDS[native.type];
        if (!kind) return;
        native.dataset.dtEnhanced = '1';

        var wrap = document.createElement('div');
        wrap.className = 'dt-combo dt-combo-' + native.type;
        if (native.readOnly) wrap.classList.add('dt-readonly');

        // ให้กล่องครอบรับขนาดที่กำหนดไว้ที่ช่องเดิม (เช่น width: 60%)
        ['width', 'maxWidth', 'minWidth', 'flex', 'margin'].forEach(function (p) {
            if (native.style[p]) wrap.style[p] = native.style[p];
        });
        if (native.style.width && !native.style.flex) wrap.style.flex = '0 1 auto';

        var text = document.createElement('input');
        text.type = 'text';
        text.className = (native.className ? native.className + ' ' : '') + 'dt-text';
        if (native.getAttribute('style')) text.setAttribute('style', native.getAttribute('style'));
        text.placeholder = kind.placeholder;
        text.title = kind.title;
        text.setAttribute('inputmode', 'numeric');
        text.setAttribute('autocomplete', 'off');
        text.setAttribute('maxlength', '12');
        if (native.id) text.id = native.id + '__text';
        if (native.required) text.required = true;
        if (native.disabled) text.disabled = true;
        if (native.readOnly) text.readOnly = true; // เช่น ช่องเวลาเริ่มต้นที่ระบบคำนวณให้
        text.setAttribute('data-dt-kind', native.type);

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'dt-picker-btn';
        btn.tabIndex = -1;
        btn.textContent = kind.icon;
        btn.setAttribute('aria-label', 'เลือก' + kind.label);

        native.parentNode.insertBefore(wrap, native);
        wrap.appendChild(text);
        wrap.appendChild(btn);
        wrap.appendChild(native); // ย้าย input เดิมเข้ามาอยู่ในกล่อง (ยังเป็นตัวเดิม id เดิม)

        native.classList.add('dt-native');
        native.tabIndex = -1;
        native.setAttribute('aria-hidden', 'true');

        // ให้ <label for="..."> ชี้มาที่ช่องพิมพ์แทน (กดที่ป้ายแล้วโฟกัสช่องพิมพ์)
        if (native.id) {
            var lbl = document.querySelector('label[for="' + native.id + '"]');
            if (lbl) lbl.setAttribute('for', text.id);
        }

        var dirty = false;      // กำลังพิมพ์อยู่หรือไม่
        var busy = false;       // กำลังยิง event เอง
        var prevManual;         // ค่า dataset.manual ก่อนเริ่มพิมพ์ (ไว้คืนค่าถ้าพิมพ์ผิดแล้วยกเลิก)
        var invalidTimer = null;

        function nativeValue() { return valueDesc.get.call(native); }
        function showNative() { text.value = kind.format(nativeValue()); }

        // ดัก .value ของ input เดิม: โค้ดเดิมสั่ง el.value = ... แล้วช่องพิมพ์จะอัปเดตตาม
        Object.defineProperty(native, 'value', {
            configurable: true,
            enumerable: true,
            get: function () { return valueDesc.get.call(this); },
            set: function (v) {
                valueDesc.set.call(this, v);
                if (!(document.activeElement === text && dirty)) showNative();
            }
        });

        function fire() {
            busy = true;
            try {
                native.dispatchEvent(new Event('input', { bubbles: true }));
                native.dispatchEvent(new Event('change', { bubbles: true }));
            } finally { busy = false; }
        }

        // นำข้อความที่พิมพ์ไปเป็นค่าจริง; คืน true ถ้าอ่านรูปแบบได้
        function commit(strict) {
            var parsed = kind.parse(text.value, strict);
            if (parsed === null) return false;
            if (parsed !== nativeValue()) {
                valueDesc.set.call(native, parsed);
                fire();
            }
            return true;
        }

        function flashInvalid() {
            wrap.classList.add('dt-invalid');
            clearTimeout(invalidTimer);
            invalidTimer = setTimeout(function () { wrap.classList.remove('dt-invalid'); }, 1800);
            if (typeof window.showToast === 'function') {
                window.showToast('❌ รูปแบบ' + kind.label + 'ไม่ถูกต้อง (เช่น ' + kind.example + ')', 'error');
            }
        }

        function finalize() {
            if (dirty) {
                if (commit(false)) {
                    showNative();
                } else {
                    showNative(); // คืนเป็นค่าเดิมที่ถูกต้อง
                    if (prevManual === undefined) delete native.dataset.manual;
                    else native.dataset.manual = prevManual;
                    flashInvalid();
                }
            }
            dirty = false;
        }

        // ระหว่างพิมพ์
        text.addEventListener('input', function (e) {
            var v = normalize(text.value).replace(/[^\d\/.\-:]/g, '');
            v = v.replace(/([\/.\-:])[\/.\-:]+/g, '$1'); // พิมพ์ตัวคั่นซ้ำ (เช่น เติม / ให้แล้วผู้ใช้พิมพ์ / อีก) ให้เหลือตัวเดียว
            var typing = e.inputType && e.inputType.indexOf('insertText') === 0;
            var atEnd = text.selectionStart === text.value.length;
            if (typing && atEnd) v = kind.autoSep(v);
            if (v !== text.value) text.value = v;

            if (!dirty) { dirty = true; prevManual = native.dataset.manual; }
            native.dataset.manual = 'true'; // กันนาฬิกาอัตโนมัติมาทับตอนกำลังพิมพ์
            wrap.classList.remove('dt-invalid');
            commit(true); // ถ้าครบและถูกต้องแล้ว อัปเดตค่าจริงทันที
        });

        text.addEventListener('blur', finalize);
        text.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { finalize(); }
        });
        text.addEventListener('focus', function () {
            setTimeout(function () { if (document.activeElement === text) text.select(); }, 0);
        });

        // เลือกจากตัวเลือกของเบราว์เซอร์ -> อัปเดตช่องพิมพ์
        function onNativeChange() {
            if (busy) return;
            dirty = false;
            showNative();
            wrap.classList.remove('dt-invalid');
        }
        native.addEventListener('input', onNativeChange);
        native.addEventListener('change', onNativeChange);

        // ปุ่มเปิดตัวเลือกวันที่/เวลา
        btn.addEventListener('click', function () {
            if (text.disabled || text.readOnly) return;
            if (dirty) finalize();
            try {
                if (typeof native.showPicker === 'function') { native.showPicker(); return; }
            } catch (err) { /* ตกไปใช้วิธีสำรอง */ }
            try { native.focus(); native.click(); } catch (err2) { /* ignore */ }
        });

        if (native.form) {
            native.form.addEventListener('reset', function () {
                setTimeout(function () { dirty = false; showNative(); wrap.classList.remove('dt-invalid'); }, 0);
            });
        }

        showNative(); // แสดงค่าเริ่มต้นที่มีอยู่แล้ว
    }

    function enhanceAll(root) {
        (root || document).querySelectorAll(SELECTOR).forEach(enhance);
    }

    window.DateTimeCombo = {
        enhance: enhance, enhanceAll: enhanceAll,
        parseDate: parseDate, parseTime: parseTime, formatDate: formatDate, formatTime: formatTime
    };

    function init() {
        enhanceAll(document);
        // รองรับช่องที่ถูกสร้างเพิ่มทีหลัง (เช่น ป๊อปอัปที่สร้างด้วย JS)
        if (window.MutationObserver) {
            new MutationObserver(function (muts) {
                muts.forEach(function (mu) {
                    mu.addedNodes.forEach(function (n) {
                        if (n.nodeType !== 1) return;
                        if (n.matches && n.matches(SELECTOR)) enhance(n);
                        else if (n.querySelectorAll) enhanceAll(n);
                    });
                });
            }).observe(document.body, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
