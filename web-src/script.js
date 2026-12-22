// =============================================
// 1. GLOBAL VARIABLES
// =============================================

let currentUser = null;
let unsubscribeActivities = null;
let unsubscribeSettings = null;
let unsubscribeFooter = null;
let autoSelectDone = false;
let fullDataLoadTimer = null;
let firestoreRetryCount = 0;
const MAX_FIRESTORE_RETRIES = 3;
let editingActivityId = null;
let isSubmittingActivity = false;
let backupPassword = null;
let summaryContext = null;

// === Telegram Config: ส่งรูปสรุปกิจกรรม ===
let reportTelegramConfig = { tokenSet: false, chatId: '', lastSentDateTime: '' };
// === Telegram Config: สำรองข้อมูล ===
let backupTelegramConfig = { personMode: 'all', personNames: [], tokenSet: false, chatId: '', lastBackupDateTime: '' };
// === ยอดยกมา (ตัดยอด): สะสมยอดสรุปของกิจกรรมเก่าที่ถูกตัดรายละเอียดออกไปแล้ว ===
let carryForwardStats = { earliestDateEver: null, cutoffDate: null, totalDurationMinutes: 0, daysWithActivityCount: 0, byActivityType: {}, byPerson: {}, lastCutoffAt: null, cutoffCount: 0 };
// === รายชื่อบัญชีผู้ใช้ที่เพิ่มผ่านแอป (เพื่อความสะดวก ไม่ใช่ข้อมูลจริงจาก Firebase Auth) ===
let accountsDirectory = [];

// === สถานะการโหลดข้อมูล ===
window.hasLoadedFirestoreOnce = false;
window.fullDataLoaded = false;

// === State Management ===
window.appState = {
    activities: [],
    currentUser: null,
    backupPassword: null
};

// =============================================
// 2. TOAST NOTIFICATION
// =============================================

function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    if (!toast) {
        console.error('❌ ไม่พบ element toast');
        return;
    }
    
    toast.style.display = 'none';
    toast.style.opacity = '0';
    toast.classList.remove('show');
    
    toast.textContent = message;
    toast.className = `toast-notification ${type}`;
    
    setTimeout(() => {
        toast.style.display = 'block';
        setTimeout(() => {
            toast.classList.add('show');
            toast.style.opacity = '1';
        }, 10);
    }, 10);
    
    setTimeout(() => {
        toast.classList.remove('show');
        toast.style.opacity = '0';
        setTimeout(() => {
            toast.style.display = 'none';
        }, 300);
    }, 3000);
    
    console.log(`🔔 แจ้งเตือน: ${message}`);
}

// =============================================
// 3. LOCAL STORAGE FUNCTIONS
// =============================================

function getFromLocalStorage(key) {
    try {
        const item = localStorage.getItem(key);
        return item ? JSON.parse(item) : null;
    } catch (error) {
        console.error('Error reading from localStorage:', error);
        return null;
    }
}

function saveToLocalStorage(key, data) {
    try {
        localStorage.setItem(key, JSON.stringify(data));
        return true;
    } catch (error) {
        console.error('Error saving to localStorage:', error);
        showToast('เกิดข้อผิดพลาดในการบันทึกข้อมูล', 'error');
        return false;
    }
}

// =============================================
// 4. DATE AND TIME FUNCTIONS
// =============================================

function getLocalDateTimeString() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function setCurrentDateTime() {
    const dateInput = document.getElementById('saleDateTime');
    if (dateInput) {
        dateInput.value = getLocalDateTimeString();
        dateInput.dataset.manual = "false";
    }
}

function startRealTimeClock() {
    const dateInput = document.getElementById('saleDateTime');
    setInterval(() => {
        if (dateInput && dateInput.dataset.manual !== "true") {
            dateInput.value = getLocalDateTimeString();
        }
    }, 1000);
}

function getThaiDateString() {
    return new Date().toLocaleDateString('en-CA', {
        timeZone: 'Asia/Bangkok'
    });
}

function formatThaiTime(date) {
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${hours}:${minutes}`;
}

function getCurrentDateTimeThai() {
    const now = new Date();
    const thaiDate = now.toLocaleDateString('th-TH', { 
        year: 'numeric', 
        month: 'long', 
        day: 'numeric', 
        hour: '2-digit', 
        minute: '2-digit'
    }) + ' น.';
    return thaiDate;
}

// =============================================
// 5. TIME CALCULATION FUNCTIONS
// =============================================

function calculateStartTime() {
    const endTime = document.getElementById('end-time').value;
    const durationHours = parseInt(document.getElementById('duration-hours').value) || 0;
    const durationMinutes = parseInt(document.getElementById('duration-minutes').value) || 0;
    
    if (!endTime) {
        return;
    }
    
    const [endHours, endMinutes] = endTime.split(':').map(Number);
    const endDate = new Date();
    endDate.setHours(endHours, endMinutes, 0, 0);
    
    const startDate = new Date(endDate.getTime() - (durationHours * 60 * 60 * 1000) - (durationMinutes * 60 * 1000));
    
    const startHours = startDate.getHours().toString().padStart(2, '0');
    const startMinutes = startDate.getMinutes().toString().padStart(2, '0');
    
    const startTime = `${startHours}:${startMinutes}`;
    
    document.getElementById('start-time').value = startTime;
    
    console.log(`⏰ คำนวณเวลา: สิ้นสุด ${endTime} - ${durationHours}ชม.${durationMinutes}น. = เริ่มต้น ${startTime}`);
}

function calculateDuration(start, end) {
    const startDate = new Date(`2000-01-01T${start}`);
    const endDate = new Date(`2000-01-01T${end}`);

    if (isNaN(startDate) || isNaN(endDate)) {
        return 0;
    }

    if (endDate < startDate) {
        endDate.setDate(endDate.getDate() + 1);
    }

    const diffMilliseconds = endDate - startDate;
    return diffMilliseconds / (1000 * 60);
}

function formatDuration(minutes) {
    if (isNaN(minutes) || minutes < 0) return "เวลาไม่ถูกต้อง";
    const totalSeconds = Math.round(minutes * 60);
    const hours = Math.floor(totalSeconds / 3600);
    const remainingMinutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    let parts = [];
    if (hours > 0) parts.push(`${hours} ชั่วโมง`);
    if (remainingMinutes > 0) parts.push(`${remainingMinutes} นาที`);
    if (seconds > 0 && hours === 0 && remainingMinutes === 0) parts.push(`${seconds} วินาที`);
    
    if (parts.length === 0) return "0 นาที";
    return parts.join(' ');
}

function formatDurationForPrint(minutes) {
    if (isNaN(minutes) || minutes < 0) return "0 นาที";

    const totalSeconds = Math.round(minutes * 60);
    const hours = Math.floor(totalSeconds / 3600);
    const remainingMinutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    let parts = [];

    if (hours > 0) parts.push(`${hours} ชั่วโมง`);
    if (remainingMinutes > 0) parts.push(`${remainingMinutes} นาที`);
    if (seconds > 0) parts.push(`${seconds} วินาที`);

    if (parts.length === 0) return "0 นาที";

    return parts.join(' ');
}

function formatDateForDisplay(dateString) {
    const date = new Date(dateString);
    if (isNaN(date)) return dateString;
    
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = (date.getFullYear() + 543).toString();
    
    return `${day}/${month}/${year}`;
}

// =============================================
// 6. SET DEFAULT DATE TIME
// =============================================

function setDefaultDateTime() {
    const now = new Date();
    const today = now.toISOString().split('T')[0];
    
    document.getElementById('activity-date').value = today;
    
    const endHours = now.getHours().toString().padStart(2, '0');
    const endMinutes = now.getMinutes().toString().padStart(2, '0');
    const endTime = `${endHours}:${endMinutes}`;
    
    document.getElementById('end-time').value = endTime;
    
    document.getElementById('duration-hours').value = 1;
    document.getElementById('duration-minutes').value = 0;
    
    calculateStartTime();
    
    console.log(`⏰ ตั้งค่าเวลาสิ้นสุด: ${endTime}, ระยะเวลา: 1 ชั่วโมง, วันที่: ${today}`);
    
    document.getElementById('save-activity-button').classList.remove('hidden');
    document.getElementById('update-activity-button').classList.add('hidden');
    document.getElementById('cancel-edit-activity-button').classList.add('hidden');
}

// =============================================
// 7. HELPER FUNCTIONS
// =============================================

function formatUserEmail(email) {
    if (!email) return '-';
    return email.split('@')[0];
}

// =============================================
// 8. RETRY FIRESTORE CONNECTION
// =============================================

function retryFirestoreConnection() {
    if (firestoreRetryCount < MAX_FIRESTORE_RETRIES) {
        firestoreRetryCount++;
        console.log(`🔄 Retry Firestore connection (${firestoreRetryCount}/${MAX_FIRESTORE_RETRIES})...`);
        setTimeout(() => {
            if (unsubscribeActivities) {
                unsubscribeActivities();
            }
            setupActivityListener(100);
        }, 3000 * firestoreRetryCount);
    } else {
        console.error('❌ Failed to connect to Firestore after retries');
        showToast('ไม่สามารถเชื่อมต่อฐานข้อมูล กรุณารีเฟรชหน้า', 'error');
    }
}

// =============================================
// 9. ACTIVITY LISTENER (MODULAR SDK)
// =============================================

// ---------------------------------------------
// 9.0 การเก็บกิจกรรมแบบแบ่งช่วงรายไตรมาส (ราย 3 เดือน)
//   ม.ค.-มี.ค. = Q1 , เม.ย.-มิ.ย. = Q2 , ก.ค.-ก.ย. = Q3 , ต.ค.-ธ.ค. = Q4
//   เช่น วันที่ 2026-03-15 -> คอลเลกชัน public_activities_2026_Q1
//   ข้อมูลเดิมในคอลเลกชัน public_activities (ก้อนเดียว) และช่วงรายครึ่งปีเดิม
//   (public_activities_YYYY_H1 / _H2) ยังอ่าน/แก้/ลบได้ตามเดิม
//   และย้ายเข้าช่วงรายไตรมาสได้ด้วยปุ่ม "ย้ายข้อมูลเดิม" ในหน้า จัดการกิจกรรม
//   รายชื่อช่วงที่มีข้อมูลเก็บไว้ที่ public_settings/activityPartitions
// ---------------------------------------------
const LEGACY_ACTIVITY_COLLECTION = 'public_activities';
const ACTIVITY_PARTITION_PREFIX = 'public_activities_';
window.activityColById = window.activityColById || {};
const registeredActivityPartitions = new Set();

function getActivityPartitionName(dateStr) {
    const m = /^(\d{4})-(\d{2})-\d{2}/.exec(dateStr || '');
    if (!m) return LEGACY_ACTIVITY_COLLECTION;
    const month = parseInt(m[2], 10);
    if (month < 1 || month > 12) return LEGACY_ACTIVITY_COLLECTION;
    return `${ACTIVITY_PARTITION_PREFIX}${m[1]}_Q${Math.ceil(month / 3)}`;
}

// ชื่อคอลเลกชันรายครึ่งปีแบบเดิม (H1/H2) เพื่อให้ข้อมูลเก่ายังโหลดได้จนกว่าจะย้ายเข้ารายไตรมาส
function isLegacyHalfYearPartition(name) {
    return /^public_activities_\d{4}_H[12]$/.test(name || '');
}

// ไตรมาสปัจจุบัน + ย้อนหลังอีก 2 ไตรมาส (ครอบคลุมอย่างน้อย 6 เดือน) สำหรับโหลดเร็ว
const QUICK_LOAD_QUARTERS = 3;
function currentActivityPartitionNames() {
    const d = new Date();
    let y = d.getFullYear();
    let q = Math.floor(d.getMonth() / 3) + 1;
    const names = [];
    for (let i = 0; i < QUICK_LOAD_QUARTERS; i++) {
        names.push(`${ACTIVITY_PARTITION_PREFIX}${y}_Q${q}`);
        q--;
        if (q === 0) { q = 4; y--; }
    }
    return names;
}

// รายชื่อช่วงรายไตรมาสทุกช่วงตั้งแต่ปี ACTIVITY_SCAN_START_YEAR ถึงปีหน้า
// ใช้ตอนโหลดครบ โดยไม่พึ่งทะเบียน public_settings/activityPartitions อย่างเดียว
// (ถ้าทะเบียนตกหล่น เช่นกู้คืนไฟล์สำรองแล้วลงทะเบียนไม่สำเร็จ ข้อมูลช่วงเก่าจะยังโหลดครบ)
const ACTIVITY_SCAN_START_YEAR = 2020;
function allQuarterPartitionNames() {
    const names = [];
    const lastYear = new Date().getFullYear() + 1;
    for (let y = lastYear; y >= ACTIVITY_SCAN_START_YEAR; y--) {
        for (let q = 4; q >= 1; q--) names.push(`${ACTIVITY_PARTITION_PREFIX}${y}_Q${q}`);
    }
    return names;
}

// ครึ่งปีปัจจุบัน + ครึ่งปีก่อนหน้าแบบเดิม (H1/H2) ไว้อ่านข้อมูลเก่าที่ยังไม่ได้ย้าย
function legacyHalfYearPartitionNames() {
    const d = new Date();
    const y = d.getFullYear();
    const h = d.getMonth() < 6 ? 1 : 2;
    const cur = `${ACTIVITY_PARTITION_PREFIX}${y}_H${h}`;
    const prev = h === 2 ? `${ACTIVITY_PARTITION_PREFIX}${y}_H1` : `${ACTIVITY_PARTITION_PREFIX}${y - 1}_H2`;
    return [cur, prev];
}

// คืน Promise เสมอ (ใช้ await ได้ตอนย้ายข้อมูล) ส่วนตอนบันทึกปกติปล่อยทำงานเบื้องหลัง
function registerActivityPartition(name) {
    if (!name || name === LEGACY_ACTIVITY_COLLECTION || registeredActivityPartitions.has(name)) {
        return Promise.resolve();
    }
    registeredActivityPartitions.add(name);
    const regRef = window.doc(window.db, 'public_settings', 'activityPartitions');
    return window.setDoc(regRef, { partitions: { [name]: true } }, { merge: true })
        .catch((err) => {
            registeredActivityPartitions.delete(name);
            console.error('register partition error', err);
        });
}

// หา reference ของเอกสารกิจกรรมจาก id (รู้ว่าอยู่คอลเลกชันไหนจากตัวฟัง, ไม่มีก็เดาจากวันที่ของกิจกรรม)
function getActivityDocRef(id) {
    let col = window.activityColById[id];
    if (!col) {
        const a = (window.activities || []).find(x => x.id === id);
        col = a ? getActivityPartitionName(a.date) : LEGACY_ACTIVITY_COLLECTION;
    }
    return window.doc(window.db, col, id);
}

async function getAllActivityCollectionNames() {
    const names = new Set([LEGACY_ACTIVITY_COLLECTION, ...currentActivityPartitionNames(), ...legacyHalfYearPartitionNames(), ...allQuarterPartitionNames(), ...registeredActivityPartitions]);
    try {
        const snap = await window.getDoc(window.doc(window.db, 'public_settings', 'activityPartitions'));
        if (snap.exists()) Object.keys((snap.data() || {}).partitions || {}).forEach(n => names.add(n));
    } catch (e) {
        console.warn('อ่านรายชื่อช่วงข้อมูลไม่สำเร็จ ใช้เฉพาะช่วงปัจจุบัน', e);
    }
    return [...names];
}

// ค้นหากิจกรรมตามฟิลด์ ข้ามทุกช่วง (คืนค่าหน้าตาเหมือน snapshot: empty / size / docs)
async function getActivityDocsByField(field, value) {
    const docs = [];
    const names = await getAllActivityCollectionNames();
    for (const n of names) {
        try {
            const s = await window.getDocs(window.query(window.collection(window.db, n), window.where(field, '==', value)));
            s.forEach(d => docs.push(d));
        } catch (e) {
            console.warn('ค้นหาในคอลเลกชันไม่สำเร็จ:', n, e);
        }
    }
    return { empty: docs.length === 0, size: docs.length, docs: docs };
}

// แก้ไขกิจกรรม: ถ้าเปลี่ยนวันที่ไปอยู่คนละไตรมาส (หรือยังอยู่ช่วงรายครึ่งปีเดิม) จะย้ายเอกสารไปช่วงใหม่ให้ (ลบเก่า+สร้างใหม่ในชุดเดียว)
function saveEditedActivity(id, updateData) {
    const oldRef = getActivityDocRef(id);
    const newName = getActivityPartitionName(updateData.date);
    if (oldRef.parent.id === newName || newName === LEGACY_ACTIVITY_COLLECTION) {
        return window.updateDoc(oldRef, updateData);
    }
    const prev = (window.activities || []).find(x => x.id === id);
    if (!prev) return window.updateDoc(oldRef, updateData);

    const merged = Object.assign({}, prev, updateData);
    delete merged.id;
    const batch = window.writeBatch(window.db);
    batch.delete(oldRef);
    batch.set(window.doc(window.db, newName, id), merged);
    registerActivityPartition(newName);
    return batch.commit();
}

function updateActivityPartitionStatus(colMap) {
    const el = document.getElementById('partition-status');
    if (!el) return;
    const counts = {};
    Object.keys(colMap).forEach(id => { counts[colMap[id]] = (counts[colMap[id]] || 0) + 1; });
    const legacy = counts[LEGACY_ACTIVITY_COLLECTION] || 0;
    const halfLegacy = Object.keys(counts)
        .filter(isLegacyHalfYearPartition)
        .reduce((sum, n) => sum + counts[n], 0);
    const parts = Object.keys(counts)
        .filter(n => n !== LEGACY_ACTIVITY_COLLECTION)
        .sort().reverse()
        .map(n => `${n.replace(ACTIVITY_PARTITION_PREFIX, '')} (${counts[n]})`);
    el.textContent = '📌 ช่วงที่โหลดแล้ว: ' + (parts.length ? parts.join(', ') : 'ยังไม่มี') +
        ' | ยังอยู่ในที่เก็บเดิมก้อนเดียว: ' + legacy + ' รายการ' +
        ' | ยังอยู่ในที่เก็บรายครึ่งปีเดิม: ' + halfLegacy + ' รายการ';
}

function applyActivitiesSnapshot(firestoreActivities, limitCount) {
    if (firestoreActivities.length === 0) {
        if (!window.hasLoadedFirestoreOnce) {
            console.warn('⏳ Snapshot ว่าง (ยังไม่โหลดจริง) → ข้าม');
            return;
        }
        window.activities = [];
        window.appState.activities = [];
        saveToLocalStorage('activities', []);
        window.hasLoadedFirestoreOnce = true;

        if (limitCount === null) {
            window.fullDataLoaded = true;
            console.log("✅ โหลดข้อมูลครบถ้วน: 0 รายการ");
            startDetailSnippetsAfterActivities();
        }

        loadUserActivities();
        return;
    }

    window.appState.activities = firestoreActivities;
    window.activities = firestoreActivities;

    saveToLocalStorage('activities', firestoreActivities);
    loadUserActivities();
    window.hasLoadedFirestoreOnce = true;

    if (limitCount === null) {
        console.log(`✅ โหลดข้อมูลครบถ้วน: ${firestoreActivities.length} รายการ`);
        window.fullDataLoaded = true;
        startDetailSnippetsAfterActivities();

        setTimeout(() => {
            syncMissingDropdownValuesFromActivities();
        }, 500);
    }
}

function setupActivityListener(limitCount) {
    const st = { closed: false, subs: {}, data: {}, ready: {}, regUnsub: null, waitReg: !limitCount };

    if (limitCount) {
        console.log(`📥 เริ่ม Sync กิจกรรม (จำกัด ${limitCount} รายการล่าสุด ต่อช่วง)`);
    } else {
        console.log(`📥 เริ่ม Sync กิจกรรม (ทั้งหมด ทุกช่วง)`);
    }

    const recompute = () => {
        if (st.closed || st.waitReg) return;
        const names = Object.keys(st.subs);
        if (!names.every(n => st.ready[n])) return;

        const all = [];
        const colMap = {};
        names.forEach(n => {
            (st.data[n] || []).forEach(a => { all.push(a); colMap[a.id] = n; });
        });
        all.sort((a, b) => {
            const da = a.date || '', db = b.date || '';
            return da < db ? 1 : (da > db ? -1 : 0);
        });
        window.activityColById = colMap;
        // โหลดครบ: ช่วงไหนมีข้อมูลแต่ยังไม่อยู่ในทะเบียน ให้ลงทะเบียนซ่อมให้อัตโนมัติ
        if (!limitCount) {
            names.forEach(n => {
                if (n !== LEGACY_ACTIVITY_COLLECTION && !isLegacyHalfYearPartition(n) && (st.data[n] || []).length > 0) {
                    registerActivityPartition(n);
                }
            });
        }
        updateActivityPartitionStatus(colMap);
        applyActivitiesSnapshot(all, limitCount);
    };

    const start = (name) => {
        if (st.closed || st.subs[name]) return;
        let q = window.query(window.collection(window.db, name), window.orderBy('date', 'desc'));
        if (limitCount) q = window.query(q, window.limit(limitCount));

        st.subs[name] = window.onSnapshot(q, (snapshot) => {
            const list = [];
            snapshot.forEach((doc) => {
                let data = doc.data();
                data.id = doc.id;
                if (!data.createdBy) data.createdBy = 'unknown';
                list.push(data);
            });
            st.data[name] = list;
            st.ready[name] = true;
            recompute();
        }, (error) => {
            console.error("Error getting activities:", name, error);
            // ช่วงใดอ่านไม่ได้ ไม่ให้ค้างทั้งแอป (เช่น ยังไม่ได้ deploy firestore.rules ใหม่)
            st.data[name] = st.data[name] || [];
            st.ready[name] = true;
            if (error.code === 'permission-denied') {
                showToast('อ่านข้อมูลช่วง ' + name.replace(ACTIVITY_PARTITION_PREFIX, '') + ' ไม่ได้ (ตรวจสอบ firestore.rules)', 'error');
            } else if (error.code === 'unavailable') {
                retryFirestoreConnection();
            }
            recompute();
        });
    };

    unsubscribeActivities = () => {
        st.closed = true;
        Object.keys(st.subs).forEach(n => { try { st.subs[n](); } catch (e) {} });
        if (st.regUnsub) { try { st.regUnsub(); } catch (e) {} }
    };

    // ที่เก็บเดิม + ไตรมาสปัจจุบันและก่อนหน้า + ช่วงรายครึ่งปีเดิม (โหลดเร็ว)
    [LEGACY_ACTIVITY_COLLECTION, ...currentActivityPartitionNames(), ...legacyHalfYearPartitionNames()].forEach(start);

    // โหลดครบ: อ่านรายชื่อช่วงทั้งหมดจากทะเบียน แล้วฟังเพิ่มทุกช่วง
    if (!limitCount) {
        allQuarterPartitionNames().forEach(start);
        const finishWait = () => { if (st.waitReg) { st.waitReg = false; recompute(); } };
        const waitTimer = setTimeout(finishWait, 4000);
        st.regUnsub = window.onSnapshot(window.doc(window.db, 'public_settings', 'activityPartitions'), (snap) => {
            if (snap.exists()) {
                Object.keys((snap.data() || {}).partitions || {}).forEach(n => {
                    registeredActivityPartitions.add(n);
                    start(n);
                });
            }
            clearTimeout(waitTimer);
            finishWait();
        }, () => { clearTimeout(waitTimer); finishWait(); });
    }
}

// ย้ายข้อมูลเดิม (ก้อนเดียว public_activities และช่วงรายครึ่งปี H1/H2) เข้าช่วงรายไตรมาส รายละเอียดครบทุกรายการ
async function migrateActivitiesToQuarter() {
    const user = window.auth.currentUser;
    if (!user) { showToast('กรุณาเข้าสู่ระบบก่อน', 'error'); return; }

    // รวมคอลเลกชันต้นทาง: ที่เก็บก้อนเดียว + ช่วงรายครึ่งปีเดิมทั้งหมดที่รู้จัก
    const sources = new Set([LEGACY_ACTIVITY_COLLECTION, ...legacyHalfYearPartitionNames()]);
    registeredActivityPartitions.forEach(n => { if (isLegacyHalfYearPartition(n)) sources.add(n); });
    try {
        const reg = await window.getDoc(window.doc(window.db, 'public_settings', 'activityPartitions'));
        if (reg.exists()) {
            Object.keys((reg.data() || {}).partitions || {}).forEach(n => {
                if (isLegacyHalfYearPartition(n)) sources.add(n);
            });
        }
    } catch (e) {
        console.warn('อ่านรายชื่อช่วงข้อมูลไม่สำเร็จ ใช้เฉพาะช่วงที่รู้จัก', e);
    }

    const groups = {};
    let skipped = 0;
    let found = 0;
    try {
        for (const src of sources) {
            const snap = await window.getDocs(window.collection(window.db, src));
            snap.docs.forEach(d => {
                found++;
                const name = getActivityPartitionName((d.data() || {}).date);
                if (name === LEGACY_ACTIVITY_COLLECTION || name === src) { skipped++; return; }
                (groups[name] = groups[name] || []).push(d);
            });
        }
    } catch (e) {
        showToast('อ่านข้อมูลเดิมไม่สำเร็จ: ' + e.message, 'error');
        return;
    }
    if (found === 0) { showToast('ไม่มีข้อมูลในที่เก็บเดิมที่ต้องย้าย', 'info'); return; }

    const names = Object.keys(groups).sort();
    const movable = names.reduce((n, k) => n + groups[k].length, 0);
    if (movable === 0) { alert('ไม่มีรายการที่ย้ายได้ (ทุกรายการไม่มีวันที่ที่ถูกต้อง)'); return; }

    const summary = names.map(n => `• ${n.replace(ACTIVITY_PARTITION_PREFIX, '')}: ${groups[n].length} รายการ`).join('\n');
    if (!confirm(
        `ย้ายกิจกรรม ${movable} รายการ เข้าที่เก็บแบบรายไตรมาส (ราย 3 เดือน)?\n\n${summary}` +
        (skipped ? `\n\n(ข้าม ${skipped} รายการที่ไม่มีวันที่ถูกต้อง)` : '') +
        `\n\nรายละเอียดทุกรายการยังอยู่ครบ ไม่ถูกตัดทิ้ง\nแนะนำให้กด "บันทึกข้อมูล" สำรองไฟล์ไว้ก่อน`
    )) return;

    showToast(`⏳ กำลังย้ายข้อมูล ${movable} รายการ...`, 'info');
    try {
        for (const n of names) {
            registeredActivityPartitions.delete(n);
            await registerActivityPartition(n);
        }
        let batch = window.writeBatch(window.db);
        let ops = 0;
        let moved = 0;
        for (const n of names) {
            for (const d of groups[n]) {
                batch.set(window.doc(window.db, n, d.id), d.data());
                batch.delete(d.ref);
                ops += 2;
                moved++;
                if (ops >= 400) {
                    await batch.commit();
                    batch = window.writeBatch(window.db);
                    ops = 0;
                }
            }
        }
        if (ops > 0) await batch.commit();
        alert(`✅ ย้ายสำเร็จ ${moved} รายการ เข้าที่เก็บแบบรายไตรมาส`);
    } catch (e) {
        console.error('migrate error', e);
        alert('❌ ย้ายข้อมูลไม่สำเร็จ: ' + e.message + '\n\n(ข้อมูลที่ยังไม่ถูกย้ายยังอยู่ที่เดิมครบ ลองกดย้ายอีกครั้งได้)');
    }
}

// =============================================
// 10. SYNC DROPDOWN VALUES FROM ACTIVITIES
// =============================================

function syncMissingDropdownValuesFromActivities() {
    if (window.__appResetting) return; // ระหว่างรีเซ็ตแอป ห้ามเขียนกลับขึ้น Server
    if (!window.fullDataLoaded) {
        console.log('⏳ ยังไม่โหลดข้อมูลครบ รอตรวจสอบค่า dropdown');
        return;
    }

    console.log('🔍 กำลังตรวจสอบค่าที่ขาดใน dropdown จากข้อมูลกิจกรรม...');
    
    const activities = window.activities || [];
    if (activities.length === 0) {
        console.log('📭 ไม่มีข้อมูลกิจกรรมให้ตรวจสอบ');
        return;
    }

    const usedPersons = new Set();
    const usedActivityTypes = new Set();

    activities.forEach(a => {
        if (a.person && a.person.trim() !== '') usedPersons.add(a.person);
        if (a.activityName && a.activityName.trim() !== '') usedActivityTypes.add(a.activityName);
    });

    console.log(`📊 พบค่าในกิจกรรม: ผู้ทำกิจกรรม ${usedPersons.size} รายการ, ประเภทกิจกรรม ${usedActivityTypes.size} รายการ`);
    
    syncPersonsIfMissing([...usedPersons]);
    syncActivityTypesIfMissing([...usedActivityTypes]);
}

function syncPersonsIfMissing(usedPersons) {
    if (window.__appResetting) return; // ระหว่างรีเซ็ตแอป ห้ามเขียนกลับขึ้น Server
    if (!usedPersons || usedPersons.length === 0) return;
    
    const stored = getFromLocalStorage('persons') || [];
    const storedNames = stored.map(p => p.name);
    
    const missing = usedPersons.filter(name => 
        name && !storedNames.includes(name)
    );
    
    if (missing.length === 0) {
        console.log('✅ ไม่มีผู้ทำกิจกรรมที่ขาด');
        return;
    }
    
    console.log(`➕ พบผู้ทำกิจกรรมที่ขาดใน dropdown: ${missing.join(', ')}`);
    
    const merged = [
        ...stored,
        ...missing.map(name => ({ name }))
    ];
    
    saveToLocalStorage('persons', merged);
    
    populatePersonDropdown('personSelect', merged);
    populatePersonFilter();
    
    const user = window.auth.currentUser;
    if (user) {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        window.setDoc(configRef, {
            persons: merged
        }, { merge: true }).then(() => {
            console.log('✅ อัปเดตผู้ทำกิจกรรมใน Firestore เรียบร้อย');
        }).catch(error => {
            console.error('❌ ข้อผิดพลาดอัปเดต Firestore:', error);
        });
    }
    
    setTimeout(() => {
        autoSelectIfSingleOnce();
        updateCurrentPersonDisplay();
        updatePersonFilterVisibility();
    }, 200);
}

function syncActivityTypesIfMissing(usedTypes) {
    if (window.__appResetting) return; // ระหว่างรีเซ็ตแอป ห้ามเขียนกลับขึ้น Server
    if (!usedTypes || usedTypes.length === 0) return;
    
    const stored = getFromLocalStorage('activityTypes') || [];
    const storedNames = stored.map(t => t.name);
    
    const missing = usedTypes.filter(name => 
        name && !storedNames.includes(name)
    );
    
    if (missing.length === 0) {
        console.log('✅ ไม่มีประเภทกิจกรรมที่ขาด');
        return;
    }
    
    console.log(`➕ พบประเภทกิจกรรมที่ขาดใน dropdown: ${missing.join(', ')}`);
    
    const merged = [
        ...stored,
        ...missing.map(name => ({ name }))
    ];
    
    saveToLocalStorage('activityTypes', merged);
    
    populateActivityTypeDropdowns('activityTypeSelect', merged);
    
    const user = window.auth.currentUser;
    if (user) {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        window.setDoc(configRef, {
            activityTypes: merged
        }, { merge: true }).then(() => {
            console.log('✅ อัปเดตประเภทกิจกรรมใน Firestore เรียบร้อย');
        }).catch(error => {
            console.error('❌ ข้อผิดพลาดอัปเดต Firestore:', error);
        });
    }
    
    setTimeout(() => {
        autoSelectIfSingleOnce();
    }, 200);
}

// =============================================
// 11. FIREBASE INITIALIZATION (MODULAR SDK)
// =============================================

function initFirebaseData(user) {
    currentUser = user;
    window.appState.currentUser = user;
    firestoreRetryCount = 0;
    
    const cachedActivities = getFromLocalStorage('activities');
    
    if (cachedActivities && cachedActivities.length > 0) {
        window.activities = cachedActivities;
        window.appState.activities = cachedActivities;
        loadUserActivities();
        console.log('⚡ Render activities from cache');
    } else {
        console.log('⏳ No cache → wait Firestore');
    }
    
    console.log("🔥 เริ่มเชื่อมต่อ Firestore (Shared Mode) สำหรับ:", user.email);

    window.hasLoadedFirestoreOnce = false;
    window.fullDataLoaded = false;

    watchRemoteReset(user);
    if (typeof loadFooterFromServer === 'function') loadFooterFromServer();
    if (typeof setupFooterListener === 'function') setupFooterListener();
    // ข้อความที่เก็บไว้: รอให้กิจกรรมโหลดครบทั้ง 2 ขั้นตอนก่อน (ดู applyActivitiesSnapshot)
    // ตัวสำรอง: ถ้ากิจกรรมโหลดไม่จบภายใน 20 วินาที (เน็ตช้า/หลุด) ให้เริ่มโหลดข้อความที่เก็บไว้เองไม่ต้องรอต่อ
    if (window.__snippetsFallbackTimer) clearTimeout(window.__snippetsFallbackTimer);
    window.__snippetsFallbackTimer = setTimeout(startDetailSnippetsAfterActivities, 20000);
    setupActivityListener(100);

    if (fullDataLoadTimer) clearTimeout(fullDataLoadTimer);
    
    fullDataLoadTimer = setTimeout(() => {
        console.log("⏰ ครบ 0.03 นาที: กำลังสลับไปโหลดข้อมูลทั้งหมด...");
        showToast("กำลังซิงค์ประวัติข้อมูลทั้งหมด...", "info");
        
        if (unsubscribeActivities) unsubscribeActivities();
        setupActivityListener(null); 
        
    }, 3000);

    // Settings Listener (MODULAR SDK)
    const configRef = window.doc(window.db, 'public_settings', 'config');
    unsubscribeSettings = window.onSnapshot(configRef, (doc) => {
        if (typeof doc.exists === 'function' ? doc.exists() : doc.exists) {
            const data = doc.data();
            
            if (data.persons) {
                saveToLocalStorage('persons', data.persons);
                populatePersonDropdown('personSelect', data.persons);
                populatePersonFilter();
                
                setTimeout(() => {
                    autoSelectIfSingleOnce();
                    updateCurrentPersonDisplay(); 
                    updatePersonFilterVisibility();
                }, 150);
            }
            
            if (data.activityTypes) {
                saveToLocalStorage('activityTypes', data.activityTypes);
                populateActivityTypeDropdowns('activityTypeSelect', data.activityTypes);
                
                setTimeout(() => {
                    autoSelectIfSingleOnce();
                }, 150);
            }

            if (data.backupPassword) {
                window.appState.backupPassword = data.backupPassword;
                backupPassword = data.backupPassword;
                saveToLocalStorage('backupPassword', data.backupPassword);
            } else {
                window.appState.backupPassword = null;
                backupPassword = null;
                saveToLocalStorage('backupPassword', null);
            }
            renderBackupPasswordStatus();

            if (data.reportTelegram) {
                reportTelegramConfig = { tokenSet: false, chatId: '', lastSentDateTime: '', ...stripTelegramToken(data.reportTelegram) };
                saveToLocalStorage('reportTelegramConfig', reportTelegramConfig);
            }
            if (data.backupTelegram) {
                backupTelegramConfig = { personMode: 'all', personNames: [], tokenSet: false, chatId: '', lastBackupDateTime: '', ...stripTelegramToken(data.backupTelegram) };
                saveToLocalStorage('backupTelegramConfig', backupTelegramConfig);
            }
            if ((data.reportTelegram && data.reportTelegram.botToken) || (data.backupTelegram && data.backupTelegram.botToken)) {
                purgeLegacyTelegramTokens(data);
            }
            renderTelegramSettingsUI();

            if (data.carryForwardStats) {
                carryForwardStats = { ...getDefaultCarryForwardStats(), ...data.carryForwardStats };
                saveToLocalStorage('carryForwardStats', carryForwardStats);
            }
            if (data.carryForwardStatsUndo) {
                saveToLocalStorage('carryForwardStatsUndo', data.carryForwardStatsUndo);
            }
            renderCarryForwardStatus();

            if (data.accountsDirectory) {
                accountsDirectory = data.accountsDirectory;
                saveToLocalStorage('accountsDirectory', accountsDirectory);
            }
            renderAccountsDirectory();

            console.log("📥 Sync การตั้งค่าและอัปเดต UI เรียบร้อย");

        } else {
            console.warn("⚠️ ไม่พบ Config บน Cloud");
            if (currentUser) initializeDefaultDataToFirestore();
        }
    }, (error) => {
        console.error("Settings listener error:", error);
        if (error.code === 'unavailable') {
            retryFirestoreConnection();
        }
    });
}

function clearDataOnLogout() {
    currentUser = null;
    window.appState.currentUser = null;
    window.appState.activities = [];
    window.activities = [];
    
    localStorage.removeItem('currentUser');
    
    if (window.__snippetsFallbackTimer) { clearTimeout(window.__snippetsFallbackTimer); window.__snippetsFallbackTimer = null; }
    try { if (typeof window.__detailSnippetsStop === 'function') window.__detailSnippetsStop(); } catch (e) {}
    
    if (unsubscribeActivities) unsubscribeActivities();
    if (unsubscribeSettings) unsubscribeSettings();
    if (unsubscribeFooter) {
        try { unsubscribeFooter(); } catch (e) {}
        unsubscribeFooter = null;
    }
    
    if (fullDataLoadTimer) {
        clearTimeout(fullDataLoadTimer);
        fullDataLoadTimer = null;
    }
    
    autoSelectDone = false;
    
    window.hasLoadedFirestoreOnce = false;
    window.fullDataLoaded = false;
    
    loadUserActivities();
}

function initializeDefaultDataToFirestore() {
    if (!currentUser) return;
    
    const defaultPersons = [{ name: 'อาจารย์' }, { name: 'ลูกศิษย์' }, { name: 'เด็กวัด' }];
    const defaultActivityTypes = [{ name: 'นั่งสมาธิ' }, { name: 'เดินจงกรม' }, { name: 'สวดมนต์' }];

    const configRef = window.doc(window.db, 'public_settings', 'config');
    window.setDoc(configRef, {
        persons: defaultPersons,
        activityTypes: defaultActivityTypes
    }, { merge: true });
}

// =============================================
// 12. BACKUP PASSWORD STATUS
// =============================================

function renderBackupPasswordStatus() {
    const passwordStatus = document.getElementById('password-status');
    if (!passwordStatus) return;
    
    if (window.appState.backupPassword) {
        passwordStatus.textContent = 'สถานะ: ตั้งรหัสผ่านแล้ว (ไฟล์สำรองจะถูกเข้ารหัส)';
        passwordStatus.style.color = '#28a745';
    } else {
        passwordStatus.textContent = 'สถานะ: ยังไม่มีการตั้งรหัสผ่าน (ไฟล์สำรองจะไม่ถูกเข้ารหัส)';
        passwordStatus.style.color = '#f5a623';
    }
    
    console.log(`🔐 อัพเดตสถานะรหัสผ่าน: ${window.appState.backupPassword ? 'ตั้งแล้ว' : 'ยังไม่ตั้ง'}`);
}

// =============================================
// 12.5 TELEGRAM SETTINGS (ส่งรูปสรุป + สำรองข้อมูล)
// =============================================

// 12.5.0 เปิด/ปิดแถบตั้งค่า Telegram (คลิกที่หัวข้อเพื่อแสดง/ซ่อน)
function toggleTelegramConfigSection(headerId, contentId) {
    const header = document.getElementById(headerId);
    const content = document.getElementById(contentId);
    if (!header || !content) return;

    const isOpen = content.style.display === 'block';
    if (isOpen) {
        content.style.display = 'none';
        header.classList.remove('active');
    } else {
        content.style.display = 'block';
        header.classList.add('active');
        if (contentId === 'useraccounts-body') {
            if (typeof applyAdminUI === 'function') applyAdminUI();
            if (window.isAppAdmin && typeof refreshAdminList === 'function') refreshAdminList();
        }
    }
}

function formatThaiDateTimeFromISO(isoString) {
    if (!isoString) return '';
    const d = new Date(isoString);
    if (isNaN(d)) return isoString;
    return d.toLocaleDateString('th-TH', {
        year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'
    }) + ' น.';
}

// 12.5.1 วาดฟอร์ม/สถานะการตั้งค่า Telegram ทั้งสองส่วนใหม่ (เรียกทุกครั้งที่ค่าหรือรายชื่อผู้ทำกิจกรรมเปลี่ยน)
function renderTelegramSettingsUI() {
    // ---- ส่วนส่งรูปสรุป ----
    const reportBotEl = document.getElementById('report-telegram-bot-token');
    const reportChatEl = document.getElementById('report-telegram-chat-id');
    if (reportBotEl) reportBotEl.placeholder = reportTelegramConfig.tokenSet ? '••••••• บันทึกไว้ที่เซิร์ฟเวอร์แล้ว (กรอกใหม่เพื่อเปลี่ยน)' : 'ใส่ Bot Token จาก @BotFather';
    if (reportChatEl) reportChatEl.value = reportTelegramConfig.chatId || '';

    const reportStatusEl = document.getElementById('report-telegram-status');
    if (reportStatusEl) {
        reportStatusEl.innerHTML = reportTelegramConfig.lastSentDateTime
            ? `📌 ส่งสรุปสำเร็จล่าสุด: <b>${formatThaiDateTimeFromISO(reportTelegramConfig.lastSentDateTime)}</b>`
            : `📌 ยังไม่เคยส่งสรุปเข้า Telegram`;
    }

    // ---- ส่วนสำรองข้อมูล ----
    const backupModeEl = document.getElementById('backup-telegram-person-mode');
    const backupListContainer = document.getElementById('backup-telegram-person-list-container');
    if (backupModeEl) backupModeEl.value = backupTelegramConfig.personMode || 'all';
    if (backupListContainer) {
        backupListContainer.style.display = (backupTelegramConfig.personMode === 'specific') ? 'block' : 'none';

        const allPersons = getFromLocalStorage('persons') || [];
        backupListContainer.innerHTML = allPersons.map(p => `
            <label style="display:flex; align-items:center; gap:6px; padding:3px 0; cursor:pointer;">
                <input type="checkbox" class="backup-telegram-person-checkbox" value="${p.name}" ${(backupTelegramConfig.personNames || []).includes(p.name) ? 'checked' : ''}>
                ${p.name}
            </label>
        `).join('') || '<p style="color:#999; margin:0;">ไม่มีผู้ทำกิจกรรมในระบบ</p>';
    }

    const backupBotEl = document.getElementById('backup-telegram-bot-token');
    const backupChatEl = document.getElementById('backup-telegram-chat-id');
    if (backupBotEl) backupBotEl.placeholder = backupTelegramConfig.tokenSet ? '••••••• บันทึกไว้ที่เซิร์ฟเวอร์แล้ว (กรอกใหม่เพื่อเปลี่ยน)' : 'ใส่ Bot Token จาก @BotFather';
    applyAdminUI();
    if (backupChatEl) backupChatEl.value = backupTelegramConfig.chatId || '';

    const backupStatusEl = document.getElementById('backup-telegram-status');
    if (backupStatusEl) {
        backupStatusEl.innerHTML = backupTelegramConfig.lastBackupDateTime
            ? `📌 สำรองสำเร็จล่าสุด: <b>${formatThaiDateTimeFromISO(backupTelegramConfig.lastBackupDateTime)}</b>`
            : `📌 ยังไม่เคยสำรองข้อมูลเข้า Telegram`;
    }
}

// 12.5.2 สลับการแสดงรายชื่อผู้ทำกิจกรรม เมื่อเปลี่ยนโหมดสำรองข้อมูล
function toggleBackupTelegramPersonMode() {
    const modeEl = document.getElementById('backup-telegram-person-mode');
    const listContainer = document.getElementById('backup-telegram-person-list-container');
    if (modeEl && listContainer) {
        listContainer.style.display = modeEl.value === 'specific' ? 'block' : 'none';
    }
}

// 12.5.0 Helper: ไม่เก็บ Bot Token ฝั่ง client อีกต่อไป (token อยู่ใน Firestore collection telegram_secrets เท่านั้น)
function stripTelegramToken(cfg) {
    const { botToken, ...rest } = cfg || {};
    return rest;
}

function saveTelegramConfigToCloud(key, cfg) {
    const configRef = window.doc(window.db, 'public_settings', 'config');
    // botToken: deleteField() ช่วยลบ token เก่าที่เคยค้างใน Firestore ไปด้วย
    return window.setDoc(configRef, { [key]: { ...stripTelegramToken(cfg), botToken: window.deleteField() } }, { merge: true });
}

function purgeLegacyTelegramTokens(data) {
    const payload = {};
    if (data.reportTelegram && data.reportTelegram.botToken) payload.reportTelegram = { botToken: window.deleteField() };
    if (data.backupTelegram && data.backupTelegram.botToken) payload.backupTelegram = { botToken: window.deleteField() };
    const configRef = window.doc(window.db, 'public_settings', 'config');
    window.setDoc(configRef, payload, { merge: true })
        .then(() => console.log('🔐 ลบ Bot Token เก่าออกจาก Firestore แล้ว'))
        .catch(err => console.warn('ลบ Bot Token เก่าไม่สำเร็จ:', err));
}

// อ่าน Bot Token จาก Firestore เฉพาะตอนส่ง (ไม่เก็บลง localStorage / config ที่ใช้ร่วมกัน)
async function getTelegramToken(kind) {
    const snap = await window.getDoc(window.doc(window.db, 'telegram_secrets', kind));
    const token = snap.exists() ? snap.data().botToken : '';
    if (!token) throw new Error('ยังไม่ได้ตั้งค่า Bot Token (ให้แอดมินตั้งค่าก่อน)');
    return token;
}

// เก็บ Bot Token ลง Firestore (กฎความปลอดภัยอนุญาตเฉพาะแอดมิน)
async function saveTelegramToken(kind, token) {
    if (!/^\d{6,}:[A-Za-z0-9_-]{30,}$/.test(token)) throw new Error('รูปแบบ Bot Token ไม่ถูกต้อง');
    let info;
    try {
        info = await (await fetch(`https://api.telegram.org/bot${token}/getMe`)).json();
    } catch (e) {
        throw new Error('เชื่อมต่อ Telegram ไม่ได้');
    }
    if (!info.ok) throw new Error('Telegram ไม่ยอมรับ Bot Token นี้');
    await window.setDoc(window.doc(window.db, 'telegram_secrets', kind), {
        botToken: token,
        botUsername: (info.result && info.result.username) || '',
        updatedBy: (window.auth.currentUser && window.auth.currentUser.email) || '',
        updatedAt: new Date().toISOString()
    });
}

// ส่งรูป/ไฟล์เข้า Telegram หลาย Chat ID -> คืน [{chatId, ok, error}]
async function sendTelegramFile(kind, type, blob, filename, chatIds, caption) {
    const token = await getTelegramToken(kind);
    const isPhoto = type === 'photo';
    const url = `https://api.telegram.org/bot${token}/${isPhoto ? 'sendPhoto' : 'sendDocument'}`;
    const results = [];
    for (let i = 0; i < chatIds.length; i++) {
        try {
            const formData = new FormData();
            formData.append('chat_id', chatIds[i]);
            formData.append(isPhoto ? 'photo' : 'document', blob, filename);
            if (caption) formData.append('caption', caption);
            const json = await (await fetch(url, { method: 'POST', body: formData })).json();
            results.push({ chatId: chatIds[i], ok: !!json.ok, error: json.ok ? null : (json.description || 'ส่งไม่สำเร็จ') });
        } catch (e) {
            results.push({ chatId: chatIds[i], ok: false, error: 'เชื่อมต่อ Telegram ไม่ได้' });
        }
        if (i < chatIds.length - 1) await new Promise(r => setTimeout(r, 1500));
    }
    return results;
}

// 12.5.0b การอนุมัติผู้ใช้ + สิทธิ์แอดมิน (ใช้ Firestore + กฎความปลอดภัย ไม่ต้องมีเซิร์ฟเวอร์)
// admins/{uid} = แอดมิน, approved_users/{uid} = ผู้ที่ได้รับอนุมัติ, user_profiles/{uid} = โปรไฟล์ที่ผู้ใช้เขียนเอง
// การบังคับสิทธิ์จริงอยู่ที่ firestore.rules ส่วนโค้ดนี้คุม UI เท่านั้น
window.isAppAdmin = false;
window.isAppApproved = true;
window._accessUsers = [];

// แอดมินตั้งต้น (ผูกกับ UID) — ต้องตรงกับรายการใน firestore.rules (ฟังก์ชัน isBootstrapAdmin)
// จะเพิ่ม/ถอนแอดมินตั้งต้น ให้แก้ทั้งสองไฟล์ให้ตรงกัน แล้วดีพลอย rules ใหม่
const BOOTSTRAP_ADMIN_UIDS = [
    '8Y9tj1L7OhQey0dyUFJUDF25Uj72'  // admin@gmail.com
];
// แอดมินตั้งต้นแบบผูกกับอีเมล: สร้างบัญชีนี้ใหม่เมื่อไรก็เป็นแอดมินทันที (ต้องตรงกับ firestore.rules)
const BOOTSTRAP_ADMIN_EMAILS = ['admin@gmail.com'];
function isBootstrapAdminUser(uid, email) {
    return BOOTSTRAP_ADMIN_UIDS.includes(uid) ||
        BOOTSTRAP_ADMIN_EMAILS.includes(String(email || '').trim().toLowerCase());
}

async function refreshAdminRole() {
    const user = window.auth && window.auth.currentUser;
    if (!user) return;
    const cacheKey = 'accessCache_' + user.uid;
    try {
        const [adminSnap, apprSnap] = await Promise.all([
            window.getDoc(window.doc(window.db, 'admins', user.uid)),
            window.getDoc(window.doc(window.db, 'approved_users', user.uid))
        ]);
        // ถ้าระหว่างรอผู้ใช้เปลี่ยนไปแล้ว (เช่น สลับบัญชี) ให้ทิ้งผลของคนเดิม กันสถานะปนกัน
        if (!window.auth.currentUser || window.auth.currentUser.uid !== user.uid) return;
        window.isAppAdmin = isBootstrapAdminUser(user.uid, user.email) || adminSnap.exists();
        window.isAppApproved = true; // ไม่บังคับอนุมัติ: ผู้ใช้ที่ล็อกอินได้ใช้งานทันที (ฝั่ง rules ตรงกัน)
        console.log('🔑 ตรวจสิทธิ์:', user.email, '| uid =', user.uid, '| admin =', window.isAppAdmin, '| approved =', window.isAppApproved);
        saveToLocalStorage(cacheKey, { approved: window.isAppApproved, admin: window.isAppAdmin });

        // ลงทะเบียนโปรไฟล์ของตัวเอง เพื่อให้แอดมินเห็นชื่อในรายการรออนุมัติ
        window.setDoc(window.doc(window.db, 'user_profiles', user.uid), {
            email: user.email || '',
            createdAt: (user.metadata && user.metadata.creationTime) || '',
            lastLoginAt: new Date().toISOString()
        }, { merge: true }).catch(err => console.warn('บันทึกโปรไฟล์ไม่สำเร็จ:', err));
    } catch (err) {
        // ออฟไลน์: ใช้ค่าที่เคยจำไว้ (ถ้าไม่มี ปล่อยผ่านฝั่ง UI เพราะ rules บังคับอยู่แล้ว)
        console.warn('ตรวจสอบสิทธิ์ไม่สำเร็จ:', err);
        const cached = getFromLocalStorage(cacheKey);
        window.isAppAdmin = isBootstrapAdminUser(user.uid, user.email) || !!(cached && cached.admin);
        window.isAppApproved = true;
    }
    applyAdminUI();
    if (window.AuthSession && typeof window.AuthSession.isRememberEnabled === 'function' && window.AuthSession.isRememberEnabled()) {
        window.AuthSession.saveSession(user, window.isAppAdmin ? 'admin' : 'user', true).catch(() => {});
    }
    if (window.isAppAdmin && window.isAppApproved) refreshAdminList();
}

async function startAfterApproval(user) {
    if (!user) return;
    await refreshAdminRole();
    if (!window.auth.currentUser || window.auth.currentUser.uid !== user.uid) return;
    if (!window.isAppApproved) {
        console.warn('⏳ บัญชีนี้ยังไม่ได้รับอนุมัติ (ไม่มีเอกสาร admins/' + user.uid + ' หรือ approved_users/' + user.uid + ')');
        showPendingApprovalScreen(user);
        return;
    }
    hidePendingApprovalScreen();
    if (typeof initFirebaseData === 'function') initFirebaseData(user);
}

function showPendingApprovalScreen(user) {
    try { if (typeof window.__detailSnippetsStop === 'function') window.__detailSnippetsStop(); } catch (e) {}
    let el = document.getElementById('pending-approval-overlay');
    if (!el) {
        el = document.createElement('div');
        el.id = 'pending-approval-overlay';
        el.style.cssText = 'position:fixed; inset:0; z-index:100000; background:#fff; display:flex; align-items:center; justify-content:center; padding:24px; text-align:center;';
        document.body.appendChild(el);
    }
    el.innerHTML = `
        <div style="max-width:360px;">
            <div style="font-size:3em;">⏳</div>
            <h3 style="margin:8px 0;">บัญชีนี้ยังไม่ได้รับอนุมัติ</h3>
            <p style="color:#666; word-break:break-all;">${escapeHtmlText((user && user.email) || '')}</p>
            <p style="color:#999; font-size:0.8em; word-break:break-all; user-select:all;">UID: ${escapeHtmlText((user && user.uid) || '')}</p>
            <p style="color:#666; line-height:1.5;">กรุณาแจ้งผู้ดูแลระบบให้อนุมัติบัญชีนี้ แล้วกด "ตรวจสอบอีกครั้ง"</p>
            <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap; margin-top:12px;">
                <button type="button" onclick="startAfterApproval(window.auth.currentUser)" style="border-radius:30px; background:#6c5ce7; color:#fff; padding:8px 16px; border:none; cursor:pointer;">ตรวจสอบอีกครั้ง</button>
                <button type="button" onclick="window.forceSignOutNoConfirm ? window.forceSignOutNoConfirm() : window.signOut(window.auth)" style="border-radius:30px; background:#6c757d; color:#fff; padding:8px 16px; border:none; cursor:pointer;">ออกจากระบบ</button>
            </div>
        </div>`;
    el.style.display = 'flex';
}

function hidePendingApprovalScreen() {
    const el = document.getElementById('pending-approval-overlay');
    if (el) el.style.display = 'none';
}

function applyAdminUI() {
    const isAdmin = !!window.isAppAdmin && !!window.isAppApproved;

    ['report-telegram-bot-token', 'backup-telegram-bot-token'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.disabled = !isAdmin;
        if (!isAdmin) el.placeholder = 'เฉพาะผู้ดูแลระบบเท่านั้นที่เปลี่ยน Bot Token ได้';
    });

    document.querySelectorAll('button[onclick^="copyBackupTelegramToReport"], button[onclick^="copyReportTelegramToBackup"]')
        .forEach(btn => { btn.disabled = !isAdmin; btn.style.opacity = isAdmin ? '' : '0.5'; });

    const card = document.getElementById('admin-roles-card');
    if (card) card.style.display = isAdmin ? 'block' : 'none';

    const resetCard = document.getElementById('reset-app-card');
    if (resetCard) resetCard.style.display = isAdmin ? 'block' : 'none';

    document.querySelectorAll('.btn-footer-settings-admin').forEach(btn => {
        const showDisplay = (typeof btn.getAttribute === 'function' && btn.getAttribute('data-admin-display')) || 'inline-block';
        btn.style.display = isAdmin ? showDisplay : 'none';
    });

    // แถบบอกสถานะสิทธิ์: ให้รู้ทันทีว่าตอนนี้ล็อกอินเป็นใคร และตั้งแอดมินได้หรือไม่
    const banner = document.getElementById('my-role-banner');
    if (banner) {
        const cu = window.auth && window.auth.currentUser;
        if (!cu) {
            banner.style.background = '#fff8e1'; banner.style.borderColor = '#ffe08a';
            banner.innerHTML = '⚠️ ยังไม่ได้เข้าสู่ระบบ';
        } else if (isAdmin) {
            banner.style.background = '#eafaf1'; banner.style.borderColor = '#b7e4c7';
            banner.innerHTML = `✅ ล็อกอินเป็น <b>${escapeHtmlText(cu.email || '')}</b> — <b>🛡️ แอดมิน</b><br>ตั้ง/ถอนแอดมินได้ที่ "รายชื่อบัญชี" ด้านล่าง`;
        } else {
            banner.style.background = '#fff8e1'; banner.style.borderColor = '#ffe08a';
            banner.innerHTML = `⚠️ ล็อกอินเป็น <b>${escapeHtmlText(cu.email || '')}</b> — <b>ไม่ใช่แอดมิน</b><br>จึงมองไม่เห็นรายชื่อและตั้งแอดมินไม่ได้ ให้ออกจากระบบแล้วล็อกอินด้วยบัญชีแอดมินตั้งต้นแทน`;
        }
    }

    // ฟอร์มเพิ่ม/แก้ไข/ลบบัญชี: แสดงเฉพาะแอดมิน
    ['newacc-email', 'editacc-email', 'delacc-email'].forEach(id => {
        const el = document.getElementById(id);
        const formCard = el && el.closest('#useraccounts-body > div'); // ห้ามใช้ตัวเลือกจาก style เพราะเบราว์เซอร์จะเขียน style ใหม่หลังสั่งซ่อน แล้วหาไม่เจอ
        if (formCard) formCard.style.display = isAdmin ? '' : 'none';
    });
}

function escapeHtmlText(str) {
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// รวบรวมบัญชีทั้งหมด แล้วแยก "รายชื่อไม่สมบูรณ์" (ไม่มีอีเมลเลย) ออกมาเป็น orphans
async function buildAccountIndex() {
    const db = window.db;
    const myUid = window.auth.currentUser && window.auth.currentUser.uid;
    const [profSnap, apprSnap, admSnap] = await Promise.all([
        window.getDocs(window.collection(db, 'user_profiles')),
        window.getDocs(window.collection(db, 'approved_users')),
        window.getDocs(window.collection(db, 'admins'))
    ]);
    const approved = new Map(apprSnap.docs.map(d => [d.id, d.data()]));
    const admins = new Map(admSnap.docs.map(d => [d.id, d.data()]));
    const profiles = new Map(profSnap.docs.map(d => [d.id, d.data()]));

    const byUid = new Map();
    const orphans = [];
    new Set([...profiles.keys(), ...approved.keys(), ...admins.keys()]).forEach(uid => {
        const email = String((profiles.get(uid) || {}).email
            || (admins.get(uid) || {}).email
            || (approved.get(uid) || {}).email || '').trim();
        if (email.includes('@')) byUid.set(uid, email); // ไม่มี @ (เช่น ข้อความ "(ยังไม่เคยล็อกอิน...)") = ไม่สมบูรณ์
        else if (uid !== myUid && !BOOTSTRAP_ADMIN_UIDS.includes(uid)) orphans.push(uid);
    });
    return { byUid, orphans, approved, admins, profiles };
}

// ลบรายชื่อไม่สมบูรณ์ (ไม่มีอีเมล) ออกจาก admins / approved_users / user_profiles — เฉพาะแอดมิน
async function purgeIncompleteAccounts() {
    if (!window.isAppAdmin) return { found: 0, failed: 0 };
    const db = window.db;
    const { orphans, approved, admins, profiles } = await buildAccountIndex();
    if (!orphans.length) return { found: 0, failed: 0 };
    const jobs = [];
    orphans.forEach(uid => {
        if (admins.has(uid)) jobs.push(window.deleteDoc(window.doc(db, 'admins', uid)));
        if (approved.has(uid)) jobs.push(window.deleteDoc(window.doc(db, 'approved_users', uid)));
        if (profiles.has(uid)) jobs.push(window.deleteDoc(window.doc(db, 'user_profiles', uid)));
    });
    const res = await Promise.allSettled(jobs);
    const failed = res.filter(r => r.status === 'rejected');
    if (failed.length) console.warn('ลบรายชื่อไม่สมบูรณ์ไม่สำเร็จบางรายการ (ดีพลอย firestore.rules ล่าสุดแล้วหรือยัง?):', failed[0].reason);
    return { found: orphans.length, failed: failed.length };
}

async function purgeIncompleteAccountsUI() {
    if (!window.isAppAdmin) { showToast('เฉพาะแอดมินเท่านั้น', 'error'); return; }
    if (!confirm('ลบรายชื่อที่ไม่สมบูรณ์ (ไม่มีอีเมล) ทั้งหมดทิ้งถาวร?\nบัญชีของคุณและแอดมินตั้งต้นที่มีอีเมลจะไม่ถูกลบ')) return;
    try {
        const r = await purgeIncompleteAccounts();
        if (r.failed) showToast(`ลบไม่สำเร็จ ${r.failed} รายการ (ตรวจสอบว่าดีพลอย firestore.rules ล่าสุดแล้ว)`, 'error');
        else showToast(`🧹 ลบรายชื่อไม่สมบูรณ์แล้ว ${r.found} รายการ`, 'success');
    } catch (err) {
        showToast('ลบไม่สำเร็จ: ' + err.message, 'error');
    }
    refreshAdminList();
}

async function refreshAdminList() {
    const box = document.getElementById('admin-roles-list');
    if (!box) return;
    box.textContent = 'กำลังโหลด...';
    try {
        const db = window.db;
        const myUid = window.auth.currentUser && window.auth.currentUser.uid;
        // รายชื่อที่ไม่มีอีเมล = รายชื่อไม่สมบูรณ์ (ขยะ): ไม่แสดงในรายการ และไม่มีปุ่มใดๆ
        // จะถูกลบจริงตอนกดปุ่ม "ทำความสะอาดข้อมูลทั้งหมด"
        const { byUid, orphans, approved, admins } = await buildAccountIndex();

        const users = [...byUid.entries()].map(([uid, email]) => {
            const isHardcoded = isBootstrapAdminUser(uid, email);
            const isAdminUser = isHardcoded || admins.has(uid);
            return {
                uid, email,
                admin: isAdminUser,
                approved: true, // ไม่บังคับอนุมัติแล้ว ทุกบัญชีที่ล็อกอินได้ใช้งาน
                bootstrap: isHardcoded || (admins.has(uid) && admins.get(uid).bootstrap === true),
                self: uid === myUid
            };
        }).sort((x, y) => (Number(y.admin) - Number(x.admin)) || x.email.localeCompare(y.email));

        window._accessUsers = users;

        const junkNote = orphans.length
            ? `<div style="font-size:0.85em; color:#b26a00; background:#fff8e1; border-radius:6px; padding:6px 8px; margin-top:8px;">🧹 พบรายชื่อไม่สมบูรณ์ (ไม่มีอีเมล) ${orphans.length} รายการ — ซ่อนไว้จากรายการด้านบนแล้ว<br>
                <button type="button" onclick="purgeIncompleteAccountsUI()" style="border:none; border-radius:12px; padding:4px 12px; margin-top:4px; cursor:pointer; background:#dc3545; color:#fff;">🗑️ ลบรายชื่อที่ไม่สมบูรณ์ทิ้ง</button></div>`
            : '';

        if (users.length === 0) {
            box.innerHTML = 'ยังไม่มีผู้ใช้ในรายการ (ผู้ใช้จะปรากฏหลังล็อกอินเข้าแอปเวอร์ชันนี้ครั้งแรก)' + junkNote;
            return;
        }

        const btn = (label, onclick, color, disabled) =>
            `<button type="button" onclick="${onclick}" ${disabled ? 'disabled' : ''} style="border:none; border-radius:12px; padding:3px 10px; margin:2px 4px 0 0; cursor:${disabled ? 'not-allowed' : 'pointer'}; opacity:${disabled ? '0.4' : '1'}; background:${color}; color:#fff; font-size:0.9em;">${label}</button>`;

        box.innerHTML = users.map((u, i) => {
            const badge = u.admin ? '🛡️ แอดมิน' : '👤 ผู้ใช้ทั่วไป';
            const tags = [u.bootstrap ? 'ตั้งต้น' : '', u.self ? 'คุณ' : ''].filter(Boolean).join(', ');
            const locked = u.bootstrap || u.self;
            return `<div style="border-bottom:1px solid #eee; padding:6px 0;">
                <div style="word-break:break-all;"><b>${escapeHtmlText(u.email)}</b>${tags ? ` <i style="color:#888;">(${tags})</i>` : ''}</div>
                <div style="color:#666;">${badge}</div>
                <div>
                    ${u.admin
                        ? btn('⬇️ ถอนแอดมิน', `toggleUserAdmin(${i})`, '#6c757d', locked)
                        : btn('🛡️ ตั้งเป็นแอดมิน', `toggleUserAdmin(${i})`, '#6c5ce7', false)}
                    ${btn('✏️ แก้ไข/ลบ', `useAccountFromList(${i})`, '#f39c12', !u.email || u.email.startsWith('('))}
                </div>
            </div>`;
        }).join('') + junkNote;
    } catch (err) {
        box.textContent = 'โหลดรายชื่อไม่สำเร็จ: ' + err.message;
    }
}

function useAccountFromList(i) {
    const u = (window._accessUsers || [])[i];
    if (!u || !u.email || u.email.startsWith('(')) return;
    fillAccountField(u.email);
    const f = document.getElementById('editacc-email');
    if (f && f.scrollIntoView) f.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function toggleUserApproval(i) {
    const u = window._accessUsers[i];
    if (!u) return;
    const db = window.db;
    try {
        if (u.approved) {
            if (!confirm(`ยกเลิกอนุมัติ ${u.email}?\nผู้ใช้จะเข้าถึงข้อมูลไม่ได้ทันที`)) return;
            if (u.admin) await window.deleteDoc(window.doc(db, 'admins', u.uid)); // ยกเลิกอนุมัติ = ถอนแอดมินด้วย
            await window.deleteDoc(window.doc(db, 'approved_users', u.uid));
            showToast(`ยกเลิกอนุมัติ ${u.email} แล้ว`, 'success');
        } else {
            await window.setDoc(window.doc(db, 'approved_users', u.uid), {
                email: u.email,
                approvedBy: (window.auth.currentUser && window.auth.currentUser.email) || '',
                approvedAt: new Date().toISOString()
            });
            showToast(`อนุมัติ ${u.email} แล้ว`, 'success');
        }
    } catch (err) {
        showToast('ไม่สำเร็จ: ' + err.message, 'error');
    }
    refreshAdminList();
}

async function toggleUserAdmin(i) {
    const u = window._accessUsers[i];
    if (!u) return;
    const db = window.db;
    try {
        if (u.admin) {
            await window.deleteDoc(window.doc(db, 'admins', u.uid));
            showToast(`ถอนสิทธิ์แอดมินของ ${u.email} แล้ว`, 'success');
        } else {
            if (!confirm(`ตั้ง ${u.email} เป็นแอดมิน?\nแอดมินเปลี่ยน Bot Token และอนุมัติผู้ใช้อื่นได้`)) return;
            await window.setDoc(window.doc(db, 'admins', u.uid), {
                email: u.email,
                addedBy: (window.auth.currentUser && window.auth.currentUser.email) || '',
                addedAt: new Date().toISOString()
            });
            showToast(`ตั้ง ${u.email} เป็นแอดมินแล้ว`, 'success');
        }
    } catch (err) {
        showToast('ไม่สำเร็จ: ' + err.message, 'error');
    }
    refreshAdminList();
}

// 12.5.3 บันทึกการตั้งค่า Telegram สำหรับ "ส่งรูปสรุป"
async function saveReportTelegramSettings(showToastMsg = true) {
    const tokenEl = document.getElementById('report-telegram-bot-token');
    const botToken = tokenEl?.value.trim() || '';
    const chatId = document.getElementById('report-telegram-chat-id')?.value.trim() || '';

    if (botToken) {
        try {
            await saveTelegramToken('report', botToken);
            if (tokenEl) tokenEl.value = '';
            reportTelegramConfig.tokenSet = true;
        } catch (err) {
            showToast('บันทึก Bot Token ไม่สำเร็จ: ' + err.message, 'error');
            return;
        }
    }

    reportTelegramConfig = { ...stripTelegramToken(reportTelegramConfig), chatId };
    saveToLocalStorage('reportTelegramConfig', reportTelegramConfig);
    saveTelegramConfigToCloud('reportTelegram', reportTelegramConfig);

    if (showToastMsg) showToast('บันทึกการตั้งค่า Telegram แล้ว', 'success');
    renderTelegramSettingsUI();
}

// 12.5.4 คัดลอก Bot Token/Chat ID จาก "สำรองข้อมูล" มาใช้กับ "ส่งรูปสรุป"
async function copyBackupTelegramToReport() {
    try {
        await saveTelegramToken('report', await getTelegramToken('backup'));
    } catch (err) {
        showToast('คัดลอก Bot Token ไม่สำเร็จ: ' + err.message, 'error');
        return;
    }
    reportTelegramConfig.tokenSet = true;
    saveToLocalStorage('reportTelegramConfig', reportTelegramConfig);
    saveTelegramConfigToCloud('reportTelegram', reportTelegramConfig);
    const chatEl = document.getElementById('report-telegram-chat-id');
    if (chatEl) chatEl.value = backupTelegramConfig.chatId || '';
    renderTelegramSettingsUI();
    showToast('คัดลอก Bot Token (ฝั่งเซิร์ฟเวอร์) และ Chat ID แล้ว กด "บันทึก" เพื่อยืนยัน Chat ID', 'warning');
}

// 12.5.5 คัดลอก Bot Token/Chat ID จาก "ส่งรูปสรุป" มาใช้กับ "สำรองข้อมูล"
async function copyReportTelegramToBackup() {
    try {
        await saveTelegramToken('backup', await getTelegramToken('report'));
    } catch (err) {
        showToast('คัดลอก Bot Token ไม่สำเร็จ: ' + err.message, 'error');
        return;
    }
    backupTelegramConfig.tokenSet = true;
    saveToLocalStorage('backupTelegramConfig', backupTelegramConfig);
    saveTelegramConfigToCloud('backupTelegram', backupTelegramConfig);
    const chatEl = document.getElementById('backup-telegram-chat-id');
    if (chatEl) chatEl.value = reportTelegramConfig.chatId || '';
    renderTelegramSettingsUI();
    showToast('คัดลอก Bot Token (ฝั่งเซิร์ฟเวอร์) และ Chat ID แล้ว กด "บันทึก" เพื่อยืนยัน Chat ID', 'warning');
}

// 12.5.6 บันทึกการตั้งค่า Telegram สำหรับ "สำรองข้อมูล"
async function saveBackupTelegramSettings(showToastMsg = true) {
    const personMode = document.getElementById('backup-telegram-person-mode')?.value || 'all';
    const tokenEl = document.getElementById('backup-telegram-bot-token');
    const botToken = tokenEl?.value.trim() || '';
    const chatId = document.getElementById('backup-telegram-chat-id')?.value.trim() || '';

    let personNames = [];
    if (personMode === 'specific') {
        document.querySelectorAll('.backup-telegram-person-checkbox:checked').forEach(cb => personNames.push(cb.value));
    }

    if (botToken) {
        try {
            await saveTelegramToken('backup', botToken);
            if (tokenEl) tokenEl.value = '';
            backupTelegramConfig.tokenSet = true;
        } catch (err) {
            showToast('บันทึก Bot Token ไม่สำเร็จ: ' + err.message, 'error');
            return;
        }
    }

    backupTelegramConfig = { ...stripTelegramToken(backupTelegramConfig), personMode, personNames, chatId };
    saveToLocalStorage('backupTelegramConfig', backupTelegramConfig);
    saveTelegramConfigToCloud('backupTelegram', backupTelegramConfig);

    if (showToastMsg) showToast('บันทึกการตั้งค่า Telegram แล้ว', 'success');
    renderTelegramSettingsUI();
}

// 12.5.9 สร้างไฟล์สำรองข้อมูล (JSON, เข้ารหัสอัตโนมัติถ้าตั้งรหัสผ่านไฟล์สำรองไว้)
async function buildBackupTelegramBlob(cfg) {
    const allActivities = getFromLocalStorage('activities') || [];
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];

    let filteredActivities = allActivities;
    let scopeLabel = 'ทุกคน';

    if (cfg.personMode === 'specific' && cfg.personNames && cfg.personNames.length > 0) {
        filteredActivities = allActivities.filter(a => cfg.personNames.includes(a.person));
        scopeLabel = cfg.personNames.join(', ');
    }

    const data = {
        activities: filteredActivities,
        persons: allPersons,
        activityTypes: allActivityTypes,
        settings: collectAllSettingsForBackup(),
        backupDate: new Date().toISOString(),
        version: '2.0',
        appName: 'บันทึกกิจกรรมประจำวัน',
        backupType: cfg.personMode === 'specific' ? 'person' : 'full',
        personScope: scopeLabel
    };

    let dataString = JSON.stringify(data, null, 2);
    if (window.appState.backupPassword) {
        const encryptedObject = await encryptData(dataString, window.appState.backupPassword);
        dataString = JSON.stringify(encryptedObject, null, 2);
    }

    const now = new Date();
    const timeStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    const filename = `backup_telegram_${timeStr}.json`;

    const blob = new Blob([dataString], { type: 'application/json;charset=utf-8;' });
    return { blob, filename, scopeLabel };
}

// 12.5.10 ปุ่มหลัก: สร้างไฟล์สำรองตามที่ตั้งค่าไว้แล้วส่งเข้า Telegram ทันที
async function executeBackupToTelegram() {
    if (document.getElementById('backup-telegram-bot-token')) {
        await saveBackupTelegramSettings(false);
    }

    const cfg = backupTelegramConfig;
    if (!cfg.tokenSet || !cfg.chatId) {
        showToast('❌ กรุณากรอก Bot Token และ Chat ID สำหรับสำรองข้อมูลก่อน', 'error');
        return;
    }

    const logBox = document.getElementById('backup-telegram-log');
    showToast('📦 กำลังเตรียมไฟล์สำรองข้อมูล...', 'warning');

    try {
        const { blob, filename, scopeLabel } = await buildBackupTelegramBlob(cfg);
        const chatIds = cfg.chatId.split(',').map(id => id.trim()).filter(id => id !== '');
        if (chatIds.length === 0) throw new Error('Chat ID ไม่ถูกต้อง');

        const caption = `💾 ไฟล์สำรองข้อมูล\n👤 ผู้ทำกิจกรรม: ${scopeLabel}\n🕐 ${getCurrentDateTimeThai()}`;

        let successCount = 0;
        let failCount = 0;
        const logs = [];

        const results = await sendTelegramFile('backup', 'document', blob, filename, chatIds, caption);
        results.forEach(r => {
            if (r.ok) {
                successCount++;
                logs.push(`✅ ${r.chatId} : สำเร็จ`);
            } else {
                failCount++;
                logs.push(`❌ ${r.chatId} : ${r.error}`);
            }
        });

        if (logBox) logBox.value = logs.join('\n') + `\n\nสำเร็จ ${successCount} ปลายทาง\nล้มเหลว ${failCount} ปลายทาง`;

        if (successCount > 0) {
            backupTelegramConfig.lastBackupDateTime = new Date().toISOString();
            saveToLocalStorage('backupTelegramConfig', backupTelegramConfig);
            saveTelegramConfigToCloud('backupTelegram', backupTelegramConfig);
            renderTelegramSettingsUI();
            showToast(`📤 สำรองข้อมูลสำเร็จ ${successCount}/${chatIds.length} ปลายทาง`, failCount > 0 ? 'warning' : 'success');
        } else {
            showToast(`❌ สำรองข้อมูลล้มเหลวทั้งหมด (${failCount} ปลายทาง)`, 'error');
        }
    } catch (error) {
        console.error('executeBackupToTelegram error:', error);
        showToast('❌ สำรองข้อมูลล้มเหลว: ' + error.message, 'error');
    }
}

// 12.5.11 ปุ่มในหน้าต่างสรุป: จับภาพสรุปที่กำลังแสดงอยู่ แล้วส่งเข้า Telegram ทันที
async function sendSummaryImageToTelegram() {
    if (!reportTelegramConfig.tokenSet || !reportTelegramConfig.chatId) {
        showToast('❌ กรุณาตั้งค่า Bot Token และ Chat ID สำหรับส่งสรุปก่อน (ในเมนู ⚙️ ตั้งค่าจัดการกิจกรรม หรือ 📊 สรุปกิจกรรม)', 'error');
        return;
    }

    const target = document.getElementById('modalBodyContent');
    if (!target) {
        showToast('ไม่พบเนื้อหาสรุปที่จะส่ง', 'error');
        return;
    }

    const sendBtn = document.getElementById('sendSummaryTelegramBtn');
    const originalText = sendBtn ? sendBtn.innerText : '📨 ส่งเข้า Telegram';
    if (sendBtn) {
        sendBtn.innerText = '⏳ กำลังส่ง...';
        sendBtn.disabled = true;
    }

    try {
        const canvas = await html2canvas(target, {
            scale: 4,
            useCORS: true,
            backgroundColor: '#FAFAD2',
            logging: false,
            onclone: (clonedDoc) => {
                const content = clonedDoc.getElementById('modalBodyContent');
                if (content) {
                    content.style.padding = '10px';
                    content.style.width = 'fit-content';
                    content.style.margin = '0 auto';
                }
            }
        });

        canvas.toBlob(async (blob) => {
            if (!blob) {
                showToast('เกิดข้อผิดพลาดในการสร้างรูปภาพ', 'error');
                resetSendBtn();
                return;
            }

            let photoName = `${buildSummaryImageFileName()}.png`;
            if (blob.size > 9 * 1024 * 1024) {
                // PNG ใหญ่เกินขีดจำกัดรูปของ Telegram (10MB) -> แปลงเป็น JPEG
                blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', 0.92));
                photoName = `${buildSummaryImageFileName()}.jpg`;
            }

            const chatIds = reportTelegramConfig.chatId.split(',').map(id => id.trim()).filter(id => id !== '');
            const caption = `📊 สรุปกิจกรรม\n🕐 ${getCurrentDateTimeThai()}`;

            let successCount = 0;
            let failCount = 0;

            try {
                const results = await sendTelegramFile('report', 'photo', blob, photoName, chatIds, caption);
                results.forEach(r => {
                    if (r.ok) successCount++;
                    else {
                        failCount++;
                        console.error('ส่งไม่สำเร็จ:', r.chatId, r.error);
                    }
                });
            } catch (err) {
                console.error('ส่งไม่สำเร็จ:', err);
                failCount = chatIds.length;
                showToast('ส่งไม่สำเร็จ: ' + err.message, 'error');
            }

            if (successCount > 0) {
                reportTelegramConfig.lastSentDateTime = new Date().toISOString();
                saveToLocalStorage('reportTelegramConfig', reportTelegramConfig);
                saveTelegramConfigToCloud('reportTelegram', reportTelegramConfig);
                renderTelegramSettingsUI();
                showToast(`📤 ส่งรูปสรุปเข้า Telegram สำเร็จ ${successCount}/${chatIds.length} ปลายทาง`, failCount > 0 ? 'warning' : 'success');
            } else {
                showToast('❌ ส่งรูปสรุปเข้า Telegram ล้มเหลวทั้งหมด', 'error');
            }

            resetSendBtn();
        }, 'image/png');

    } catch (error) {
        console.error('Error capturing/sending summary image:', error);
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
        resetSendBtn();
    }

    function resetSendBtn() {
        if (sendBtn) {
            sendBtn.innerText = originalText;
            sendBtn.disabled = false;
        }
    }
}

// =============================================
// 13. NOTIFICATION FUNCTIONS
// =============================================

function notifyActivitySaved(isUpdate = false) {
    const message = isUpdate ? 'อัปเดตกิจกรรมเรียบร้อยแล้ว' : 'บันทึกกิจกรรมใหม่เรียบร้อยแล้ว';
    showToast(message, 'success');
}

function notifyActivityDeleted() {
    showToast('ลบกิจกรรมเรียบร้อยแล้ว', 'success');
}

function notifyDataUpdated(dataType, action) {
    const messages = {
        'person': {
            'add': 'เพิ่มผู้ทำกิจกรรมเรียบร้อยแล้ว',
            'edit': 'แก้ไขผู้ทำกิจกรรมเรียบร้อยแล้ว',
            'delete': 'ลบผู้ทำกิจกรรมเรียบร้อยแล้ว',
            'reset': 'คืนค่าผู้ทำกิจกรรมเรียบร้อยแล้ว'
        },
        'activityType': {
            'add': 'เพิ่มประเภทกิจกรรมเรียบร้อยแล้ว',
            'edit': 'แก้ไขประเภทกิจกรรมเรียบร้อยแล้ว',
            'delete': 'ลบประเภทกิจกรรมเรียบร้อยแล้ว',
            'reset': 'คืนค่าประเภทกิจกรรมเรียบร้อยแล้ว'
        }
    };
    
    if (messages[dataType] && messages[dataType][action]) {
        showToast(messages[dataType][action], 'success');
    }
}

function notifyDataManagement(action) {
    const messages = {
        'backup': 'สำรองข้อมูลเรียบร้อยแล้ว',
        'restore': 'กู้คืนข้อมูลเรียบร้อยแล้ว',
        'clean': 'ทำความสะอาดข้อมูลเรียบร้อยแล้ว',
        'save': 'บันทึกข้อมูลชั่วคราวเรียบร้อยแล้ว',
        'export': 'ส่งออกข้อมูลเรียบร้อยแล้ว',
        'deleteByDate': 'ลบกิจกรรมตามวันที่เรียบร้อยแล้ว'
    };
    
    if (messages[action]) {
        showToast(messages[action], 'success');
    }
}

// =============================================
// 14. ACTIVITY FORM HANDLING (MODULAR SDK)
// =============================================

function handleActivityFormSubmit(event) {
    if (event) event.preventDefault();

    const user = window.auth.currentUser;
    if (!user) {
        showToast('กรุณาเข้าสู่ระบบก่อนบันทึกข้อมูล', 'error');
        return;
    }

    const activityDropdown = document.getElementById('activityTypeSelect');
    const personSelect = document.getElementById('personSelect');
    
    const activityName = activityDropdown ? activityDropdown.value : '';
    const person = personSelect ? personSelect.value : '';
    
    const date = document.getElementById('activity-date').value;
    const startTime = document.getElementById('start-time').value;
    const endTime = document.getElementById('end-time').value;
    const details = document.getElementById('activity-details').value;

    if (!person) {
        showToast('กรุณาเลือกผู้ทำกิจกรรม', 'warning');
        if(personSelect) personSelect.focus();
        return;
    }
    if (!activityName) {
        showToast('กรุณาเลือกประเภทกิจกรรม', 'warning');
        if(activityDropdown) activityDropdown.focus();
        return;
    }
    
    if (!date || !startTime || !endTime) {
        document.getElementById('activity-message').textContent = 'กรุณากรอกข้อมูลวันและเวลาให้ครบถ้วน';
        return;
    }

    const duration = calculateDuration(startTime, endTime);
    if (duration <= 0) {
        document.getElementById('activity-message').textContent = 'เวลาไม่ถูกต้อง (เวลาเริ่มต้องมาก่อนเวลาจบ)';
        return;
    }

    const baseActivityData = {
        activityName: activityName,
        person: person,
        date: date,
        startTime: startTime,
        endTime: endTime,
        details: details
    };

    const saveBtn = document.getElementById('save-activity-button');
    const updateBtn = document.getElementById('update-activity-button');

    // กันกดซ้ำระหว่างรอผลลัพธ์ และเปิดปุ่มคืน "ทั้งสองปุ่ม" เสมอ
    if (isSubmittingActivity) return;
    isSubmittingActivity = true;
    if (saveBtn) saveBtn.disabled = true;
    if (updateBtn) updateBtn.disabled = true;

    const releaseButtons = () => {
        isSubmittingActivity = false;
        if (saveBtn) saveBtn.disabled = false;
        if (updateBtn) updateBtn.disabled = false;
    };

    // Firestore จะ resolve promise ต่อเมื่อ server ตอบรับแล้วเท่านั้น
    // ถ้าสัญญาณมือถือช้า/หลุด ปุ่มจะค้างและดูเหมือนไม่ตอบสนอง
    // จึงตั้ง timeout ปลดล็อกปุ่ม (ข้อมูลยังถูกส่งอัตโนมัติเมื่อกลับมาออนไลน์)
    let settled = false;
    const slowTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        releaseButtons();
        showToast('สัญญาณอินเทอร์เน็ตช้า ระบบจะซิงค์ข้อมูลให้เมื่อเชื่อมต่อได้', 'warning');
        resetActivityForm();
    }, 8000);

    const onSuccess = (isUpdate, after) => {
        clearTimeout(slowTimer);
        if (settled) return;
        settled = true;
        notifyActivitySaved(isUpdate);
        resetActivityForm();
        releaseButtons();
        if (after) after();
    };
    const onError = (label, error) => {
        clearTimeout(slowTimer);
        console.error(label, error);
        if (settled) return;
        settled = true;
        releaseButtons();
        showToast(label + ': ' + (error && error.message ? error.message : error), 'error');
    };

    try {
        if (editingActivityId) {
            const updateData = {
                ...baseActivityData,
                updatedAt: new Date().toISOString(),
                updatedBy: user.email
            };
            saveEditedActivity(editingActivityId, updateData)
                .then(() => onSuccess(true))
                .catch((error) => onError('เกิดข้อผิดพลาดในการแก้ไข', error));
        } else {
            const partitionName = getActivityPartitionName(date);
            registerActivityPartition(partitionName);
            const activitiesRef = window.collection(window.db, partitionName);
            const createData = {
                ...baseActivityData,
                createdAt: new Date().toISOString(),
                createdBy: user.email,
                updatedAt: new Date().toISOString(),
                updatedBy: user.email
            };
            window.addDoc(activitiesRef, createData)
                .then(() => onSuccess(false, () => setTimeout(() => { autoSelectIfSingleOnce(); }, 100)))
                .catch((error) => onError('เกิดข้อผิดพลาดในการบันทึก', error));
        }
    } catch (error) {
        onError('เกิดข้อผิดพลาด', error);
    }
}

function resetActivityForm() {
    document.getElementById('activity-details').value = '';
    
    document.getElementById('save-activity-button').classList.remove('hidden');
    document.getElementById('update-activity-button').classList.add('hidden');
    document.getElementById('cancel-edit-activity-button').classList.add('hidden');
    
    setDefaultDateTime();
    
    document.getElementById('activity-message').textContent = '';
    
    editingActivityId = null;
    document.getElementById('save-activity-button').disabled = false;
    document.getElementById('update-activity-button').disabled = false;
}

function cancelEditActivity() {
    resetActivityForm();
}

// =============================================
// 15. AUTO SELECT FUNCTIONS
// =============================================

function autoSelectIfSingle() {
    console.log('🔍 กำลังตรวจสอบการเลือกอัตโนมัติ...');
    
    const allPersons = getFromLocalStorage('persons') || [];
    const personDropdown = document.getElementById('personSelect');
    
    if (!personDropdown) return;
    
    const realPersonOptions = Array.from(personDropdown.options).filter(opt => 
        opt.value !== ''
    );
    
    if (realPersonOptions.length === 1) {
        const selectedValue = realPersonOptions[0].value;
        personDropdown.value = selectedValue;
        console.log(`✅ เลือกผู้ทำกิจกรรมอัตโนมัติ: ${selectedValue}`);
        updateCurrentPersonDisplay();
    }
    
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];
    const activityTypeDropdown = document.getElementById('activityTypeSelect');
    
    if (!activityTypeDropdown) return;
    
    const realActivityTypeOptions = Array.from(activityTypeDropdown.options).filter(opt => 
        opt.value !== ''
    );
    
    if (realActivityTypeOptions.length === 1) {
        const selectedValue = realActivityTypeOptions[0].value;
        activityTypeDropdown.value = selectedValue;
        console.log(`✅ เลือกประเภทกิจกรรมอัตโนมัติ: ${selectedValue}`);
    }
}

function autoSelectIfSingleOnce() {
    if (autoSelectDone) return;
    autoSelectDone = true;
    autoSelectIfSingle();
}

// =============================================
// 16. DROPDOWN DISPLAY FUNCTIONS
// =============================================

function showSelectedValueDisplay(type, value) {
    const dropdown = document.getElementById(`${type}Select`);
    const wrapper = dropdown.closest('.select-wrapper');
    
    if (!wrapper) {
        console.error(`❌ ไม่พบ wrapper สำหรับ ${type}`);
        return;
    }
    
    const existingDisplay = wrapper.querySelector('.selected-value-display');
    if (existingDisplay) {
        existingDisplay.remove();
    }
    
    const displayElement = document.createElement('div');
    displayElement.className = 'selected-value-display';
    
    const typeLabel = type === 'person' ? '' : '';
    
    displayElement.innerHTML = `
        <div class="selected-value-container">
            <span class="selected-value-label">${typeLabel}</span>
            <span class="selected-value">${value}</span>
            <span class="selected-value-note"></span>
        </div>
    `;
    
    wrapper.insertBefore(displayElement, dropdown);
    wrapper.classList.add('hide-dropdown');
    
    console.log(`✅ แสดงค่าที่เลือกสำหรับ ${type}: ${value}`);
    
    if (type === 'person') {
        updateCurrentPersonDisplay();
    }
}

function showDropdown(type) {
    const dropdown = document.getElementById(`${type}Select`);
    const wrapper = dropdown.closest('.select-wrapper');
    
    if (!wrapper) return;
    
    const displayElement = wrapper.querySelector('.selected-value-display');
    if (displayElement) {
        displayElement.remove();
    }
    
    wrapper.classList.remove('hide-dropdown');
    
    console.log(`✅ แสดง dropdown ปกติสำหรับ ${type}`);
    
    if (type === 'person') {
        updateCurrentPersonDisplay();
    }
}

function resetAutoSelectionDisplay(type) {
    console.log(`🔄 รีเซ็ตการแสดงผลสำหรับ ${type}`);
    showDropdown(type);
    
    setTimeout(() => {
        autoSelectIfSingleOnce();
    }, 100);
}

// =============================================
// 17. PERSON DROPDOWN FUNCTIONS
// =============================================

function populatePersonDropdown(dropdownId, data = null) {
    const dropdown = document.getElementById(dropdownId);
    if (!dropdown) return;

    const allPersons = data || getFromLocalStorage('persons') || [];
    
    allPersons.sort((a, b) => a.name.localeCompare(b.name, 'th'));

    const selectedValue = dropdown.value;
    
    while (dropdown.options.length > 1) {
        dropdown.remove(1);
    }
    
    allPersons.forEach(person => {
        const option = document.createElement('option');
        option.value = person.name;
        option.textContent = person.name;
        dropdown.appendChild(option);
    });
    
    setTimeout(() => {
        autoSelectIfSingleOnce();
    }, 0);
    
    updateCurrentPersonDisplay();
    
    if (selectedValue && Array.from(dropdown.options).some(opt => opt.value === selectedValue)) {
        dropdown.value = selectedValue;
        updateCurrentPersonDisplay();
    }
}

// =============================================
// 18. ACTIVITY TYPE DROPDOWN FUNCTIONS
// =============================================

function populateActivityTypeDropdowns(dropdownId, data = null) {
    const dropdown = document.getElementById(dropdownId);
    if (!dropdown) return;

    const allActivityTypes = data || getFromLocalStorage('activityTypes') || [];
    
    allActivityTypes.sort((a, b) => a.name.localeCompare(b.name, 'th'));

    const selectedValue = dropdown.value;
    
    while (dropdown.options.length > 1) {
        dropdown.remove(1);
    }
    
    allActivityTypes.forEach(type => {
        const option = document.createElement('option');
        option.value = type.name;
        option.textContent = type.name;
        dropdown.appendChild(option);
    });
    
    setTimeout(() => {
        autoSelectIfSingleOnce();
    }, 0);
    
    if (selectedValue && Array.from(dropdown.options).some(opt => opt.value === selectedValue)) {
        dropdown.value = selectedValue;
    }
}

// =============================================
// 19. PERSON MANAGEMENT FUNCTIONS (MODULAR SDK)
// =============================================

function addPerson() {
    document.getElementById('personModalTitle').textContent = 'เพิ่มผู้ทำกิจกรรม';
    document.getElementById('modalPersonName').value = '';
    document.getElementById('personEditValue').value = '';
    document.getElementById('personModal').style.display = 'flex';
}

function editPerson() {
    const dropdown = document.getElementById('personSelect');
    const selectedValue = dropdown.value;
    
    if (!selectedValue) {
        alert('กรุณาเลือกผู้ทำกิจกรรมที่ต้องการแก้ไข');
        return;
    }
    
    document.getElementById('personModalTitle').textContent = 'แก้ไขผู้ทำกิจกรรม';
    document.getElementById('modalPersonName').value = selectedValue;
    document.getElementById('personEditValue').value = selectedValue;
    document.getElementById('personModal').style.display = 'flex';
}

function deletePerson(event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
    }
    
    console.log('🔄 เริ่มฟังก์ชันลบผู้ทำกิจกรรม');
    
    if (window.isDeletingPerson) {
        console.log('⏳ กำลังลบอยู่แล้ว กรุณารอสักครู่...');
        return;
    }
    
    window.isDeletingPerson = true;
    
    try {
        setTimeout(() => {
            performPersonDeletionProcess();
        }, 100);
    } catch (error) {
        console.error('❌ ข้อผิดพลาดในฟังก์ชันลบ:', error);
        window.isDeletingPerson = false;
    }
}

function performPersonDeletionProcess() {
    const dropdown = document.getElementById('personSelect');
    if (!dropdown) return;
    
    const selectedValue = dropdown.value;
    
    if (!selectedValue || selectedValue === '') {
        showToast('กรุณาเลือกผู้ทำกิจกรรมที่ต้องการลบ', 'warning');
        window.isDeletingPerson = false;
        return;
    }
    
    const activityCount = getActivityCountByPerson(selectedValue);
    showDeletionConfirmation(selectedValue, activityCount);
}

async function deleteRelatedActivitiesByField(fieldName, value) {
    console.log(`🗑️ กำลังลบกิจกรรมที่ ${fieldName} = "${value}"...`);
    
    const snapshot = await getActivityDocsByField(fieldName, value);

    if (snapshot.empty) return;

    let batch = window.writeBatch(window.db);
    let count = 0;
    let totalDeleted = 0;

    for (const doc of snapshot.docs) {
        batch.delete(doc.ref);
        count++;
        totalDeleted++;

        if (count === 400) {
            await batch.commit();
            batch = window.writeBatch(window.db);
            count = 0;
        }
    }

    if (count > 0) await batch.commit();
    console.log(`✅ ลบกิจกรรมที่เกี่ยวข้องสำเร็จ: ${totalDeleted} รายการ`);
}

function executePersonDeletion(personName, activityCount) {
    const user = window.auth.currentUser;
    if (!user) return;

    const configRef = window.doc(window.db, 'public_settings', 'config');

    window.runTransaction(window.db, async (transaction) => {
        const doc = await transaction.get(configRef);
        if (!doc.exists) throw "Config not found";

        let allPersons = doc.data().persons || [];
        const newPersons = allPersons.filter(p => p.name !== personName);
        
        transaction.update(configRef, { persons: newPersons });
    }).then(async () => {
        if (activityCount > 0) {
            await deleteRelatedActivitiesByField('person', personName);
        }

        showToast(`ลบ "${personName}" เรียบร้อย (Sync)`, 'success');
        window.isDeletingPerson = false;
        
        document.getElementById('personSelect').value = '';
        updateCurrentPersonDisplay();
        
    }).catch((error) => {
        console.error("Delete failed: ", error);
        showToast('ลบไม่สำเร็จ: ' + error, 'error');
        window.isDeletingPerson = false;
    });
}

function showDeletionConfirmation(personName, activityCount) {
    let message = `คุณแน่ใจว่าต้องการลบ "${personName}" ใช่หรือไม่?`;
    
    if (activityCount > 0) {
        message += `\n\n⚠️  คำเตือน: มีกิจกรรมที่ใช้ผู้ทำกิจกรรมนี้อยู่ ${activityCount} รายการ\n`;
        message += `กิจกรรมเหล่านี้จะถูกลบออกทั้งหมด!`;
    }
    
    console.log(`💬 ข้อความยืนยัน: ${message}`);
    
    const userConfirmed = confirm(message);
    
    if (userConfirmed) {
        console.log(`✅ ผู้ใช้ยืนยันการลบ "${personName}"`);
        executePersonDeletion(personName, activityCount);
    } else {
        console.log('❌ ผู้ใช้ยกเลิกการลบ');
        window.isDeletingPerson = false;
    }
}

async function updateHistoricalDataInFirebase(field, oldValue, newValue) {
    if (!oldValue || !newValue || oldValue === newValue) return;

    const user = window.auth.currentUser;
    if (!user) return;

    showToast(`⏳ กำลังอัปเดตข้อมูลย้อนหลัง จาก "${oldValue}" เป็น "${newValue}"...`, 'info');
    console.log(`🔄 Start updating history: ${field} | ${oldValue} -> ${newValue}`);

    try {
        const snapshot = await getActivityDocsByField(field, oldValue);

        if (snapshot.empty) {
            console.log("✅ ไม่พบข้อมูลเก่าที่ต้องแก้ไข");
            return;
        }

        const totalDocs = snapshot.size;
        console.log(`📊 พบข้อมูลต้องแก้ไข: ${totalDocs} รายการ`);

        const batchSize = 400;
        let batch = window.writeBatch(window.db);
        let count = 0;
        let batchCount = 0;

        for (const doc of snapshot.docs) {
            const docRef = doc.ref;
            
            const updateData = {};
            updateData[field] = newValue;
            updateData.updatedAt = new Date().toISOString();
            updateData.updatedBy = user.email;

            batch.update(docRef, updateData);
            count++;

            if (count >= batchSize) {
                await batch.commit();
                batchCount++;
                console.log(`🚀 Committed batch #${batchCount}`);
                batch = window.writeBatch(window.db);
                count = 0;
            }
        }

        if (count > 0) {
            await batch.commit();
            console.log(`🚀 Committed final batch`);
        }

        showToast(`✅ อัปเดตข้อมูลย้อนหลัง ${totalDocs} รายการ เรียบร้อยแล้ว`, 'success');

    } catch (error) {
        console.error("❌ Error updating historical data:", error);
        showToast('เกิดข้อผิดพลาดในการอัปเดตข้อมูลย้อนหลัง: ' + error.message, 'error');
    }
}

function savePerson(e) {
    if (e) e.preventDefault();
    
    const user = window.auth.currentUser;
    if (!user) {
        showToast('กรุณาเข้าสู่ระบบก่อน (Shared Mode)', 'error');
        return;
    }

    const personName = document.getElementById('modalPersonName').value.trim();
    const editValue = document.getElementById('personEditValue').value;
    
    if (!personName) {
        showToast('กรุณากรอกชื่อผู้ทำกิจกรรม', 'error');
        return;
    }

    const configRef = window.doc(window.db, 'public_settings', 'config');

    window.runTransaction(window.db, async (transaction) => {
        const doc = await transaction.get(configRef);
        if (!doc.exists) {
            throw "Document does not exist!";
        }

        let allPersons = doc.data().persons || [];
        let isUpdated = false;

        if (editValue) {
            const index = allPersons.findIndex(p => p.name === editValue);
            if (index !== -1) {
                allPersons[index].name = personName;
                isUpdated = true;
            }
        } else {
            if (allPersons.some(p => p.name === personName)) {
                throw "มีรายชื่อนี้อยู่แล้ว"; 
            }
            allPersons.push({ name: personName });
            isUpdated = true;
        }

        if (isUpdated) {
            transaction.update(configRef, { persons: allPersons });
        }
    }).then(() => {
        closePersonModal();
        
        if (editValue && editValue !== personName) {
            showToast('บันทึกชื่อเรียบร้อย กำลังซิงค์ข้อมูลย้อนหลัง...', 'success');
            updateHistoricalDataInFirebase('person', editValue, personName);
        } else {
            showToast(editValue ? 'แก้ไขชื่อเรียบร้อย' : 'เพิ่มผู้ทำกิจกรรมเรียบร้อย', 'success');
        }

        document.getElementById('modalPersonName').value = '';
        document.getElementById('personEditValue').value = '';

    }).catch((error) => {
        console.error("Transaction failed: ", error);
        if (error === "มีรายชื่อนี้อยู่แล้ว") {
            showToast('มีรายชื่อนี้อยู่แล้ว', 'warning');
        } else {
            showToast('บันทึกไม่สำเร็จ: ' + error, 'error');
        }
    });
}

function resetPerson() {
    if (!confirm('ยืนยันคืนค่าผู้ทำกิจกรรมเป็นค่าเริ่มต้น? (ข้อมูลปัจจุบันจะหายไป และมีผลกับทุกเครื่อง)')) {
        return;
    }
    
    const defaultPersons = [
        { name: 'พระอาจารย์' },
        { name: 'ลูกศิษย์' },
        { name: 'เด็กวัด' }
    ];
    
    const configRef = window.doc(window.db, 'public_settings', 'config');
    window.setDoc(configRef, {
        persons: defaultPersons
    }, { merge: true }).then(() => {
        showToast('คืนค่าผู้ทำกิจกรรมเรียบร้อยแล้ว', 'success');
        document.getElementById('personSelect').value = '';
    }).catch((error) => {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    });
}

// =============================================
// 20. ACTIVITY TYPE MANAGEMENT FUNCTIONS (MODULAR SDK)
// =============================================

function addActivityType() {
    document.getElementById('activityTypeModalTitle').textContent = 'เพิ่มประเภทกิจกรรม';
    document.getElementById('modalActivityTypeName').value = '';
    document.getElementById('activityTypeEditValue').value = '';
    document.getElementById('activityTypeModal').style.display = 'flex';
}

function editActivityType() {
    const dropdown = document.getElementById('activityTypeSelect');
    const selectedValue = dropdown.value;
    
    if (!selectedValue) {
        alert('กรุณาเลือกประเภทกิจกรรมที่ต้องการแก้ไข');
        return;
    }
    
    document.getElementById('activityTypeModalTitle').textContent = 'แก้ไขประเภทกิจกรรม';
    document.getElementById('modalActivityTypeName').value = selectedValue;
    document.getElementById('activityTypeEditValue').value = selectedValue;
    document.getElementById('activityTypeModal').style.display = 'flex';
}

function deleteActivityType() {
    const dropdown = document.getElementById('activityTypeSelect');
    const selectedValue = dropdown.value;
    
    if (!selectedValue) { 
        showToast('กรุณาเลือกประเภทที่ต้องการลบ', 'warning'); 
        return; 
    }
    
    const activityCount = getActivityCountByType(selectedValue);
    let message = `ยืนยันการลบประเภท "${selectedValue}"?`;
    
    if (activityCount > 0) {
        message += `\n\n⚠️ มีกิจกรรมที่ใช้ประเภทนี้อยู่ ${activityCount} รายการ\nกิจกรรมเหล่านี้จะถูกลบออกทั้งหมด!`;
    }

    if (!confirm(message)) return;

    const user = window.auth.currentUser;
    if (!user) return;

    const configRef = window.doc(window.db, 'public_settings', 'config');

    window.runTransaction(window.db, async (transaction) => {
        const doc = await transaction.get(configRef);
        if (!doc.exists) throw "Config not found";
        let allTypes = doc.data().activityTypes || [];
        const newTypes = allTypes.filter(t => t.name !== selectedValue);
        transaction.update(configRef, { activityTypes: newTypes });
    }).then(async () => {
        if (activityCount > 0) {
            await deleteRelatedActivitiesByField('activityName', selectedValue);
        }
        
        showToast(`ลบประเภท "${selectedValue}" เรียบร้อย`, 'success');
        dropdown.value = '';
        
    }).catch((error) => {
        showToast('ลบไม่สำเร็จ: ' + error, 'error');
    });
}

function resetActivityType() {
    if (!confirm('ยืนยันคืนค่าประเภทกิจกรรมเป็นค่าเริ่มต้น? (ข้อมูลปัจจุบันจะหายไป และมีผลกับทุกเครื่อง)')) {
        return;
    }
    
    const defaultActivityTypes = [
        { name: 'นั่งสมาธิ' },
        { name: 'เดินจงกรม' },
        { name: 'สวดมนต์' }
    ];
    
    const configRef = window.doc(window.db, 'public_settings', 'config');
    window.setDoc(configRef, {
        activityTypes: defaultActivityTypes
    }, { merge: true }).then(() => {
        showToast('คืนค่าประเภทกิจกรรมเรียบร้อยแล้ว', 'success');
        document.getElementById('activityTypeSelect').value = '';
    }).catch((error) => {
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    });
}

function saveActivityType(e) {
    if (e) e.preventDefault();
    
    const user = window.auth.currentUser;
    if (!user) { showToast('กรุณาเข้าสู่ระบบ', 'error'); return; }

    const activityTypeName = document.getElementById('modalActivityTypeName').value.trim();
    const editValue = document.getElementById('activityTypeEditValue').value;
    
    if (!activityTypeName) { showToast('กรุณากรอกชื่อประเภท', 'error'); return; }

    const configRef = window.doc(window.db, 'public_settings', 'config');

    window.runTransaction(window.db, async (transaction) => {
        const doc = await transaction.get(configRef);
        if (!doc.exists) throw "Config not found";

        let allTypes = doc.data().activityTypes || [];
        let isUpdated = false;

        if (editValue) {
            const index = allTypes.findIndex(t => t.name === editValue);
            if (index !== -1) {
                allTypes[index].name = activityTypeName;
                isUpdated = true;
            }
        } else {
            if (allTypes.some(t => t.name === activityTypeName)) throw "มีประเภทนี้อยู่แล้ว";
            allTypes.push({ name: activityTypeName });
            isUpdated = true;
        }

        if (isUpdated) {
            transaction.update(configRef, { activityTypes: allTypes });
        }
    }).then(() => {
        closeActivityTypeModal();

        if (editValue && editValue !== activityTypeName) {
            showToast('บันทึกประเภทกิจกรรมเรียบร้อย กำลังซิงค์ข้อมูลย้อนหลัง...', 'success');
            updateHistoricalDataInFirebase('activityName', editValue, activityTypeName);
        } else {
            showToast('บันทึกประเภทกิจกรรมเรียบร้อย', 'success');
        }
        
        document.getElementById('modalActivityTypeName').value = '';
        document.getElementById('activityTypeEditValue').value = '';

    }).catch((error) => {
        if (error === "มีประเภทนี้อยู่แล้ว") showToast(error, 'warning');
        else showToast('เกิดข้อผิดพลาด: ' + error, 'error');
    });
}

// =============================================
// 21. MODAL CLOSE FUNCTIONS
// =============================================

function closePersonModal() {
    document.getElementById('personModal').style.display = 'none';
}

function closeActivityTypeModal() {
    document.getElementById('activityTypeModal').style.display = 'none';
}

// =============================================
// 22. MANAGEMENT ACTIONS TOGGLE
// =============================================

function toggleManagementActions(event, actionsId) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }
    const actions = document.getElementById(actionsId);
    if (!actions) {
        console.error(`❌ ไม่พบ element: ${actionsId}`);
        return;
    }

    if (actions.style.display === 'flex') {
        actions.style.display = 'none';
    } else {
        const allActions = document.querySelectorAll('.management-actions');
        allActions.forEach(action => action.style.display = 'none');
        actions.style.display = 'flex';

        if (window.innerWidth <= 768) {
            setTimeout(() => {
                actions.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }, 100);
        }
    }
}

// =============================================
// 23. LOAD AND DISPLAY ACTIVITIES
// =============================================

function loadUserActivities() {
    const activitiesData = window.activities || window.appState.activities || [];
    
    const tbody = document.getElementById('activityBody');
    if (!tbody) return;
    
    tbody.innerHTML = '';
    
    if (activitiesData.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = `<td colspan="7" style="text-align: center; padding: 20px;">ไม่มีกิจกรรมที่บันทึกไว้</td>`;
        tbody.appendChild(row);
        return;
    }
    
    const sortedActivities = [...activitiesData].sort((a, b) => {
        const dateCompare = b.date.localeCompare(a.date);
        if (dateCompare !== 0) return dateCompare;
        return b.startTime.localeCompare(a.startTime);
    });
    
    sortedActivities.forEach((activity) => {
        const row = document.createElement('tr');
        
        const duration = calculateDuration(activity.startTime, activity.endTime);
        const formattedDuration = formatDuration(duration);
        const displayDate = formatDateForDisplay(activity.date);

        let userLogHTML = '';
        if (activity.createdBy) {
            userLogHTML += `<div style="font-size: 0.7rem; color: #888; margin-top: 6px; border-top: 1px dotted #ddd; padding-top: 2px;">`;
            
            userLogHTML += `📥 สร้าง: <b>${formatUserEmail(activity.createdBy)}</b>`;
            
            if (activity.updatedBy && activity.updatedBy !== activity.createdBy) {
                userLogHTML += `<br>✏️ แก้ไข: <b>${formatUserEmail(activity.updatedBy)}</b>`;
            } else if (activity.updatedBy) {
                 userLogHTML += ` (อัปเดตล่าสุด)`;
            }
            userLogHTML += `</div>`;
        }

        row.innerHTML = `
            <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">${displayDate}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">${activity.startTime} - ${activity.endTime}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">${activity.person}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">${activity.activityName}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">${formattedDuration}</td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: left;">
                ${activity.details || '-'}
                ${userLogHTML} </td>
            <td style="padding: 8px; border: 1px solid #ddd; text-align: center;">
                <button onclick="editActivity('${activity.id}')" style="background-color: #ffc107; color: black; margin: 2px; border-radius: 4px; padding: 4px 8px; cursor: pointer; border: 1px solid #d39e00;">แก้ไข</button>
                <button onclick="deleteActivity('${activity.id}')" style="background-color: #dc3545; color: white; margin: 2px; border-radius: 4px; padding: 4px 8px; cursor: pointer; border: 1px solid #bd2130;">ลบ</button>
            </td>
        `;
        
        tbody.appendChild(row);
    });
    
    console.log(`✅ อัปเดตตารางกิจกรรมเรียบร้อย (${sortedActivities.length} รายการ)`);
}

// =============================================
// 24. ACTIVITY EDIT AND DELETE FUNCTIONS (MODULAR SDK)
// =============================================

function editActivity(activityId) {
    const allActivities = window.activities || window.appState.activities || [];
    const activity = allActivities.find(a => a.id === activityId);
    
    if (!activity) return;
    
    document.getElementById('personSelect').value = activity.person;
    document.getElementById('activityTypeSelect').value = activity.activityName;
    document.getElementById('activity-date').value = activity.date;
    document.getElementById('start-time').value = activity.startTime;
    document.getElementById('end-time').value = activity.endTime;
    document.getElementById('activity-details').value = activity.details || '';
    
    const duration = calculateDuration(activity.startTime, activity.endTime);
    const durationHours = Math.floor(duration / 60);
    const durationMinutes = duration % 60;
    
    document.getElementById('duration-hours').value = durationHours;
    document.getElementById('duration-minutes').value = durationMinutes;
    
    document.getElementById('save-activity-button').classList.add('hidden');
    document.getElementById('update-activity-button').classList.remove('hidden');
    document.getElementById('cancel-edit-activity-button').classList.remove('hidden');
    document.getElementById('update-activity-button').disabled = false;
    
    editingActivityId = activityId;
    
    document.getElementById('add-activity-section').scrollIntoView({ behavior: 'smooth' });
}

function deleteActivity(activityId) {
    if (!confirm('คุณแน่ใจว่าต้องการลบกิจกรรมนี้? (ข้อมูลจะหายไปสำหรับทุกคน)')) {
        return;
    }

    const user = window.auth.currentUser;
    if (!user) {
        showToast('กรุณาเข้าสู่ระบบก่อนทำรายการ', 'error');
        return;
    }

    const docRef = getActivityDocRef(activityId);
    window.deleteDoc(docRef)
        .then(() => {
            notifyActivityDeleted();
        })
        .catch((error) => {
            console.error("Error removing document: ", error);
            showToast('ลบกิจกรรมไม่สำเร็จ: ' + error.message, 'error');
        });
}

// =============================================
// 25. USAGE CHECK AND COUNT FUNCTIONS
// =============================================

function checkPersonUsage(personName) {
    const allActivities = window.activities || window.appState.activities || [];
    return allActivities.some(activity => activity.person === personName);
}

function checkActivityTypeUsage(activityTypeName) {
    const allActivities = window.activities || window.appState.activities || [];
    return allActivities.some(activity => activity.activityName === activityTypeName);
}

function getActivityCountByPerson(personName) {
    const allActivities = window.activities || window.appState.activities || [];
    const count = allActivities.filter(activity => activity.person === personName).length;
    console.log(`🔢 นับกิจกรรมสำหรับ "${personName}": ${count} รายการ`);
    return count;
}

function getActivityCountByType(activityTypeName) {
    const allActivities = window.activities || window.appState.activities || [];
    return allActivities.filter(activity => activity.activityName === activityTypeName).length;
}

// =============================================
// 26. ENCRYPTION FUNCTIONS
// =============================================

function arrayBufferToBase64(buffer) { 
    let binary = ''; 
    const bytes = new Uint8Array(buffer); 
    const len = bytes.byteLength; 
    for (let i = 0; i < len; i++) { 
        binary += String.fromCharCode(bytes[i]); 
    } 
    return window.btoa(binary); 
}

function base64ToArrayBuffer(base64) { 
    const binary_string = window.atob(base64); 
    const len = binary_string.length; 
    const bytes = new Uint8Array(len); 
    for (let i = 0; i < len; i++) { 
        bytes[i] = binary_string.charCodeAt(i); 
    } 
    return bytes.buffer; 
}

async function deriveKey(password, salt) { 
    const enc = new TextEncoder(); 
    const keyMaterial = await window.crypto.subtle.importKey('raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveKey']); 
    return window.crypto.subtle.deriveKey({ 
        "name": 'PBKDF2', 
        salt: salt, 
        "iterations": 100000, 
        "hash": 'SHA-256' 
    }, keyMaterial, { 
        "name": 'AES-GCM', 
        "length": 256 
    }, true, [ "encrypt", "decrypt" ] ); 
}

async function encryptData(dataString, password) { 
    const salt = window.crypto.getRandomValues(new Uint8Array(16)); 
    const iv = window.crypto.getRandomValues(new Uint8Array(12)); 
    const key = await deriveKey(password, salt); 
    const enc = new TextEncoder(); 
    const encodedData = enc.encode(dataString); 
    const encryptedContent = await window.crypto.subtle.encrypt({ 
        name: 'AES-GCM', 
        iv: iv 
    }, key, encodedData); 
    return { 
        isEncrypted: true, 
        salt: arrayBufferToBase64(salt), 
        iv: arrayBufferToBase64(iv), 
        encryptedData: arrayBufferToBase64(encryptedContent) 
    }; 
}

async function decryptData(encryptedPayload, password) { 
    try { 
        const salt = base64ToArrayBuffer(encryptedPayload.salt); 
        const iv = base64ToArrayBuffer(encryptedPayload.iv); 
        const data = base64ToArrayBuffer(encryptedPayload.encryptedData); 
        const key = await deriveKey(password, salt); 
        const decryptedContent = await window.crypto.subtle.decrypt({ 
            name: 'AES-GCM', 
            iv: iv 
        }, key, data); 
        const dec = new TextDecoder(); 
        return dec.decode(decryptedContent); 
    } catch (e) { 
        console.error("Decryption failed:", e); 
        return null; 
    } 
}

// =============================================
// 27. BACKUP PASSWORD MANAGEMENT (MODULAR SDK)
// =============================================

function saveBackupPassword(e) {
    if (e) e.preventDefault();
    
    const newPassword = document.getElementById('backup-password').value;
    const confirmPassword = document.getElementById('backup-password-confirm').value;
    
    if (!newPassword) {
        clearBackupPassword();
        return;
    }
    
    if (newPassword !== confirmPassword) {
        alert('รหัสผ่านไม่ตรงกัน กรุณากรอกใหม่อีกครั้ง');
        return;
    }
    
    if (newPassword.length < 4) {
        alert('รหัสผ่านต้องมีความยาวอย่างน้อย 4 ตัวอักษร');
        return;
    }
    
    window.appState.backupPassword = newPassword;
    saveToLocalStorage('backupPassword', newPassword);
    
    const user = window.auth.currentUser;
    if (user) {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        window.setDoc(configRef, { backupPassword: newPassword }, { merge: true })
            .then(() => {
                console.log("✅ Sync รหัสผ่านขึ้น Firebase เรียบร้อย");
            })
            .catch((error) => {
                console.error("❌ Error updating password: ", error);
                showToast('เกิดข้อผิดพลาดในการซิงค์รหัสผ่านออนไลน์', 'error');
            });
    }

    showToast('บันทึกรหัสผ่านสำรองข้อมูลเรียบร้อยแล้ว', 'success');
    
    document.getElementById('backup-password').value = '';
    document.getElementById('backup-password-confirm').value = '';
    
    renderBackupPasswordStatus();
}

function clearBackupPassword() {
    if (window.event && window.event.type === 'click') {
        if (!confirm('คุณแน่ใจว่าต้องการลบรหัสผ่านสำรองข้อมูล?')) {
            return;
        }
    }
    
    window.appState.backupPassword = null;
    saveToLocalStorage('backupPassword', null);
    
    const user = window.auth.currentUser;
    if (user) {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        window.updateDoc(configRef, {
            backupPassword: window.deleteField()
        })
        .then(() => {
            console.log("✅ ลบรหัสผ่านออกจาก Firebase เรียบร้อย");
        })
        .catch((error) => {
            console.error("❌ Error removing password: ", error);
        });
    }

    showToast('ลบรหัสผ่านสำรองข้อมูลเรียบร้อยแล้ว', 'success');
    renderBackupPasswordStatus();
    
    const backupPwdInput = document.getElementById('backup-password');
    const backupPwdConfirm = document.getElementById('backup-password-confirm');
    if (backupPwdInput) backupPwdInput.value = '';
    if (backupPwdConfirm) backupPwdConfirm.value = '';
}

// =============================================
// 28. PASSWORD VISIBILITY TOGGLE
// =============================================

function togglePasswordVisibility(inputId, toggleId) {
    const passwordInput = document.getElementById(inputId);
    const toggleIcon = document.getElementById(toggleId);
    
    if (passwordInput.type === 'password') {
        passwordInput.type = 'text';
        toggleIcon.textContent = '🙈';
    } else {
        passwordInput.type = 'password';
        toggleIcon.textContent = '👁️';
    }
}

// =============================================
// 28.9 CARRY-FORWARD (ตัดยอด) SUMMARY SYSTEM
// =============================================
// แนวคิด: เหมือนบัญชีรายรับ-รายจ่ายที่มี "ยอดยกมา"
// เมื่อทำการตัดยอด (คงรายละเอียดกิจกรรมไว้แค่ N วันล่าสุด) ระบบจะ:
//   1) รวมยอดของกิจกรรมเก่าที่จะถูกลบ เก็บสะสมไว้ใน carryForwardStats
//   2) ลบรายละเอียดกิจกรรมเก่าออกจากระบบจริง (Firestore + Local)
//   3) เวลาดูสรุปผลรวม (all-time / brief-summary) ระบบจะนำยอดยกมา
//      มาบวกรวมกับรายละเอียดที่เหลืออยู่ ทำให้ยอดสรุปยังถูกต้องครบถ้วน
//      แม้รายละเอียดจะเหลือแค่ไม่กี่วันก็ตาม (เหมือนยอดสรุปในรูปตัวอย่าง)
// =============================================

function getDefaultCarryForwardStats() {
    return {
        earliestDateEver: null,      // วันที่แรกสุดที่เคยมีกิจกรรม (คงที่ตลอดไป)
        cutoffDate: null,            // วันสุดท้ายของช่วงที่ถูกตัดยอดไปแล้ว (ขอบเขตยอดยกมา)
        totalDurationMinutes: 0,     // เวลารวมสะสม (นาที) ของกิจกรรมที่ถูกตัดยอด
        daysWithActivityCount: 0,    // จำนวนวันที่มีกิจกรรม สะสมของส่วนที่ถูกตัดยอด
        byActivityType: {},          // { ชื่อประเภทกิจกรรม: นาทีรวม }
        byPerson: {},                // { ชื่อคน: { totalDurationMinutes, daysWithActivityCount, byActivityType } }
        lastCutoffAt: null,          // เวลาที่ทำการตัดยอดล่าสุด (ISO string)
        cutoffCount: 0,              // จำนวนครั้งที่เคยตัดยอด
        origin: null                 // ที่มาของยอดยกมา { source, verified, at } ใช้ให้ปุ่มล้างยอดตัดสินใจอย่างระมัดระวัง
    };
}

function loadCarryForwardStatsFromLocal() {
    const saved = getFromLocalStorage('carryForwardStats');
    carryForwardStats = saved ? { ...getDefaultCarryForwardStats(), ...saved } : getDefaultCarryForwardStats();
}

function saveCarryForwardStatsLocal() {
    saveToLocalStorage('carryForwardStats', carryForwardStats);
}

async function saveCarryForwardStatsToCloud() {
    try {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        // mergeFields = เขียนทับฟิลด์นี้ทั้งก้อน (merge:true เฉยๆ จะรวม map ซ้อนกัน ทำให้ประเภท/คนที่ไม่มีแล้วยังค้างใน Cloud)
        await window.setDoc(configRef, { carryForwardStats: carryForwardStats }, { mergeFields: ['carryForwardStats'] });
    } catch (error) {
        console.error('❌ บันทึกยอดยกมาไป Cloud ไม่สำเร็จ:', error);
    }
}

// เลขเวอร์ชันสคริปต์ (ใช้เช็กว่าเบราว์เซอร์กำลังรันไฟล์ใหม่จริงหรือยังติดแคชไฟล์เก่า) แสดงในหน้าสถานะยอดยกมา
const APP_SCRIPT_VERSION = 'cf-2026-09-29-v11-accounts';
console.log('📌 script.js version:', APP_SCRIPT_VERSION);

// ป้ายบอกที่มาของยอดยกมา
const CARRY_FORWARD_SOURCE_LABELS = {
    carry_forward_backup: 'กู้คืนจากไฟล์สำรองแบบยกยอด',
    backup_restore: 'กู้คืนจากไฟล์สำรอง',
    cutoff: 'ตัดยอดในแอป (มีไฟล์สำรองก่อนตัดยอด)',
    reconciled: 'ปรับยอดอัตโนมัติให้ไม่ซ้ำกับรายละเอียดที่กู้คืน'
};

// ลายนิ้วมือของตัวเลขยอดยกมา (ไม่รวม origin) ใช้เช็กว่ายอดถูกแก้ไขหลังจากมาจากแหล่งที่เชื่อถือได้หรือไม่
function carryForwardFingerprint(stats) {
    const persons = Object.keys(stats.byPerson || {}).sort().map(p =>
        [p, stats.byPerson[p].totalDurationMinutes || 0, stats.byPerson[p].daysWithActivityCount || 0]);
    return JSON.stringify([stats.earliestDateEver, stats.cutoffDate,
        stats.totalDurationMinutes || 0, stats.daysWithActivityCount || 0, persons]);
}

// บันทึกว่ายอดนี้มาจากแหล่งที่เชื่อถือได้ (ไฟล์สำรอง/ตัดยอดในแอป) + เก็บสำเนา "ยอดที่ตรวจสอบแล้วล่าสุด" ไว้
function markCarryForwardOrigin(stats, source) {
    stats.origin = { source, verified: true, at: new Date().toISOString(), fingerprint: carryForwardFingerprint(stats) };
    try {
        saveToLocalStorage('carryForwardStatsTrusted', {
            savedAt: stats.origin.at,
            stats: JSON.parse(JSON.stringify(stats))
        });
    } catch (e) {
        console.warn('เก็บสำเนายอดที่ตรวจสอบแล้วไม่สำเร็จ:', e);
    }
}

// ยอดยกมาที่ "ห้ามล้าง": มาจากแหล่งที่เชื่อถือได้ + ยังตรงกับตอนที่มา (ถ้ามีลายนิ้วมือ) + ไม่พบความผิดปกติ
function isCarryForwardProtected(stats, diag) {
    if (!stats || !stats.origin || !stats.origin.verified) return false;
    if (diag && diag.issues.length > 0) return false;   // มีข้อสังเกต (เช่น รายละเอียดซ้อนกับยอดยกมา) = ยังไม่ถือว่าปลอดภัย
    if (stats.origin.fingerprint && stats.origin.fingerprint !== carryForwardFingerprint(stats)) return false;
    return true;
}

function describeCarryForwardOrigin(stats) {
    if (!stats || !stats.origin || !stats.origin.source) return 'ไม่ทราบที่มา (ข้อมูลรุ่นเก่า)';
    const label = CARRY_FORWARD_SOURCE_LABELS[stats.origin.source] || stats.origin.source;
    const when = stats.origin.at ? ' เมื่อ ' + formatThaiDateTimeFromISO(stats.origin.at) : '';
    return label + when;
}

function renderCarryForwardStatus() {
    const el = document.getElementById('carryforward-status');
    if (!el) return;

    if (!carryForwardStats || !carryForwardStats.earliestDateEver) {
        el.innerHTML = '📌 ยังไม่เคยทำการตัดยอดข้อมูล (รายละเอียดกิจกรรมทั้งหมดยังอยู่ครบ)' +
            `<br><span style="font-size:0.85em; color:#999;">เวอร์ชันสคริปต์: ${APP_SCRIPT_VERSION}</span>`;
        el.style.color = '#555';
        return;
    }

    el.innerHTML = `📦 มียอดยกมาตั้งแต่วันที่ <b>${formatDateForDisplay(carryForwardStats.earliestDateEver)}</b> ` +
        `ถึงวันที่ <b>${formatDateForDisplay(carryForwardStats.cutoffDate)}</b><br>` +
        `รวม <b>${carryForwardStats.daysWithActivityCount}</b> วันที่มีกิจกรรม, ` +
        `เวลารวม <b>${formatDuration(carryForwardStats.totalDurationMinutes)}</b> ` +
        `(ตัดยอดแล้ว ${carryForwardStats.cutoffCount} ครั้ง)` +
        `<br><span style="font-size:0.9em; color:#666;">ที่มา: ${describeCarryForwardOrigin(carryForwardStats)}</span>` +
        `<br><span style="font-size:0.85em; color:#999;">เวอร์ชันสคริปต์: ${APP_SCRIPT_VERSION}</span>`;
    el.style.color = '#0056b3';
}

// 🔍 ตรวจสุขภาพของยอดยกมา: หาความผิดปกติที่ "เป็นไปไม่ได้จริง" (ไม่ใช่แค่ดูว่ามียอดยกมาหรือเปล่า)
// level 'error'   = ตัวเลขขัดแย้งกันเอง/เป็นไปไม่ได้ → ยอดน่าจะเพี้ยนจริง
// level 'warning' = มีข้อสังเกต (เช่น มีรายละเอียดซ้อนกับช่วงที่ยกยอดไปแล้ว) แต่ยังไม่แน่ว่าผิด
function diagnoseCarryForwardStats(stats, activities) {
    const result = { empty: false, issues: [] };
    if (!stats || !stats.earliestDateEver) {
        result.empty = true;
        return result;
    }
    const add = (level, text) => result.issues.push({ level, text });

    const days = stats.daysWithActivityCount || 0;
    const total = stats.totalDurationMinutes || 0;
    const persons = Object.keys(stats.byPerson || {});
    const personCount = Math.max(1, persons.length);

    if (stats.cutoffDate) {
        const span = Math.floor((new Date(stats.cutoffDate) - new Date(stats.earliestDateEver)) / 86400000) + 1;
        if (days > span) {
            add('error', `จำนวนวันที่มีกิจกรรม (${days} วัน) มากกว่าจำนวนวันจริงในช่วง ${formatDateForDisplay(stats.earliestDateEver)} - ${formatDateForDisplay(stats.cutoffDate)} (${span} วัน)`);
        }
        if (span > 0 && total > span * 1440 * personCount) {
            add('error', `เวลารวมยกมา (${formatDuration(total)}) มากกว่าที่เป็นไปได้ในช่วงวันดังกล่าว`);
        }
    }

    const sumTypes = Object.values(stats.byActivityType || {}).reduce((a, b) => a + b, 0);
    if (Math.abs(sumTypes - total) > 1) {
        add('error', `ผลรวมแยกตามประเภท (${formatDuration(sumTypes)}) ไม่เท่ากับเวลารวม (${formatDuration(total)})`);
    }
    if (persons.length > 0) {
        const sumPersons = persons.reduce((a, p) => a + (stats.byPerson[p].totalDurationMinutes || 0), 0);
        if (Math.abs(sumPersons - total) > 1) {
            add('error', `ผลรวมแยกตามคน (${formatDuration(sumPersons)}) ไม่เท่ากับเวลารวม (${formatDuration(total)})`);
        }
        persons.forEach(p => {
            if ((stats.byPerson[p].daysWithActivityCount || 0) > days) {
                add('error', `จำนวนวันของ "${p}" มากกว่าจำนวนวันรวมของทุกคน`);
            }
        });
    }

    if (stats.cutoffDate && Array.isArray(activities)) {
        const overlap = activities.filter(a => a && a.date && a.date <= stats.cutoffDate &&
            calculateDuration(a.startTime, a.endTime) >= 5);
        if (overlap.length > 0) {
            add('warning', `ยังมีรายละเอียดกิจกรรม ${overlap.length} รายการที่วันที่อยู่ในช่วงที่ยกยอดไปแล้ว (ถึง ${formatDateForDisplay(stats.cutoffDate)}) ` +
                `อาจถูกนับซ้ำ (เช่น นำเข้าไฟล์สำรองเต็มทับหลังยกยอด) หรืออาจเป็นกิจกรรมที่เพิ่มย้อนหลังจริงก็ได้`);
        }
    }
    return result;
}

function formatCarryForwardIssues(diag) {
    return diag.issues.map(i => (i.level === 'error' ? '❌ ' : '⚠️ ') + i.text).join('\n');
}

// ปุ่ม "ตรวจสอบยอดยกมา" (ดูอย่างเดียว ไม่แก้ไขอะไร)
function inspectCarryForwardStats() {
    const diag = diagnoseCarryForwardStats(carryForwardStats, window.activities || getFromLocalStorage('activities') || []);
    if (diag.empty) {
        alert('📌 ยังไม่มียอดยกมา (รายละเอียดกิจกรรมทั้งหมดยังอยู่ครบ)');
        return;
    }
    const head =
        `📦 ยอดยกมา: ${formatDateForDisplay(carryForwardStats.earliestDateEver)} ถึง ${formatDateForDisplay(carryForwardStats.cutoffDate)}\n` +
        `• ${carryForwardStats.daysWithActivityCount} วันที่มีกิจกรรม, เวลารวม ${formatDuration(carryForwardStats.totalDurationMinutes)}\n` +
        `• ที่มา: ${describeCarryForwardOrigin(carryForwardStats)}\n` +
        `• เวอร์ชันสคริปต์: ${APP_SCRIPT_VERSION}\n\n`;
    alert(head + (diag.issues.length === 0
        ? '✅ ตรวจสอบแล้ว ไม่พบความผิดปกติ ไม่ควรล้างยอดนี้'
        : 'พบข้อสังเกต:\n' + formatCarryForwardIssues(diag) + '\n\n💡 กด "🔧 ปรับยอดให้ไม่ซ้ำ" เพื่อหักส่วนที่ซ้อนกับรายละเอียดอัตโนมัติ') +
        (isCarryForwardProtected(carryForwardStats, diag) ? '\n\n🛡️ ยอดนี้ได้รับการป้องกัน (ปุ่มล้างจะไม่ล้างให้)' : ''));
}

function downloadCarryForwardStatsFile(stats, label) {
    try {
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
        const blob = new Blob([JSON.stringify({ appName: 'บันทึกกิจกรรมประจำวัน', type: 'carryForwardStats', savedAt: now.toISOString(), stats }, null, 2)],
            { type: 'application/json' });
        downloadBlobFile(blob, `${label}_${stamp}.json`);
    } catch (e) {
        console.warn('ดาวน์โหลดไฟล์ยอดยกมาไม่สำเร็จ:', e);
    }
}

// =============================================
// 🔧 ปรับยอดยกมาให้ไม่ซ้ำกับรายละเอียดที่กู้คืนเข้ามา (กันนับซ้ำ)
// =============================================
// หลักการ: ยอดยกมา = ผลรวมของกิจกรรมที่ "ไม่มีรายละเอียดอยู่ในระบบแล้ว"
// ถ้ากู้คืนรายละเอียดของช่วงที่เคยยกยอดไปแล้วกลับเข้ามา (เช่น โหลดไฟล์สำรองก่อนตัดยอด) ต้องหักส่วนนั้นออกจากยอดยกมา
// ไม่งั้นจะนับซ้ำ (ยอดรวมเกิน/วันที่ไม่มีกิจกรรมติดลบ)

// หักยอด c ออกจากยอดยกมา stats คืน { ok, stats } (ok=false ถ้าหักแล้วติดลบ = ไม่ใช่ชุดข้อมูลเดียวกัน จึงไม่ปรับให้)
function subtractCarryContribution(stats, c) {
    const EPS = 0.001;
    const out = JSON.parse(JSON.stringify(stats));
    const fail = { ok: false, stats: null };

    out.totalDurationMinutes = (out.totalDurationMinutes || 0) - (c.totalDurationMinutes || 0);
    out.daysWithActivityCount = (out.daysWithActivityCount || 0) - (c.daysWithActivityCount || 0);
    if (out.totalDurationMinutes < -EPS || out.daysWithActivityCount < 0) return fail;

    for (const [t, m] of Object.entries(c.byActivityType || {})) {
        const left = ((out.byActivityType || {})[t] || 0) - m;
        if (left < -EPS) return fail;
        if (left <= EPS) delete out.byActivityType[t]; else out.byActivityType[t] = left;
    }
    for (const [p, cp] of Object.entries(c.byPerson || {})) {
        const op = (out.byPerson || {})[p];
        if (!op) return fail;
        op.totalDurationMinutes = (op.totalDurationMinutes || 0) - cp.totalDurationMinutes;
        op.daysWithActivityCount = (op.daysWithActivityCount || 0) - cp.daysWithActivityCount;
        if (op.totalDurationMinutes < -EPS || op.daysWithActivityCount < 0) return fail;
        for (const [t, m] of Object.entries(cp.byActivityType || {})) {
            const left = ((op.byActivityType || {})[t] || 0) - m;
            if (left < -EPS) return fail;
            if (left <= EPS) delete op.byActivityType[t]; else op.byActivityType[t] = left;
        }
        if (op.totalDurationMinutes <= EPS && op.daysWithActivityCount === 0) delete out.byPerson[p];
    }
    if (out.totalDurationMinutes < 0) out.totalDurationMinutes = 0;
    return { ok: true, stats: out };
}

// ตรวจและปรับยอดยกมาเทียบกับรายละเอียดกิจกรรมที่ให้มา (activities)
// - ชุดเดียวกันทั้งหมด (หักแล้วยอดยกมาเหลือ 0) → ล้างยอดยกมาให้อัตโนมัติ ไม่ต้องถาม เพราะรายละเอียดครบแทนที่แล้ว
// - ซ้อนเพียงบางส่วน → ถามยืนยันก่อนหักเฉพาะส่วนที่ซ้อน
// - หักแล้วติดลบ (ไม่ใช่ชุดข้อมูลเดียวกัน) → ไม่แก้ไขอะไร แจ้งเตือนให้ตรวจสอบ
// ทุกกรณีที่ปรับ จะเก็บสำเนายอดเดิมไว้ให้ปุ่ม "คืนค่ายอดยกมา"
async function reconcileCarryForwardWithActivities(activities, options = {}) {
    const interactive = options.interactive !== false;
    const stats = carryForwardStats;
    if (!stats || !stats.earliestDateEver || !stats.cutoffDate || !Array.isArray(activities)) return { changed: false };

    const overlap = activities.filter(a => a && a.date && a.date <= stats.cutoffDate &&
        calculateDuration(a.startTime, a.endTime) >= 5);
    if (overlap.length === 0) return { changed: false };

    const c = getDefaultCarryForwardStats();
    mergeArchivedActivitiesIntoStats(c, overlap);

    const sub = subtractCarryContribution(stats, c);
    if (!sub.ok) {
        console.warn('⚠️ รายละเอียดที่ซ้อนกับยอดยกมาไม่ใช่ชุดเดียวกับที่ยกยอดไป (หักแล้วติดลบ) จึงไม่ปรับยอดอัตโนมัติ');
        if (interactive) {
            showToast('⚠️ พบรายละเอียดซ้อนกับยอดยกมา แต่ปรับอัตโนมัติไม่ได้ กรุณากด "ตรวจสอบยอดยกมา"', 'warning');
        }
        return { changed: false, conflict: true };
    }

    const fullyCovered = sub.stats.totalDurationMinutes <= 0.001 && sub.stats.daysWithActivityCount === 0;

    if (!fullyCovered && interactive) {
        const ok = confirm(
            '⚠️ พบรายละเอียดกิจกรรมที่ซ้อนกับยอดยกมา\\n\\n' +
            `รายละเอียดที่ซ้อน: ${c.daysWithActivityCount} วัน, เวลารวม ${formatDuration(c.totalDurationMinutes)}\\n` +
            `ยอดยกมาเดิม: ${stats.daysWithActivityCount} วัน, เวลารวม ${formatDuration(stats.totalDurationMinutes)}\\n\\n` +
            'ต้องการให้ระบบหักส่วนที่ซ้อนออกจากยอดยกมา เพื่อไม่ให้ยอดสรุปนับซ้ำหรือไม่?\\n' +
            '(เก็บสำเนายอดเดิมไว้ให้คืนค่าได้)'
        );
        if (!ok) return { changed: false, declined: true };
    }

    // เก็บสำเนายอดเดิมก่อนปรับ
    const undoPayload = { savedAt: new Date().toISOString(), stats: JSON.parse(JSON.stringify(stats)) };
    saveToLocalStorage('carryForwardStatsUndo', undoPayload);

    if (fullyCovered) {
        carryForwardStats = getDefaultCarryForwardStats();
        saveToLocalStorage('carryForwardStatsTrusted', null);
    } else {
        carryForwardStats = { ...getDefaultCarryForwardStats(), ...sub.stats };
        markCarryForwardOrigin(carryForwardStats, 'reconciled');
    }
    saveCarryForwardStatsLocal();
    await saveCarryForwardStatsToCloud();
    renderCarryForwardStatus();

    if (interactive) {
        showToast(fullyCovered
            ? `✅ รายละเอียดกิจกรรมช่วงที่ยกยอดไปถูกกู้คืนครบแล้ว ระบบล้างยอดยกมาให้เพื่อไม่ให้นับซ้ำ (${c.daysWithActivityCount} วัน)`
            : `✅ หักยอดยกมาที่ซ้อนกับรายละเอียดออกแล้ว (${c.daysWithActivityCount} วัน)`,
            'success');
    }
    return { changed: true, fullyCovered, removed: c };
}

// ปุ่ม "ปรับยอดยกมาให้ตรงกับรายละเอียด" (ใช้แก้สถานะที่นับซ้ำอยู่แล้ว)
async function reconcileCarryForwardNow() {
    const acts = window.activities || getFromLocalStorage('activities') || [];
    if (!carryForwardStats || !carryForwardStats.earliestDateEver) {
        alert('📌 ยังไม่มียอดยกมา ไม่มีอะไรต้องปรับ');
        return;
    }
    const r = await reconcileCarryForwardWithActivities(acts, { interactive: true });
    if (!r.changed && !r.conflict && !r.declined) {
        alert('✅ ไม่พบรายละเอียดกิจกรรมที่ซ้อนกับยอดยกมา ไม่ต้องปรับ');
    }
}

// 🛠️ ล้างยอดยกมา (เวอร์ชันระมัดระวัง)
// - ตรวจสอบก่อนเสมอ ว่ายอดยกมา "ผิดจริง" หรือไม่ (ไม่ใช่ล้างทุกครั้งที่กด)
// - ถ้าตรวจแล้วปกติ/ที่มาเชื่อถือได้ (จากไฟล์สำรองแบบยกยอด / ตัดยอดในแอป) จะไม่แนะนำให้ล้าง และต้องพิมพ์ยืนยันเอง
// - ก่อนล้างจะเก็บสำเนาไว้เสมอ (ในเครื่อง + Cloud + ดาวน์โหลดไฟล์) และมีปุ่ม "คืนค่ายอดยกมา" ย้อนกลับได้
// หมายเหตุ: รายละเอียดกิจกรรมเก่าที่ถูกยกยอดไปแล้วไม่อยู่ในระบบ ยอดยกมาจึงเป็นข้อมูลเดียวที่เหลือของช่วงนั้น
async function resetCarryForwardStats() {
    const diag = diagnoseCarryForwardStats(carryForwardStats, window.activities || getFromLocalStorage('activities') || []);

    if (diag.empty) {
        alert('📌 ยังไม่มียอดยกมา ไม่มีอะไรต้องล้าง');
        return;
    }

    const hasError = diag.issues.some(i => i.level === 'error');
    const originText = describeCarryForwardOrigin(carryForwardStats);
    const info =
        `📦 ยอดยกมาปัจจุบัน: ${carryForwardStats.daysWithActivityCount} วันที่มีกิจกรรม, เวลารวม ${formatDuration(carryForwardStats.totalDurationMinutes)}\n` +
        `📌 ที่มา: ${originText}\n\n`;

    // 🛡️ ยอดที่มาจากไฟล์สำรอง/ตัดยอดในแอป และยังไม่ถูกแก้ไข ไม่มีส่วนที่ "ผิดพลาด" ให้ล้าง → ไม่แตะต้องข้อมูลเลย
    if (isCarryForwardProtected(carryForwardStats, diag)) {
        alert(
            '🛡️ ไม่ได้ล้างยอดยกมา\n\n' + info +
            'ยอดนี้มาจากไฟล์สำรอง/การตัดยอดที่ตรวจสอบแล้ว และตัวเลขไม่ขัดแย้งกันเอง จึงเป็นยอดที่ถูกต้อง ไม่มีส่วนที่ผิดพลาดให้ล้าง\n' +
            '(รายละเอียดกิจกรรมช่วงนั้นไม่อยู่ในระบบแล้ว หากล้างยอดสรุปรวมจะหายไป)\n\n' +
            'หากต้องการเปลี่ยนยอดยกมา ให้นำเข้าไฟล์สำรองแบบยกยอดไฟล์อื่นแทน'
        );
        return;
    }

    // ทางเลือกที่ดีกว่าล้างเป็น 0: ถ้ามี "ยอดที่ตรวจสอบแล้วล่าสุด" ที่ปกติ ให้คืนค่ากลับไปยอดนั้น
    if (hasError) {
        const trusted = getFromLocalStorage('carryForwardStatsTrusted');
        if (trusted && trusted.stats && trusted.stats.earliestDateEver &&
            !diagnoseCarryForwardStats(trusted.stats, window.activities || []).issues.some(i => i.level === 'error')) {
            if (confirm(
                '🔍 ตรวจสอบพบความผิดปกติของยอดยกมา:\n\n' + formatCarryForwardIssues(diag) + '\n\n' + info +
                `พบยอดที่เคยตรวจสอบแล้วเมื่อ ${formatThaiDateTimeFromISO(trusted.savedAt)} ` +
                `(${trusted.stats.daysWithActivityCount} วันที่มีกิจกรรม, เวลารวม ${formatDuration(trusted.stats.totalDurationMinutes)})\n\n` +
                'ต้องการคืนค่ากลับไปใช้ยอดนั้นแทนการล้างเป็น 0 หรือไม่? (ยอดปัจจุบันจะถูกเก็บสำเนาไว้ให้คืนค่าได้)'
            )) {
                const undoNow = { savedAt: new Date().toISOString(), stats: JSON.parse(JSON.stringify(carryForwardStats)) };
                saveToLocalStorage('carryForwardStatsUndo', undoNow);
                carryForwardStats = { ...getDefaultCarryForwardStats(), ...trusted.stats };
                saveCarryForwardStatsLocal();
                await saveCarryForwardStatsToCloud();
                renderCarryForwardStatus();
                showToast('✅ คืนค่ายอดยกมากลับเป็นยอดที่ตรวจสอบแล้วเรียบร้อย', 'success');
                return;
            }
        }
        if (!confirm(
            '🔍 ตรวจสอบพบความผิดปกติของยอดยกมา:\n\n' + formatCarryForwardIssues(diag) + '\n\n' + info +
            'ต้องการล้างยอดยกมานี้หรือไม่? (ระบบจะเก็บสำเนาไว้ให้คืนค่าได้)'
        )) return;
    } else if (diag.issues.length === 0) {
        // ไม่ทราบที่มา (ข้อมูลรุ่นเก่า) แต่ตัวเลขปกติ → ไม่มีหลักฐานว่าผิด จึงไม่ล้างให้
        alert(
            '✅ ไม่ได้ล้างยอดยกมา\n\n' + info +
            'ตรวจสอบแล้วตัวเลขไม่ขัดแย้งกันเอง ไม่พบส่วนที่ผิดพลาด จึงไม่ล้างเพื่อป้องกันยอดสรุปรวมหาย\n' +
            'หากเห็นว่ายอดสรุปผิดจริง ให้นำเข้าไฟล์สำรองแบบยกยอดที่ถูกต้องมาแทน'
        );
        return;
    } else {
        // มีเพียงข้อสังเกต (เช่น รายละเอียดซ้อนช่วงที่ยกยอดไปแล้ว) → ลอง "ปรับยอดให้ไม่ซ้ำ" ก่อน แทนการล้างทิ้ง
        const rec = await reconcileCarryForwardWithActivities(window.activities || getFromLocalStorage('activities') || [], { interactive: true });
        if (rec.changed) return;
        const typed = prompt(
            'ข้อสังเกตจากการตรวจสอบ:\n' + formatCarryForwardIssues(diag) + '\n\n' + info +
            '⚠️ ยังไม่แน่ชัดว่ายอดผิดจริง หากล้างยอดสรุปรวมของช่วงที่ยกยอดไปแล้วจะหายไป\n' +
            'หากต้องการล้างจริง ให้พิมพ์คำว่า  ล้างยอด  แล้วกดตกลง (กดยกเลิกเพื่อไม่ล้าง)'
        );
        if (!typed || typed.trim() !== 'ล้างยอด') {
            showToast('ยกเลิกการล้างยอดยกมา (ยอดเดิมยังอยู่ครบ)', 'info');
            return;
        }
    }

    // เก็บสำเนาก่อนล้างเสมอ
    const backupCopy = JSON.parse(JSON.stringify(carryForwardStats));
    const undoPayload = { savedAt: new Date().toISOString(), stats: backupCopy };
    saveToLocalStorage('carryForwardStatsUndo', undoPayload);
    try {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        await window.setDoc(configRef, { carryForwardStatsUndo: undoPayload }, { mergeFields: ['carryForwardStatsUndo'] });
    } catch (e) {
        console.warn('เก็บสำเนายอดยกมาไป Cloud ไม่สำเร็จ (ยังมีสำเนาในเครื่อง):', e);
    }
    downloadCarryForwardStatsFile(backupCopy, 'ยอดยกมา_ก่อนล้าง');

    carryForwardStats = getDefaultCarryForwardStats();
    saveCarryForwardStatsLocal();
    await saveCarryForwardStatsToCloud();
    renderCarryForwardStatus();
    showToast('✅ ล้างยอดยกมาเรียบร้อย (กด "คืนค่ายอดยกมา" ได้หากล้างผิด)', 'success');
}

// ↩️ คืนค่ายอดยกมาที่เพิ่งล้างไป (ใช้สำเนาล่าสุดที่เก็บไว้ก่อนล้าง)
async function restoreCarryForwardStatsFromUndo() {
    const undo = getFromLocalStorage('carryForwardStatsUndo');
    if (!undo || !undo.stats || !undo.stats.earliestDateEver) {
        alert('ไม่พบสำเนายอดยกมาที่เก็บไว้ก่อนล้าง');
        return;
    }
    const cur = carryForwardStats && carryForwardStats.earliestDateEver
        ? `\n\n⚠️ ยอดยกมาปัจจุบัน (${carryForwardStats.daysWithActivityCount} วันที่มีกิจกรรม) จะถูกแทนที่` : '';
    if (!confirm(
        `↩️ คืนค่ายอดยกมาที่บันทึกไว้เมื่อ ${formatThaiDateTimeFromISO(undo.savedAt)}\n` +
        `(${undo.stats.daysWithActivityCount} วันที่มีกิจกรรม, เวลารวม ${formatDuration(undo.stats.totalDurationMinutes)})` + cur
    )) return;

    carryForwardStats = { ...getDefaultCarryForwardStats(), ...undo.stats };
    saveCarryForwardStatsLocal();
    await saveCarryForwardStatsToCloud();
    renderCarryForwardStatus();
    showToast('✅ คืนค่ายอดยกมาเรียบร้อย', 'success');
}

// รวมยอดของกิจกรรมที่กำลังจะถูกตัดออก เข้ากับ "ยอดยกมา" เป้าหมายที่ระบุ (ไม่แก้ไขของเดิม แค่ "บวกเพิ่ม")
// เป็นฟังก์ชันกลาง ใช้ได้ทั้งกับ carryForwardStats จริง (ตอนตัดยอดจริง) และกับสำเนาชั่วคราว (ตอนสำรองแบบยกยอด
// ที่ไม่ต้องการลบข้อมูลจริงออกจากระบบ แค่ต้องการคำนวณยอดยกมาใส่ไฟล์สำรองเท่านั้น)
function mergeArchivedActivitiesIntoStats(targetStats, archivedActivities) {
    const validArchived = archivedActivities.filter(activity =>
        calculateDuration(activity.startTime, activity.endTime) >= 5
    );
    if (validArchived.length === 0) return targetStats;

    const archivedDates = [...new Set(validArchived.map(a => a.date))];
    const minDate = archivedDates.reduce((a, b) => (a < b ? a : b));
    const maxDate = archivedDates.reduce((a, b) => (a > b ? a : b));

    if (!targetStats.earliestDateEver || minDate < targetStats.earliestDateEver) {
        targetStats.earliestDateEver = minDate;
    }
    if (!targetStats.cutoffDate || maxDate > targetStats.cutoffDate) {
        targetStats.cutoffDate = maxDate;
    }

    const totalMinutes = validArchived.reduce((sum, a) => sum + calculateDuration(a.startTime, a.endTime), 0);
    targetStats.totalDurationMinutes += totalMinutes;
    targetStats.daysWithActivityCount += archivedDates.length;

    const personDateMap = {};
    validArchived.forEach(activity => {
        const duration = calculateDuration(activity.startTime, activity.endTime);

        targetStats.byActivityType[activity.activityName] =
            (targetStats.byActivityType[activity.activityName] || 0) + duration;

        if (!targetStats.byPerson[activity.person]) {
            targetStats.byPerson[activity.person] = {
                totalDurationMinutes: 0,
                daysWithActivityCount: 0,
                byActivityType: {},
                earliestDate: null   // วันแรกสุดที่คนนี้เคยมีกิจกรรม (ใช้คำนวณ "จำนวนวันทั้งหมด" เวลากรองรายคน)
            };
        }
        const personStat = targetStats.byPerson[activity.person];
        // undefined = ยอดยกมารุ่นเก่าที่ยังไม่เคยเก็บวันแรกรายคน → ไม่เดาค่า (จะ fallback เป็นวันแรกรวมตอนแสดงรายงาน)
        if (personStat.earliestDate !== undefined &&
            (!personStat.earliestDate || activity.date < personStat.earliestDate)) {
            personStat.earliestDate = activity.date;
        }
        personStat.totalDurationMinutes += duration;
        personStat.byActivityType[activity.activityName] =
            (personStat.byActivityType[activity.activityName] || 0) + duration;

        if (!personDateMap[activity.person]) personDateMap[activity.person] = new Set();
        personDateMap[activity.person].add(activity.date);
    });

    Object.entries(personDateMap).forEach(([person, dateSet]) => {
        targetStats.byPerson[person].daysWithActivityCount += dateSet.size;
    });

    targetStats.cutoffCount = (targetStats.cutoffCount || 0) + 1;
    targetStats.lastCutoffAt = new Date().toISOString();

    return targetStats;
}

// ตัวเดิม (ใช้ตอนตัดยอดจริง): บวกเข้ากับ carryForwardStats ของจริงที่เก็บอยู่ใน state ปัจจุบัน
function mergeArchivedActivitiesIntoCarryForward(archivedActivities) {
    mergeArchivedActivitiesIntoStats(carryForwardStats, archivedActivities);
}

// ดึงยอดยกมาที่เกี่ยวข้องกับตัวกรองคนที่กำลังดูสรุปอยู่ (all หรือ เฉพาะคน)
// stats: ไม่ระบุ = ใช้ยอดยกมาจริงของระบบ / ระบุ = ใช้ยอดยกมาอื่น (เช่น ตอนตรวจสอบไฟล์สำรองก่อนสร้าง)
function getCarryForwardContribution(personFilter, stats = carryForwardStats) {
    if (!stats || !stats.earliestDateEver) return null;

    if (!personFilter || personFilter === 'all') {
        return {
            totalDurationMinutes: stats.totalDurationMinutes || 0,
            daysWithActivityCount: stats.daysWithActivityCount || 0,
            byActivityType: { ...(stats.byActivityType || {}) },
            earliestDateEver: stats.earliestDateEver
        };
    }

    const personStat = (stats.byPerson || {})[personFilter];
    if (!personStat) return null;

    return {
        totalDurationMinutes: personStat.totalDurationMinutes || 0,
        daysWithActivityCount: personStat.daysWithActivityCount || 0,
        byActivityType: { ...(personStat.byActivityType || {}) },
        // ใช้วันแรกของคนนั้นเอง (ถ้ามี) ไม่งั้นรายงานรายคนจะนับ "จำนวนวันทั้งหมด" ยาวเกินจริง
        earliestDateEver: personStat.earliestDate || stats.earliestDateEver
    };
}

// นำยอดยกมาไปรวมกับยอดของรายละเอียดที่เหลืออยู่ในระบบ
// ใช้เฉพาะโหมดสรุปแบบไม่ระบุช่วงวันที่ (all-time / brief-summary) เหมือนยอดคงเหลือสะสมทางบัญชี
// โหมดที่ระบุช่วงวันที่ชัดเจน (single-day / date-range) จะไม่รวมยอดยกมา เพราะเป็นรายงานเฉพาะงวด
function applyCarryForwardToTotals(startDate, personFilter, typeTotals, totalDurationAll, daysWithActivities, stats = carryForwardStats) {
    const result = { typeTotals, totalDurationAll, daysWithActivities, earliestDateOverride: null };

    if (startDate) return result;

    const cf = getCarryForwardContribution(personFilter, stats);
    if (!cf) return result;

    result.totalDurationAll += cf.totalDurationMinutes;
    result.daysWithActivities += cf.daysWithActivityCount;
    Object.entries(cf.byActivityType).forEach(([typeName, minutes]) => {
        result.typeTotals[typeName] = (result.typeTotals[typeName] || 0) + minutes;
    });
    result.earliestDateOverride = cf.earliestDateEver;

    return result;
}

// ฟังก์ชันหลัก: ตัดยอด (คงรายละเอียดไว้ N วันล่าสุด) + สำรองข้อมูลเต็มก่อนตัดเสมอ
let cutoffOperationInProgress = false; // ป้องกันการกดปุ่ม "ตัดยอด" ซ้ำซ้อน/รัวๆ ซึ่งจะทำให้ยอดยกมาถูกบวกซ้ำ (บั๊กเดิม)

async function performCutoffBackup() {
    // 🛡️ กันไม่ให้ฟังก์ชันนี้ทำงานซ้อนกัน (เช่น ผู้ใช้กดปุ่มสองครั้งเร็วๆ หรือกดตอนกำลังประมวลผลอยู่)
    // สาเหตุเดิมของยอดสรุปเพี้ยน (จำนวนวันเกินจริง/เวลารวมเพี้ยน) คือ mergeArchivedActivitiesIntoCarryForward()
    // ถูกเรียกทำงาน 2 ครั้งสำหรับข้อมูลชุดเดียวกัน ทำให้ยอดยกมาถูกบวกเพิ่มซ้ำ
    if (cutoffOperationInProgress) {
        showToast('⏳ กำลังตัดยอดข้อมูลอยู่ กรุณารอให้เสร็จก่อน (ป้องกันการกดซ้ำซ้อน)', 'warning');
        return;
    }
    cutoffOperationInProgress = true;
    const cutoffBtnEl = document.querySelector('#cutoff-body button[onclick="performCutoffBackup()"]');
    if (cutoffBtnEl) cutoffBtnEl.disabled = true;

    try {
    if (!window.fullDataLoaded) {
        alert('⏳ กรุณารอให้ระบบโหลดข้อมูลประวัติทั้งหมดให้เสร็จก่อนทำการตัดยอด (ประมาณ 3-5 วินาที)');
        return;
    }

    const keepDaysInput = document.getElementById('cutoff-keep-days');
    const keepDays = parseInt(keepDaysInput ? keepDaysInput.value : '0', 10);

    if (!keepDays || keepDays < 1) {
        alert('กรุณากรอกจำนวนวันที่ต้องการเก็บรายละเอียดไว้ (อย่างน้อย 1 วัน)');
        return;
    }

    const allActivities = window.activities || getFromLocalStorage('activities') || [];
    if (allActivities.length === 0) {
        alert('ไม่มีข้อมูลกิจกรรมให้ตัดยอด');
        return;
    }

    const activityDates = [...new Set(allActivities.map(a => a.date))].sort();

    if (activityDates.length <= keepDays) {
        alert(`ขณะนี้มีข้อมูลกิจกรรมเพียง ${activityDates.length} วัน ซึ่งไม่เกิน ${keepDays} วัน จึงยังไม่จำเป็นต้องตัดยอด`);
        return;
    }

    const cutoffBoundaryDate = activityDates[activityDates.length - keepDays]; // วันแรกที่จะ "เก็บ" รายละเอียดไว้

    const toKeep = allActivities.filter(a => a.date >= cutoffBoundaryDate);
    const toArchive = allActivities.filter(a => a.date < cutoffBoundaryDate);

    if (toArchive.length === 0) {
        alert('ไม่มีข้อมูลเก่าที่จะตัดยอดออก');
        return;
    }

    const archiveDates = [...new Set(toArchive.map(a => a.date))].sort();
    const confirmMsg =
        `⚠️ ยืนยันการตัดยอดข้อมูล?\n\n` +
        `• จะเก็บรายละเอียดกิจกรรมไว้ ${keepDays} วันล่าสุด (ตั้งแต่ ${formatDateForDisplay(cutoffBoundaryDate)} เป็นต้นไป)\n` +
        `• จะยกยอดและลบรายละเอียดกิจกรรมช่วง ${formatDateForDisplay(archiveDates[0])} ถึง ${formatDateForDisplay(archiveDates[archiveDates.length - 1])} (${toArchive.length} รายการ)\n` +
        `• ยอดสรุปรวม (จำนวนวัน, เวลารวม, ตามประเภทกิจกรรม) ของข้อมูลที่ถูกตัดจะยังคงถูกเก็บไว้และแสดงในหน้าสรุปเหมือนเดิม\n` +
        `• ระบบจะสำรองข้อมูลทั้งหมด (ก่อนตัด) เป็นไฟล์ .json ให้อัตโนมัติก่อนดำเนินการ\n\n` +
        `ไม่สามารถกู้คืนรายละเอียดที่ถูกลบได้ (แต่ยอดสรุปยังอยู่ครบ) ต้องการดำเนินการต่อหรือไม่?`;

    if (!confirm(confirmMsg)) return;

    showToast('📦 กำลังสำรองข้อมูลทั้งหมดก่อนตัดยอด...', 'warning');

    try {
        // 1) สำรองข้อมูลทั้งหมด (ครบทุกรายละเอียด) เป็นไฟล์ก่อนตัดยอดเสมอ เพื่อความปลอดภัย
        await handleSaveAs('json', `สำรองก่อนตัดยอด_${cutoffBoundaryDate}`);

        // 2) รวมยอดของส่วนที่จะถูกตัดเข้ากับยอดยกมาสะสม แล้วบันทึกทั้ง Local และ Cloud
        mergeArchivedActivitiesIntoCarryForward(toArchive);
        markCarryForwardOrigin(carryForwardStats, 'cutoff');
        saveCarryForwardStatsLocal();
        await saveCarryForwardStatsToCloud();

        // 3) ลบรายละเอียดกิจกรรมเก่าออกจาก Firestore (Global Sync ทุกเครื่อง)
        const idsToDelete = toArchive.map(a => a.id).filter(Boolean);
        const batchSize = 400;
        let currentBatch = window.writeBatch(window.db);
        let count = 0;
        const batches = [];

        idsToDelete.forEach((id, index) => {
            const docRef = getActivityDocRef(id);
            currentBatch.delete(docRef);
            count++;
            if (count >= batchSize || index === idsToDelete.length - 1) {
                batches.push(currentBatch);
                currentBatch = window.writeBatch(window.db);
                count = 0;
            }
        });
        await Promise.all(batches.map(b => b.commit()));

        // 4) อัปเดต Local ทันที (ไม่ต้องรอ Listener) เพื่อความรวดเร็ว
        window.activities = toKeep;
        window.appState.activities = toKeep;
        saveToLocalStorage('activities', toKeep);
        loadUserActivities();

        renderCarryForwardStatus();

        alert(
            `✅ ตัดยอดสำเร็จ!\n\n` +
            `📦 ยกยอดสะสม: ${toArchive.length} รายการ (${formatDateForDisplay(archiveDates[0])} ถึง ${formatDateForDisplay(archiveDates[archiveDates.length - 1])})\n` +
            `📋 คงเหลือรายละเอียด: ${toKeep.length} รายการ (${keepDays} วันล่าสุด)\n` +
            `📊 ยอดสรุปรวมทั้งหมดยังคงถูกต้องเหมือนเดิมเมื่อดูหน้าสรุปกิจกรรม`
        );
        showToast('✅ ตัดยอดข้อมูลสำเร็จ', 'success');

    } catch (error) {
        console.error('Cutoff backup error:', error);
        showToast('❌ เกิดข้อผิดพลาดระหว่างตัดยอด: ' + error.message, 'error');
    }
    } finally {
        // คืนสถานะเสมอ ไม่ว่าจะสำเร็จ ผิดพลาด หรือ return ออกกลางทาง
        cutoffOperationInProgress = false;
        if (cutoffBtnEl) cutoffBtnEl.disabled = false;
    }
}

// =============================================
// 28.92 สำรองข้อมูลแบบ "ยกยอด" (ไม่ลบข้อมูลจริง แค่ย่อไฟล์สำรอง)
// =============================================
// แนวคิด: เหมือนบัญชีรายรับ-รายจ่ายที่ "ยกยอดมา" ตอนสำรอง/ปิดงวด
// ไฟล์สำรองจะมีรายละเอียดกิจกรรมแค่ N วันล่าสุด (ตามค่าที่ตั้งในช่อง "จำนวนวันล่าสุดที่ต้องการเก็บรายละเอียดไว้"
// ในหัวข้อ ✂️ ตัดยอดข้อมูล) ส่วนกิจกรรมที่เก่ากว่านั้นจะถูกคำนวณยอดยกมา (จำนวนวัน/เวลารวม/แยกตามประเภท/แยกตามคน)
// แนบไปกับไฟล์แทน โดย "ไม่ลบข้อมูลจริงในเครื่อง/คลาวด์" เลย (ต่างจากการตัดยอดจริงที่ปุ่ม ✂️ ด้านบน)
// เมื่อนำไฟล์นี้ไป Import กลับ (เช่น กู้คืนบนเครื่องใหม่) ยอดสรุปที่เห็นจะครบถ้วนเหมือนก่อนยกยอดทุกประการ
// =============================================

// คำนวณ "วันแบ่งเขต" สำหรับเก็บรายละเอียดไว้ N วันล่าสุด จาก activities ที่ให้มา
// คืนค่า null ถ้าจำนวนวันที่มีกิจกรรมทั้งหมดไม่เกิน keepDays อยู่แล้ว (ไม่มีส่วนต้องยกยอด)
function computeCutoffBoundaryDate(activities, keepDays) {
    const activityDates = [...new Set(activities.map(a => a.date))].sort();
    if (activityDates.length <= keepDays) return null;
    return activityDates[activityDates.length - keepDays];
}

// คำนวณตัวเลขสรุปแบบ "ทั้งหมด (all-time)" ด้วยตรรกะเดียวกับหน้ารายงานจริง (displaySummary)
// ใช้เปรียบเทียบ "ก่อนยกยอด" กับ "หลังยกยอด" ว่าได้ตัวเลขตรงกันหรือไม่
function computeAllTimeReportFigures(activities, stats, personFilter) {
    const valid = activities.filter(a =>
        (personFilter === 'all' || a.person === personFilter) &&
        calculateDuration(a.startTime, a.endTime) >= 5
    );
    const typeTotals = {};
    let totalMinutes = 0;
    valid.forEach(a => {
        const d = calculateDuration(a.startTime, a.endTime);
        totalMinutes += d;
        typeTotals[a.activityName] = (typeTotals[a.activityName] || 0) + d;
    });
    const dates = [...new Set(valid.map(a => a.date))].sort();

    const cf = applyCarryForwardToTotals(null, personFilter, typeTotals, totalMinutes, dates.length, stats);

    let firstDate = null, lastDate = null, totalDays = 0, daysWithoutActivities = 0;
    if (dates.length > 0 || cf.earliestDateOverride) {
        firstDate = cf.earliestDateOverride || dates[0];
        lastDate = dates.length > 0 ? dates[dates.length - 1] : firstDate;
        totalDays = Math.floor((new Date(lastDate) - new Date(firstDate)) / 86400000) + 1;
        daysWithoutActivities = totalDays - cf.daysWithActivities;
    }
    return {
        totalMinutes: cf.totalDurationAll,
        daysWithActivities: cf.daysWithActivities,
        totalDays,
        daysWithoutActivities,
        firstDate,
        lastDate,
        typeTotals: cf.typeTotals
    };
}

// เทียบตัวเลขรายงานก่อน/หลังยกยอด ทั้ง "ทุกคน" และ "รายคน" คืนรายการความต่าง (ว่าง = ตรงกันทั้งหมด)
function verifyCarryForwardEquivalence(originalActivities, originalStats, newActivities, newStats) {
    const persons = [...new Set(originalActivities.map(a => a.person))];
    const filters = ['all', ...persons];
    const labels = {
        totalMinutes: 'เวลารวม (นาที)',
        daysWithActivities: 'จำนวนวันที่มีกิจกรรม',
        totalDays: 'จำนวนวันทั้งหมด',
        daysWithoutActivities: 'วันที่ไม่มีกิจกรรม',
        firstDate: 'วันแรก',
        lastDate: 'วันล่าสุด'
    };
    const diffs = [];

    filters.forEach(f => {
        const before = computeAllTimeReportFigures(originalActivities, originalStats, f);
        const after = computeAllTimeReportFigures(newActivities, newStats, f);
        const who = f === 'all' ? 'ทุกคน' : f;

        Object.keys(labels).forEach(k => {
            const same = typeof before[k] === 'number'
                ? Math.abs(before[k] - after[k]) < 0.001
                : before[k] === after[k];
            if (!same) diffs.push(`[${who}] ${labels[k]}: ก่อน=${before[k]} → หลัง=${after[k]}`);
        });

        const types = new Set([...Object.keys(before.typeTotals), ...Object.keys(after.typeTotals)]);
        types.forEach(t => {
            if (Math.abs((before.typeTotals[t] || 0) - (after.typeTotals[t] || 0)) >= 0.001) {
                diffs.push(`[${who}] ประเภท "${t}": ก่อน=${before.typeTotals[t] || 0} → หลัง=${after.typeTotals[t] || 0} นาที`);
            }
        });
    });
    return diffs;
}

// สร้างชุดข้อมูลสำหรับ "สำรองแบบยกยอด": แบ่งกิจกรรมเป็นส่วนที่เก็บรายละเอียด (N วันล่าสุด)
// กับส่วนที่จะถูกยกยอด แล้วคำนวณยอดยกมารวมกับยอดยกมาเดิม (ถ้ามี) ลงในสำเนาใหม่
// ไม่แตะต้อง carryForwardStats จริงและไม่ลบ activities ใดๆ ออกจากระบบ
function buildCarryForwardBackupData(keepDays) {
    const allActivities = window.activities || getFromLocalStorage('activities') || [];
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];

    const existingCarryForward = getFromLocalStorage('carryForwardStats');
    const snapshotStats = { ...getDefaultCarryForwardStats(), ...(existingCarryForward || {}) };
    // deep-copy โครงสร้างที่เป็น object/array ข้างในเพื่อไม่ให้ไปกระทบของเดิมโดยไม่ตั้งใจ
    snapshotStats.byActivityType = { ...(snapshotStats.byActivityType || {}) };
    snapshotStats.byPerson = JSON.parse(JSON.stringify(snapshotStats.byPerson || {}));

    const boundaryDate = computeCutoffBoundaryDate(allActivities, keepDays);

    let activitiesToInclude = allActivities;
    let didArchive = false;

    if (boundaryDate) {
        const toKeep = allActivities.filter(a => a.date >= boundaryDate);
        const toArchive = allActivities.filter(a => a.date < boundaryDate);
        if (toArchive.length > 0) {
            mergeArchivedActivitiesIntoStats(snapshotStats, toArchive);
            activitiesToInclude = toKeep;
            didArchive = true;
        }
    }

    // ตรวจสอบว่ารายงานหลังยกยอด (รายละเอียดที่เหลือ + ยอดยกมาใหม่) = รายงานก่อนยกยอด (ข้อมูลเต็ม + ยอดยกมาเดิม)
    const originalStatsForCheck = { ...getDefaultCarryForwardStats(), ...(existingCarryForward || {}) };
    const verificationDiffs = didArchive
        ? verifyCarryForwardEquivalence(allActivities, originalStatsForCheck, activitiesToInclude, snapshotStats)
        : [];

    return {
        activities: activitiesToInclude,
        persons: allPersons,
        activityTypes: allActivityTypes,
        carryForwardSnapshot: snapshotStats,
        verificationDiffs,
        didArchive,
        boundaryDate,
        totalOriginalCount: allActivities.length,
        keptCount: activitiesToInclude.length
    };
}

// ปุ่มหลัก: สร้างไฟล์สำรองแบบยกยอดแล้วดาวน์โหลด (ไม่กระทบข้อมูลจริงในเครื่อง/ระบบ)
async function performCarryForwardBackup() {
    closeExportOptionsModal();

    if (!window.fullDataLoaded) {
        alert('⏳ กรุณารอให้ระบบโหลดข้อมูลประวัติทั้งหมดให้เสร็จก่อนทำการสำรองแบบยกยอด (ประมาณ 3-5 วินาที)');
        return;
    }

    const keepDaysInput = document.getElementById('cutoff-keep-days');
    const keepDays = parseInt(keepDaysInput ? keepDaysInput.value : '0', 10);

    if (!keepDays || keepDays < 1) {
        alert('กรุณากรอกจำนวนวันที่ต้องการเก็บรายละเอียดไว้ในช่อง "📅 จำนวนวันล่าสุดที่ต้องการเก็บรายละเอียดไว้" (หัวข้อ ✂️ ตัดยอดข้อมูล) ก่อน อย่างน้อย 1 วัน');
        return;
    }

    const bundle = buildCarryForwardBackupData(keepDays);

    if (bundle.totalOriginalCount === 0) {
        alert('ไม่มีข้อมูลกิจกรรมให้สำรอง');
        return;
    }

    if (bundle.verificationDiffs.length > 0) {
        const shown = bundle.verificationDiffs.slice(0, 8).join('\n');
        const more = bundle.verificationDiffs.length > 8 ? `\n...และอีก ${bundle.verificationDiffs.length - 8} รายการ` : '';
        if (!confirm(
            '⚠️ ตรวจสอบแล้วพบว่ารายงานหลังยกยอดจะไม่ตรงกับก่อนยกยอดในบางรายการ:\n\n' +
            shown + more +
            '\n\n(ข้อมูลจริงในระบบไม่ถูกแก้ไข) ต้องการสร้างไฟล์สำรองแบบยกยอดต่อหรือไม่?\n' +
            'แนะนำ: หากไม่แน่ใจ ให้ใช้ \"สำรองข้อมูลเต็ม\" แทน'
        )) return;
    }

    const fileName = prompt('กรุณากรอกชื่อไฟล์สำหรับสำรองข้อมูลแบบยกยอด (ไม่ต้องใส่นามสกุล):', 'สำรองแบบยกยอด');
    if (!fileName) return;

    showToast('📦 กำลังสร้างไฟล์สำรองแบบยกยอด...', 'warning');

    try {
        const now = new Date();
        const dateTimeString = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
        const fullFileName = `${fileName}_${dateTimeString}.json`;

        const settings = collectAllSettingsForBackup();
        // แนบยอดยกมาที่คำนวณแล้วในชื่อ field ใหม่ (carryForwardSnapshot) แยกจาก carryForwardStats เดิม
        // เพื่อไม่ให้ไปชนกับ logic เดิมที่ตั้งใจ "ข้าม" การกู้คืน carryForwardStats จากไฟล์สำรองปกติ
        settings.carryForwardSnapshot = bundle.carryForwardSnapshot;

        const data = {
            activities: bundle.activities,
            persons: bundle.persons,
            activityTypes: bundle.activityTypes,
            settings: settings,
            backupDate: new Date().toISOString(),
            version: '2.1',
            appName: 'บันทึกกิจกรรมประจำวัน',
            backupMode: 'carry_forward',
            carryForwardKeepDays: keepDays,
            carryForwardBoundaryDate: bundle.boundaryDate || null,
            carryForwardVerification: {
                checkedAt: new Date().toISOString(),
                matched: bundle.verificationDiffs.length === 0,
                differences: bundle.verificationDiffs
            },
            totalActivities: bundle.keptCount
        };

        let dataString = JSON.stringify(data, null, 2);

        if (window.appState.backupPassword) {
            alert('กำลังเข้ารหัสข้อมูล...');
            try {
                const encryptedObject = await encryptData(dataString, window.appState.backupPassword);
                const encryptedData = {
                    isEncrypted: true,
                    encryptedVersion: '1.0',
                    salt: encryptedObject.salt,
                    iv: encryptedObject.iv,
                    encryptedData: encryptedObject.encryptedData,
                    backupDate: new Date().toISOString(),
                    appName: 'บันทึกกิจกรรมประจำวัน'
                };
                dataString = JSON.stringify(encryptedData, null, 2);
            } catch (e) {
                alert('การเข้ารหัสล้มเหลว!');
                return;
            }
        }

        const blob = new Blob([dataString], { type: 'application/json' });
        downloadBlobFile(blob, fullFileName);

        notifyDataManagement('export');

        if (bundle.didArchive) {
            showToast(
                `✅ สำรองแบบยกยอดสำเร็จ! เก็บรายละเอียด ${keepDays} วันล่าสุด (${bundle.keptCount} รายการ) ` +
                `+ ยกยอดอีก ${bundle.totalOriginalCount - bundle.keptCount} รายการเก่ากว่านั้น` +
                (bundle.verificationDiffs.length === 0 ? ' | ตรวจสอบยอดก่อน/หลังตรงกัน ✔' : ''),
                'success'
            );
        } else {
            showToast(`✅ สำรองข้อมูลสำเร็จ (มีข้อมูลไม่เกิน ${keepDays} วัน จึงยังไม่มีส่วนที่ต้องยกยอด)`, 'success');
        }
    } catch (error) {
        console.error('Carry-forward backup error:', error);
        showToast('❌ เกิดข้อผิดพลาดระหว่างสำรองแบบยกยอด: ' + error.message, 'error');
    }
}

// =============================================
// 28.95 USER ACCOUNT MANAGEMENT (เพิ่ม/แก้ไข/ลบบัญชีสำหรับเข้าสู่ระบบ)
// =============================================
// ข้อจำกัดสำคัญของ Firebase Auth (Client SDK):
//   - "เพิ่มบัญชีใหม่" ทำได้ตรงๆ (createUserWithEmailAndPassword)
//   - "แก้ไข/ลบ" บัญชีอื่น ทำได้เฉพาะกรณีที่ทราบรหัสผ่านปัจจุบันของบัญชีนั้นเท่านั้น
//     เพราะ Client SDK ไม่มีสิทธิ์ระดับแอดมินที่จะแก้ไข/ลบบัญชีคนอื่นโดยไม่ยืนยันตัวตน
//     (การมีสิทธิ์แอดมินเต็มรูปแบบ ต้องใช้ Firebase Admin SDK ผ่าน Cloud Functions ซึ่งเป็นฝั่งเซิร์ฟเวอร์)
// วิธีแก้: ใช้ "Secondary Firebase App" (window.secondaryAuth) แยกต่างหากจาก Session หลัก
//          เพื่อเข้าสู่ระบบชั่วคราวด้วยอีเมล/รหัสผ่านของบัญชีเป้าหมาย ทำรายการ แล้ว signOut ทิ้งทันที
//          วิธีนี้จะไม่กระทบ Session ของผู้ที่กำลังใช้แอปอยู่เลย
//
// accountsDirectory คือ "รายชื่อที่ระบบจดไว้" เพื่อความสะดวก (ไม่ใช่ข้อมูลจริงจาก Firebase Auth)
// ใช้แค่ช่วยจำว่าเคยเพิ่มบัญชีอะไรไปบ้างผ่านแอปนี้เท่านั้น
// =============================================

function loadAccountsDirectoryFromLocal() {
    accountsDirectory = getFromLocalStorage('accountsDirectory') || [];
}

function saveAccountsDirectoryLocal() {
    saveToLocalStorage('accountsDirectory', accountsDirectory);
}

async function saveAccountsDirectoryToCloud() {
    try {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        await window.setDoc(configRef, { accountsDirectory: accountsDirectory }, { merge: true });
    } catch (error) {
        console.error('❌ บันทึกรายชื่อบัญชีไป Cloud ไม่สำเร็จ:', error);
    }
}

function renderAccountsDirectory() {
    const el = document.getElementById('useraccounts-list');
    if (!el) return;

    if (!accountsDirectory || accountsDirectory.length === 0) {
        el.innerHTML = '📝 ยังไม่มีชื่อเรียกบัญชีที่บันทึกไว้ (ตั้งชื่อเรียกได้ตอนเพิ่มบัญชีใหม่)';
        return;
    }

    el.innerHTML = '👥 ชื่อเรียกบัญชีที่เพิ่มผ่านแอป:<br>' + accountsDirectory.map(acc => {
        const label = acc.note ? `${acc.note} (${acc.email})` : acc.email;
        return `• ${label} <button type="button" onclick="fillAccountField('${acc.email.replace(/'/g, "\\'")}')" style="margin-left:6px; border:none; background:#e0d9ff; border-radius:12px; padding:2px 8px; cursor:pointer; font-size:0.85em;">ใช้อีเมลนี้</button>`;
    }).join('<br>');
}

// คลิกแล้วช่วยกรอกอีเมลลงช่อง "แก้ไข/ลบ" ให้อัตโนมัติ (ยังต้องกรอกรหัสผ่านเองเพื่อความปลอดภัย)
function fillAccountField(email) {
    const editEmailInput = document.getElementById('editacc-email');
    const delEmailInput = document.getElementById('delacc-email');
    if (editEmailInput) editEmailInput.value = email;
    if (delEmailInput) delEmailInput.value = email;
    showToast(`📋 กรอกอีเมล ${email} ให้แล้ว กรุณากรอกรหัสผ่านปัจจุบันเพื่อดำเนินการต่อ`, 'info');
}

function mapAuthErrorToThai(error) {
    switch (error.code) {
        case 'auth/email-already-in-use': return 'อีเมลนี้มีบัญชีอยู่แล้ว';
        case 'auth/invalid-email': return 'รูปแบบอีเมลไม่ถูกต้อง';
        case 'auth/weak-password': return 'รหัสผ่านสั้นเกินไป (ต้องอย่างน้อย 6 ตัวอักษร)';
        case 'auth/user-not-found': return 'ไม่พบบัญชีนี้';
        case 'auth/wrong-password': return 'รหัสผ่านปัจจุบันไม่ถูกต้อง';
        case 'auth/invalid-credential': return 'อีเมลหรือรหัสผ่านปัจจุบันไม่ถูกต้อง';
        case 'auth/too-many-requests': return 'พยายามหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่';
        case 'auth/requires-recent-login': return 'กรุณาลองใหม่อีกครั้ง (ต้องยืนยันตัวตนล่าสุด)';
        default: return error.message || 'เกิดข้อผิดพลาด';
    }
}

// 1) เพิ่มบัญชีใหม่
async function addUserAccount() {
    if (!window.isAppAdmin) { showToast('เฉพาะผู้ดูแลระบบเท่านั้น', 'error'); return; }

    const note = document.getElementById('newacc-note')?.value.trim() || '';
    const email = document.getElementById('newacc-email')?.value.trim() || '';
    const password = document.getElementById('newacc-password')?.value || '';
    const confirmPassword = document.getElementById('newacc-password-confirm')?.value || '';

    if (!email || !password) {
        alert('กรุณากรอกอีเมลและรหัสผ่านให้ครบถ้วน');
        return;
    }
    if (password.length < 6) {
        alert('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
        return;
    }
    if (password !== confirmPassword) {
        alert('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
        return;
    }
    if (!window.secondaryAuth) {
        alert('ระบบยังไม่พร้อมใช้งาน กรุณารอสักครู่แล้วลองใหม่');
        return;
    }

    showToast('⏳ กำลังเพิ่มบัญชีใหม่...', 'warning');

    try {
        const newCred = await window.createUserWithEmailAndPassword(window.secondaryAuth, email, password);
        const newUid = newCred.user.uid;
        await window.signOut(window.secondaryAuth); // ออกจาก Secondary Auth ทันที ไม่กระทบ Session หลัก
        // แอดมินเป็นคนสร้างเอง จึงอนุมัติให้อัตโนมัติ
        await window.setDoc(window.doc(window.db, 'approved_users', newUid), {
            email: email,
            approvedBy: (window.auth.currentUser && window.auth.currentUser.email) || '',
            approvedAt: new Date().toISOString()
        });

        const makeAdmin = !!document.getElementById('newacc-is-admin')?.checked;
        if (makeAdmin) {
            await window.setDoc(window.doc(window.db, 'admins', newUid), {
                email: email,
                addedBy: (window.auth.currentUser && window.auth.currentUser.email) || '',
                addedAt: new Date().toISOString()
            });
        }

        accountsDirectory.push({ email: email, note: note, createdAt: new Date().toISOString() });
        saveAccountsDirectoryLocal();
        await saveAccountsDirectoryToCloud();
        renderAccountsDirectory();

        document.getElementById('newacc-note').value = '';
        document.getElementById('newacc-email').value = '';
        document.getElementById('newacc-password').value = '';
        document.getElementById('newacc-password-confirm').value = '';
        const adminChk = document.getElementById('newacc-is-admin');
        if (adminChk) adminChk.checked = false;

        showToast(`✅ เพิ่มบัญชี ${email}${makeAdmin ? ' (แอดมิน)' : ''} เรียบร้อยแล้ว`, 'success');
        refreshAdminList();
    } catch (error) {
        console.error('Add account error:', error);
        try { await window.signOut(window.secondaryAuth); } catch (e) {}
        showToast('❌ เพิ่มบัญชีไม่สำเร็จ: ' + mapAuthErrorToThai(error), 'error');
    }
}

// 2) แก้ไขบัญชี (ต้องทราบรหัสผ่านปัจจุบันของบัญชีนั้น)
async function editUserAccount() {
    if (!window.isAppAdmin) { showToast('เฉพาะผู้ดูแลระบบเท่านั้น', 'error'); return; }

    const email = document.getElementById('editacc-email')?.value.trim() || '';
    const currentPassword = document.getElementById('editacc-current-password')?.value || '';
    const newEmail = document.getElementById('editacc-new-email')?.value.trim() || '';
    const newPassword = document.getElementById('editacc-new-password')?.value || '';
    const newPasswordConfirm = document.getElementById('editacc-new-password-confirm')?.value || '';

    if (!email || !currentPassword) {
        alert('กรุณากรอกอีเมลและรหัสผ่านปัจจุบันของบัญชีที่จะแก้ไข');
        return;
    }
    if (!newEmail && !newPassword) {
        alert('กรุณากรอกอีเมลใหม่ หรือรหัสผ่านใหม่ อย่างน้อยหนึ่งอย่าง');
        return;
    }
    if (newPassword && newPassword.length < 6) {
        alert('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
        return;
    }
    if (newPassword !== newPasswordConfirm) {
        alert('รหัสผ่านใหม่และการยืนยันไม่ตรงกัน');
        return;
    }
    if (!window.secondaryAuth) {
        alert('ระบบยังไม่พร้อมใช้งาน กรุณารอสักครู่แล้วลองใหม่');
        return;
    }

    showToast('⏳ กำลังแก้ไขบัญชี...', 'warning');

    try {
        const cred = await window.signInWithEmailAndPassword(window.secondaryAuth, email, currentPassword);
        const targetUser = cred.user;

        if (newEmail && newEmail !== email) {
            await window.updateEmail(targetUser, newEmail);
        }
        if (newPassword) {
            await window.updatePassword(targetUser, newPassword);
        }

        await window.signOut(window.secondaryAuth);

        if (newEmail && newEmail !== email) {
            const entry = accountsDirectory.find(a => a.email === email);
            if (entry) entry.email = newEmail;
            saveAccountsDirectoryLocal();
            await saveAccountsDirectoryToCloud();
            renderAccountsDirectory();
        }

        document.getElementById('editacc-current-password').value = '';
        document.getElementById('editacc-new-email').value = '';
        document.getElementById('editacc-new-password').value = '';
        document.getElementById('editacc-new-password-confirm').value = '';

        showToast(`✅ แก้ไขบัญชี ${email} เรียบร้อยแล้ว`, 'success');
    } catch (error) {
        console.error('Edit account error:', error);
        try { await window.signOut(window.secondaryAuth); } catch (e) {}
        showToast('❌ แก้ไขบัญชีไม่สำเร็จ: ' + mapAuthErrorToThai(error), 'error');
    }
}

// 3) ลบบัญชี (ต้องทราบรหัสผ่านปัจจุบันของบัญชีนั้น)
async function deleteUserAccount() {
    if (!window.isAppAdmin) { showToast('เฉพาะผู้ดูแลระบบเท่านั้น', 'error'); return; }

    const email = document.getElementById('delacc-email')?.value.trim() || '';
    const password = document.getElementById('delacc-password')?.value || '';

    const locked = (window._accessUsers || []).find(u => (u.email || '').toLowerCase() === email.toLowerCase() && (u.bootstrap || u.self));
    if (locked) {
        alert('ลบบัญชีแอดมินตั้งต้นหรือบัญชีของตัวเองไม่ได้');
        return;
    }

    if (!email || !password) {
        alert('กรุณากรอกอีเมลและรหัสผ่านปัจจุบันของบัญชีที่จะลบ');
        return;
    }
    if (!window.secondaryAuth) {
        alert('ระบบยังไม่พร้อมใช้งาน กรุณารอสักครู่แล้วลองใหม่');
        return;
    }
    if (!confirm(`⚠️ ยืนยันการลบบัญชี ${email}?\n\nไม่สามารถกู้คืนได้ ผู้ใช้บัญชีนี้จะไม่สามารถเข้าสู่ระบบแอปนี้ได้อีก`)) {
        return;
    }

    showToast('⏳ กำลังลบบัญชี...', 'warning');

    try {
        const cred = await window.signInWithEmailAndPassword(window.secondaryAuth, email, password);
        const targetUser = cred.user;

        await window.deleteUser(targetUser);

        // ล้างสิทธิ์และโปรไฟล์ของบัญชีที่ลบ
        for (const col of ['approved_users', 'admins', 'user_profiles']) {
            try { await window.deleteDoc(window.doc(window.db, col, targetUser.uid)); }
            catch (e) { console.warn('ล้างข้อมูลสิทธิ์ไม่สำเร็จ:', col, e); }
        }

        accountsDirectory = accountsDirectory.filter(a => a.email !== email);
        saveAccountsDirectoryLocal();
        await saveAccountsDirectoryToCloud();
        renderAccountsDirectory();

        document.getElementById('delacc-email').value = '';
        document.getElementById('delacc-password').value = '';

        showToast(`✅ ลบบัญชี ${email} เรียบร้อยแล้ว`, 'success');
    } catch (error) {
        console.error('Delete account error:', error);
        try { await window.signOut(window.secondaryAuth); } catch (e) {}
        showToast('❌ ลบบัญชีไม่สำเร็จ: ' + mapAuthErrorToThai(error), 'error');
    }
}

// =============================================
// 29. SAVE AND RESTORE DATA FUNCTIONS
// =============================================

// 29.0 รวบรวม "การตั้งค่าทั้งหมด" ที่ผู้ใช้เคยตั้งไว้ในเมนูการตั้งค่าต่างๆ
// เพื่อแนบไปกับไฟล์สำรองข้อมูล จะได้ไม่ต้องตั้งค่าใหม่ตอนกู้คืน
function collectAllSettingsForBackup() {
    const cutoffInput = document.getElementById('cutoff-keep-days');
    return {
        reportTelegramConfig: getFromLocalStorage('reportTelegramConfig') || null,
        backupTelegramConfig: getFromLocalStorage('backupTelegramConfig') || null,
        carryForwardStats: getFromLocalStorage('carryForwardStats') || null,
        accountsDirectory: getFromLocalStorage('accountsDirectory') || null,
        backupPassword: getFromLocalStorage('backupPassword') || null,
        cutoffKeepDays: cutoffInput ? cutoffInput.value : null,
        appFooterConfig: typeof getActiveFooterSettings === 'function' ? getActiveFooterSettings() : null,
        // ข้อความที่เก็บไว้ (ปุ่มเก็บข้อความรายละเอียด) รายการกลางที่ใช้ร่วมกันทุกบัญชี
        detailSnippets: Array.isArray(window.__detailSnippetsCache) ? window.__detailSnippetsCache : null
    };
}

// 29.0.1 นำ "การตั้งค่าทั้งหมด" ที่แนบมาในไฟล์สำรอง กลับไปใช้งาน (Local + Cloud + UI)
async function applySettingsFromBackup(settings, sourceActivities = []) {
    if (!settings || typeof settings !== 'object') return;

    const cloudUpdates = {};

    // ข้อความที่เก็บไว้: รวมเข้ากับของเดิม (ไม่ทับ ไม่ซ้ำ)
    if (Array.isArray(settings.detailSnippets) && settings.detailSnippets.length) {
        try {
            const n = await restoreDetailSnippetsFromBackup(settings.detailSnippets);
            if (n > 0) showToast(`✅ กู้คืนข้อความที่เก็บไว้ ${n} รายการ`, 'success');
        } catch (e) { console.warn('กู้คืนข้อความที่เก็บไว้ไม่สำเร็จ', e); }
    }

    // Bot Token (มีเฉพาะไฟล์สำรองก่อนรีเซ็ตที่เข้ารหัสแล้ว) — เขียนได้เฉพาะแอดมิน
    if (settings.telegramTokens && typeof settings.telegramTokens === 'object') {
        if (!window.isAppAdmin) {
            showToast('ℹ️ ไฟล์นี้มี Bot Token แต่ต้องเป็นแอดมินจึงกู้คืนได้ (ข้ามส่วนนี้)', 'warning');
        } else {
            for (const kind of ['report', 'backup']) {
                const tk = settings.telegramTokens[kind];
                if (!tk) continue;
                try {
                    await saveTelegramToken(kind, tk);
                    if (kind === 'report') {
                        reportTelegramConfig.tokenSet = true;
                        saveToLocalStorage('reportTelegramConfig', reportTelegramConfig);
                        saveTelegramConfigToCloud('reportTelegram', reportTelegramConfig);
                    } else {
                        backupTelegramConfig.tokenSet = true;
                        saveToLocalStorage('backupTelegramConfig', backupTelegramConfig);
                        saveTelegramConfigToCloud('backupTelegram', backupTelegramConfig);
                    }
                } catch (e) {
                    console.warn('กู้คืน Bot Token ไม่สำเร็จ', kind, e);
                    showToast(`⚠️ กู้คืน Bot Token (${kind === 'report' ? 'ส่งรูปสรุป' : 'สำรองข้อมูล'}) ไม่สำเร็จ: ${e.message}`, 'warning');
                }
            }
        }
    }

    if (settings.reportTelegramConfig) {
        reportTelegramConfig = { tokenSet: !!reportTelegramConfig.tokenSet, chatId: '', lastSentDateTime: '', ...stripTelegramToken(settings.reportTelegramConfig), ...(reportTelegramConfig.tokenSet ? { tokenSet: true } : {}) };
        saveToLocalStorage('reportTelegramConfig', reportTelegramConfig);
        cloudUpdates.reportTelegram = { ...stripTelegramToken(reportTelegramConfig), botToken: window.deleteField() };
    }

    if (settings.backupTelegramConfig) {
        backupTelegramConfig = { personMode: 'all', personNames: [], tokenSet: !!backupTelegramConfig.tokenSet, chatId: '', lastBackupDateTime: '', ...stripTelegramToken(settings.backupTelegramConfig), ...(backupTelegramConfig.tokenSet ? { tokenSet: true } : {}) };
        saveToLocalStorage('backupTelegramConfig', backupTelegramConfig);
        cloudUpdates.backupTelegram = { ...stripTelegramToken(backupTelegramConfig), botToken: window.deleteField() };
    }

    // ✅ ยอดยกมา (carryForwardStats / carryForwardSnapshot) กู้คืนแบบ "ปลอดภัยตามเงื่อนไข" เท่านั้น
    // เพื่อป้องกันบั๊กเดิม (ยอดสรุปนับซ้ำ) กรณีไฟล์มีรายละเอียดกิจกรรมทับซ้อนกับช่วงที่เคยถูกยกยอดไปแล้ว
    // เงื่อนไขการกู้คืน แบ่งเป็น 2 กรณี:
    //   1) carryForwardSnapshot (จากปุ่ม "สำรองแบบยกยอด") - คำนวณมาให้สอดคล้องกับ activities ในไฟล์เดียวกันเสมอ ปลอดภัย 100%
    //   2) carryForwardStats (แบบเดิม แนบมากับไฟล์สำรองปกติทุกไฟล์) - จะกู้คืนก็ต่อเมื่อ activities ในไฟล์นี้
    //      "ไม่มีวันที่ทับซ้อน" กับช่วงที่ถูกตัดยอดไปแล้ว (a.date <= cutoffDate) เท่านั้น เช่น กรณีตัดยอดจริงไปแล้ว
    //      แล้วค่อยสำรองข้อมูลตามปกติ (activities ที่เหลือจะเป็นแค่ช่วงหลังตัดยอด ไม่ทับซ้อน จึงปลอดภัย)
    if (settings.carryForwardSnapshot) {
        carryForwardStats = { ...getDefaultCarryForwardStats(), ...settings.carryForwardSnapshot };
        markCarryForwardOrigin(carryForwardStats, 'carry_forward_backup');
        saveCarryForwardStatsLocal();
        cloudUpdates.carryForwardStats = carryForwardStats;
        console.log('✅ กู้คืนยอดยกมา (carryForwardSnapshot) จากไฟล์สำรองแบบยกยอดเรียบร้อย');
    } else if (settings.carryForwardStats && settings.carryForwardStats.earliestDateEver) {
        const cfStats = settings.carryForwardStats;
        const cutoffDate = cfStats.cutoffDate;
        const hasOverlap = Array.isArray(sourceActivities) && cutoffDate &&
            sourceActivities.some(a => a && a.date && a.date <= cutoffDate);

        if (!hasOverlap) {
            carryForwardStats = { ...getDefaultCarryForwardStats(), ...cfStats };
            markCarryForwardOrigin(carryForwardStats, 'backup_restore');
            saveCarryForwardStatsLocal();
            cloudUpdates.carryForwardStats = carryForwardStats;
            console.log('✅ กู้คืนยอดยกมา (carryForwardStats) จากไฟล์สำรองเรียบร้อย (ไม่พบข้อมูลทับซ้อนกับช่วงที่เคยตัดยอด)');
        } else {
            console.warn('⚠️ ข้ามการกู้คืนยอดยกมา (carryForwardStats) เพราะไฟล์นี้มีรายละเอียดกิจกรรมทับซ้อนกับช่วงที่เคยตัดยอดไปแล้ว เพื่อป้องกันยอดสรุปนับซ้ำ');
        }
    }

    if (settings.accountsDirectory && Array.isArray(settings.accountsDirectory)) {
        accountsDirectory = settings.accountsDirectory;
        saveToLocalStorage('accountsDirectory', accountsDirectory);
        cloudUpdates.accountsDirectory = accountsDirectory;
    }

    if (settings.backupPassword !== undefined && settings.backupPassword !== null && settings.backupPassword !== '') {
        window.appState.backupPassword = settings.backupPassword;
        backupPassword = settings.backupPassword;
        saveToLocalStorage('backupPassword', settings.backupPassword);
        cloudUpdates.backupPassword = settings.backupPassword;
    }

    if (settings.cutoffKeepDays) {
        const cutoffInput = document.getElementById('cutoff-keep-days');
        if (cutoffInput) cutoffInput.value = settings.cutoffKeepDays;
    }

    if (Object.keys(cloudUpdates).length > 0 && window.db && window.doc && window.setDoc) {
        try {
            const configRef = window.doc(window.db, 'public_settings', 'config');
            // ยอดยกมาเขียนทับทั้งก้อน (กันคีย์เก่าค้างใน Cloud) ส่วนค่าอื่นใช้ merge เหมือนเดิม
            const { carryForwardStats: cfToWrite, ...otherUpdates } = cloudUpdates;
            if (Object.keys(otherUpdates).length > 0) {
                await window.setDoc(configRef, otherUpdates, { merge: true });
            }
            if (cfToWrite) {
                await window.setDoc(configRef, { carryForwardStats: cfToWrite }, { mergeFields: ['carryForwardStats'] });
            }
            console.log('✅ Sync การตั้งค่าที่กู้คืนกลับขึ้น Cloud เรียบร้อย');
        } catch (e) {
            console.error('Settings restore sync error:', e);
        }
    }

    if (typeof renderTelegramSettingsUI === 'function') renderTelegramSettingsUI();
    if (typeof renderCarryForwardStatus === 'function') renderCarryForwardStatus();
    if (typeof renderAccountsDirectory === 'function') renderAccountsDirectory();
    if (typeof renderBackupPasswordStatus === 'function') renderBackupPasswordStatus();

    if (settings.appFooterConfig && typeof applyFooterSettings === 'function') {
        const restoredFooter = applyFooterSettings(settings.appFooterConfig);
        if (window.isAppAdmin && window.db && window.doc && window.setDoc && restoredFooter) {
            try {
                await window.setDoc(
                    window.doc(window.db, FOOTER_DOC_COLLECTION, FOOTER_DOC_ID),
                    { ...restoredFooter, updatedBy: currentUser?.email || 'backup_restore', updatedMs: Date.now() }
                );
            } catch (e) {
                console.warn('Footer backup sync warning:', e);
            }
        }
    }
}

function saveToFile() { 
    closeExportOptionsModal(); 
    
    const allActivities = getFromLocalStorage('activities') || [];
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];
    
    if (allActivities.length === 0 && allPersons.length === 0 && allActivityTypes.length === 0) { 
        alert("ไม่มีข้อมูลให้บันทึก"); 
        return; 
    } 
    
    const fileName = prompt("กรุณากรอกชื่อไฟล์สำหรับสำรองข้อมูล (ไม่ต้องใส่นามสกุล):", "บันทึกกิจกรรม");
    if (!fileName) return;
    
    handleSaveAs('json', fileName);
}

async function handleSaveAs(format, fileName) {
    const now = new Date();
    const dateTimeString = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    
    if (format === 'json') {
        const fullFileName = `${fileName}_${dateTimeString}.json`;
        
        const allActivities = getFromLocalStorage('activities') || [];
        const allPersons = getFromLocalStorage('persons') || [];
        const allActivityTypes = getFromLocalStorage('activityTypes') || [];
        
        const data = { 
            activities: allActivities, 
            persons: allPersons, 
            activityTypes: allActivityTypes, 
            settings: collectAllSettingsForBackup(),
            backupDate: new Date().toISOString(),
            version: '2.0',
            appName: 'บันทึกกิจกรรมประจำวัน'
        };
        
        let dataString = JSON.stringify(data, null, 2);
        
        if (window.appState.backupPassword) {
            alert('กำลังเข้ารหัสข้อมูล...');
            try {
                const encryptedObject = await encryptData(dataString, window.appState.backupPassword);
                
                const encryptedData = {
                    isEncrypted: true,
                    encryptedVersion: '1.0',
                    salt: encryptedObject.salt,
                    iv: encryptedObject.iv,
                    encryptedData: encryptedObject.encryptedData,
                    backupDate: new Date().toISOString(),
                    appName: 'บันทึกกิจกรรมประจำวัน'
                };
                
                dataString = JSON.stringify(encryptedData, null, 2);
            } catch (e) {
                alert('การเข้ารหัสล้มเหลว!'); 
                return;
            }
        }
        
        const blob = new Blob([dataString], { type: 'application/json' });
        downloadBlobFile(blob, fullFileName);
        
        notifyDataManagement('export');
        
        if (window.appState.backupPassword) {
            showToast('ส่งออกข้อมูลแบบเข้ารหัสเรียบร้อยแล้ว', 'success');
        } else {
            showToast('ส่งออกข้อมูลเรียบร้อยแล้ว', 'success');
        }
    }
}

function exportSelectedAccount() { 
    closeExportOptionsModal(); 
    
    const allActivities = getFromLocalStorage('activities') || [];
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];
    
    if (allActivities.length === 0 && allPersons.length === 0 && allActivityTypes.length === 0) { 
        alert("ไม่มีข้อมูลให้บันทึก"); 
        return; 
    } 
    
    const fileName = prompt("กรุณากรอกชื่อไฟล์สำหรับบันทึกบัญชีนี้ (ไม่ต้องใส่นามสกุล):", "กิจกรรมบัญชีปัจจุบัน");
    if (!fileName) return;
    
    handleExportSelectedAs('json', fileName);
}

async function handleExportSelectedAs(format, fileName) {
    const allActivities = getFromLocalStorage('activities') || [];
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];
    
    if (allActivities.length === 0 && allPersons.length === 0 && allActivityTypes.length === 0) {
        alert("ไม่มีข้อมูลให้บันทึก");
        return;
    }
    
    const now = new Date();
    const dateTimeString = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    
    if (format === 'json') {
        const fullFileName = `${fileName}_${dateTimeString}.json`;
        
        const data = { 
            activities: allActivities, 
            persons: allPersons, 
            activityTypes: allActivityTypes,
            settings: collectAllSettingsForBackup(),
            accountName: 'user',
            exportDate: new Date().toISOString(),
            version: '2.0',
            appName: 'บันทึกกิจกรรมประจำวัน',
            exportType: 'single_account'
        };
        
        let dataString = JSON.stringify(data, null, 2);
        
        if (window.appState.backupPassword) {
            alert('กำลังเข้ารหัสข้อมูล...');
            try {
                const encryptedObject = await encryptData(dataString, window.appState.backupPassword);
                dataString = JSON.stringify(encryptedObject, null, 2);
            } catch (e) {
                alert('การเข้ารหัสล้มเหลว!'); 
                return;
            }
        }
        
        const blob = new Blob([dataString], { type: 'application/json' });
        downloadBlobFile(blob, fullFileName);
        
        notifyDataManagement('export');
        showToast('บันทึกข้อมูลบัญชีปัจจุบันเรียบร้อยแล้ว', 'success');
    }
}

function initiateSingleDateExport() {
    const allActivities = getFromLocalStorage('activities') || [];
    
    if (allActivities.length === 0) {
        alert("ไม่มีข้อมูลกิจกรรมให้บันทึก");
        return;
    }
    
    closeExportOptionsModal();
    
    const thaiToday = getThaiDateString();
    document.getElementById('exportStartDate').value = thaiToday;
    document.getElementById('exportEndDate').value = thaiToday;
    
    document.getElementById('singleDateExportModal').style.display = 'flex';
}

function processDateRangeExport() {
    const startDate = document.getElementById('exportStartDate').value;
    const endDate = document.getElementById('exportEndDate').value;
    
    if (!startDate || !endDate) {
        alert("กรุณาเลือกช่วงวันที่ให้ครบถ้วน");
        return;
    }
    
    if (startDate > endDate) {
        alert("วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด");
        return;
    }
    
    const allActivities = getFromLocalStorage('activities') || [];
    const filteredActivities = allActivities.filter(activity => {
        return activity.date >= startDate && activity.date <= endDate;
    });
    
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];
    
    if (filteredActivities.length === 0) {
        if (startDate === endDate) {
            alert(`ไม่มีกิจกรรมในวันที่ ${formatDateForDisplay(startDate)}`);
        } else {
            alert(`ไม่มีกิจกรรมในช่วงวันที่ ${formatDateForDisplay(startDate)} ถึง ${formatDateForDisplay(endDate)}`);
        }
        closeSingleDateExportModal();
        return;
    }
    
    let fileName = '';
    if (startDate === endDate) {
        fileName = prompt("กรุณากรอกชื่อไฟล์สำหรับบันทึกข้อมูลวันที่นี้ (ไม่ต้องใส่นามสกุล):", 
                         `กิจกรรมวันที่_${formatDateForDisplay(startDate)}`);
    } else {
        fileName = prompt("กรุณากรอกชื่อไฟล์สำหรับบันทึกข้อมูลช่วงวันที่นี้ (ไม่ต้องใส่นามสกุล):", 
                         `กิจกรรมช่วงวันที่_${formatDateForDisplay(startDate)}_ถึง_${formatDateForDisplay(endDate)}`);
    }
    
    if (!fileName) {
        closeSingleDateExportModal();
        return;
    }
    
    const backupData = {
        activities: filteredActivities,
        persons: allPersons,
        activityTypes: allActivityTypes,
        settings: collectAllSettingsForBackup(),
        backupDate: new Date().toISOString(),
        version: '2.0',
        appName: 'บันทึกกิจกรรมประจำวัน',
        backupType: startDate === endDate ? 'single_date' : 'date_range',
        startDate: startDate,
        endDate: endDate,
        totalActivities: filteredActivities.length
    };
    
    handleDateRangeExportAs('json', fileName, backupData);
    closeSingleDateExportModal();
}

async function handleDateRangeExportAs(format, fileName, backupData) {
    const now = new Date();
    const dateTimeString = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    
    if (format === 'json') {
        const fullFileName = `${fileName}_${dateTimeString}.json`;
        let dataString = JSON.stringify(backupData, null, 2);
        
        if (window.appState.backupPassword) {
            alert('กำลังเข้ารหัสข้อมูล...');
            try {
                const encryptedObject = await encryptData(dataString, window.appState.backupPassword);
                
                const encryptedData = {
                    isEncrypted: true,
                    encryptedVersion: '1.0',
                    salt: encryptedObject.salt,
                    iv: encryptedObject.iv,
                    encryptedData: encryptedObject.encryptedData,
                    backupDate: new Date().toISOString(),
                    appName: 'บันทึกกิจกรรมประจำวัน',
                    backupType: backupData.backupType,
                    startDate: backupData.startDate,
                    endDate: backupData.endDate,
                    totalActivities: backupData.totalActivities
                };
                
                dataString = JSON.stringify(encryptedData, null, 2);
            } catch (e) {
                alert('การเข้ารหัสล้มเหลว!'); 
                return;
            }
        }
        
        const blob = new Blob([dataString], { type: 'application/json' });
        downloadBlobFile(blob, fullFileName);
        
        if (backupData.startDate === backupData.endDate) {
            showToast(`บันทึกข้อมูลวันที่ ${formatDateForDisplay(backupData.startDate)} เรียบร้อยแล้ว`, 'success');
        } else {
            showToast(`บันทึกข้อมูลช่วงวันที่ ${formatDateForDisplay(backupData.startDate)} ถึง ${formatDateForDisplay(backupData.endDate)} เรียบร้อยแล้ว`, 'success');
        }
    }
}

function exportActivities() {
    const allActivities = getFromLocalStorage('activities') || [];
    
    if (allActivities.length === 0) {
        alert('ไม่มีกิจกรรมที่บันทึกไว้');
        return;
    }
    
    const now = new Date();
    const day = now.getDate().toString().padStart(2, '0');
    const month = (now.getMonth() + 1).toString().padStart(2, '0');
    const year = (now.getFullYear() + 543).toString();
    const hours = now.getHours().toString().padStart(2, '0');
    const minutes = now.getMinutes().toString().padStart(2, '0');
    
    const timestamp = day + month + year + hours + minutes;

    const dataStr = JSON.stringify(allActivities, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    downloadBlobFile(dataBlob, `ข้อมูลกิจกรรม${timestamp}.json`);
    
    notifyDataManagement('export');
}

function restoreData(file) {
    if (!file) return;
    
    const reader = new FileReader();
    
    reader.onload = async function(e) {
        try {
            let content = e.target.result;
            let backupData;
            
            console.log('ไฟล์ที่อ่านได้:', content.substring(0, 200));
            
            try {
                backupData = JSON.parse(content);
                console.log('อ่านไฟล์สำเร็จแบบไม่เข้ารหัส');
            } catch (jsonError) {
                console.log('ไม่ใช่ JSON ธรรมดา:', jsonError);
                throw new Error('รูปแบบไฟล์ไม่ถูกต้อง');
            }
            
            let finalDataToMerge = null;
            
            if (backupData && backupData.isEncrypted === true) {
                console.log('ตรวจพบไฟล์ที่ถูกเข้ารหัส');
                const password = prompt("ไฟล์นี้ถูกเข้ารหัส กรุณากรอกรหัสผ่านเพื่อถอดรหัส:");
                if (!password) { 
                    alert("ยกเลิกการนำเข้าไฟล์"); 
                    document.getElementById('restoreFile').value = ''; 
                    return; 
                }
                
                alert('กำลังถอดรหัส...');
                try {
                    const decryptedString = await decryptData(backupData, password);
                    if (decryptedString) {
                        finalDataToMerge = JSON.parse(decryptedString);
                        console.log('ถอดรหัสสำเร็จ!');
                    } else {
                        alert("ถอดรหัสล้มเหลว! รหัสผ่านอาจไม่ถูกต้อง"); 
                        document.getElementById('restoreFile').value = ''; 
                        return;
                    }
                } catch (decryptError) {
                    console.error('ข้อผิดพลาดในการถอดรหัส:', decryptError);
                    alert("ถอดรหัสล้มเหลว! รหัสผ่านอาจไม่ถูกต้อง"); 
                    document.getElementById('restoreFile').value = ''; 
                    return;
                }
            } else {
                finalDataToMerge = backupData;
            }
            
            if (!finalDataToMerge || typeof finalDataToMerge !== 'object') {
                throw new Error('ไม่พบข้อมูลในไฟล์ หรือรูปแบบไม่ถูกต้อง');
            }
            
            const isValidBackup = isValidBackupFile(finalDataToMerge);
            
            if (!isValidBackup) {
                throw new Error('ไฟล์นี้ไม่ใช่ไฟล์สำรองข้อมูลของแอปบันทึกกิจกรรม');
            }
            
            if (!confirm('การกู้คืนข้อมูลจะเพิ่มข้อมูลใหม่เข้าไปในข้อมูลปัจจุบัน คุณแน่ใจหรือไม่?')) {
                document.getElementById('restoreFile').value = '';
                return;
            }
            
            if (finalDataToMerge.backupMode === 'carry_forward') {
                const keepDaysNote = finalDataToMerge.carryForwardKeepDays ? ` (${finalDataToMerge.carryForwardKeepDays} วันล่าสุด)` : '';
                const confirmReplaceMsg =
                    `⚠️ ไฟล์นี้เป็น "ไฟล์สำรองแบบยกยอด"${keepDaysNote}\n\n` +
                    `การกู้คืนจะ "แทนที่" ข้อมูลรายละเอียดกิจกรรมทั้งหมดในระบบด้วยข้อมูลในไฟล์นี้ทันที\n` +
                    `รายละเอียดกิจกรรมเก่าที่ไม่อยู่ในไฟล์นี้จะถูกลบออกจากระบบจริง (ทั้งเครื่องนี้และ Firestore) ` +
                    `เหลือไว้เฉพาะยอดยกมาแทน (ยอดสรุปรวมจะยังถูกต้องเหมือนเดิม)\n\n` +
                    `ไม่สามารถย้อนกลับการลบนี้ได้ ต้องการดำเนินการต่อหรือไม่?`;
                if (!confirm(confirmReplaceMsg)) {
                    document.getElementById('restoreFile').value = '';
                    return;
                }
            }
            
            updateDataWithBackup(finalDataToMerge);
            
        } catch (error) {
            console.error('Error restoring data:', error);
            alert('ไม่สามารถกู้คืนข้อมูลได้: ' + error.message);
            document.getElementById('restoreFile').value = '';
        }
    };
    
    reader.onerror = function() {
        alert('เกิดข้อผิดพลาดในการอ่านไฟล์');
        document.getElementById('restoreFile').value = '';
    };
    
    reader.readAsText(file);
}

function isValidBackupFile(data) {
    if (!data || typeof data !== 'object') {
        return false;
    }
    
    const possibleStructures = [
        () => data.activities !== undefined && Array.isArray(data.activities),
        () => data.persons !== undefined && data.activityTypes !== undefined,
        () => data.appName === 'บันทึกกิจกรรมประจำวัน',
        () => data.backupDate !== undefined,
        () => Array.isArray(data) && data.length > 0 && data[0].activityName !== undefined,
        () => data.isEncrypted === true && data.encryptedData !== undefined
    ];
    
    return possibleStructures.some(check => {
        try {
            return check();
        } catch (e) {
            return false;
        }
    });
}

async function updateDataWithBackup(backupData) {
    const user = window.auth.currentUser;
    if (!user) {
        alert('กรุณาเข้าสู่ระบบก่อนกู้คืนข้อมูล เพื่อให้ข้อมูลซิงค์ออนไลน์ได้');
        return;
    }

    showToast('⏳ กำลังเตรียมข้อมูลเพื่ออัปโหลด...', 'info');

    let mergedPersons = getFromLocalStorage('persons') || [];
    if (backupData.persons && Array.isArray(backupData.persons)) {
        mergedPersons = mergePersons(mergedPersons, backupData.persons);
        saveToLocalStorage('persons', mergedPersons);
    }

    let mergedActivityTypes = getFromLocalStorage('activityTypes') || [];
    if (backupData.activityTypes && Array.isArray(backupData.activityTypes)) {
        mergedActivityTypes = mergeActivityTypes(mergedActivityTypes, backupData.activityTypes);
        saveToLocalStorage('activityTypes', mergedActivityTypes);
    }

    // ดึง activities จากไฟล์สำรองไว้ก่อน เพื่อใช้ตรวจสอบความปลอดภัยของยอดยกมา (carryForwardStats) ด้านล่าง
    let sourceActivities = [];
    if (backupData.activities && Array.isArray(backupData.activities)) {
        sourceActivities = backupData.activities;
    } else if (Array.isArray(backupData)) {
        sourceActivities = backupData;
    }

    // 🔧 กู้คืน "การตั้งค่าทั้งหมด" ที่แนบมาในไฟล์สำรอง (ถ้ามี) เพื่อไม่ต้องตั้งค่าใหม่
    if (backupData.settings) {
        await applySettingsFromBackup(backupData.settings, sourceActivities);
    }

    try {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        await window.setDoc(configRef, {
            persons: mergedPersons,
            activityTypes: mergedActivityTypes
        }, { merge: true });
        console.log("✅ Sync การตั้งค่าเรียบร้อย");
    } catch (e) {
        console.error("Settings sync error:", e);
    }

    // ✅ ไฟล์ "สำรองแบบยกยอด" (backupMode: 'carry_forward') มีรายละเอียดกิจกรรมแค่ N วันล่าสุดเท่านั้น
    // (ส่วนที่เก่ากว่านั้นถูกยกยอดรวมไว้ใน carryForwardSnapshot แล้ว) ดังนั้นการกู้คืนไฟล์ประเภทนี้
    // ต้อง "แทนที่" ข้อมูลกิจกรรมทั้งหมด (ลบของเก่าที่ไม่อยู่ในไฟล์ทิ้งทั้ง Local และ Firestore)
    // ไม่ใช่แค่ "เพิ่ม" (merge) เหมือนไฟล์สำรองปกติ ไม่งั้นรายละเอียดเก่าที่ควรถูกยกยอดจะยังค้างอยู่
    // ทำให้ยอดสรุปนับซ้ำกับ carryForwardSnapshot ที่เพิ่งกู้คืนไป
    const isCarryForwardRestore = backupData.backupMode === 'carry_forward';
    const currentActivities = getFromLocalStorage('activities') || [];

    let mergedActivities;
    let idsToDeleteFromFirestore = [];

    if (isCarryForwardRestore) {
        const backupIds = new Set(sourceActivities.map(a => a.id).filter(Boolean));
        idsToDeleteFromFirestore = currentActivities
            .filter(a => a.id && !backupIds.has(a.id))
            .map(a => a.id);
        mergedActivities = sourceActivities; // แทนที่ทั้งหมดด้วยข้อมูลในไฟล์สำรอง
    } else {
        mergedActivities = mergeActivities(currentActivities, sourceActivities);
    }
    saveToLocalStorage('activities', mergedActivities);

    // 🔧 ถ้ารายละเอียดที่กู้คืน/รวมเข้ามาซ้อนกับช่วงที่ยกยอดไปแล้ว ให้หักออกจากยอดยกมา กันนับซ้ำ
    // (เช่น โหลดไฟล์สำรอง "ก่อนตัดยอด" กลับเข้ามา หรือโหลดไฟล์ตัดยอดทับข้อมูลที่มีรายละเอียดครบอยู่แล้ว)
    if (!isCarryForwardRestore) {
        try {
            await reconcileCarryForwardWithActivities(mergedActivities, { interactive: true });
        } catch (e) {
            console.error('reconcileCarryForwardWithActivities error:', e);
        }
    }

    // 🗑️ ลบกิจกรรมเก่าที่ถูกยกยอดไปแล้ว (ไม่อยู่ในไฟล์สำรองแบบยกยอด) ออกจาก Firestore จริง
    if (idsToDeleteFromFirestore.length > 0) {
        showToast(`🗑️ กำลังลบข้อมูลเก่าที่ถูกยกยอด ${idsToDeleteFromFirestore.length} รายการ...`, 'info');
        try {
            const deleteBatchSize = 400;
            const deleteBatches = [];
            let currentDeleteBatch = window.writeBatch(window.db);
            let deleteCount = 0;

            idsToDeleteFromFirestore.forEach((id, index) => {
                const docRef = getActivityDocRef(id);
                currentDeleteBatch.delete(docRef);
                deleteCount++;
                if (deleteCount >= deleteBatchSize || index === idsToDeleteFromFirestore.length - 1) {
                    deleteBatches.push(currentDeleteBatch);
                    currentDeleteBatch = window.writeBatch(window.db);
                    deleteCount = 0;
                }
            });

            await Promise.all(deleteBatches.map(b => b.commit()));
            console.log(`✅ ลบข้อมูลเก่าที่ถูกยกยอด ${idsToDeleteFromFirestore.length} รายการเรียบร้อย`);
        } catch (error) {
            console.error('ลบข้อมูลเก่าที่ยกยอดไม่สำเร็จ:', error);
            showToast('❌ ลบข้อมูลเก่าที่ยกยอดไม่สำเร็จ: ' + error.message, 'error');
        }
    }

    const activitiesToSync = sourceActivities;
    const total = activitiesToSync.length;
    
    if (total === 0 && idsToDeleteFromFirestore.length === 0) {
        showToast('ไม่พบรายการกิจกรรมใหม่ในไฟล์', 'info');
        loadUserActivities();
        return;
    }

    if (total === 0) {
        // ไม่มีรายการให้อัปโหลด แต่ลบข้อมูลเก่าไปแล้ว (กรณีไฟล์ยกยอดที่ไม่มีรายละเอียดเหลือเลย)
        window.activities = mergedActivities;
        window.appState.activities = mergedActivities;
        showToast(`✅ กู้คืนสำเร็จ! (ลบข้อมูลเก่าที่ยกยอด ${idsToDeleteFromFirestore.length} รายการ)`, 'success');
        loadUserActivities();
        populateActivityTypeDropdowns('activityTypeSelect');
        populatePersonDropdown('personSelect');
        populatePersonFilter();
        document.getElementById('restoreFile').value = '';
        return;
    }

    const batchSize = 400;
    let batches = [];
    let currentBatch = window.writeBatch(window.db);
    let count = 0;

    showToast(`🚀 กำลังอัปโหลดกิจกรรม ${total} รายการ...`, 'info');

    const restorePartNames = new Set(activitiesToSync.map(a => getActivityPartitionName(a.date)));
    await Promise.all([...restorePartNames].map(registerActivityPartition));

    activitiesToSync.forEach((activity, index) => {
        let docRef;
        const partName = getActivityPartitionName(activity.date);
        const knownCol = activity.id ? window.activityColById[activity.id] : null;
        if (activity.id) {
            docRef = window.doc(window.db, partName, activity.id);
        } else {
            docRef = window.doc(window.collection(window.db, partName));
            activity.id = docRef.id;
        }

        // ถ้ากิจกรรมนี้เคยอยู่คนละช่วง (เช่นที่เก็บเดิม) ให้ย้ายมาช่วงที่ถูกต้อง ไม่ทิ้งสำเนาซ้ำ
        if (knownCol && knownCol !== partName) {
            currentBatch.delete(window.doc(window.db, knownCol, activity.id));
            count++;
        }
        currentBatch.set(docRef, activity, { merge: true });
        count++;

        if (count >= batchSize || index === total - 1) {
            batches.push(currentBatch);
            currentBatch = window.writeBatch(window.db);
            count = 0;
        }
    });

    try {
        await Promise.all(batches.map(batch => batch.commit()));

        // อัปเดต window.activities ทันที (ไม่ต้องรอ Firestore listener) เพื่อให้ตารางกิจกรรมแสดงผลถูกต้องทันที
        window.activities = mergedActivities;
        window.appState.activities = mergedActivities;

        const restoredCarryForward = backupData.settings && backupData.settings.carryForwardSnapshot;
        let successMsg = `✅ กู้คืนและซิงค์ข้อมูล ${total} รายการสำเร็จ!`;
        if (isCarryForwardRestore) {
            successMsg = `✅ กู้คืนแบบยกยอดสำเร็จ! คงเหลือรายละเอียด ${total} รายการ` +
                (idsToDeleteFromFirestore.length > 0 ? ` (ลบข้อมูลเก่าที่ถูกยกยอดออก ${idsToDeleteFromFirestore.length} รายการ)` : '') +
                (restoredCarryForward ? ' พร้อมยอดยกมา ยอดสรุปครบเหมือนก่อนยกยอด' : '');
        } else if (restoredCarryForward) {
            successMsg += ' (พร้อมยอดยกมา ทำให้ยอดสรุปครบเหมือนก่อนยกยอด)';
        }
        showToast(successMsg, 'success');
        
        loadUserActivities();
        populateActivityTypeDropdowns('activityTypeSelect');
        populatePersonDropdown('personSelect');
        populatePersonFilter();

        document.getElementById('restoreFile').value = '';

    } catch (error) {
        console.error("Batch upload error:", error);
        showToast('❌ เกิดข้อผิดพลาดในการซิงค์: ' + error.message, 'error');
        alert('เกิดข้อผิดพลาดในการซิงค์ข้อมูล: ' + error.message);
    }
}

function mergeActivities(currentActivities, newActivities) {
    const merged = [...currentActivities];
    const existingIds = new Set(currentActivities.map(a => a.id));
    
    newActivities.forEach(newActivity => {
        if (!existingIds.has(newActivity.id)) {
            merged.push(newActivity);
            existingIds.add(newActivity.id);
        }
        else if (newActivity.person && !currentActivities.some(a => a.id === newActivity.id && a.person === newActivity.person)) {
            const newActivityWithNewId = {
                ...newActivity,
                id: Date.now().toString() + Math.random().toString(36).substr(2, 9)
            };
            merged.push(newActivityWithNewId);
        }
    });
    
    return merged;
}

function mergePersons(currentPersons, newPersons) {
    const merged = [...currentPersons];
    const existingNames = new Set(currentPersons.map(p => p.name));
    
    newPersons.forEach(newPerson => {
        if (!existingNames.has(newPerson.name)) {
            merged.push(newPerson);
            existingNames.add(newPerson.name);
        }
    });
    
    return merged;
}

function mergeActivityTypes(currentTypes, newTypes) {
    const merged = [...currentTypes];
    const existingNames = new Set(currentTypes.map(t => t.name));
    
    newTypes.forEach(newType => {
        if (!existingNames.has(newType.name)) {
            merged.push(newType);
            existingNames.add(newType.name);
        }
    });
    
    return merged;
}

// =============================================
// 30. SUMMARY FUNCTIONS
// =============================================

// =============================================
// 30.0 ตัวช่วยสรุป: ย้อนหลังกี่วัน / ต่ำสุด-สูงสุดต่อวัน / ยอดรวมที่บันทึกทั้งหมด / ติ๊กแสดงรายละเอียด
// =============================================

// คืนชื่อผู้ทำกิจกรรมที่ใช้กรอง (ถ้ามีคนเดียวเลือกให้อัตโนมัติ เหมือน viewSummary)
function getSummaryActualPerson() {
    const persons = getFromLocalStorage('persons') || [];
    if (persons.length === 1) return persons[0].name;
    const pf = document.getElementById('personFilter');
    return pf ? pf.value : 'all';
}

// บวก/ลบวันของวันที่รูปแบบ YYYY-MM-DD (คำนวณแบบเวลาท้องถิ่น ไม่ใช้ toISOString เพราะจะเพี้ยนข้ามวันในเขตเวลาไทย)
function addDaysISO(iso, delta) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
    if (!m) return iso;
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function getAllActivitiesForSummary() {
    return window.activities || (window.appState && window.appState.activities) || [];
}

// วันล่าสุดที่มีบันทึกกิจกรรม (นับเฉพาะกิจกรรมที่ >= 5 นาที เหมือนที่หน้าสรุปนับ)
function getLatestActivityDate(personFilter) {
    let latest = null;
    getAllActivitiesForSummary().forEach(a => {
        if (!a || !a.date) return;
        if (personFilter && personFilter !== 'all' && a.person !== personFilter) return;
        if (calculateDuration(a.startTime, a.endTime) < 5) return;
        if (!latest || a.date > latest) latest = a.date;
    });
    return latest;
}

function getSummaryDaysBack() {
    const el = document.getElementById('summary-days-back');
    const n = el ? parseInt(el.value, 10) : 0;
    return n > 0 ? Math.min(n, 3650) : 0;
}

function updateDaysBackHint(n, start, end) {
    const hint = document.getElementById('summary-days-back-hint');
    if (hint) {
        if (!n) {
            hint.textContent = 'ใส่จำนวนวัน ระบบจะนับย้อนหลังจากวันล่าสุดที่มีกิจกรรม (รวมวันนั้น) หรือจะเลือกวันที่เองด้านล่างก็ได้';
        } else if (!start) {
            hint.textContent = '⚠️ ยังไม่พบข้อมูลกิจกรรมสำหรับนับย้อนหลัง';
        } else {
            hint.textContent = `📌 ย้อนหลัง ${n} วัน นับจากวันล่าสุดที่มีกิจกรรม → ${formatDateForDisplay(start)} ถึง ${formatDateForDisplay(end)}`;
        }
    }
    document.querySelectorAll('.days-back-quick-btn').forEach(btn => {
        const active = n > 0 && Number(btn.getAttribute('data-days')) === n;
        btn.style.backgroundColor = active ? '#7d5fff' : '#fff';
        btn.style.color = active ? '#fff' : '#546de5';
    });
}

// ใส่ช่วงวันที่ลงช่อง "จากวันที่/ถึงวันที่" ตามจำนวนวันย้อนหลัง
function applyDaysBackToRange(personFilter, n) {
    const latest = getLatestActivityDate(personFilter);
    if (!latest) {
        updateDaysBackHint(n, null, null);
        return null;
    }
    const start = addDaysISO(latest, -(n - 1));
    window.__settingDaysRange = true;
    try {
        document.getElementById('summary-start-date').value = start;
        document.getElementById('summary-end-date').value = latest;
    } finally {
        window.__settingDaysRange = false;
    }
    updateDaysBackHint(n, start, latest);
    return { start: start, end: latest };
}

function refreshDaysBackRange() {
    const n = getSummaryDaysBack();
    if (!n) { updateDaysBackHint(0); return; }
    applyDaysBackToRange(getSummaryActualPerson(), n);
}

function onSummaryDaysBackInput() {
    refreshDaysBackRange();
}

function setSummaryDaysBack(n) {
    const el = document.getElementById('summary-days-back');
    if (el) el.value = n;
    refreshDaysBackRange();
}

function clearSummaryDaysBack() {
    const el = document.getElementById('summary-days-back');
    if (el) el.value = '';
    updateDaysBackHint(0);
}

function isShowSummaryDetails() {
    const el = document.getElementById('summary-show-details');
    return el ? el.checked : true;
}

// วันที่ทำกิจกรรมรวมน้อยที่สุด/มากที่สุด ในช่วงที่สรุป (ต้องมีอย่างน้อย 2 วันถึงจะเทียบกันได้)
function getDailyExtremes(activities) {
    const byDate = {};
    activities.forEach(a => {
        byDate[a.date] = (byDate[a.date] || 0) + calculateDuration(a.startTime, a.endTime);
    });
    const dates = Object.keys(byDate).sort().reverse(); // วันล่าสุดก่อน (ถ้าเท่ากันเลือกวันล่าสุด)
    if (dates.length < 2) return null;
    let min = { date: dates[0], minutes: byDate[dates[0]] };
    let max = { date: dates[0], minutes: byDate[dates[0]] };
    dates.forEach(d => {
        const m = byDate[d];
        if (m < min.minutes) min = { date: d, minutes: m };
        if (m > max.minutes) max = { date: d, minutes: m };
    });
    return { min: min, max: max, dayCount: dates.length };
}

// ยอดรวมเวลาของ "ทุกกิจกรรมที่บันทึกไว้" (รวมยอดยกมา) ตามผู้ทำกิจกรรมที่เลือก
function getOverallRecordedTotals(personFilter) {
    const list = getAllActivitiesForSummary().filter(a => {
        if (!a || !a.date) return false;
        if (personFilter && personFilter !== 'all' && a.person !== personFilter) return false;
        return calculateDuration(a.startTime, a.endTime) >= 5;
    });
    const total = list.reduce((sum, a) => sum + calculateDuration(a.startTime, a.endTime), 0);
    const dates = [...new Set(list.map(a => a.date))].sort();
    const cf = applyCarryForwardToTotals(null, personFilter, {}, total, dates.length);
    return {
        totalMinutes: cf.totalDurationAll,
        dayCount: cf.daysWithActivities,
        firstDate: cf.earliestDateOverride || dates[0] || null,
        complete: window.fullDataLoaded === true
    };
}

// รายการข้อมูลเพิ่มเติมที่แสดงต่อท้าย "สรุปจำนวนวัน" ทุกรูปแบบ (หน้าจอ / PDF / XLSX)
function getSummaryExtraLines(activities, startDate, personFilter, cfResult) {
    const lines = [];

    // สรุปไม่ครบทั้งหมด (เลือกวัน/ช่วงวันที่) -> แสดงยอดรวมของทุกกิจกรรมที่บันทึกไว้ ถึงวันที่สรุป
    if (startDate) {
        const o = getOverallRecordedTotals(personFilter);
        if (o.totalMinutes > 0) {
            let value = `${formatDuration(o.totalMinutes)} (จาก ${o.dayCount} วันที่มีกิจกรรม)`;
            if (!o.complete) value += ' *ข้อมูลประวัติยังโหลดไม่ครบ';
            lines.push({
                label: `รวมเวลาที่บันทึกกิจกรรมทั้งหมด ถึงวันที่ ${formatDateForDisplay(getThaiDateString())}`,
                value: value
            });
        }
    }

    // เวลาที่ทำกิจกรรมได้น้อยที่สุด/มากที่สุด (ต่อวัน) ในช่วงที่สรุป
    const ex = getDailyExtremes(activities);
    if (ex) {
        const note = (cfResult && cfResult.earliestDateOverride) ? ' *เฉพาะวันที่ยังมีรายละเอียดในระบบ' : '';
        lines.push({
            label: 'เวลาทำกิจกรรมน้อยที่สุดต่อวัน',
            value: `${formatDuration(ex.min.minutes)} (วันที่ ${formatDateForDisplay(ex.min.date)})${note}`
        });
        lines.push({
            label: 'เวลาทำกิจกรรมมากที่สุดต่อวัน',
            value: `${formatDuration(ex.max.minutes)} (วันที่ ${formatDateForDisplay(ex.max.date)})${note}`
        });
    }
    return lines;
}

function renderSummaryExtraHTML(lines, mode) {
    return lines.map(l => mode === 'pdf'
        ? `<p class="data-row">• ${l.label}: ${l.value}</p>`
        : `<p style="margin: 3px 0; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.0;">• ${l.label} : ${l.value}</p>`
    ).join('\n');
}

(function initSummaryExtraControls() {
    function init() {
        // จำค่าติ๊ก "แสดงรายละเอียดกิจกรรม" ไว้ครั้งต่อไป
        const chk = document.getElementById('summary-show-details');
        if (chk) {
            try {
                const saved = localStorage.getItem('summaryShowDetails');
                if (saved !== null) chk.checked = saved === '1';
            } catch (e) { /* ไม่มี localStorage ก็ใช้ค่าเริ่มต้น */ }
            chk.addEventListener('change', function () {
                try { localStorage.setItem('summaryShowDetails', chk.checked ? '1' : '0'); } catch (e) { /* ignore */ }
            });
        }
        // ถ้าผู้ใช้แก้ "จากวันที่/ถึงวันที่" เอง ให้ล้างช่องจำนวนวัน เพื่อไม่ให้ขัดกัน
        ['summary-start-date', 'summary-end-date'].forEach(function (id) {
            const el = document.getElementById(id);
            if (!el) return;
            const onUserEdit = function () { if (!window.__settingDaysRange) clearSummaryDaysBack(); };
            el.addEventListener('input', onUserEdit);
            el.addEventListener('change', onUserEdit);
        });
        updateDaysBackHint(0);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();

function loadSummaryData() {
    const summaryType = document.getElementById('summary-type-select').value;
    const datePicker = document.getElementById('summary-date-picker');
    const dateRangePicker = document.getElementById('summary-date-range');
    
    updateSummaryPersonDisplay();
    
    datePicker.classList.add('hidden');
    dateRangePicker.classList.add('hidden');
    
    switch(summaryType) {
        case 'single-day':
            datePicker.classList.remove('hidden');
            break;
        case 'date-range':
            dateRangePicker.classList.remove('hidden');
            break;
        case 'brief-summary':
        case 'all-time':
            break;
    }
    
    if (summaryType === 'date-range') refreshDaysBackRange();

    console.log(`📊 โหลดการตั้งค่าสรุป: ${summaryType}`);
}

function viewSummary() {
    const summaryType = document.getElementById('summary-type-select').value;
    const datePicker = document.getElementById('summary-date');
    const startDatePicker = document.getElementById('summary-start-date');
    const endDatePicker = document.getElementById('summary-end-date');

    let startDate, endDate;
    let daysBack = 0;
    
    const allPersons = getFromLocalStorage('persons') || [];
    let actualPersonFilter = 'all';
    
    if (allPersons.length === 1) {
        actualPersonFilter = allPersons[0].name;
        console.log(`✅ มีผู้ทำกิจกรรมแค่คนเดียว: ${actualPersonFilter}, เลือกอัตโนมัติ`);
    } else {
        const personFilter = document.getElementById('personFilter');
        actualPersonFilter = personFilter ? personFilter.value : 'all';
    }
    
    switch(summaryType) {
        case 'single-day':
            if (!datePicker.value) {
                alert('กรุณาเลือกวันที่');
                return;
            }
            startDate = endDate = datePicker.value;
            break;
        case 'date-range':
            daysBack = getSummaryDaysBack();
            if (daysBack > 0) {
                // ย้อนหลัง N วัน นับจากวันล่าสุดที่มีกิจกรรม
                if (!applyDaysBackToRange(actualPersonFilter, daysBack)) {
                    alert('ไม่พบข้อมูลกิจกรรมสำหรับนับย้อนหลัง');
                    return;
                }
            }
            if (!startDatePicker.value || !endDatePicker.value) {
                alert('กรุณาเลือกช่วงวันที่ให้ครบถ้วน');
                return;
            }
            startDate = startDatePicker.value;
            endDate = endDatePicker.value;
            
            if (startDate > endDate) {
                alert('วันที่เริ่มต้นต้องไม่เกินวันที่สิ้นสุด');
                return;
            }
            break;
        case 'all-time':
        case 'brief-summary':
            startDate = null;
            endDate = null;
            break;
    }

    generateSummary(startDate, endDate, summaryType, actualPersonFilter, {
        daysBack: daysBack,
        showDetails: isShowSummaryDetails()
    });
}

function generateSummary(startDate, endDate, summaryType, personFilter = 'all', options = {}) {
    const allActivities = window.activities || window.appState.activities || [];
    const allPersons = getFromLocalStorage('persons') || [];
    
    let actualPersonFilter = personFilter;
    if (allPersons.length === 1 && personFilter === 'all') {
        actualPersonFilter = allPersons[0].name;
        console.log(`✅ มีผู้ทำกิจกรรมแค่คนเดียว: ${actualPersonFilter}, เลือกอัตโนมัติ`);
    }
    
    let filteredActivities = allActivities;
    
    if (startDate && endDate) {
        filteredActivities = allActivities.filter(activity => {
            return activity.date >= startDate && activity.date <= endDate;
        });
    } else if (startDate) {
        filteredActivities = allActivities.filter(activity => activity.date === startDate);
    }
    
    if (actualPersonFilter !== 'all') {
        filteredActivities = filteredActivities.filter(activity => activity.person === actualPersonFilter);
    }
    
    if (filteredActivities.length === 0) {
        let message = 'ไม่มีกิจกรรมในช่วงที่เลือก';
        if (actualPersonFilter !== 'all') {
            message += ` สำหรับผู้ทำกิจกรรม: ${actualPersonFilter}`;
        }
        alert(message);
        return;
    }
    
    summaryContext = {
        type: summaryType,
        startDate: startDate,
        endDate: endDate,
        personFilter: actualPersonFilter,
        activities: filteredActivities,
        daysBack: options.daysBack || 0,
        showDetails: options.showDetails !== false
    };
    
    document.getElementById('summaryOutputModal').style.display = 'flex';
    
    console.log(`📊 สรุปข้อมูล: ${summaryType}, กิจกรรม: ${filteredActivities.length} รายการ, ผู้ทำกิจกรรม: ${actualPersonFilter}`);
}

function handleSummaryOutput(outputType) {
    closeSummaryOutputModal();
    
    switch (outputType) {
        case 'display':
            displaySummary();
            break;
        case 'xlsx':
            if (typeof XLSX === 'undefined') {
                alert('ไม่สามารถส่งออกไฟล์ XLSX ได้ เนื่องจากไลบรารีไม่พร้อมใช้งาน');
                return;
            }
            exportSummaryToXLSX();
            break;
        case 'pdf':
            exportSummaryToPDF();
            break;
    }
}

function displaySummary() {
    const { type, activities: rawActivities, startDate, endDate, personFilter, daysBack = 0, showDetails = true } = summaryContext;
    
    const activities = rawActivities.filter(activity => {
        return calculateDuration(activity.startTime, activity.endTime) >= 5;
    });
    
    if (!activities || activities.length === 0) {
        alert('ไม่มีข้อมูลกิจกรรมที่มากกว่า 5 นาทีในช่วงที่เลือก');
        return;
    }

    let totalDurationAll = activities.reduce((total, activity) => {
        return total + calculateDuration(activity.startTime, activity.endTime);
    }, 0);

    const typeTotals = {};
    activities.forEach(activity => {
        const duration = calculateDuration(activity.startTime, activity.endTime);
        if (!typeTotals[activity.activityName]) {
            typeTotals[activity.activityName] = 0;
        }
        typeTotals[activity.activityName] += duration;
    });

    const activityDates = [...new Set(activities.map(activity => activity.date))];
    let daysWithActivities = activityDates.length;

    // รวมยอดยกมา (ถ้ามี) เข้ากับยอดของรายละเอียดที่เหลืออยู่ - เฉพาะโหมดสรุปรวมไม่ระบุช่วงวันที่
    const cfResult = applyCarryForwardToTotals(startDate, personFilter, typeTotals, totalDurationAll, daysWithActivities);
    totalDurationAll = cfResult.totalDurationAll;
    daysWithActivities = cfResult.daysWithActivities;

    let totalDays = 0;
    let daysWithoutActivities = 0;

    if (startDate && endDate) {
        const start = new Date(startDate);
        const end = new Date(endDate);
        totalDays = Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
        daysWithoutActivities = totalDays - daysWithActivities;
    } else if (startDate) {
        totalDays = 1;
        daysWithoutActivities = daysWithActivities > 0 ? 0 : 1;
    } else {
        if (activityDates.length > 0 || cfResult.earliestDateOverride) {
            const sortedDates = activityDates.length > 0 ? activityDates.sort() : [];
            const firstDateStr = cfResult.earliestDateOverride || sortedDates[0];
            const lastDateStr = sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : firstDateStr;
            const firstDate = new Date(firstDateStr);
            const lastDate = new Date(lastDateStr);
            totalDays = Math.floor((lastDate - firstDate) / (1000 * 60 * 60 * 24)) + 1;
            daysWithoutActivities = totalDays - daysWithActivities;
        } else {
            totalDays = 0;
            daysWithoutActivities = 0;
        }
    }

    const avgDurationPerDay = daysWithActivities > 0 ? totalDurationAll / daysWithActivities : 0;

    let dateRangeText = '';
    if (startDate && endDate) {
        if (startDate === endDate) {
            dateRangeText = `สรุปของวันที่ ${formatDateForDisplay(startDate)}`;
        } else {
            dateRangeText = `ช่วงวันที่ ${formatDateForDisplay(startDate)} ถึง ${formatDateForDisplay(endDate)}${daysBack > 0 ? ` (ย้อนหลัง ${daysBack} วัน)` : ''}`;
        }
    } else if (startDate) {
        dateRangeText = `สรุปของวันที่ ${formatDateForDisplay(startDate)}`;
    } else {
        const allDates = activityDates.sort();
        const rangeStart = cfResult.earliestDateOverride || (allDates.length > 0 ? allDates[0] : null);
        const rangeEnd = allDates.length > 0 ? allDates[allDates.length - 1] : rangeStart;
        if (rangeStart) {
            if (rangeStart === rangeEnd) {
                dateRangeText = `สรุปของวันที่ ${formatDateForDisplay(rangeStart)}`;
            } else {
                dateRangeText = `จากวันที่ ${formatDateForDisplay(rangeStart)} ถึง ${formatDateForDisplay(rangeEnd)}`;
            }
        } else {
            dateRangeText = 'ไม่มีกิจกรรมในช่วงที่เลือก';
        }
    }

    const allPersonsInSystem = getFromLocalStorage('persons') || [];
    
    let personSummaryText = '';
    if (allPersonsInSystem.length === 1) {
        personSummaryText = `สรุปกิจกรรมของ : ${allPersonsInSystem[0].name}`;
    } else if (activities.length > 0) {
        const allPersonsInActivities = [...new Set(activities.map(activity => activity.person))];
        personSummaryText = `สรุปกิจกรรมของ : ${personFilter === 'all' ? 'ทุกคน' : allPersonsInActivities.join(', ')}`;
    } else {
        personSummaryText = 'ไม่มีข้อมูลผู้ทำกิจกรรม';
    }

    let summaryHTML = `
        <div class="summaryResult" style="font-family: Arial, sans-serif; max-width: 900px; margin: 0 auto; padding: 10px 0.5px 5px 0.5px; border: 1.5px solid #F660EB; border-radius: 5px; background-color: #FAFAD2; text-align: center; line-height: 1.0; width: 100%; box-sizing: border-box;">
            <div style="text-align: center; margin: 2px 0;">
                <h3 style="color: blue; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.2; margin: 2px 0;">
                    ${personSummaryText}
                </h3>
            </div>
            <div style="text-align: center; margin: 2px 0;">
                <h3 style="color: blue; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.2; margin: 2px 0;">
                    สรุปวันที่ ${getCurrentDateTimeThai().replace(/(\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2})/, '$1 เวลา $2 น.')}
                </h3>
            </div>
            <div style="text-align: center; margin: 2px 0;">
                <h3 style="color: blue; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.2; margin: 2px 0;">
                    ${dateRangeText}
                </h3>
            </div>

            <div style="background-color: #FAFAD2; padding: 5px; margin: 5px 0; text-align: center; color: blue;">
                <h4 style="margin: 5px 0; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.2;">สรุปจำนวนวัน</h4>
                <p style="margin: 3px 0; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.0;">• จำนวนวันทั้งหมด : ${totalDays} วัน</p>
                <p style="margin: 3px 0; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.0;">• จำนวนวันที่มีกิจกรรม : ${daysWithActivities} วัน</p>
                <p style="margin: 3px 0; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.0;">• วันที่ไม่มีกิจกรรม : ${daysWithoutActivities} วัน</p>
                <p style="margin: 3px 0; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.0;">• เวลาเฉลี่ยต่อวัน : ${formatDuration(avgDurationPerDay)}</p>
                <p style="margin: 3px 0; font-size: clamp(0.75rem, 1vw, 0.9rem); line-height: 1.0;">• รวมเวลาทั้งหมด : ${formatDuration(totalDurationAll)}</p>
                ${renderSummaryExtraHTML(getSummaryExtraLines(activities, startDate, personFilter, cfResult), 'screen')}
            </div>

            <h4 style="color: #0056b3; margin: 5px 0; font-size: clamp(0.75rem, 1vw, 0.9rem);">
                สรุปตามประเภทกิจกรรม
            </h4>
            <table class="type-summary-table" style="width: 100%; border-collapse: collapse; margin: 5px 0; font-size: clamp(0.75rem, 1vw, 0.9rem);">
                <thead>
                    <tr style="background: linear-gradient(135deg, #ff9f43 0%, #ff8b33 100%); color: white;">
                        <th style="padding: 3px; border: 1px solid #ddd;">ประเภทกิจกรรม</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">ระยะเวลารวม</th> 
                    </tr>
                </thead>
                <tbody>
    `;

    Object.entries(typeTotals).forEach(([type, duration]) => {
        summaryHTML += `
            <tr>
                <td style="padding: 3px; border: 1px solid #ddd;">${type}</td>
                <td style="padding: 3px; border: 1px solid #ddd;">${formatDuration(duration)}</td>
            </tr>
        `;
    });

    summaryHTML += `
                </tbody>
            </table>
    `;

    if (!showDetails) {
        // ไม่ติ๊ก "แสดงรายละเอียดกิจกรรม" -> แสดงเฉพาะส่วนสรุปด้านบน ไม่แสดงตารางรายการกิจกรรม
    } else if (type === 'brief-summary') {
        summaryHTML += `
            <h4 style="color: #0056b3; margin: 5px 0; font-size: clamp(0.75rem, 1vw, 0.9rem);">
                กิจกรรมล่าสุด (15 รายการ)
            </h4>
            <table style="width: 100%; border-collapse: collapse; margin: 5px 0; font-size: clamp(0.7rem, 1vw, 0.8rem);">
                <thead>
                    <tr style="background: linear-gradient(135deg, #ff9f43 0%, #ff8b33 100%); color: white;">
                        <th style="padding: 3px; border: 1px solid #ddd;">กิจกรรม</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">วันที่</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">เวลาเริ่ม&สิ้นสุด</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">รวมเวลา</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">รายละเอียด</th>
                    </tr>
                </thead>
                <tbody>
        `;

        const latestActivities = [...activities]
            .sort((a, b) => {
                const dateCompare = b.date.localeCompare(a.date);
                if (dateCompare !== 0) return dateCompare;
                return b.startTime.localeCompare(a.startTime);
            })
            .slice(0, 15);

        latestActivities.forEach(activity => {
            const duration = calculateDuration(activity.startTime, activity.endTime);
            summaryHTML += `
                <tr>
                    <td style="padding: 3px; border: 1px solid #ddd;">${activity.activityName}</td>
                    <td style="padding: 3px; border: 1px solid #ddd;">${formatDateForDisplay(activity.date)}</td>
                    <td style="padding: 3px; border: 1px solid #ddd;">${activity.startTime} - ${activity.endTime}</td>
                    <td style="padding: 3px; border: 1px solid #ddd;">${formatDuration(duration)}</td>
                    <td style="padding: 3px; border: 1px solid #ddd;">${activity.details || '-'}</td>
                </tr>
            `;
        });

        summaryHTML += `
                </tbody>
            </table>
        `;
    } else {
        summaryHTML += `
            <h4 style="color: #0056b3; margin: 5px 0; font-size: clamp(0.75rem, 1vw, 0.9rem);">
                รายการกิจกรรมทั้งหมด (${activities.length} รายการ)
            </h4>
            <table style="width: 100%; border-collapse: collapse; margin: 4px 0; font-size: clamp(0.7rem, 1vw, 0.8rem);">
                <thead>
                    <tr style="background: linear-gradient(135deg, #ff9f43 0%, #ff8b33 100%); color: white;">
                        <th style="padding: 3px; border: 1px solid #ddd;">กิจกรรม</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">วันที่</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">เวลาเริ่ม&สิ้นสุด</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">รวมเวลา</th>
                        <th style="padding: 3px; border: 1px solid #ddd;">รายละเอียด</th>
                    </tr>
                </thead>
                <tbody>
        `;

        const sortedActivities = [...activities].sort((a, b) => {
            const dateCompare = b.date.localeCompare(a.date);
            if (dateCompare !== 0) return dateCompare;
            return b.startTime.localeCompare(a.startTime);
        });

        sortedActivities.forEach(activity => {
            const duration = calculateDuration(activity.startTime, activity.endTime);
            summaryHTML += `
                <tr>
                    <td style="padding: 3px; border: 1px solid #ddd;">${activity.activityName}</td>
                    <td style="padding: 3px; border: 1px solid #ddd;">${formatDateForDisplay(activity.date)}</td>
                    <td style="padding: 3px; border: 1px solid #ddd;">${activity.startTime} - ${activity.endTime}</td>
                    <td style="padding: 3px; border: 1px solid #ddd;">${formatDuration(duration)}</td>
                    <td style="padding: 3px; border: 1px solid #ddd;">${activity.details || '-'}</td>
                </tr>
            `;
        });

        summaryHTML += `
                </tbody>
            </table>
        `;
    }

    summaryHTML += `</div>`;

    document.getElementById('modalBodyContent').innerHTML = summaryHTML;
    document.getElementById('summaryModal').style.display = 'flex';
}

function exportSummaryToXLSX() {
    if (typeof XLSX === 'undefined') {
        alert('ไม่สามารถส่งออกไฟล์ XLSX ได้ เนื่องจากไลบรารีไม่พร้อมใช้งาน');
        return;
    }
    
    const { type, activities: rawActivities, startDate, endDate, personFilter, daysBack = 0, showDetails = true } = summaryContext;
    
    const activities = rawActivities.filter(activity => {
        return calculateDuration(activity.startTime, activity.endTime) >= 5;
    });

    if (activities.length === 0) {
        alert('ไม่มีข้อมูลกิจกรรมที่มากกว่า 5 นาทีสำหรับการส่งออก');
        return;
    }
    
    const allPersonsInSystem = getFromLocalStorage('persons') || [];
    let actualPersonFilter = personFilter;
    if (allPersonsInSystem.length === 1 && personFilter === 'all') {
        actualPersonFilter = allPersonsInSystem[0].name;
    }
    
    const personSummaryText = actualPersonFilter !== 'all' 
        ? `สรุปกิจกรรมของ: ${actualPersonFilter}` 
        : 'สรุปกิจกรรมของ: ทุกคน';

    let totalDurationAll = activities.reduce((total, activity) => {
        return total + calculateDuration(activity.startTime, activity.endTime);
    }, 0);
    
    const typeTotals = {};
    activities.forEach(activity => {
        const duration = calculateDuration(activity.startTime, activity.endTime);
        if (!typeTotals[activity.activityName]) {
            typeTotals[activity.activityName] = 0;
        }
        typeTotals[activity.activityName] += duration;
    });
    
    const activityDates = [...new Set(activities.map(activity => activity.date))];
    let daysWithActivities = activityDates.length;

    // รวมยอดยกมา (ถ้ามี) เข้ากับยอดของรายละเอียดที่เหลืออยู่ - เฉพาะโหมดสรุปรวมไม่ระบุช่วงวันที่
    const cfResult = applyCarryForwardToTotals(startDate, actualPersonFilter, typeTotals, totalDurationAll, daysWithActivities);
    totalDurationAll = cfResult.totalDurationAll;
    daysWithActivities = cfResult.daysWithActivities;
    
    let totalDays = 0;
    let daysWithoutActivities = 0;

    if (startDate && endDate) {
        const start = new Date(startDate);
        const end = new Date(endDate);
        totalDays = Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
        daysWithoutActivities = totalDays - daysWithActivities;
    } else {
         totalDays = daysWithActivities;
         daysWithoutActivities = 0;
    }
    
    const avgDurationPerDay = daysWithActivities > 0 ? totalDurationAll / daysWithActivities : 0;
    const sortedActivities = [...activities].sort((a, b) => {
        const dateCompare = b.date.localeCompare(a.date);
        if (dateCompare !== 0) return dateCompare;
        return b.startTime.localeCompare(a.startTime);
    });

    const isBrief = type === 'brief-summary';
    const activitiesToDisplay = !showDetails ? [] : (isBrief ? sortedActivities.slice(0, 15) : sortedActivities);

    const headerData = [
        [personSummaryText],
        [`สรุป ณ วันที่ ${getCurrentDateTimeThai().replace(/(\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2})/, '$1 เวลา $2 น.')}`],
        [''],
        ['สรุปจำนวนวัน'],
        ['จำนวนวันทั้งหมด (ในช่วงที่เลือก)', totalDays, 'วัน'],
        ['จำนวนวันที่มีกิจกรรม', daysWithActivities, 'วัน'],
        ['วันที่ไม่มีกิจกรรม', daysWithoutActivities, 'วัน'],
        ['เวลาเฉลี่ยต่อวัน', formatDuration(avgDurationPerDay)],
        ['รวมเวลาทั้งหมด', formatDuration(totalDurationAll)],
        ...getSummaryExtraLines(activities, startDate, actualPersonFilter, cfResult).map(l => [l.label, l.value]),
        [''],
    ];
    
    const typeSummaryData = [
        ['สรุปตามประเภทกิจกรรม'],
        ['ประเภทกิจกรรม', 'ระยะเวลารวม'],
    ];
    
    Object.entries(typeTotals).forEach(([type, duration]) => {
        typeSummaryData.push([
            type,
            formatDuration(duration)
        ]);
    });
    
    typeSummaryData.push(['']);

    const activityListData = [];
    if (activitiesToDisplay.length > 0) {
        activityListData.push([
            isBrief ? `กิจกรรมล่าสุด (15 รายการ)` : `รายการกิจกรรมทั้งหมด (${activities.length} รายการ)`
        ]);
        activityListData.push(['วันที่', 'เวลาเริ่มต้น', 'เวลาสิ้นสุด', 'ผู้ทำกิจกรรม', 'ประเภทกิจกรรม', 'รวมเวลา', 'รายละเอียด']);
        
        activitiesToDisplay.forEach(activity => {
            const duration = calculateDuration(activity.startTime, activity.endTime);
            const formattedDuration = formatDuration(duration);
            
            activityListData.push([
                formatDateForDisplay(activity.date),
                activity.startTime,
                activity.endTime,
                activity.person,
                activity.activityName,
                formattedDuration,
                activity.details || ''
            ]);
        });
    }

    const finalData = [
        ...headerData,
        ...typeSummaryData,
        ...activityListData
    ];
    
    const worksheet = XLSX.utils.aoa_to_sheet(finalData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'สรุปกิจกรรม');
    
    const wscols = [
        { wch: 15 },
        { wch: 15 },
        { wch: 15 },
        { wch: 15 },
        { wch: 15 },
        { wch: 15 },
        { wch: 40 }
    ];
    worksheet['!cols'] = wscols;
    
    let fileName = 'กิจกรรมสรุป';
    if (startDate && endDate) {
        if (startDate === endDate) {
            fileName = `กิจกรรม_${formatDateForDisplay(startDate)}`;
        } else {
            fileName = `กิจกรรม_${formatDateForDisplay(startDate)}_ถึง_${formatDateForDisplay(endDate)}`;
        }
    } else {
        fileName = 'กิจกรรมทั้งหมด';
    }
    
    const xn = new Date();
    const xp = n => String(n).padStart(2, '0');
    const xStamp = `${xn.getFullYear()}${xp(xn.getMonth() + 1)}${xp(xn.getDate())}_${xp(xn.getHours())}${xp(xn.getMinutes())}`;
    XLSX.writeFile(workbook, `${fileName}_${xStamp}.xlsx`);
    notifyDataManagement('export');
}

function exportSummaryToPDF() {
    const { type, activities: rawActivities, startDate, endDate, personFilter, daysBack = 0, showDetails = true } = summaryContext || {};
    const activities = Array.isArray(rawActivities)
        ? rawActivities.filter(activity => calculateDuration(activity.startTime, activity.endTime) >= 5)
        : [];

    if (!activities || activities.length === 0) {
        alert('ไม่มีข้อมูลกิจกรรมที่มากกว่า 5 นาทีสำหรับสร้าง PDF');
        return;
    }

    const allPersonsInSystem = getFromLocalStorage('persons') || [];
    let actualPersonFilter = personFilter;
    if (allPersonsInSystem.length === 1 && personFilter === 'all') {
        actualPersonFilter = allPersonsInSystem[0].name;
    }

    const personSummaryText = actualPersonFilter !== 'all'
        ? `สรุปกิจกรรมของ: ${actualPersonFilter}`
        : 'สรุปกิจกรรมของ: ทุกคน';

    let totalDurationAll = activities.reduce((total, activity) => {
        return total + calculateDuration(activity.startTime, activity.endTime);
    }, 0);

    const typeTotals = {};
    activities.forEach(activity => {
        const duration = calculateDuration(activity.startTime, activity.endTime);
        if (!typeTotals[activity.activityName]) {
            typeTotals[activity.activityName] = 0;
        }
        typeTotals[activity.activityName] += duration;
    });

    const activityDates = [...new Set(activities.map(activity => activity.date))];
    let daysWithActivities = activityDates.length;

    const cfResult = applyCarryForwardToTotals(startDate, actualPersonFilter, typeTotals, totalDurationAll, daysWithActivities);
    totalDurationAll = cfResult.totalDurationAll;
    daysWithActivities = cfResult.daysWithActivities;

    let totalDays = 0;
    let daysWithoutActivities = 0;

    if (startDate && endDate) {
        const start = new Date(startDate);
        const end = new Date(endDate);
        totalDays = Math.floor((end - start) / (1000 * 60 * 60 * 24)) + 1;
        daysWithoutActivities = totalDays - daysWithActivities;
    } else if (activityDates.length > 0 || cfResult.earliestDateOverride) {
        const sortedDates = activityDates.length > 0 ? [...activityDates].sort() : [];
        const firstDateStr = cfResult.earliestDateOverride || sortedDates[0];
        const lastDateStr = sortedDates.length > 0 ? sortedDates[sortedDates.length - 1] : firstDateStr;
        const firstDate = new Date(firstDateStr);
        const lastDate = new Date(lastDateStr);
        totalDays = Math.floor((lastDate - firstDate) / (1000 * 60 * 60 * 24)) + 1;
        daysWithoutActivities = totalDays - daysWithActivities;
    }

    const avgDurationPerDay = daysWithActivities > 0 ? totalDurationAll / daysWithActivities : 0;

    let dateRangeText = '';
    if (startDate && endDate) {
        if (startDate === endDate) {
            dateRangeText = `สรุปของวันที่ ${formatDateForDisplay(startDate)}`;
        } else {
            dateRangeText = `ช่วงวันที่ ${formatDateForDisplay(startDate)} ถึง ${formatDateForDisplay(endDate)}${daysBack > 0 ? ` (ย้อนหลัง ${daysBack} วัน)` : ''}`;
        }
    } else {
        const allDates = [...activityDates].sort();
        const rangeStart = cfResult.earliestDateOverride || (allDates.length > 0 ? allDates[0] : null);
        const rangeEnd = allDates.length > 0 ? allDates[allDates.length - 1] : rangeStart;
        if (rangeStart) {
            if (rangeStart === rangeEnd) {
                dateRangeText = `สรุปของวันที่ ${formatDateForDisplay(rangeStart)}`;
            } else {
                dateRangeText = `จากวันที่ ${formatDateForDisplay(rangeStart)} ถึง ${formatDateForDisplay(rangeEnd)}`;
            }
        } else {
            dateRangeText = 'ไม่มีกิจกรรมในช่วงที่เลือก';
        }
    }

    const sortedActivities = [...activities].sort((a, b) => {
        const d = b.date.localeCompare(a.date);
        return d !== 0 ? d : b.startTime.localeCompare(a.startTime);
    });

    const isBrief = type === 'brief-summary';
    const activitiesToDisplay = !showDetails ? [] : (isBrief ? sortedActivities.slice(0, 15) : sortedActivities);

    let typeRowsHtml = '';
    Object.entries(typeTotals).forEach(([tName, duration]) => {
        typeRowsHtml += `
            <tr class="no-break-row">
                <td>${escapeHtmlText(tName)}</td>
                <td>${escapeHtmlText(formatDuration(duration))}</td>
            </tr>`;
    });

    let detailTableHtml = '';
    if (showDetails) {
        let activityRowsHtml = '';
        activitiesToDisplay.forEach(activity => {
            const duration = calculateDuration(activity.startTime, activity.endTime);
            activityRowsHtml += `
                <tr class="no-break-row">
                    <td>${escapeHtmlText(activity.activityName)}</td>
                    <td>${escapeHtmlText(formatDateForDisplay(activity.date))}</td>
                    <td>${escapeHtmlText(activity.startTime)} - ${escapeHtmlText(activity.endTime)}</td>
                    <td>${escapeHtmlText(formatDuration(duration))}</td>
                    <td>${escapeHtmlText(activity.details || '-')}</td>
                </tr>`;
        });
        detailTableHtml = `
            <h4>${isBrief ? 'กิจกรรมล่าสุด (15 รายการ)' : `รายการกิจกรรมทั้งหมด (${activities.length} รายการ)`}</h4>
            <table>
                <thead>
                    <tr>
                        <th style="width: 17%;">กิจกรรม</th>
                        <th style="width: 10%;">วันที่</th>
                        <th style="width: 15%;">เวลาเริ่ม-สิ้นสุด</th>
                        <th style="width: 12%;">รวมเวลา</th>
                        <th style="width: 46%;">รายละเอียด</th>
                    </tr>
                </thead>
                <tbody>${activityRowsHtml}</tbody>
            </table>`;
    }

    const pdfStyles = `
        @page {
            margin: 12mm 6mm 8mm 8mm;
            size: A4 portrait;
            @top-right {
                content: "หน้า " counter(page) " จาก " counter(pages);
                font-size: 9px;
                font-family: Tahoma, Arial, sans-serif;
                color: #000;
            }
        }
        body, .pdf-doc-root {
            font-family: Tahoma, Arial, sans-serif;
            font-size: 11px;
            color: #000;
            background: #fff;
            padding: 0;
            margin: 0;
            text-align: center;
        }
        .pdf-doc-root .summary-container {
            max-width: 100%;
            margin: 0 auto;
            text-align: center;
        }
        .pdf-doc-root .header-section {
            text-align: center;
            margin-bottom: 10px;
        }
        .pdf-doc-root h3 {
            color: #000;
            font-size: 16px;
            line-height: 1.45;
            margin: 4px 0;
            text-align: center;
        }
        .pdf-doc-root h4 {
            color: #000;
            margin: 10px 0 5px 0;
            font-size: 13px;
            border-bottom: 1px solid #cbd5e1;
            padding-bottom: 3px;
            text-align: center;
        }
        .pdf-doc-root p.data-row-title,
        .pdf-doc-root p.data-row {
            color: #000;
            line-height: 1.45;
            margin: 2px 0;
            font-size: 12px;
            text-align: center;
        }
        .pdf-doc-root table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            margin: 6px 0;
            background: #fff;
        }
        .pdf-doc-root th, .pdf-doc-root td {
            border: 0.75px solid #000;
            padding: 4px 5px;
            font-size: 11px;
            word-wrap: break-word;
            text-align: center;
            color: #000;
        }
        .pdf-doc-root th {
            background-color: #007bff !important;
            color: #ffffff !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
        }
        .pdf-doc-root tr:nth-child(even) td {
            background-color: #f8fafc !important;
        }
        .pdf-doc-root .no-break-row {
            page-break-inside: avoid;
            break-inside: avoid;
        }`;

    const summaryBodyHtml = `
        <div class="pdf-doc-root">
            <div class="summary-container">
                <div class="header-section">
                    <h3>${escapeHtmlText(personSummaryText)}</h3>
                    <p class="data-row-title">สรุป ณ วันที่ ${escapeHtmlText(getCurrentDateTimeThai().replace(/(\d{2}\/\d{2}\/\d{4}) (\d{2}:\d{2})/, '$1 เวลา $2 น.'))}</p>
                    <p class="data-row-title">${escapeHtmlText(dateRangeText)}</p>
                </div>

                <h4>สรุปจำนวนวัน</h4>
                <div style="font-size: 12px; line-height: 1.4; text-align: center;">
                    <p class="data-row">• จำนวนวันทั้งหมด: ${totalDays} วัน</p>
                    <p class="data-row">• จำนวนวันที่มีกิจกรรม: ${daysWithActivities} วัน</p>
                    <p class="data-row">• วันที่ไม่มีกิจกรรม: ${daysWithoutActivities} วัน</p>
                    <p class="data-row">• เวลาเฉลี่ยต่อวัน: ${escapeHtmlText(formatDuration(avgDurationPerDay))}</p>
                    <p class="data-row">• รวมเวลาทั้งหมด: ${escapeHtmlText(formatDuration(totalDurationAll))}</p>
                    ${renderSummaryExtraHTML(getSummaryExtraLines(activities, startDate, actualPersonFilter, cfResult), 'pdf')}
                </div>

                <h4>สรุปตามประเภทกิจกรรม</h4>
                <table>
                    <thead>
                        <tr>
                            <th style="width: 50%;">ประเภทกิจกรรม</th>
                            <th style="width: 50%;">ระยะเวลารวม</th>
                        </tr>
                    </thead>
                    <tbody>${typeRowsHtml}</tbody>
                </table>
                <br>
                ${detailTableHtml}
            </div>
        </div>`;

    const printHTML = `<!DOCTYPE html>
<html lang="th">
<head>
    <meta charset="UTF-8">
    <title>${escapeHtmlText(personSummaryText)}</title>
    <style>${pdfStyles}</style>
</head>
<body>${summaryBodyHtml}</body>
</html>`;

    const now = new Date();
    const p2 = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}_${p2(now.getHours())}${p2(now.getMinutes())}`;
    const pdfFileName = `สรุปกิจกรรม_${stamp}.pdf`;

    window.__lastPrintableSummary = { html: printHTML, fileName: pdfFileName, title: personSummaryText };
    notifyDataManagement('export');

    // Capacitor Android APK: use native Print/Save/Share PDF options cleanly
    if (window.__IS_NATIVE_APK__ && typeof window.__nativeShowPdfOptions === 'function') {
        window.__nativeShowPdfOptions({ html: printHTML, fileName: pdfFileName, title: personSummaryText });
        return;
    }

    // PWA / Web Browser: render into direct-child #print-container and call window.print() (popup-free)
    let printContainer = document.getElementById('print-container');
    if (!printContainer) {
        printContainer = document.createElement('div');
        printContainer.id = 'print-container';
    }
    if (printContainer.parentElement !== document.body) {
        document.body.appendChild(printContainer);
    }
    printContainer.removeAttribute('style');
    printContainer.innerHTML = `<style>${pdfStyles}</style>${summaryBodyHtml}`;

    const origTitle = document.title;
    document.title = pdfFileName.replace(/\.pdf$/i, '');

    let cleaned = false;
    const cleanupPrint = () => {
        if (cleaned) return;
        cleaned = true;
        document.title = origTitle;
        printContainer.innerHTML = '';
        printContainer.style.display = 'none';
        window.removeEventListener('afterprint', cleanupPrint);
    };
    window.addEventListener('afterprint', cleanupPrint);
    setTimeout(cleanupPrint, 60000);

    showToast('กำลังเตรียมหน้าต่างพิมพ์ / บันทึก PDF...', 'success');
    requestAnimationFrame(() => {
        setTimeout(() => {
            window.print();
        }, 150);
    });
}

// =============================================
// 31. MODAL CLOSE FUNCTIONS (Summary)
// =============================================

function closeSummaryModal() {
    document.getElementById('summaryModal').style.display = 'none';
}

function closeSummaryOutputModal() {
    document.getElementById('summaryOutputModal').style.display = 'none';
}

// =============================================
// 32. SAVE SUMMARY AS IMAGE AND SHARE
// =============================================

let isSavingSummaryImage = false;

function buildSummaryImageFileName() {
    const pad = n => String(n).padStart(2, '0');
    const toFileDate = (dateString) => {
        // รับ 'yyyy-mm-dd' แล้วคืน ddmmyyyy (พ.ศ.) โดยไม่มีเครื่องหมาย / ที่ใช้ในชื่อไฟล์ไม่ได้
        const d = new Date(dateString);
        if (!dateString || isNaN(d)) return '';
        return `${pad(d.getDate())}${pad(d.getMonth() + 1)}${d.getFullYear() + 543}`;
    };

    const now = new Date();
    // วันเดือนปี (พ.ศ.) + เวลา (ชั่วโมงนาที) ที่สร้างไฟล์ ทำให้ชื่อไม่ซ้ำกัน
    const stampStr = `${pad(now.getDate())}${pad(now.getMonth() + 1)}${now.getFullYear() + 543}_${pad(now.getHours())}${pad(now.getMinutes())}`;
    const ctx = summaryContext || {};

    if (ctx.type === 'single-day' && ctx.startDate) {
        return `สรุปกิจกรรม_${toFileDate(ctx.startDate)}_${stampStr}`;
    }
    if (ctx.type === 'date-range' && ctx.startDate && ctx.endDate) {
        return `สรุปกิจกรรม_${toFileDate(ctx.startDate)}_ถึง_${toFileDate(ctx.endDate)}_${stampStr}`;
    }
    if (ctx.type === 'brief-summary') {
        return `สรุปกิจกรรม_ย่อ_${stampStr}`;
    }
    return `สรุปกิจกรรม_ทั้งหมด_${stampStr}`;
}

async function saveSummaryAsImage() {
    // กันกดซ้ำ/ทริกเกอร์ซ้ำ ระหว่างที่กำลังสร้างรูป
    if (isSavingSummaryImage) return;

    // หากรอบสีชมพูจากโครงสร้างหน้าเว็บ (ไม่อิงข้อความใน style เพราะเบราว์เซอร์เขียน style ใหม่ได้)
    const container = document.getElementById('modalBodyContent');
    const pinkFrame = (container && container.querySelector('.summaryResult')) || container;

    if (!pinkFrame || !pinkFrame.innerHTML.trim()) {
        alert('ไม่พบเนื้อหาสรุปสำหรับบันทึก กรุณาสร้างสรุปใหม่อีกครั้ง');
        return;
    }

    if (typeof html2canvas === 'undefined') {
        alert('ไม่สามารถบันทึกรูปภาพได้ เนื่องจากไลบรารีสร้างรูปภาพยังไม่พร้อมใช้งาน กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
        return;
    }

    const saveBtn = document.getElementById('saveSummaryAsImageBtn');
    const originalBtnText = saveBtn ? saveBtn.innerText : '';
    isSavingSummaryImage = true;
    if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.innerText = '⏳ กำลังสร้างรูปภาพ...';
    }

    try {
        // จำกัดขนาด canvas ไม่ให้ใหญ่เกินที่ Chrome บนมือถือรับได้ (ไม่งั้นได้ภาพว่าง)
        const MAX_PIXELS = 16000000;
        const w = Math.max(pinkFrame.offsetWidth, 1);
        const h = Math.max(pinkFrame.offsetHeight, 1);
        const scale = Math.max(1, Math.min(4, Math.sqrt(MAX_PIXELS / (w * h))));

        const canvas = await html2canvas(pinkFrame, {
            scale: scale,
            useCORS: true,
            allowTaint: true,
            backgroundColor: '#FFFFFF',
            logging: false,
            onclone: function(clonedDoc) {
                const clonedContainer = clonedDoc.getElementById('modalBodyContent');
                const clonedFrame = (clonedContainer && clonedContainer.querySelector('.summaryResult')) || clonedContainer;
                if (clonedFrame) {
                    clonedFrame.style.backgroundColor = '#FAFAD2';
                }
            }
        });

        // เพิ่มขอบขาวรอบรูป 2px
        const borderSize = 2;
        const finalCanvas = document.createElement('canvas');
        finalCanvas.width = canvas.width + (borderSize * 2);
        finalCanvas.height = canvas.height + (borderSize * 2);
        const finalCtx = finalCanvas.getContext('2d');
        finalCtx.fillStyle = '#FFFFFF';
        finalCtx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
        finalCtx.drawImage(canvas, borderSize, borderSize);

        const blob = await new Promise(resolve => finalCanvas.toBlob(resolve, 'image/png'));
        if (!blob) {
            throw new Error('ไม่สามารถสร้างไฟล์รูปภาพได้ (รูปอาจใหญ่เกินไป)');
        }

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = `${buildSummaryImageFileName()}.png`;
        link.href = url;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 10000);

        showToast('บันทึกรูปภาพเรียบร้อยแล้ว', 'success');
    } catch (error) {
        console.error('Error saving image:', error);
        alert('เกิดข้อผิดพลาดในการบันทึกรูปภาพ: ' + (error && error.message ? error.message : error));
    } finally {
        isSavingSummaryImage = false;
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerText = originalBtnText;
        }
    }
}

async function shareImage() {
    const target = document.getElementById('modalBodyContent');
    
    if (!target) {
        showToast('ไม่พบเนื้อหาที่จะแชร์', 'error');
        return;
    }

    const shareBtn = document.querySelector('button[onclick="shareImage()"]');
    const originalText = shareBtn ? shareBtn.innerText : '📤 แชร์รูปภาพ';
    if (shareBtn) {
        shareBtn.innerText = '⏳ กำลังประมวลผล...';
        shareBtn.disabled = true;
    }

    try {
        const canvas = await html2canvas(target, {
            scale: 4,
            useCORS: true,
            backgroundColor: '#FAFAD2',
            logging: false,
            onclone: (clonedDoc) => {
                const content = clonedDoc.getElementById('modalBodyContent');
                if (content) {
                    content.style.padding = '10px';
                    content.style.width = 'fit-content';
                    content.style.margin = '0 auto';
                }
            }
        });

        canvas.toBlob(async (blob) => {
            if (!blob) {
                showToast('เกิดข้อผิดพลาดในการสร้างรูปภาพ', 'error');
                resetBtn();
                return;
            }

            const fileName = `${buildSummaryImageFileName()}.png`;
            const file = new File([blob], fileName, { type: "image/png" });

            if (navigator.canShare && navigator.canShare({ files: [file] })) {
                try {
                    await navigator.share({
                        files: [file],
                    });
                    console.log('Shared successfully');
                } catch (error) {
                    if (error.name !== 'AbortError') {
                        console.error('Error sharing:', error);
                        downloadImageFallback(blob, fileName); 
                    }
                }
            } else {
                console.warn('Web Share API not supported, downloading instead.');
                downloadImageFallback(blob, fileName);
            }
            
            resetBtn();
        }, 'image/png');

    } catch (error) {
        console.error("Error capturing image:", error);
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
        resetBtn();
    }

    function resetBtn() {
        if (shareBtn) {
            shareBtn.innerText = originalText;
            shareBtn.disabled = false;
        }
    }

    function downloadImageFallback(blob, fileName) {
        downloadBlobFile(blob, fileName);
        showToast('กำลังดาวน์โหลดไฟล์รูปภาพ...', 'info');
    }
}

// =============================================
// 33. ADVANCED DATA CLEANUP (MODULAR SDK)
// =============================================

async function advancedDataCleanup() {
    if (!window.fullDataLoaded) {
        alert('⏳ กรุณารอให้ระบบโหลดข้อมูลประวัติทั้งหมดให้เสร็จก่อนทำความสะอาด (ประมาณ 3-5 วินาที)');
        return;
    }

    const allActivities = window.activities || [];
    if (allActivities.length === 0) {
        alert('❌ ไม่พบข้อมูลกิจกรรมในระบบ ไม่สามารถทำความสะอาดได้ (เพื่อความปลอดภัย)');
        return;
    }
    
    if (!confirm('⚠️ ยืนยันการทำความสะอาดขั้นสูง (Global Sync)?\n\nการกระทำนี้จะส่งผลต่อ "ทุกเครื่อง" ทันที:\n1. ลบกิจกรรมขยะ/ข้อมูลไม่ครบ\n2. ลบรายชื่อคนและประเภทกิจกรรมที่ "ไม่ได้ถูกใช้งาน"\n3. ลบรายชื่อบัญชีที่ไม่สมบูรณ์ (ไม่มีอีเมล) — เฉพาะแอดมิน\n\nไม่สามารถกู้คืนได้!')) {
        return;
    }
    
    const user = window.auth.currentUser;
    if (!user) {
        showToast('กรุณาเข้าสู่ระบบก่อนทำรายการ', 'error');
        return;
    }

    showToast('⏳ กำลังวิเคราะห์และทำความสะอาดข้อมูล...', 'info');

    // ลบรายชื่อบัญชีที่ไม่สมบูรณ์ (ไม่มีอีเมล) — ทำแยก ไม่ให้ล้มแล้วกระทบการล้างกิจกรรม
    let purgedAccounts = 0;
    try {
        const r = await purgeIncompleteAccounts();
        purgedAccounts = r.found - r.failed;
        if (purgedAccounts > 0) refreshAdminList();
    } catch (e) {
        console.warn('ลบรายชื่อบัญชีไม่สมบูรณ์ไม่สำเร็จ:', e);
    }

    try {
        const configRef = window.doc(window.db, 'public_settings', 'config');
        
        const validActivities = [];
        const seenSignatures = new Set();
        const idsToDelete = [];

        allActivities.forEach(activity => {
            const isValidData = activity.date && activity.startTime && activity.endTime && activity.person && activity.activityName;
            const duration = calculateDuration(activity.startTime, activity.endTime);
            
            const signature = `${activity.date}|${activity.startTime}|${activity.endTime}|${activity.person}|${activity.activityName}`;
            const isDuplicate = seenSignatures.has(signature);

            if (isValidData && duration > 0 && !isDuplicate) {
                seenSignatures.add(signature);
                validActivities.push(activity);
            } else {
                if (activity.id) idsToDelete.push(activity.id);
            }
        });

        if (idsToDelete.length > 0) {
            const batchSize = 400;
            let currentBatch = window.writeBatch(window.db);
            let count = 0;
            const batches = [];

            idsToDelete.forEach((id, index) => {
                const docRef = getActivityDocRef(id);
                currentBatch.delete(docRef);
                count++;
                if (count >= batchSize || index === idsToDelete.length - 1) {
                    batches.push(currentBatch);
                    currentBatch = window.writeBatch(window.db);
                    count = 0;
                }
            });
            await Promise.all(batches.map(b => b.commit()));
        }

        await window.runTransaction(window.db, async (transaction) => {
            const configDoc = await transaction.get(configRef);
            if (!configDoc.exists) return;

            const currentPersons = configDoc.data().persons || [];
            const currentTypes = configDoc.data().activityTypes || [];

            const usedPersonNames = new Set(validActivities.map(a => a.person));
            const usedTypeNames = new Set(validActivities.map(a => a.activityName));

            const newPersons = currentPersons.filter(p => usedPersonNames.has(p.name));
            const newTypes = currentTypes.filter(t => usedTypeNames.has(t.name));

            transaction.update(configRef, {
                persons: newPersons,
                activityTypes: newTypes
            });
        });

        alert(`✅ ทำความสะอาดเสร็จสิ้น!\n🗑️ ลบข้อมูลขยะ/ซ้ำ: ${idsToDelete.length} รายการ\n👥 ปรับปรุงรายชื่อและประเภทกิจกรรมเรียบร้อย${purgedAccounts > 0 ? `\n🛡️ ลบรายชื่อบัญชีไม่สมบูรณ์: ${purgedAccounts} รายการ` : ''}`);
        showToast('ทำความสะอาดข้อมูลระบบสมบูรณ์', 'success');

    } catch (error) {
        console.error("Advanced cleanup error:", error);
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    }
}

// =============================================
// 34. DATA HEALTH FUNCTIONS
// =============================================

function showDataHealthReport() {
    const allActivities = window.activities || window.appState.activities || [];
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];
    
    let report = "📊 รายงานสุขภาพข้อมูล\n\n";
    
    report += `📝 กิจกรรมทั้งหมด: ${allActivities.length} รายการ\n`;
    
    const incompleteActivities = allActivities.filter(activity => 
        !activity.date || !activity.startTime || !activity.endTime || 
        !activity.person || !activity.activityName
    );
    
    report += `⚠️  กิจกรรมที่ขาดข้อมูล: ${incompleteActivities.length} รายการ\n`;
    
    const invalidTimeActivities = allActivities.filter(activity => {
        const duration = calculateDuration(activity.startTime, activity.endTime);
        return duration <= 0 || isNaN(duration);
    });
    
    report += `⏰ กิจกรรมที่มีเวลาไม่ถูกต้อง: ${invalidTimeActivities.length} รายการ\n`;
    
    const duplicateActivities = findDuplicateActivities(allActivities);
    report += `🔄 กิจกรรมซ้ำ: ${duplicateActivities.length} รายการ\n\n`;
    
    report += `👥 ผู้ทำกิจกรรม: ${allPersons.length} คน\n`;
    
    const unusedPersons = allPersons.filter(person => 
        !allActivities.some(activity => activity.person === person.name)
    );
    
    report += `🚫 ผู้ทำกิจกรรมที่ไม่ได้ใช้: ${unusedPersons.length} คน\n\n`;
    
    report += `📋 ประเภทกิจกรรม: ${allActivityTypes.length} ประเภท\n`;
    
    const unusedActivityTypes = allActivityTypes.filter(type => 
        !allActivities.some(activity => activity.activityName === type.name)
    );
    
    report += `🚫 ประเภทกิจกรรมที่ไม่ได้ใช้: ${unusedActivityTypes.length} ประเภท\n\n`;
    
    const corruptedActivities = allActivities.filter(activity => 
        !activity.id || typeof activity.id !== 'string'
    );
    
    report += `❌ กิจกรรมที่ข้อมูลเสียหาย: ${corruptedActivities.length} รายการ\n`;
    
    alert(report);
    
    if (incompleteActivities.length === 0 && 
        invalidTimeActivities.length === 0 && 
        duplicateActivities.length === 0 &&
        unusedPersons.length === 0 &&
        unusedActivityTypes.length === 0 &&
        corruptedActivities.length === 0) {
        showToast('✅ ข้อมูลอยู่ในสภาพดี', 'success');
    } else {
        showToast('⚠️ พบปัญหาบางอย่างในข้อมูล', 'warning');
    }
}

async function cleanDuplicateData() {
    if (!window.fullDataLoaded) {
        alert('⏳ กรุณารอให้ระบบโหลดข้อมูลประวัติทั้งหมดให้เสร็จก่อน (ประมาณ 3-5 วินาที)');
        return;
    }
    
    if (!confirm('ยืนยันการทำความสะอาดข้อมูลซ้ำ (Global Sync)?\nข้อมูลที่ซ้ำจะถูกลบออกจากระบบของทุกคนทันที')) {
        return;
    }
    
    const user = window.auth.currentUser;
    if (!user) {
        showToast('กรุณาเข้าสู่ระบบก่อนทำรายการ', 'error');
        return;
    }

    showToast('⏳ กำลังตรวจสอบและลบข้อมูลซ้ำ...', 'info');

    try {
        const allActivities = window.activities || [];
        const originalCount = allActivities.length;

        if (originalCount === 0) {
            alert('ไม่มีข้อมูลกิจกรรมให้ตรวจสอบ');
            return;
        }

        const uniqueIds = new Set();
        const idsToDelete = [];
        const seenSignatures = new Set();

        allActivities.forEach(activity => {
            const signature = `${activity.date}|${activity.startTime}|${activity.endTime}|${activity.person}|${activity.activityName}`;
            
            if (seenSignatures.has(signature)) {
                if (activity.id) idsToDelete.push(activity.id);
            } else {
                seenSignatures.add(signature);
                uniqueIds.add(activity.id);
            }
        });

        if (idsToDelete.length === 0) {
            showToast('✅ ไม่พบข้อมูลซ้ำ ข้อมูลสะอาดอยู่แล้ว', 'success');
            return;
        }

        const batchSize = 400; 
        const batches = [];
        let currentBatch = window.writeBatch(window.db);
        let operationCount = 0;

        idsToDelete.forEach((id, index) => {
            const docRef = getActivityDocRef(id);
            currentBatch.delete(docRef);
            operationCount++;

            if (operationCount >= batchSize || index === idsToDelete.length - 1) {
                batches.push(currentBatch);
                currentBatch = window.writeBatch(window.db);
                operationCount = 0;
            }
        });

        await Promise.all(batches.map(batch => batch.commit()));

        const message = `🧹 ทำความสะอาดเรียบร้อย!\n- เดิมมี: ${originalCount}\n- ลบออก: ${idsToDelete.length}\n- เหลือ: ${originalCount - idsToDelete.length}`;
        alert(message);
        showToast(`ลบข้อมูลซ้ำ ${idsToDelete.length} รายการสำเร็จ`, 'success');

    } catch (error) {
        console.error("Cleanup error:", error);
        showToast('เกิดข้อผิดพลาด: ' + error.message, 'error');
    }
}

function findDuplicateActivities(activities) {
    const duplicates = [];
    const seen = new Set();
    
    activities.forEach(activity => {
        const key = `${activity.date}-${activity.startTime}-${activity.endTime}-${activity.person}-${activity.activityName}`;
        
        if (seen.has(key)) {
            duplicates.push(activity);
        } else {
            seen.add(key);
        }
    });
    
    return duplicates;
}

function removeDuplicateActivities(activities) {
    const uniqueActivities = [];
    const seen = new Set();
    
    activities.forEach(activity => {
        const key = `${activity.date}-${activity.startTime}-${activity.endTime}-${activity.person}-${activity.activityName}`;
        
        if (!seen.has(key)) {
            uniqueActivities.push(activity);
            seen.add(key);
        }
    });
    
    return uniqueActivities;
}

function findOrphanedData() {
    const allActivities = window.activities || window.appState.activities || [];
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];
    
    const orphanedPersons = allPersons.filter(person => 
        !allActivities.some(activity => activity.person === person.name)
    );
    
    const orphanedActivityTypes = allActivityTypes.filter(type => 
        !allActivities.some(activity => activity.activityName === type.name)
    );
    
    return {
        orphanedPersons,
        orphanedActivityTypes
    };
}

// =============================================
// 35. PERSON DISPLAY FUNCTIONS
// =============================================

function updateCurrentPersonDisplay() {
    const personSelect = document.getElementById('personSelect');
    const currentPersonValue = document.getElementById('currentPersonValue');
    
    if (!currentPersonValue) {
        const container = document.querySelector('.current-person-container');
        if (container) {
            const newElement = document.createElement('span');
            newElement.id = 'currentPersonValue';
            newElement.className = 'current-person-value';
            container.appendChild(newElement);
            setTimeout(() => updateCurrentPersonDisplay(), 100);
        }
        console.warn('⚠️ ไม่พบ element currentPersonValue, สร้างใหม่แล้ว');
        return;
    }
    
    const selectedValue = personSelect ? personSelect.value : '';
    const selectedText = personSelect && personSelect.options[personSelect.selectedIndex] 
        ? personSelect.options[personSelect.selectedIndex].text 
        : '';
    
    const wrapper = personSelect ? personSelect.closest('.select-wrapper') : null;
    const isAutoSelected = wrapper?.classList.contains('hide-dropdown');
    
    if (selectedValue && selectedValue !== '' && selectedValue !== 'custom') {
        if (isAutoSelected) {
            currentPersonValue.textContent = `${selectedText}`;
            currentPersonValue.style.color = '#28a745';
            currentPersonValue.className = 'current-person-value selected';
        } else {
            currentPersonValue.textContent = selectedText;
            currentPersonValue.style.color = '#007bff';
            currentPersonValue.className = 'current-person-value selected';
        }
    } else {
        currentPersonValue.textContent = 'ยังไม่ได้เลือก';
        currentPersonValue.style.color = '#dc3545';
        currentPersonValue.className = 'current-person-value not-selected';
    }
    
    const container = document.querySelector('.current-person-container');
    if (container) {
        container.style.flexDirection = 'row';
        container.style.flexWrap = 'nowrap';
        container.style.whiteSpace = 'nowrap';
    }
    
    console.log(`👤 อัปเดตแสดงผลผู้ทำกิจกรรม: ${currentPersonValue.textContent}`);
}

function setupMobilePersonDisplay() {
    const isMobile = window.innerWidth <= 768;
    const container = document.querySelector('.current-person-container');
    
    if (isMobile && container) {
        container.style.flexDirection = 'row';
        container.style.flexWrap = 'nowrap';
        container.style.whiteSpace = 'nowrap';
        container.style.justifyContent = 'center';
        container.style.alignItems = 'center';
        
        const label = container.querySelector('.current-person-label');
        const value = container.querySelector('.current-person-value');
        
        if (label) label.style.fontSize = 'clamp(0.8rem, 2.5vw, 0.9rem)';
        if (value) value.style.fontSize = 'clamp(0.8rem, 2.5vw, 0.9rem)';
    }
}

function populatePersonFilter() {
    const personFilter = document.getElementById('personFilter');
    if (!personFilter) {
        console.error('❌ ไม่พบ element personFilter');
        return;
    }
    
    const allPersons = getFromLocalStorage('persons') || [];
    
    const selectedValue = personFilter.value;
    
    while (personFilter.options.length > 1) {
        personFilter.remove(1);
    }
    
    allPersons.forEach(person => {
        const option = document.createElement('option');
        option.value = person.name;
        option.textContent = person.name;
        personFilter.appendChild(option);
    });
    
    if (selectedValue && Array.from(personFilter.options).some(opt => opt.value === selectedValue)) {
        personFilter.value = selectedValue;
    }
    
    console.log(`✅ โหลด ${allPersons.length} ผู้ทำกิจกรรมลงในตัวกรอง`);
}

function updatePersonFilterVisibility() {
    const personFilterContainer = document.querySelector('.person-filter-container');
    const allPersons = getFromLocalStorage('persons') || [];
    
    if (personFilterContainer) {
        if (allPersons.length === 1) {
            personFilterContainer.style.display = 'none';
            console.log('✅ ซ่อน dropdown กรองผู้ทำกิจกรรม (มีแค่คนเดียว)');
        } else {
            personFilterContainer.style.display = 'block';
        }
    }
}

function updatePersonFilterAfterChange() {
    populatePersonFilter();
    updateSummaryPersonDisplay();
}

function updateSummaryPersonDisplay() {
    const allPersons = getFromLocalStorage('persons') || [];
    const personFilterContainer = document.getElementById('personFilterContainer');
    const autoSelectedPerson = document.getElementById('autoSelectedPerson');
    const selectedPersonName = document.getElementById('selectedPersonName');
    const personFilter = document.getElementById('personFilter');
    
    if (allPersons.length === 1) {
        if (personFilterContainer) personFilterContainer.style.display = 'none';
        if (autoSelectedPerson) {
            autoSelectedPerson.style.display = 'block';
            selectedPersonName.textContent = allPersons[0].name;
        }
        console.log(`✅ สรุปกิจกรรม: แสดงผู้ทำกิจกรรมอัตโนมัติ - ${allPersons[0].name}`);
    } else {
        if (personFilterContainer) personFilterContainer.style.display = 'block';
        if (autoSelectedPerson) autoSelectedPerson.style.display = 'none';
        populatePersonFilter();
    }
}

// =============================================
// 36. OPEN MODAL FUNCTIONS
// =============================================

function openExportOptionsModal() { 
    document.getElementById('exportOptionsModal').style.display = 'flex'; 
}

function closeExportOptionsModal() { 
    document.getElementById('exportOptionsModal').style.display = 'none'; 
}

function closeSingleDateExportModal() {
    document.getElementById('singleDateExportModal').style.display = 'none';
    document.getElementById('exportStartDate').value = '';
    document.getElementById('exportEndDate').value = '';
}

// =============================================
// 37. RESPONSIVE DESIGN FUNCTIONS
// =============================================

function initResponsiveDesign() {
    checkScreenSize();
    // Debounce resize เพื่อไม่ให้คำนวณ/รีเฟรชตารางถี่เกินไประหว่างลากขอบจอ
    // หรือตอนคีย์บอร์ดมือถือเด้งขึ้น-ลง ซึ่งเป็นสาเหตุหนึ่งที่ทำให้แอปหน่วง
    let resizeTimer = null;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(checkScreenSize, 150);
    });
    adjustTableForMobile();
}

function checkScreenSize() {
    const isMobile = window.innerWidth <= 768;
    if (isMobile) {
        document.body.classList.add('mobile');
    } else {
        document.body.classList.remove('mobile');
    }
    adjustTableForMobile(isMobile);
}

function adjustTableForMobile(isMobile) {
    const table = document.getElementById('activityTable');
    if (!table) return;
    table.className = 'recent-activities';

    const rows = table.querySelectorAll('tbody tr');
    rows.forEach(row => {
        row.style.display = '';
    });
    
    const cards = document.querySelectorAll('.activity-card');
    cards.forEach(card => card.remove());
    
    console.log('📱 ปรับตารางสำหรับมือถือ: แสดงตารางปกติพร้อมการเลื่อนแนวนอน');
}

function adjustTimeInputsForMobile() {
    const timeInputsContainer = document.querySelector('.time-inputs-container');
    if (!timeInputsContainer) return;
    
    const isMobile = window.innerWidth <= 768;
    
    if (isMobile) {
        timeInputsContainer.style.flexWrap = 'nowrap';
        timeInputsContainer.style.overflowX = 'auto';
        timeInputsContainer.style.justifyContent = 'space-between';
        
        const timeInputGroups = timeInputsContainer.querySelectorAll('.time-input-group');
        timeInputGroups.forEach(group => {
            group.style.minWidth = '100px';
            group.style.flex = '1';
        });
    } else {
        timeInputsContainer.style.flexWrap = '';
        timeInputsContainer.style.overflowX = '';
        timeInputsContainer.style.justifyContent = '';
        
        const timeInputGroups = timeInputsContainer.querySelectorAll('.time-input-group');
        timeInputGroups.forEach(group => {
            group.style.minWidth = '';
            group.style.flex = '';
        });
    }
}

// =============================================
// 38. TOGGLE ACTIVITIES VISIBILITY
// =============================================

function toggleActivitiesVisibility() {
    const activitiesSection = document.getElementById('activitiesSection');
    if (activitiesSection.style.display === 'none') {
        activitiesSection.style.display = 'block';
        loadUserActivities();
    } else {
        activitiesSection.style.display = 'none';
    }
}

// =============================================
// 39. MAIN MENU FUNCTIONS
// =============================================

function closeAllMainSections() {
    const allMainSections = document.querySelectorAll('.main-section-content');
    const allMainHeaders = document.querySelectorAll('.main-section-header');
    
    allMainSections.forEach(section => {
        section.classList.remove('active');
    });
    
    allMainHeaders.forEach(header => {
        header.classList.remove('active');
    });
    
    console.log('📂 ปิดเมนูทั้งหมดแล้ว');
}

function toggleMainSection(sectionId) {
    const section = document.getElementById(sectionId);
    const header = document.querySelector(`[onclick="toggleMainSection('${sectionId}')"]`);
    
    if (!section || !header) {
        console.error(`❌ ไม่พบเมนู: ${sectionId}`);
        return;
    }
    
    const isActive = section.classList.contains('active');
    
    closeAllMainSections();
    
    if (!isActive) {
        section.classList.add('active');
        if (header) header.classList.add('active');
        console.log(`📂 เปิดเมนู: ${sectionId}`);
        
        loadSectionData(sectionId);
    }
}

function openSingleSection(sectionId) {
    closeAllMainSections();
    
    const section = document.getElementById(sectionId);
    const header = document.querySelector(`[onclick="toggleMainSection('${sectionId}')"]`);
    
    if (section && header) {
        section.classList.add('active');
        header.classList.add('active');
        console.log(`📂 เปิดเมนูเดียว: ${sectionId}`);
        
        loadSectionData(sectionId);
    }
}

function loadSectionData(sectionId) {
    switch(sectionId) {
        case 'add-activity-section':
            populateActivityTypeDropdowns('activityTypeSelect');
            populatePersonDropdown('personSelect');
            setDefaultDateTime();
            break;
        case 'view-activities-section':
            loadUserActivities();
            break;
        case 'summary-section':
            loadSummaryData();
            populatePersonFilter();
            break;
        case 'backup-section':
            console.log('📊 โหลดส่วนสำรองข้อมูล');
            break;
    }
}

function refreshCurrentMenu() {
    const currentMenu = getActiveMenu();
    if (currentMenu) {
        console.log(`🔄 รีเฟรชเมนู: ${currentMenu}`);
        switch(currentMenu) {
            case 'add-activity-section':
                populateActivityTypeDropdowns('activityTypeSelect');
                populatePersonDropdown('personSelect');
                break;
            case 'view-activities-section':
                loadUserActivities();
                break;
            case 'summary-section':
                loadSummaryData();
                break;
        }
    }
}

function getActiveMenu() {
    const activeSection = document.querySelector('.main-section-content.active');
    return activeSection ? activeSection.id : null;
}

// =============================================
// 40. PWA INSTALL FUNCTIONS
// =============================================

function hideInstallPromptPermanently() {
    const installGuide = document.getElementById('install-guide');
    if (installGuide) installGuide.style.display = 'none';
    try { localStorage.setItem('hideInstallPrompt', 'true'); } catch (_) {}
}
window.hideInstallPrompt = hideInstallPromptPermanently;

function checkAndShowInstallPrompt() {
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
    const isNative = !!(window.__IS_NATIVE_APK__ || (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()));
    if (
        isNative ||
        standalone ||
        localStorage.getItem('pwa_installed') === 'true' ||
        localStorage.getItem('hideInstallPrompt') === 'true'
    ) {
        const installGuide = document.getElementById('install-guide');
        if (installGuide) {
            installGuide.style.display = 'none';
        }
    }
}

// =============================================
// 41. INITIALIZE DEFAULT DATA
// =============================================

function initializeDefaultData() {
    console.log('📂 กำลังเตรียมข้อมูลเริ่มต้น...');
    
    window.appState.backupPassword = getFromLocalStorage('backupPassword') || null;
    
    reportTelegramConfig = { tokenSet: false, chatId: '', lastSentDateTime: '', ...stripTelegramToken(getFromLocalStorage('reportTelegramConfig')) };
    backupTelegramConfig = { personMode: 'all', personNames: [], tokenSet: false, chatId: '', lastBackupDateTime: '', ...stripTelegramToken(getFromLocalStorage('backupTelegramConfig')) };
    loadCarryForwardStatsFromLocal();
    loadAccountsDirectoryFromLocal();
    
    renderBackupPasswordStatus();
    renderTelegramSettingsUI();
    renderCarryForwardStatus();
    renderAccountsDirectory();
    
    if (!getFromLocalStorage('activityTypes') || getFromLocalStorage('activityTypes').length === 0) {
        const defaultActivityTypes = [
            { name: 'นั่งสมาธิ' },
            { name: 'เดินจงกรม' },
            { name: 'สวดมนต์' }
        ];
        saveToLocalStorage('activityTypes', defaultActivityTypes);
        console.log('✅ สร้างประเภทกิจกรรมเริ่มต้น');
    }
    
    if (!getFromLocalStorage('persons') || getFromLocalStorage('persons').length === 0) {
        const defaultPersons = [
            { name: 'พระอาจารย์' },
            { name: 'ลูกศิษย์' },
            { name: 'เด็กวัด' },
        ];
        saveToLocalStorage('persons', defaultPersons);
        console.log('✅ สร้างผู้ทำกิจกรรมเริ่มต้น');
    }
    
    populateActivityTypeDropdowns('activityTypeSelect');
    populatePersonDropdown('personSelect');
    populatePersonFilter();
    
    setDefaultDateTime();
}

async function cleanAllData() {
    if (!window.fullDataLoaded) {
        alert('⏳ กรุณารอให้ระบบโหลดข้อมูลประวัติทั้งหมดให้เสร็จก่อน (ประมาณ 3-5 วินาที)');
        return;
    }
    
    if (!confirm('⚠️ ยืนยันการทำความสะอาดระบบทั้งหมด?\n\nระบบจะทำการ:\n1. ลบกิจกรรมที่ซ้ำกัน\n2. ลบกิจกรรมขยะ/ไม่สมบูรณ์\n3. ลบรายชื่อคนและประเภทกิจกรรมที่ไม่ได้ใช้\n4. ลบรายชื่อบัญชีที่ไม่สมบูรณ์ (ไม่มีอีเมล)\n\n*ข้อมูลจะถูกลบจาก Server ทันที*')) {
        return;
    }
    
    await advancedDataCleanup();
}

function generateHealthReport() {
    const allActivities = window.activities || window.appState.activities || [];
    const allPersons = getFromLocalStorage('persons') || [];
    const allActivityTypes = getFromLocalStorage('activityTypes') || [];
    
    let report = "📊 รายงานสุขภาพข้อมูล\n\n";
    
    report += `📝 กิจกรรมทั้งหมด: ${allActivities.length} รายการ\n`;
    
    const incompleteActivities = allActivities.filter(activity => 
        !activity.date || !activity.startTime || !activity.endTime || 
        !activity.person || !activity.activityName
    );
    
    report += `⚠️  กิจกรรมที่ขาดข้อมูล: ${incompleteActivities.length} รายการ\n`;
    
    const invalidTimeActivities = allActivities.filter(activity => {
        const duration = calculateDuration(activity.startTime, activity.endTime);
        return duration <= 0 || isNaN(duration);
    });
    
    report += `⏰ กิจกรรมที่มีเวลาไม่ถูกต้อง: ${invalidTimeActivities.length} รายการ\n`;
    
    const duplicateActivities = findDuplicateActivities(allActivities);
    report += `🔄 กิจกรรมซ้ำ: ${duplicateActivities.length} รายการ\n\n`;
    
    report += `👥 ผู้ทำกิจกรรม: ${allPersons.length} คน\n`;
    
    const unusedPersons = allPersons.filter(person => 
        !allActivities.some(activity => activity.person === person.name)
    );
    
    report += `🚫 ผู้ทำกิจกรรมที่ไม่ได้ใช้: ${unusedPersons.length} คน\n\n`;
    
    report += `📋 ประเภทกิจกรรม: ${allActivityTypes.length} ประเภท\n`;
    
    const unusedActivityTypes = allActivityTypes.filter(type => 
        !allActivities.some(activity => activity.activityName === type.name)
    );
    
    report += `🚫 ประเภทกิจกรรมที่ไม่ได้ใช้: ${unusedActivityTypes.length} ประเภท\n\n`;
    
    const corruptedActivities = allActivities.filter(activity => 
        !activity.id || typeof activity.id !== 'string'
    );
    
    report += `❌ กิจกรรมที่ข้อมูลเสียหาย: ${corruptedActivities.length} รายการ\n`;
    
    return report;
}

function refreshPersonFilter() {
    console.log('🔄 รีเฟรชตัวกรองผู้ทำกิจกรรม');
    populatePersonFilter();
    updateSummaryPersonDisplay();
}

// =============================================
// 42. FIREBASE CHANGE PASSWORD FUNCTIONS (MODULAR SDK)
// =============================================

const PASSWORD_INPUTS = [
    'oldFirebasePassword',
    'newFirebasePassword',
    'confirmFirebasePassword'
];

function openChangePasswordModal() {
    if (!window.auth?.currentUser) {
        showToast("❌ คุณยังไม่ได้เข้าสู่ระบบ", 'error');
        return;
    }

    resetPasswordInputs();
    document.getElementById('changePasswordModal').style.display = 'flex';
}

function closeChangePasswordModal() {
    document.getElementById('changePasswordModal').style.display = 'none';
}

function resetPasswordInputs() {
    PASSWORD_INPUTS.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.value = '';
            el.type = 'password';
        }
    });
}

function toggleInputPassword(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.type = input.type === "password" ? "text" : "password";
}

function setChangePasswordButton(loading) {
    const btn = document.querySelector(
        '#changePasswordModal button[onclick="handleChangePassword()"]'
    );
    if (!btn) return;

    btn.textContent = loading ? "⏳ กำลังดำเนินการ..." : "💾 ยืนยันการเปลี่ยน";
    btn.disabled = loading;
}

function validatePasswordInput(oldPass, newPass, confirmPass) {
    if (!oldPass) {
        showToast("❌ กรุณากรอกรหัสผ่านเดิม", 'warning');
        return false;
    }
    if (newPass.length < 6) {
        showToast("❌ รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร", 'warning');
        return false;
    }
    if (newPass !== confirmPass) {
        showToast("❌ รหัสผ่านใหม่และการยืนยันไม่ตรงกัน", 'error');
        return false;
    }
    if (oldPass === newPass) {
        showToast("❌ รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม", 'warning');
        return false;
    }
    return true;
}

async function handleChangePassword() {
    const user = window.auth?.currentUser;
    if (!user) {
        showToast("❌ ไม่พบผู้ใช้งาน กรุณาล็อกอินใหม่", 'error');
        closeChangePasswordModal();
        return;
    }

    const oldPass = document.getElementById('oldFirebasePassword').value;
    const newPass = document.getElementById('newFirebasePassword').value;
    const confirmPass = document.getElementById('confirmFirebasePassword').value;

    if (!validatePasswordInput(oldPass, newPass, confirmPass)) return;

    try {
        setChangePasswordButton(true);

        // ใช้ EmailAuthProvider จาก window ที่ import ใน index.html
        const credential = window.EmailAuthProvider.credential(
            user.email,
            oldPass
        );

        // Modular SDK: เรียกเป็นฟังก์ชันที่รับ user เป็นพารามิเตอร์ (ไม่ใช่ method ของ user)
        await window.reauthenticateWithCredential(user, credential);
        await window.updatePassword(user, newPass);

        showToast("✅ เปลี่ยนรหัสผ่านสำเร็จ! กรุณาล็อกอินใหม่", 'success');
        closeChangePasswordModal();

    } catch (error) {
        console.error("Change password error:", error);

        switch (error.code) {
            case 'auth/wrong-password':
            case 'auth/invalid-credential':
                showToast("❌ รหัสผ่านเดิมไม่ถูกต้อง", 'error');
                break;
            case 'auth/weak-password':
                showToast("❌ รหัสผ่านง่ายเกินไป", 'error');
                break;
            case 'auth/requires-recent-login':
                showToast("❌ กรุณาออกจากระบบแล้วเข้าใหม่ก่อนทำรายการ", 'error');
                break;
            default:
                showToast(`❌ เกิดข้อผิดพลาด: ${error.message}`, 'error');
        }
    } finally {
        setChangePasswordButton(false);
    }
}

// =============================================
// 43. EVENT LISTENERS (DOMContentLoaded)
// =============================================

document.addEventListener('DOMContentLoaded', function() {
    console.log('🚀 เริ่มโหลดแอปพลิเคชัน...');
    
    checkAndShowInstallPrompt();
    
    const today = new Date().toISOString().split('T')[0];
    document.getElementById('activity-date').value = today;
    
    initializeDefaultData();
    
    loadUserActivities();
    populatePersonFilter();
    
    const thaiToday = getThaiDateString();
    document.getElementById('summary-date').value = thaiToday;
    document.getElementById('summary-start-date').value = thaiToday;
    document.getElementById('summary-end-date').value = thaiToday;
    
    // =============================================
    // 43.1 ACTIVITY FORM EVENT LISTENERS
    // =============================================
    
    document.getElementById('activity-form').addEventListener('submit', handleActivityFormSubmit);
    document.getElementById('update-activity-button').addEventListener('click', handleActivityFormSubmit);
    document.getElementById('cancel-edit-activity-button').addEventListener('click', cancelEditActivity);
    
    // =============================================
    // 43.2 PERSON MANAGEMENT EVENT LISTENERS
    // =============================================
    
    const addPersonBtn = document.getElementById('addPersonBtn');
    const editPersonBtn = document.getElementById('editPersonBtn');
    const deletePersonBtn = document.getElementById('deletePersonBtn');
    const resetPersonBtn = document.getElementById('resetPersonBtn');
    const savePersonBtn = document.getElementById('savePersonBtn');
    const cancelPersonBtn = document.getElementById('cancelPersonBtn');
    
    if (addPersonBtn) {
        addPersonBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            addPerson();
        });
    }
    
    if (editPersonBtn) {
        editPersonBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            editPerson();
        });
    }
    
    if (deletePersonBtn) {
        console.log('🔧 ตั้งค่า Event Listener สำหรับปุ่มลบผู้ทำกิจกรรม');
        deletePersonBtn.replaceWith(deletePersonBtn.cloneNode(true));
        const newDeleteBtn = document.getElementById('deletePersonBtn');
        
        newDeleteBtn.addEventListener('click', function(event) {
            console.log('🖱️ เกิด event click บนปุ่มลบ');
            event.preventDefault();
            event.stopPropagation();
            deletePerson(event);
        });
        
        newDeleteBtn.addEventListener('touchend', function(event) {
            console.log('📱 เกิด event touchend บนปุ่มลบ');
            event.preventDefault();
            event.stopPropagation();
            deletePerson(event);
        });
        
        let lastClickTime = 0;
        newDeleteBtn.addEventListener('click', function(event) {
            const now = Date.now();
            if (now - lastClickTime < 1000) {
                event.preventDefault();
                event.stopPropagation();
                console.log('⏳ ป้องกันการคลิกซ้ำ');
                return;
            }
            lastClickTime = now;
        });
    }
    
    if (resetPersonBtn) {
        resetPersonBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            resetPerson();
        });
    }
    
    if (savePersonBtn) {
        savePersonBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            savePerson(event);
        });
    }
    
    if (cancelPersonBtn) {
        cancelPersonBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            closePersonModal();
        });
    }
    
    // =============================================
    // 43.3 ACTIVITY TYPE MANAGEMENT EVENT LISTENERS
    // =============================================
    
    const addActivityTypeBtn = document.getElementById('addActivityTypeBtn');
    const editActivityTypeBtn = document.getElementById('editActivityTypeBtn');
    const deleteActivityTypeBtn = document.getElementById('deleteActivityTypeBtn');
    const resetActivityTypeBtn = document.getElementById('resetActivityTypeBtn');
    const saveActivityTypeBtn = document.getElementById('saveActivityTypeBtn');
    const cancelActivityTypeBtn = document.getElementById('cancelActivityTypeBtn');
    
    if (addActivityTypeBtn) {
        addActivityTypeBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            addActivityType();
        });
    }
    
    if (editActivityTypeBtn) {
        editActivityTypeBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            editActivityType();
        });
    }
    
    if (deleteActivityTypeBtn) {
        deleteActivityTypeBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            deleteActivityType();
        });
        
        deleteActivityTypeBtn.addEventListener('touchend', function(event) {
            event.preventDefault();
            event.stopPropagation();
            deleteActivityType();
        });
    }
    
    if (resetActivityTypeBtn) {
        resetActivityTypeBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            resetActivityType();
        });
    }
    
    if (saveActivityTypeBtn) {
        saveActivityTypeBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            saveActivityType(event);
        });
    }
    
    if (cancelActivityTypeBtn) {
        cancelActivityTypeBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            closeActivityTypeModal();
        });
    }
    
    // =============================================
    // 43.4 SAVE SUMMARY AS IMAGE EVENT LISTENER
    // =============================================
    
    const saveImageBtn = document.getElementById('saveSummaryAsImageBtn');
    if (saveImageBtn) {
        // ใช้ click อย่างเดียว (เดิมมี touchend ซ้ำ ทำให้ฟังก์ชันถูกเรียก 2 รอบบนมือถือ)
        saveImageBtn.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            saveSummaryAsImage();
        });
    }
    
    // =============================================
    // 43.5 PERSON SELECT CHANGE EVENT LISTENER
    // =============================================
    
    const personSelect = document.getElementById('personSelect');
    if (personSelect) {
        personSelect.addEventListener('change', function(event) {
            updateCurrentPersonDisplay();
        });
    }
    
    // =============================================
    // 43.6 PASSWORD VISIBILITY TOGGLE EVENT LISTENERS
    // =============================================
    
    const togglePassword = document.getElementById('toggle-password');
    const togglePasswordConfirm = document.getElementById('toggle-password-confirm');
    
    if (togglePassword) {
        togglePassword.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            togglePasswordVisibility('backup-password', 'toggle-password');
        });
        
        togglePassword.addEventListener('touchend', function(event) {
            event.preventDefault();
            event.stopPropagation();
            togglePasswordVisibility('backup-password', 'toggle-password');
        });
    }
    
    if (togglePasswordConfirm) {
        togglePasswordConfirm.addEventListener('click', function(event) {
            event.preventDefault();
            event.stopPropagation();
            togglePasswordVisibility('backup-password-confirm', 'toggle-password-confirm');
        });
        
        togglePasswordConfirm.addEventListener('touchend', function(event) {
            event.preventDefault();
            event.stopPropagation();
            togglePasswordVisibility('backup-password-confirm', 'toggle-password-confirm');
        });
    }
    
    // =============================================
    // 43.7 TIME CALCULATION EVENT LISTENERS
    // =============================================
    
    const endTimeInput = document.getElementById('end-time');
    const durationHoursInput = document.getElementById('duration-hours');
    const durationMinutesInput = document.getElementById('duration-minutes');
    
    if (endTimeInput) {
        endTimeInput.addEventListener('change', function(event) {
            calculateStartTime();
        });
        
        endTimeInput.addEventListener('input', function(event) {
            calculateStartTime();
        });
    }
    
    if (durationHoursInput) {
        durationHoursInput.addEventListener('input', function(event) {
            if (this.value < 0) this.value = 0;
            calculateStartTime();
        });
        
        durationHoursInput.addEventListener('change', function(event) {
            calculateStartTime();
        });
    }
    
    if (durationMinutesInput) {
        durationMinutesInput.addEventListener('input', function(event) {
            if (this.value > 59) this.value = 59;
            if (this.value < 0) this.value = 0;
            calculateStartTime();
        });
        
        durationMinutesInput.addEventListener('change', function(event) {
            calculateStartTime();
        });
    }
    
    // =============================================
    // 43.8 DOCUMENT CLICK EVENT FOR MANAGEMENT ACTIONS
    // =============================================
    
    document.addEventListener('click', function(event) {
        const isClickInsidePersonActions = document.getElementById('personActions')?.contains(event.target);
        const isClickInsideActivityTypeActions = document.getElementById('activityTypeActions')?.contains(event.target);
        const isClickOnPersonToggle = event.target.closest('#togglePersonControls');
        const isClickOnActivityTypeToggle = event.target.closest('#toggleActivityTypeControls');
        
        if (!isClickInsidePersonActions && !isClickOnPersonToggle) {
            const personActions = document.getElementById('personActions');
            if (personActions) personActions.style.display = 'none';
        }
        
        if (!isClickInsideActivityTypeActions && !isClickOnActivityTypeToggle) {
            const activityTypeActions = document.getElementById('activityTypeActions');
            if (activityTypeActions) activityTypeActions.style.display = 'none';
        }
    });

    // =============================================
    // 43.9 SALE DATE TIME EVENT LISTENER
    // =============================================
    
    const saleDateTimeInput = document.getElementById('saleDateTime');
    if (saleDateTimeInput) {
        saleDateTimeInput.addEventListener('change', function () {
            this.dataset.manual = "true";
        });
    }

    startRealTimeClock();
    setCurrentDateTime();
    
    console.log('✅ แอปพลิเคชันโหลดเสร็จสมบูรณ์');
    
}); // ปิด DOMContentLoaded

// =============================================
// 44. SNIPPET MENU - ข้อความที่เก็บไว้ (ช่อง "รายละเอียดกิจกรรม")
// เก็บข้อความที่ใช้บ่อยไว้ เพิ่ม/แก้ไข/ลบได้ และกดเติมลงช่องรายละเอียดได้ทันที
// - เก็บที่ Firebase (Firestore) แบบ "ใช้ร่วมกันทุกบัญชี": public_settings/detailSnippets
//   (อยู่ใต้กฎ public_settings เดิม ใครล็อกอินแล้วอ่าน/เขียนได้ ไม่ต้องแก้ rules) ทุกคนเห็นรายการเดียวกัน
// - อ่านผ่าน onSnapshot ตั้งแต่ล็อกอิน: คนหนึ่งเพิ่ม/แก้/ลบ คนอื่นเห็นทันที และไฟล์สำรองได้ค่าล่าสุดเสมอ
// - เขียนผ่าน transaction (อ่านค่าล่าสุดก่อนแก้) กันสองคนบันทึกพร้อมกันแล้วทับกัน
// - รายการที่เคยเก็บแยกรายบัญชี (users/{uid}/settings/detailSnippets) จะถูกย้ายมารวมให้อัตโนมัติหนึ่งครั้ง
// =============================================
(function () {
    'use strict';

    var snippets = [];
    var editingId = null;
    var unsubscribe = null;
    var listeningUid = null;
    var loaded = false;      // true เมื่อรู้สถานะจริงจาก Firebase แล้ว
    var migratedFor = null;  // uid ที่ย้ายข้อมูลเก่ามารวมแล้วในรอบล็อกอินนี้
    var saving = false;
    var hydrated = false;    // true เมื่อมีรายการจากแคชในเครื่อง (หรือเคยโหลดจาก Firebase สำเร็จแล้ว) พร้อมแสดงทันที
    var retryTimer = null;   // ตั้งเวลาลองเชื่อมต่อใหม่เมื่อฟัง Firebase ไม่สำเร็จ
    var retryDelay = 3000;

    // แคชในเครื่อง: เก็บรายการล่าสุดที่ได้จาก Firebase ไว้ใน localStorage
    // เปิดแอปครั้งถัดไปจะได้ข้อความทันที (ไม่ต้องรอล็อกอิน/ตรวจสิทธิ์/เชื่อมต่อ Firestore) แล้วค่อยอัปเดตเงียบๆ เมื่อได้ข้อมูลจริง
    var CACHE_KEY = 'detailSnippetsCache_v1';

    function $(id) { return document.getElementById(id); }

    function readCache() {
        try {
            var raw = localStorage.getItem(CACHE_KEY);
            if (!raw) return null;
            var obj = JSON.parse(raw);
            return obj && Array.isArray(obj.items) ? clean(obj.items) : null;
        } catch (e) { return null; }
    }

    function writeCache(items) {
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ items: items, savedAt: Date.now() })); } catch (e) { /* ข้าม */ }
    }

    function clearCache() {
        try { localStorage.removeItem(CACHE_KEY); } catch (e) { /* ข้าม */ }
    }

    function uid() {
        var u = window.auth && window.auth.currentUser;
        return u ? u.uid : null;
    }

    // เอกสารกลาง: ทุกบัญชีใช้ร่วมกัน
    function docRef() {
        return window.doc(window.db, 'public_settings', 'detailSnippets');
    }

    function legacyRef(u) {
        return window.doc(window.db, 'users', u, 'settings', 'detailSnippets');
    }

    function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

    function toast(msg, type) {
        if (typeof showToast === 'function') showToast(msg, type || 'success');
    }

    function clean(items) {
        return Array.isArray(items)
            ? items.filter(function (s) { return s && s.id && typeof s.text === 'string'; })
            : [];
    }

    function isOpen() {
        var m = $('snippetModal');
        return !!m && m.style.display === 'flex';
    }

    function apply(items) {
        snippets = items;
        hydrated = true;
        window.__detailSnippetsCache = items; // ให้ไฟล์สำรองทุกแบบแนบไปได้
        writeCache(items);                    // เก็บไว้ในเครื่อง ใช้ได้ทันทีตอนเปิดแอปครั้งหน้า/ตอนออฟไลน์
        if (isOpen()) renderList();
    }

    // เพิ่มเฉพาะรายการที่ยังไม่มี (เทียบ id และข้อความ)
    function mergeInto(cur, incoming) {
        var ids = {}, texts = {};
        cur.forEach(function (s) { ids[s.id] = true; texts[s.text] = true; });
        var added = [];
        clean(incoming).forEach(function (s) {
            if (ids[s.id] || texts[s.text]) return;
            ids[s.id] = true; texts[s.text] = true;
            added.push({ id: s.id, text: s.text });
        });
        return added;
    }

    // อ่านค่าล่าสุดจากเซิร์ฟเวอร์ -> แก้ -> เขียนกลับ ในธุรกรรมเดียว (fn ต้องไม่มีผลข้างเคียง เพราะอาจถูกเรียกซ้ำ)
    // fn(cur) คืน { items?: [...], note?: '...' } ถ้าไม่มี items = ไม่ต้องเขียน
    function mutate(fn) {
        var ref = docRef();
        var u = window.auth && window.auth.currentUser;
        var who = u ? (u.email || u.uid) : '';
        return window.runTransaction(window.db, async function (tx) {
            var snap = await tx.get(ref);
            var cur = snap.exists() ? clean((snap.data() || {}).items) : [];
            var res = fn(cur) || {};
            if (!res.items) return { changed: false, items: cur, note: res.note };
            tx.set(ref, { items: res.items, updatedAt: Date.now(), updatedBy: who });
            return { changed: true, items: res.items, note: res.note };
        });
    }

    function failMsg(e) {
        var offline = e && (e.code === 'unavailable' || e.code === 'failed-precondition' || /offline|network/i.test(e.message || ''));
        return offline
            ? 'บันทึกไม่สำเร็จ: ต้องต่อเน็ตเพื่อแก้ไขข้อความที่ใช้ร่วมกัน'
            : 'บันทึกขึ้น Firebase ไม่สำเร็จ: ' + (e && e.message ? e.message : e);
    }

    // ย้ายข้อความที่เคยเก็บแยกรายบัญชี (และที่เก็บในเครื่องรุ่นเก่า) มารวมในเอกสารกลาง หนึ่งครั้งต่อการล็อกอิน
    async function migrateLegacy(u) {
        if (migratedFor === u) return;
        migratedFor = u;
        var legacy = [], hadDoc = false;
        try {
            var s = await window.getDoc(legacyRef(u));
            if (s.exists()) { hadDoc = true; legacy = clean((s.data() || {}).items); }
        } catch (e) { migratedFor = null; return; } // อ่านไม่ได้ -> ลองใหม่รอบหน้า ไม่ลบอะไร

        var key = 'detailSnippets_' + u, local = [];
        try {
            var raw = localStorage.getItem(key);
            if (raw) local = clean(JSON.parse(raw));
        } catch (e) { /* ข้าม */ }

        var incoming = legacy.concat(local);
        if (incoming.length) {
            try {
                var r = await mutate(function (cur) {
                    var added = mergeInto(cur, incoming);
                    return added.length ? { items: cur.concat(added), note: added.length } : {};
                });
                if (uid() === u) apply(r.items);
                if (r.changed) toast('ย้ายข้อความที่เก็บไว้เดิม ' + r.note + ' รายการ มารวมในรายการกลางแล้ว');
            } catch (e) {
                console.warn('ย้ายข้อความที่เก็บไว้เดิมไม่สำเร็จ', e);
                migratedFor = null;
                return; // ไม่ลบของเดิมถ้ายังย้ายไม่สำเร็จ
            }
        }
        try { localStorage.removeItem(key); } catch (e) { /* ข้าม */ }
        if (hadDoc) { try { await window.deleteDoc(legacyRef(u)); } catch (e) { /* ข้าม */ } }
    }

    function startListening() {
        var u = uid();
        if (!u) return;
        if (unsubscribe && listeningUid === u) return;
        detach();
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        listeningUid = u;
        loaded = false;
        unsubscribe = window.onSnapshot(docRef(), { includeMetadataChanges: true }, function (snap) {
            retryDelay = 3000;
            if (snap.exists()) {
                loaded = true;
                apply(clean((snap.data() || {}).items));
            } else if (!snap.metadata.fromCache) {
                loaded = true; // ยืนยันจากเซิร์ฟเวอร์แล้วว่ายังไม่มีข้อมูล
                apply([]);
            }
            if (loaded && !snap.metadata.fromCache) migrateLegacy(u);
            if (isOpen()) renderList();
        }, function (e) {
            console.error('snippet listen error', e);
            detach(); // คงรายการเดิม (จากแคช) ไว้แสดง ไม่ล้างทิ้ง
            if (isOpen() && uid()) { toast('โหลดข้อความจาก Firebase ไม่สำเร็จ กำลังลองใหม่...', 'warning'); renderList(); }
            if (!e || e.code !== 'permission-denied') scheduleRetry();
        });
    }

    // ลองเชื่อมต่อใหม่อัตโนมัติ (หน่วงเพิ่มขึ้นเรื่อยๆ สูงสุด 60 วินาที) แทนที่จะเลิกฟังถาวร
    function scheduleRetry() {
        if (retryTimer || !uid()) return;
        retryTimer = setTimeout(function () { retryTimer = null; startListening(); }, retryDelay);
        retryDelay = Math.min(retryDelay * 2, 60000);
    }

    // หยุดฟังชั่วคราว แต่คงรายการที่มีอยู่ไว้
    function detach() {
        if (unsubscribe) { try { unsubscribe(); } catch (e) { /* ข้าม */ } unsubscribe = null; }
        listeningUid = null;
        loaded = false;
    }

    // หยุดและล้างทั้งหมด (ใช้ตอนออกจากระบบ/รีเซ็ต/รอสิทธิ์อนุมัติ)
    function stopListening() {
        detach();
        if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
        retryDelay = 3000;
        snippets = [];
        hydrated = false;
        window.__detailSnippetsCache = undefined;
        clearCache();
    }

    // โหลดจากแคชในเครื่องทันทีที่สคริปต์เริ่มทำงาน (ก่อนล็อกอิน/เชื่อม Firebase เสร็จ)
    (function hydrateFromCache() {
        var c = readCache();
        if (c) {
            snippets = c;
            hydrated = true;
            window.__detailSnippetsCache = c;
        }
    })();

    // กลับมาออนไลน์ -> เชื่อมต่อใหม่ทันที
    window.addEventListener('online', function () {
        if (uid() && !unsubscribe) { retryDelay = 3000; startListening(); }
    });

    // ให้ส่วนอื่นของแอปเรียกใช้
    window.__detailSnippetsStart = startListening;
    window.__detailSnippetsStop = stopListening;
    // กู้คืนจากไฟล์สำรอง: เพิ่มเฉพาะรายการที่ยังไม่มีในรายการกลาง คืนจำนวนที่เพิ่ม
    window.__detailSnippetsMerge = async function (items) {
        if (!uid()) return 0;
        var r = await mutate(function (cur) {
            var added = mergeInto(cur, items);
            return added.length ? { items: cur.concat(added), note: added.length } : {};
        });
        apply(r.items);
        return r.changed ? r.note : 0;
    };

    function renderList() {
        var list = $('snippetList');
        if (!list) return;
        list.textContent = '';

        if (!loaded && !hydrated) {
            var wait = document.createElement('div');
            wait.className = 'snippet-empty';
            wait.textContent = '⏳ กำลังโหลดจาก Firebase...';
            list.appendChild(wait);
            return;
        }

        // แสดงจากแคชในเครื่องไปก่อน และบอกสถานะว่ากำลังอัปเดตจาก Firebase
        if (!loaded) {
            var note = document.createElement('div');
            note.className = 'snippet-empty';
            note.textContent = '🔄 แสดงข้อความที่เก็บไว้ในเครื่อง กำลังอัปเดตจาก Firebase...';
            list.appendChild(note);
        }

        if (!snippets.length) {
            var empty = document.createElement('div');
            empty.className = 'snippet-empty';
            empty.textContent = 'ยังไม่มีข้อความที่เก็บไว้ (ใช้ร่วมกันทุกบัญชี) พิมพ์ข้อความด้านบนแล้วกด "เก็บข้อความ"';
            list.appendChild(empty);
            return;
        }

        snippets.forEach(function (s) {
            var item = document.createElement('div');
            item.className = 'snippet-item' + (s.id === editingId ? ' is-editing' : '');

            var text = document.createElement('div');
            text.className = 'snippet-text';
            text.textContent = s.text;
            item.appendChild(text);

            var actions = document.createElement('div');
            actions.className = 'snippet-item-actions';

            [
                ['snippet-use-btn', '➕ เติม', function () { useSnippet(s.id); }],
                ['snippet-edit-btn', '✏️ แก้ไข', function () { startEdit(s.id); }],
                ['snippet-del-btn', '🗑️ ลบ', function () { deleteSnippet(s.id); }]
            ].forEach(function (def) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = def[0];
                b.textContent = def[1];
                b.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); def[2](); });
                actions.appendChild(b);
            });

            item.appendChild(actions);
            list.appendChild(item);
        });
    }

    function resetEditor() {
        editingId = null;
        var input = $('snippetInput');
        if (input) input.value = '';
        if ($('snippetEditorLabel')) $('snippetEditorLabel').textContent = '➕ เพิ่มข้อความใหม่:';
        if ($('snippetSaveBtn')) $('snippetSaveBtn').textContent = '💾 เก็บข้อความ';
        if ($('snippetCancelEditBtn')) $('snippetCancelEditBtn').classList.add('hidden');
        if ($('snippetGrabBtn')) $('snippetGrabBtn').classList.remove('hidden');
    }

    function openMenu() {
        if (!uid()) { toast('กรุณาเข้าสู่ระบบก่อน', 'warning'); return; }
        resetEditor();
        $('snippetModal').style.display = 'flex';
        renderList();
        startListening();
    }

    function closeMenu() {
        $('snippetModal').style.display = 'none';
        resetEditor();
        // ไม่หยุดฟัง: ให้รายการ/ไฟล์สำรองอัปเดตตามคนอื่นตลอด
    }

    function ensureLoaded() {
        if (loaded) return true;
        toast('กำลังเชื่อมต่อ Firebase กรุณารอสักครู่', 'warning');
        return false;
    }

    function saveSnippet() {
        if (!ensureLoaded()) return;
        if (saving) return;
        var input = $('snippetInput');
        var text = (input.value || '').trim();
        if (!text) { toast('กรุณาพิมพ์ข้อความที่ต้องการเก็บ', 'warning'); input.focus(); return; }

        var editing = editingId;
        saving = true;
        mutate(function (cur) {
            if (cur.some(function (s) { return s.id !== editing && s.text === text; })) return { note: 'dup' };
            if (editing) {
                if (!cur.some(function (s) { return s.id === editing; })) return { note: 'missing' };
                return {
                    items: cur.map(function (s) { return s.id === editing ? Object.assign({}, s, { text: text }) : s; }),
                    note: 'edited'
                };
            }
            return { items: [{ id: newId(), text: text }].concat(cur), note: 'added' };
        }).then(function (r) {
            apply(r.items);
            if (r.note === 'dup') { toast('มีข้อความนี้เก็บไว้แล้ว', 'warning'); return; }
            if (r.note === 'missing') { resetEditor(); renderList(); toast('ข้อความนี้ถูกลบโดยผู้ใช้อื่นไปแล้ว', 'warning'); return; }
            resetEditor();
            renderList();
            toast(r.note === 'edited' ? 'แก้ไขข้อความเรียบร้อย' : 'เก็บข้อความเรียบร้อย');
        }).catch(function (e) {
            console.error('snippet save error', e);
            toast(failMsg(e), 'error');
        }).then(function () { saving = false; });
    }

    function startEdit(id) {
        var s = snippets.filter(function (x) { return x.id === id; })[0];
        if (!s) return;
        editingId = id;
        $('snippetInput').value = s.text;
        $('snippetEditorLabel').textContent = '✏️ แก้ไขข้อความ:';
        $('snippetSaveBtn').textContent = '💾 อัปเดตข้อความ';
        $('snippetCancelEditBtn').classList.remove('hidden');
        $('snippetGrabBtn').classList.add('hidden');
        renderList();
        $('snippetInput').focus();
    }

    function deleteSnippet(id) {
        if (!ensureLoaded()) return;
        var s = snippets.filter(function (x) { return x.id === id; })[0];
        if (!s) return;
        var preview = s.text.length > 60 ? s.text.slice(0, 60) + '...' : s.text;
        if (!confirm('ยืนยันการลบข้อความนี้?\n(ข้อความนี้ใช้ร่วมกันทุกบัญชี จะหายจากทุกคน)\n\n"' + preview + '"')) return;
        mutate(function (cur) {
            return { items: cur.filter(function (x) { return x.id !== id; }) };
        }).then(function (r) {
            apply(r.items);
            if (editingId === id) resetEditor();
            renderList();
            toast('ลบข้อความเรียบร้อย');
        }).catch(function (e) {
            console.error('snippet delete error', e);
            toast(failMsg(e), 'error');
        });
    }

    function useSnippet(id) {
        var s = snippets.filter(function (x) { return x.id === id; })[0];
        var target = $('activity-details');
        if (!s || !target) return;

        var value = target.value || '';
        var start = typeof target.selectionStart === 'number' ? target.selectionStart : value.length;
        var end = typeof target.selectionEnd === 'number' ? target.selectionEnd : value.length;
        var before = value.slice(0, start);
        var after = value.slice(end);
        var insert = s.text;
        if (before && !/\s$/.test(before)) insert = ' ' + insert;

        target.value = before + insert + after;
        var pos = (before + insert).length;
        closeMenu();
        target.focus();
        try { target.setSelectionRange(pos, pos); } catch (e) {}
        target.dispatchEvent(new Event('input', { bubbles: true }));
    }

    function grabFromDetails() {
        var v = ($('activity-details').value || '').trim();
        if (!v) { toast('ช่องรายละเอียดกิจกรรมยังว่างอยู่', 'warning'); return; }
        $('snippetInput').value = v;
        $('snippetInput').focus();
    }

    function bind() {
        var openBtn = $('openSnippetMenuBtn');
        if (!openBtn || openBtn.dataset.bound) return;
        openBtn.dataset.bound = '1';

        function on(id, fn) {
            var el = $(id);
            if (el) el.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); fn(); });
        }
        on('openSnippetMenuBtn', openMenu);
        on('snippetSaveBtn', saveSnippet);
        on('snippetGrabBtn', grabFromDetails);
        on('snippetCancelEditBtn', function () { resetEditor(); renderList(); });
        on('snippetCloseBtn', closeMenu);

        var overlay = $('snippetModal');
        if (overlay) overlay.addEventListener('click', function (e) { if (e.target === overlay) closeMenu(); });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
    else bind();
})();


// =============================================
// 99. รีเซ็ตแอปทั้งหมด (เริ่มต้นใหม่)
// สำรองข้อมูลทั้งหมดเป็นไฟล์ JSON อัตโนมัติ -> ล้างข้อมูล/การตั้งค่าบน Server ถาวร -> เริ่มใหม่เหมือนเปิดครั้งแรก
// ไม่ลบบัญชีเข้าสู่ระบบ (Firebase Auth) และสิทธิ์แอดมิน เพื่อไม่ให้ล็อกตัวเองออกจากแอป
// =============================================

const RESET_CONFIRM_WORDS = ['รีเซ็ต', 'RESET'];
const RESET_LOCAL_KEYS = [
    'activities', 'persons', 'activityTypes', 'reportTelegramConfig', 'backupTelegramConfig',
    'carryForwardStats', 'carryForwardStatsTrusted', 'carryForwardStatsUndo', 'accountsDirectory', 'backupPassword',
    'detailSnippetsCache_v1'
];
let unsubscribeResetWatch = null;
window.__appResetting = false;

// เริ่มฟังข้อความที่เก็บไว้ (รายการกลาง public_settings/detailSnippets) ตั้งแต่ล็อกอิน
// เพื่อให้ไฟล์สำรองทุกแบบแนบค่าล่าสุดไปได้ โดยไม่ต้องเปิดเมนูข้อความก่อน
// เริ่มโหลดข้อความที่เก็บไว้หลังกิจกรรมโหลดครบแล้ว (เรียกซ้ำได้ ไม่เกิดผลซ้ำเพราะ startListening เช็กอยู่แล้ว)
function startDetailSnippetsAfterActivities() {
    if (window.__snippetsFallbackTimer) { clearTimeout(window.__snippetsFallbackTimer); window.__snippetsFallbackTimer = null; }
    if (!window.auth || !window.auth.currentUser) return;
    prefetchDetailSnippetsCache(window.auth.currentUser);
}

async function prefetchDetailSnippetsCache(user) {
    try {
        if (typeof window.__detailSnippetsStart === 'function') window.__detailSnippetsStart();
    } catch (e) { console.warn('เริ่มโหลดข้อความที่เก็บไว้ไม่สำเร็จ', e); }
}

// กู้คืนข้อความที่เก็บไว้จากไฟล์สำรอง: เพิ่มเข้ารายการกลางเฉพาะรายการที่ยังไม่มี (เทียบ id และข้อความ)
async function restoreDetailSnippetsFromBackup(items) {
    const incoming = (items || []).filter(s => s && s.id && typeof s.text === 'string');
    if (!incoming.length) return 0;
    if (typeof window.__detailSnippetsMerge !== 'function') return 0;
    return await window.__detailSnippetsMerge(incoming);
}

function resetNormWord(s) {
    return String(s || '').trim().replace(/\s+/g, '').toUpperCase();
}

function clearLocalAppCache() {
    RESET_LOCAL_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
    window.activities = [];
    window.appState.activities = [];
    window.appState.backupPassword = null;
    backupPassword = null;
}

// เครื่องอื่นที่ล็อกอินอยู่/เคยมีแคชเก่า: เมื่อเห็นว่าแอดมินรีเซ็ตแล้ว ให้ล้างแคชในเครื่องและโหลดใหม่ (กันข้อมูลเก่าฟื้นกลับขึ้น Server)
function watchRemoteReset(user) {
    if (unsubscribeResetWatch) { try { unsubscribeResetWatch(); } catch (e) {} unsubscribeResetWatch = null; }
    try {
        unsubscribeResetWatch = window.onSnapshot(window.doc(window.db, 'public_settings', 'appReset'), (snap) => {
            if (window.__appResetting || !snap.exists()) return;
            const resetAt = Number((snap.data() || {}).resetAt) || 0;
            const seen = Number(localStorage.getItem('appResetSeenAt')) || 0;
            if (!resetAt || resetAt <= seen) return;
            handleRemoteReset(user, resetAt);
        }, (err) => console.warn('ตรวจสอบสถานะรีเซ็ตไม่สำเร็จ:', err));
    } catch (e) { console.warn('watchRemoteReset error', e); }
}

async function handleRemoteReset(user, resetAt) {
    const hadCache = (getFromLocalStorage('activities') || []).length > 0 ||
        (getFromLocalStorage('persons') || []).length > 0;
    localStorage.setItem('appResetSeenAt', String(resetAt)); // ตั้งก่อน เพื่อไม่ให้วนโหลดซ้ำ
    clearLocalAppCache();
    try {
        const snips = await window.getDocs(window.collection(window.db, 'users', user.uid, 'settings'));
        await Promise.all(snips.docs.map(d => window.deleteDoc(d.ref)));
    } catch (e) { console.warn('ล้างข้อความที่เก็บไว้ของบัญชีนี้ไม่สำเร็จ', e); }
    if (hadCache) {
        alert('ℹ️ ผู้ดูแลระบบรีเซ็ตแอปแล้ว\nระบบจะล้างข้อมูลเก่าในเครื่องนี้และโหลดใหม่');
        window.location.reload();
    }
}

// อ่านข้อมูลทั้งหมดจาก Server โดยตรง (ไม่พึ่งแคชในเครื่องที่อาจโหลดมาไม่ครบ)
async function collectServerDataForReset(user) {
    const db = window.db;
    const readAll = async (colRef, label) => {
        try { return await window.getDocs(colRef); }
        catch (e) { throw new Error(`อ่านข้อมูล "${label}" ไม่สำเร็จ (${e.code || e.message}) จึงยกเลิกเพื่อความปลอดภัย`); }
    };

    const names = await getAllActivityCollectionNames();
    const activityDocs = [];
    for (const n of names) {
        const snap = await readAll(window.collection(db, n), n);
        snap.forEach(d => activityDocs.push({ col: n, ref: d.ref, id: d.id, data: d.data() }));
    }
    const settingsSnap = await readAll(window.collection(db, 'public_settings'), 'public_settings');
    const secretsSnap = await readAll(window.collection(db, 'telegram_secrets'), 'telegram_secrets');
    const mySettingsSnap = await readAll(window.collection(db, 'users', user.uid, 'settings'), 'users/settings');

    return {
        names,
        activityDocs,
        settingsDocs: settingsSnap.docs.map(d => ({ ref: d.ref, id: d.id, data: d.data() })),
        secretRefs: secretsSnap.docs.map(d => d.ref),
        secrets: secretsSnap.docs.reduce((o, d) => { const t = (d.data() || {}).botToken; if (t) o[d.id] = t; return o; }, {}),
        mySettingsDocs: mySettingsSnap.docs.map(d => ({ ref: d.ref, id: d.id, data: d.data() }))
    };
}

function sanitizeSettingsDocForBackup(data) {
    const out = { ...(data || {}) };
    ['reportTelegram', 'backupTelegram'].forEach(k => { if (out[k]) out[k] = stripTelegramToken(out[k]); });
    return out; // ไม่แนบ Bot Token ลงไฟล์สำรอง
}

async function buildResetBackupFile(snapshot) {
    const cfgDoc = snapshot.settingsDocs.find(d => d.id === 'config');
    const cfg = cfgDoc ? cfgDoc.data : {};
    const cutoffInput = document.getElementById('cutoff-keep-days');

    const activities = snapshot.activityDocs
        .map(x => ({ ...x.data, id: x.id }))
        .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

    const data = {
        activities,
        persons: cfg.persons || [],
        activityTypes: cfg.activityTypes || [],
        settings: {
            reportTelegramConfig: cfg.reportTelegram ? stripTelegramToken(cfg.reportTelegram) : null,
            backupTelegramConfig: cfg.backupTelegram ? stripTelegramToken(cfg.backupTelegram) : null,
            carryForwardStats: cfg.carryForwardStats || null,
            accountsDirectory: cfg.accountsDirectory || null,
            backupPassword: cfg.backupPassword || null,
            cutoffKeepDays: cutoffInput ? cutoffInput.value : null
        },
        backupDate: new Date().toISOString(),
        version: '2.0',
        appName: 'บันทึกกิจกรรมประจำวัน',
        backupType: 'before_full_reset',
        totalActivities: activities.length,
        serverSnapshot: {
            publicSettings: snapshot.settingsDocs.reduce((o, d) => { o[d.id] = sanitizeSettingsDocForBackup(d.data); return o; }, {}),
            mySettings: snapshot.mySettingsDocs.reduce((o, d) => { o[d.id] = d.data; return o; }, {}),
            activityCollections: snapshot.activityDocs.reduce((o, x) => { o[x.col] = (o[x.col] || 0) + 1; return o; }, {})
        }
    };

    // ข้อความที่เก็บไว้ (รายการกลางที่ใช้ร่วมกันทุกบัญชี) กู้คืนได้ผ่านปุ่มกู้คืนข้อมูลตามปกติ
    const shared = snapshot.settingsDocs.find(d => d.id === 'detailSnippets');
    data.settings.detailSnippets = shared && Array.isArray((shared.data || {}).items) ? shared.data.items : null;

    // Bot Token เป็นความลับ: ใส่ลงไฟล์เฉพาะเมื่อไฟล์ถูกเข้ารหัสด้วยรหัสผ่านข้อมูลเท่านั้น
    const pwd = window.appState.backupPassword || cfg.backupPassword || null;
    const tokenCount = Object.keys(snapshot.secrets || {}).length;
    const tokensIncluded = !!pwd && tokenCount > 0;
    if (tokensIncluded) data.settings.telegramTokens = snapshot.secrets;

    let dataString = JSON.stringify(data, null, 2);
    if (pwd) {
        const enc = await encryptData(dataString, pwd);
        dataString = JSON.stringify({
            isEncrypted: true, encryptedVersion: '1.0',
            salt: enc.salt, iv: enc.iv, encryptedData: enc.encryptedData,
            backupDate: data.backupDate, appName: data.appName, backupType: data.backupType
        }, null, 2);
    }

    const now = new Date();
    const p2 = n => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}_${p2(now.getHours())}${p2(now.getMinutes())}`;
    return {
        blob: new Blob([dataString], { type: 'application/json' }),
        filename: `backup_before_reset_${stamp}.json`,
        encrypted: !!pwd,
        tokensIncluded,
        tokenCount,
        snippetCount: (data.settings.detailSnippets || []).length,
        activityCount: activities.length,
        personCount: data.persons.length,
        typeCount: data.activityTypes.length
    };
}

function downloadBlobFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function deleteRefsInBatches(refs, onProgress) {
    let batch = window.writeBatch(window.db);
    let ops = 0, done = 0;
    for (const ref of refs) {
        batch.delete(ref);
        ops++; done++;
        if (ops >= 400) {
            await batch.commit();
            batch = window.writeBatch(window.db);
            ops = 0;
            if (onProgress) onProgress(done, refs.length);
        }
    }
    if (ops > 0) await batch.commit();
    if (onProgress) onProgress(done, refs.length);
}

async function countRemainingAfterReset(snapshot, user) {
    const db = window.db;
    let remaining = 0;
    for (const n of snapshot.names) remaining += (await window.getDocs(window.collection(db, n))).size;
    remaining += (await window.getDocs(window.collection(db, 'public_settings'))).size;
    remaining += (await window.getDocs(window.collection(db, 'telegram_secrets'))).size;
    remaining += (await window.getDocs(window.collection(db, 'users', user.uid, 'settings'))).size;
    return remaining;
}

// ---------- หน้าต่างยืนยัน ----------
function openResetAppModal() {
    let ov = document.getElementById('reset-app-overlay');
    if (ov) ov.remove();
    ov = document.createElement('div');
    ov.id = 'reset-app-overlay';
    ov.style.cssText = 'position:fixed; inset:0; z-index:100001; background:rgba(0,0,0,.6); display:flex; align-items:center; justify-content:center; padding:16px; overflow-y:auto;';
    ov.innerHTML = `
        <div style="background:#fff; border-radius:14px; max-width:440px; width:100%; padding:18px; box-shadow:0 10px 40px rgba(0,0,0,.4); text-align:left; max-height:92vh; overflow-y:auto;">
            <h3 style="margin:0 0 6px 0; color:#c0392b; text-align:center;">🧨 รีเซ็ตแอปทั้งหมด (เริ่มต้นใหม่)</h3>
            <div style="font-size:0.88em; line-height:1.6; color:#333;">
                ระบบจะ <b>สำรองข้อมูลทั้งหมดเป็นไฟล์ JSON ให้อัตโนมัติก่อน</b> จากนั้นจะ
                <b style="color:#c0392b;">ล้างข้อมูลและการตั้งค่าทั้งหมดบน Server ทิ้งถาวร</b>
                (ทุกบัญชีผู้ทำกิจกรรม ทุกรายการกิจกรรม ทุกการตั้งค่า) เหมือนเปิดใช้แอปครั้งแรก
                <div style="margin:10px 0; padding:8px 10px; background:#fdecea; border:1px solid #f5b7b1; border-radius:8px; color:#922b21; font-weight:bold; text-align:center;">
                    ⚠️ การกระทำนี้ย้อนกลับไม่ได้
                </div>
                <div style="font-size:0.9em; color:#555;">
                    • ไฟล์สำรองรวม <b>การตั้งค่าทั้งหมด</b> (ผู้ทำกิจกรรม/ประเภทกิจกรรม, Telegram, ยอดยกมา, รายชื่อบัญชี, ข้อความที่เก็บไว้ ฯลฯ)<br>
                    • Bot Token ใส่ให้ <b>เฉพาะเมื่อตั้งรหัสผ่านข้อมูลไว้</b> (ไฟล์ถูกเข้ารหัส) ถ้าไม่ตั้งรหัสผ่านจะไม่ใส่ Token ลงไฟล์ และต้องตั้งใหม่ภายหลัง<br>
                    • ถ้าตั้งรหัสผ่านข้อมูลไว้ ไฟล์สำรองจะถูกเข้ารหัสด้วยรหัสนั้น <b>จำรหัสไว้ให้ดี</b> เพราะรหัสจะถูกลบด้วย<br>
                    • บัญชีเข้าสู่ระบบ (อีเมล/รหัสผ่าน) และสิทธิ์แอดมินจะไม่ถูกลบ
                </div>
            </div>
            <div id="reset-pwd-note"></div>
            <label style="display:flex; gap:8px; align-items:flex-start; margin-top:12px; font-size:0.88em; cursor:pointer;">
                <input type="checkbox" id="reset-ack" style="width:auto; margin-top:3px;">
                <span>ฉันเข้าใจว่าข้อมูลบน Server จะถูกลบถาวรและกู้คืนได้จากไฟล์สำรองเท่านั้น</span>
            </label>
            <label for="reset-word" style="display:block; margin-top:10px; font-size:0.88em;">พิมพ์คำว่า <b>รีเซ็ต</b> (หรือ <b>RESET</b>) เพื่อยืนยัน:</label>
            <input type="text" id="reset-word" autocomplete="off" autocapitalize="off" spellcheck="false" style="width:100%; box-sizing:border-box; padding:8px; border-radius:8px; border:1px solid #c2c2c2; background:#fff;">
            <pre id="reset-log" style="display:none; margin:12px 0 0 0; padding:8px; background:#f6f6f6; border:1px solid #ddd; border-radius:8px; font-size:12px; line-height:1.5; white-space:pre-wrap; max-height:150px; overflow-y:auto;"></pre>
            <div style="display:flex; gap:8px; justify-content:center; margin-top:14px; flex-wrap:wrap;">
                <button type="button" id="reset-cancel-btn" style="border-radius:30px; background:#6c757d; color:#fff; padding:9px 18px; border:none; cursor:pointer;">ยกเลิก</button>
                <button type="button" id="reset-go-btn" disabled style="border-radius:30px; background:#c0392b; color:#fff; padding:9px 18px; border:none; cursor:pointer; opacity:.45;">💾 สำรองแล้วรีเซ็ตทั้งหมด</button>
            </div>
        </div>`;
    document.body.appendChild(ov);

    // แจ้งเตือนเรื่องรหัสผ่านข้อมูล/Bot Token ตั้งแต่ก่อนกดรีเซ็ต
    const pwdNote = ov.querySelector('#reset-pwd-note');
    const hasPwd = !!window.appState.backupPassword;
    const hasToken = !!(reportTelegramConfig.tokenSet || backupTelegramConfig.tokenSet);
    if (hasPwd) {
        pwdNote.style.cssText = 'margin-top:10px; padding:8px 10px; border-radius:8px; font-size:0.84em; line-height:1.5; background:#eafaf1; border:1px solid #b7e4c7; color:#1e6b3a;';
        pwdNote.innerHTML = '🔐 ตั้งรหัสผ่านข้อมูลไว้แล้ว: ไฟล์สำรองจะถูกเข้ารหัส และรวม Bot Token ให้ครบ (กู้คืนได้ 100%) <b>จำรหัสนี้ไว้</b> เพราะรหัสบน Server จะถูกลบ';
    } else if (hasToken) {
        pwdNote.style.cssText = 'margin-top:10px; padding:8px 10px; border-radius:8px; font-size:0.84em; line-height:1.5; background:#fff8e1; border:1px solid #ffe08a; color:#7a5b00;';
        pwdNote.innerHTML = '⚠️ <b>แนะนำ:</b> ตอนนี้ยังไม่ได้ตั้งรหัสผ่านข้อมูล ไฟล์สำรองจะ <b>ไม่รวม Bot Token</b> และต้องตั้ง Token ใหม่หลังรีเซ็ต ถ้าอยากให้กู้คืนได้ครบ 100% ควรตั้งรหัสผ่านข้อมูลก่อนกดรีเซ็ต' +
            '<div style="margin-top:6px;"><button type="button" id="reset-goto-pwd" style="border-radius:30px; background:#f39c12; color:#fff; padding:5px 12px; border:none; cursor:pointer; font-size:0.95em;">🔐 ไปตั้งรหัสผ่านข้อมูล</button></div>';
        ov.querySelector('#reset-goto-pwd').addEventListener('click', () => {
            ov.remove();
            if (typeof openSingleSection === 'function') openSingleSection('manage-activities-section');
            const pw = document.getElementById('backup-password');
            if (pw) { pw.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(() => pw.focus(), 400); }
        });
    } else {
        pwdNote.style.cssText = 'margin-top:10px; padding:8px 10px; border-radius:8px; font-size:0.84em; line-height:1.5; background:#f3f4f6; border:1px solid #ddd; color:#555;';
        pwdNote.innerHTML = 'ℹ️ ยังไม่ได้ตั้งรหัสผ่านข้อมูล ไฟล์สำรองจะไม่ถูกเข้ารหัส (ไม่มี Bot Token ที่ตั้งไว้ จึงไม่มีอะไรขาด)';
    }

    const ack = ov.querySelector('#reset-ack');
    const word = ov.querySelector('#reset-word');
    const go = ov.querySelector('#reset-go-btn');
    const cancel = ov.querySelector('#reset-cancel-btn');
    const logBox = ov.querySelector('#reset-log');
    let running = false;

    const refresh = () => {
        const ok = ack.checked && RESET_CONFIRM_WORDS.map(resetNormWord).includes(resetNormWord(word.value));
        go.disabled = !ok || running;
        go.style.opacity = (ok && !running) ? '1' : '.45';
    };
    ack.addEventListener('change', refresh);
    word.addEventListener('input', refresh);
    cancel.addEventListener('click', () => { if (!running) ov.remove(); });

    const ui = {
        log: (msg) => { logBox.style.display = 'block'; logBox.textContent += (logBox.textContent ? '\n' : '') + msg; logBox.scrollTop = logBox.scrollHeight; },
        unlock: () => { running = false; cancel.disabled = false; ack.disabled = false; word.disabled = false; refresh(); }
    };
    go.addEventListener('click', async () => {
        if (running) return;
        running = true;
        go.disabled = true; go.style.opacity = '.45';
        cancel.disabled = true; ack.disabled = true; word.disabled = true;
        await runResetApp(ui);
    });
}

async function resetEntireApp() {
    const user = window.auth && window.auth.currentUser;
    if (!user) { showToast('กรุณาเข้าสู่ระบบก่อน', 'error'); return; }
    if (!(window.isAppAdmin && window.isAppApproved)) {
        showToast('❌ เฉพาะผู้ดูแลระบบ (แอดมิน) เท่านั้นที่รีเซ็ตแอปได้', 'error');
        return;
    }
    if (navigator.onLine === false) {
        showToast('❌ ต้องออนไลน์เท่านั้นจึงจะรีเซ็ตแอปได้', 'error');
        return;
    }
    openResetAppModal();
}

async function runResetApp(ui) {
    const user = window.auth && window.auth.currentUser;
    if (!user || !(window.isAppAdmin && window.isAppApproved)) { ui.log('❌ ไม่มีสิทธิ์แอดมิน'); ui.unlock(); return; }
    if (navigator.onLine === false) { ui.log('❌ ออฟไลน์อยู่ ยกเลิกการรีเซ็ต'); ui.unlock(); return; }

    window.__appResetting = true;
    let wiping = false;
    try {
        ui.log('1/5 กำลังอ่านข้อมูลทั้งหมดจาก Server...');
        const snapshot = await collectServerDataForReset(user);
        ui.log(`   พบกิจกรรม ${snapshot.activityDocs.length} รายการ, เอกสารตั้งค่า ${snapshot.settingsDocs.length} รายการ`);

        ui.log('2/5 กำลังสร้างและดาวน์โหลดไฟล์สำรอง...');
        const file = await buildResetBackupFile(snapshot);
        if (!file.blob || file.blob.size < 50) throw new Error('สร้างไฟล์สำรองไม่สำเร็จ');
        downloadBlobFile(file.blob, file.filename);
        ui.log(`   ไฟล์: ${file.filename} (${Math.round(file.blob.size / 1024)} KB${file.encrypted ? ', เข้ารหัสแล้ว' : ''})`);
        ui.log(`   ภายในมี ${file.activityCount} กิจกรรม, ${file.personCount} ผู้ทำกิจกรรม, ${file.typeCount} ประเภทกิจกรรม, ข้อความที่เก็บไว้ ${file.snippetCount} รายการ + การตั้งค่าทั้งหมด`);
        ui.log(file.tokensIncluded ? `   รวม Bot Token ${file.tokenCount} ตัว (อยู่ในไฟล์ที่เข้ารหัส)` : (file.tokenCount > 0 ? `   ⚠️ ไม่รวม Bot Token ${file.tokenCount} ตัว (ไม่ได้ตั้งรหัสผ่านข้อมูล) ต้องตั้งใหม่หลังรีเซ็ต` : '   (ไม่มี Bot Token ที่ตั้งไว้)'));

        // ด่านสุดท้าย: การดาวน์โหลดอาจเงียบหายได้ (เช่น บางเบราว์เซอร์/แอปมือถือ) จึงให้ผู้ใช้ยืนยันว่าได้ไฟล์จริงก่อนลบ
        const proceed = confirm(
            `✅ ดาวน์โหลดไฟล์สำรองแล้ว:\n${file.filename}\n\n` +
            `กรุณาตรวจสอบว่าไฟล์อยู่ในเครื่องของคุณจริง\n` +
            (file.tokenCount > 0 && !file.tokensIncluded ? `⚠️ Bot Token ไม่ได้อยู่ในไฟล์ (ไม่ได้ตั้งรหัสผ่านข้อมูล) หลังรีเซ็ตต้องตั้งใหม่\n` : '') + `\n` +
            `กด "ตกลง" เพื่อลบข้อมูลบน Server ทิ้งถาวร (ย้อนกลับไม่ได้)\n` +
            `กด "ยกเลิก" ถ้ายังไม่ได้ไฟล์ — จะยังไม่มีอะไรถูกลบ`
        );
        if (!proceed) {
            ui.log('⏹️ ยกเลิกแล้ว ยังไม่มีข้อมูลใดถูกลบ');
            window.__appResetting = false;
            ui.unlock();
            return;
        }

        // หยุดตัวฟังข้อมูลทั้งหมด กันซิงก์เขียนข้อมูลกลับระหว่างลบ
        if (fullDataLoadTimer) { clearTimeout(fullDataLoadTimer); fullDataLoadTimer = null; }
        if (unsubscribeActivities) { try { unsubscribeActivities(); } catch (e) {} }
        if (unsubscribeSettings) { try { unsubscribeSettings(); } catch (e) {} }
        if (unsubscribeResetWatch) { try { unsubscribeResetWatch(); } catch (e) {} unsubscribeResetWatch = null; }

        wiping = true;
        ui.log('3/5 กำลังลบกิจกรรมทั้งหมด...');
        await deleteRefsInBatches(snapshot.activityDocs.map(x => x.ref), (d, t) => ui.log(`   ลบแล้ว ${d}/${t}`));

        ui.log('4/5 กำลังลบการตั้งค่าและข้อมูลที่เหลือ...');
        await deleteRefsInBatches(snapshot.secretRefs);
        await deleteRefsInBatches(snapshot.mySettingsDocs.map(d => d.ref));
        await deleteRefsInBatches(snapshot.settingsDocs.map(d => d.ref));

        ui.log('5/5 กำลังตรวจสอบว่าลบหมดจริง...');
        const remaining = await countRemainingAfterReset(snapshot, user);
        if (remaining > 0) throw new Error(`ยังเหลือข้อมูลบน Server ${remaining} รายการ (ลองกดรีเซ็ตซ้ำได้ ไฟล์สำรองยังอยู่กับคุณ)`);

        // ประกาศการรีเซ็ตให้เครื่องอื่นล้างแคชเก่าของตัวเอง
        const resetAt = Date.now();
        localStorage.setItem('appResetSeenAt', String(resetAt));
        await window.setDoc(window.doc(window.db, 'public_settings', 'appReset'), { resetAt, by: user.email || '' });

        clearLocalAppCache();
        ui.log('✅ รีเซ็ตเสร็จสิ้น กำลังเริ่มแอปใหม่...');
        alert('✅ รีเซ็ตแอปเรียบร้อยแล้ว\nข้อมูลทั้งหมดบน Server ถูกล้างแล้ว\nแอปจะโหลดใหม่เหมือนเปิดใช้งานครั้งแรก\n\nเก็บไฟล์ ' + file.filename + ' ไว้ให้ดี');
        window.location.reload();
    } catch (e) {
        console.error('resetEntireApp error', e);
        ui.log('❌ ' + (e && e.message ? e.message : e));
        if (wiping) {
            ui.log('⚠️ การลบอาจทำไปได้เพียงบางส่วน ให้โหลดหน้าใหม่แล้วกดรีเซ็ตซ้ำ หรือกู้คืนจากไฟล์สำรอง');
        } else {
            ui.log('ยังไม่มีข้อมูลใดถูกลบ');
        }
        window.__appResetting = false;
        ui.unlock();
    }
}

// =============================================
// CUSTOMIZABLE FOOTER SYSTEM (Admin-only edit, synced to all accounts)
// =============================================
const FOOTER_DOC_COLLECTION = 'appConfig';
const FOOTER_DOC_ID = 'footer';
const FOOTER_EMOJIS = [
    '©', '®', '™', '✨', '⭐', '🌟', '💎', '🏆', '🔥', '💡', '✅', '❤️',
    '📅', '📝', '⏱️', '🧘', '🏪', '💰', '🧾', '📊', '📈', '💼', '📱', '⚡', '🛡️'
];
const FOOTER_THEMES = [
    { name: '🍯 ครีมเดิม', bg1: '#FAFAD2', bg2: '#FFF8DC', tx: '#1f2937', bd: '#d4c77a' },
    { name: '🟢 เขียวมรกต', bg1: '#059669', bg2: '#047857', tx: '#ffffff', bd: '#6ee7b7' },
    { name: '🌲 เขียวเข้มประจำแอป', bg1: '#1a4a1a', bg2: '#2d7a2d', tx: '#ffffff', bd: '#86efac' },
    { name: '🔵 น้ำเงินคลาสสิก', bg1: '#1a56db', bg2: '#1e40af', tx: '#ffffff', bd: '#93c5fd' },
    { name: '⚪ ขาวสะอาด', bg1: '#f8fafc', bg2: '#ffffff', tx: '#1e40af', bd: '#93c5fd' },
    { name: '🟣 ม่วงพรีเมียม', bg1: '#7c3aed', bg2: '#4c1d95', tx: '#ffffff', bd: '#c4b5fd' },
    { name: '🟠 ส้มอำพัน', bg1: '#ea580c', bg2: '#c2410c', tx: '#ffffff', bd: '#fdba74' },
    { name: '⚫ ดำหรูหรา', bg1: '#1e293b', bg2: '#0f172a', tx: '#f8fafc', bd: '#fbbf24' }
];
let footerConfig = null;
let _footerModalBound = false;

function getFooterCacheKey() {
    const pid = (window.__FIREBASE_PROJECT_ID__ || (window.__FIREBASE_CONFIG__ && window.__FIREBASE_CONFIG__.projectId) || 'co-manpai-atvt')
        .replace(/[^a-zA-Z0-9_-]/g, '_');
    return 'atvt_footer_cfg_v1_' + pid;
}

function getDefaultFooterSettings() {
    const f = document.getElementById('appFooter');
    return {
        visible: true,
        icon: (f && f.getAttribute('data-default-icon')) || '©',
        owner: (f && f.getAttribute('data-default-owner')) || '281069 co-manpai-atvt',
        note: (f && f.getAttribute('data-default-note')) || 'All Rights Reserved.',
        version: (f && f.getAttribute('data-default-version')) || '',
        extra_line: '',
        bg_color: '#FAFAD2',
        bg_color2: '#FFF8DC',
        text_color: '#1f2937',
        border_color: '#d4c77a',
        shape: 'pill'
    };
}

function normFooterSettings(raw) {
    const d = getDefaultFooterSettings();
    if (!raw || typeof raw !== 'object') return { ...d };
    const hex = (v, fb) => {
        const s = String(v || '').trim();
        return /^#[0-9a-fA-F]{6}$/.test(s) ? s : fb;
    };
    return {
        visible: raw.visible !== false,
        icon: raw.icon != null ? String(raw.icon).trim().slice(0, 12) : d.icon,
        owner: raw.owner != null ? String(raw.owner).trim().slice(0, 120) : d.owner,
        note: raw.note != null ? String(raw.note).trim().slice(0, 160) : d.note,
        version: raw.version != null ? String(raw.version).trim().slice(0, 32) : d.version,
        extra_line: raw.extra_line != null ? String(raw.extra_line).trim().slice(0, 200) : '',
        bg_color: hex(raw.bg_color, d.bg_color),
        bg_color2: hex(raw.bg_color2, hex(raw.bg_color, d.bg_color2)),
        text_color: hex(raw.text_color, d.text_color),
        border_color: hex(raw.border_color, d.border_color),
        shape: ['pill', 'rounded', 'square', 'oval', 'circle', 'bar'].includes(raw.shape) ? raw.shape : d.shape
    };
}

function getFooterShapeCss(shape) {
    switch (shape) {
        case 'square':  return { radius: '2px', pad: '9px 22px', extra: '' };
        case 'rounded': return { radius: '14px', pad: '9px 22px', extra: '' };
        case 'oval':    return { radius: '50% / 100%', pad: '10px 30px', extra: '' };
        case 'circle':  return { radius: '50%', pad: '14px 18px', extra: 'aspect-ratio:1/1;min-width:84px;justify-content:center;' };
        case 'bar':     return { radius: '0px', pad: '10px 16px', extra: 'width:100%;max-width:100%;' };
        default:        return { radius: '50px', pad: '8px 22px', extra: '' };
    }
}

function buildFooterMainText(c) {
    const parts = [];
    const left = [c.icon, c.owner].filter(Boolean).join(' ').trim();
    if (left) parts.push(left);
    if (c.note) parts.push(c.note);
    if (c.version) parts.push(c.version);
    return parts.join(' · ');
}

function getActiveFooterSettings() {
    if (footerConfig && typeof footerConfig === 'object') {
        return normFooterSettings(footerConfig);
    }
    try {
        const raw = localStorage.getItem(getFooterCacheKey());
        if (raw) return normFooterSettings(JSON.parse(raw));
    } catch (_) {}
    return getDefaultFooterSettings();
}

function applyFooterSettings(cfgIn) {
    const c = cfgIn ? normFooterSettings(cfgIn) : getActiveFooterSettings();
    footerConfig = c;
    try {
        localStorage.setItem(getFooterCacheKey(), JSON.stringify(c));
    } catch (_) {}

    const footer = document.getElementById('appFooter');
    if (!footer) return c;
    const mainTxt = buildFooterMainText(c);
    const hasAny = !!(mainTxt || c.extra_line);

    footer.classList.add('has-custom-footer');
    footer.style.setProperty('background', 'transparent', 'important');
    footer.style.setProperty('text-align', 'center', 'important');
    footer.style.setProperty('display', (c.visible && hasAny) ? 'flex' : 'none', 'important');
    footer.style.setProperty('justify-content', 'center', 'important');
    footer.style.setProperty('padding', c.shape === 'bar' ? '0px' : '8px 10px', 'important');

    let box = document.getElementById('appFooterBox');
    if (!box) {
        box = document.createElement('div');
        box.id = 'appFooterBox';
        box.className = 'app-footer-box';
        footer.appendChild(box);
    }
    const sh = getFooterShapeCss(c.shape);
    box.style.display = 'inline-flex';
    box.style.flexDirection = 'column';
    box.style.alignItems = 'center';
    box.style.justifyContent = 'center';
    box.style.pointerEvents = 'auto';
    box.style.width = c.shape === 'bar' ? '100%' : 'fit-content';
    box.style.maxWidth = c.shape === 'bar' ? '100%' : '95%';
    box.style.padding = sh.pad;
    box.style.borderRadius = sh.radius;
    box.style.aspectRatio = c.shape === 'circle' ? '1 / 1' : '';
    box.style.minWidth = c.shape === 'circle' ? '84px' : '';
    box.style.setProperty('background', `linear-gradient(135deg, ${c.bg_color}, ${c.bg_color2})`, 'important');
    box.style.setProperty('color', c.text_color, 'important');
    if (c.shape === 'bar') {
        box.style.setProperty('border', 'none', 'important');
        box.style.setProperty('border-top', `3px solid ${c.border_color}`, 'important');
        box.style.boxShadow = '0 -2px 12px rgba(15,23,42,.12)';
    } else {
        box.style.setProperty('border', `2px solid ${c.border_color}`, 'important');
        box.style.boxShadow = '0 3px 14px rgba(15,23,42,.16)';
    }

    let mainEl = document.getElementById('appFooterMain');
    let extraEl = document.getElementById('appFooterExtra');
    if (!mainEl) {
        mainEl = document.createElement('div');
        mainEl.id = 'appFooterMain';
        box.appendChild(mainEl);
    }
    if (!extraEl) {
        extraEl = document.createElement('div');
        extraEl.id = 'appFooterExtra';
        box.appendChild(extraEl);
    }
    mainEl.textContent = mainTxt;
    mainEl.style.display = mainTxt ? '' : 'none';
    mainEl.style.color = c.text_color;
    mainEl.style.fontWeight = '700';

    extraEl.textContent = c.extra_line;
    extraEl.style.display = c.extra_line ? '' : 'none';
    extraEl.style.color = c.text_color;
    extraEl.style.fontSize = '0.82em';
    extraEl.style.opacity = '0.9';
    extraEl.style.marginTop = '2px';
    return c;
}

async function loadFooterFromServer() {
    if (!window.auth?.currentUser || !window.db || !window.doc || !window.getDoc) return;
    try {
        const snap = await window.getDoc(window.doc(window.db, FOOTER_DOC_COLLECTION, FOOTER_DOC_ID));
        const exists = snap && (typeof snap.exists === 'function' ? snap.exists() : snap.exists);
        if (exists) {
            applyFooterSettings(snap.data());
        } else {
            applyFooterSettings(getActiveFooterSettings());
        }
    } catch (err) {
        console.warn('loadFooterFromServer warning:', err);
        applyFooterSettings(getActiveFooterSettings());
    }
}

function setupFooterListener() {
    if (unsubscribeFooter) {
        try { unsubscribeFooter(); } catch (_) {}
        unsubscribeFooter = null;
    }
    if (!window.auth?.currentUser || !window.db || !window.doc || !window.onSnapshot) return;
    try {
        unsubscribeFooter = window.onSnapshot(
            window.doc(window.db, FOOTER_DOC_COLLECTION, FOOTER_DOC_ID),
            (snap) => {
                const exists = snap && (typeof snap.exists === 'function' ? snap.exists() : snap.exists);
                if (exists) applyFooterSettings(snap.data());
            },
            (err) => { console.warn('Footer listener error:', err); }
        );
    } catch (err) {
        console.warn('setupFooterListener warning:', err);
    }
}

function _readFooterModalForm() {
    return normFooterSettings({
        visible: !!document.getElementById('ft-visible')?.checked,
        icon: document.getElementById('ft-icon')?.value ?? '',
        owner: document.getElementById('ft-owner')?.value ?? '',
        note: document.getElementById('ft-note')?.value ?? '',
        version: document.getElementById('ft-version')?.value ?? '',
        extra_line: document.getElementById('ft-extra')?.value ?? '',
        bg_color: document.getElementById('ft-bg1')?.value,
        bg_color2: document.getElementById('ft-bg2')?.value,
        text_color: document.getElementById('ft-tx')?.value,
        border_color: document.getElementById('ft-bd')?.value,
        shape: document.getElementById('ft-shape')?.value
    });
}

function _paintFooterModalPreview() {
    const prevEl = document.getElementById('ft-preview');
    if (!prevEl) return;
    const cur = _readFooterModalForm();
    const mainTxt = buildFooterMainText(cur);
    if (!cur.visible || (!mainTxt && !cur.extra_line)) {
        prevEl.innerHTML = `<span style="color:#64748b;font-size:13px;">${cur.visible ? '⚪ ยังไม่มีข้อความใน Footer (จะไม่แสดง)' : '🙈 ปิดการแสดงแถบ Footer อยู่'}</span>`;
        return;
    }
    const sh = getFooterShapeCss(cur.shape);
    const borderCss = cur.shape === 'bar'
        ? `border-top:3px solid ${cur.border_color};width:100%;`
        : `border:2px solid ${cur.border_color};width:fit-content;`;
    prevEl.innerHTML =
        `<div style="font-size:12px;color:#475569;margin-bottom:6px;font-weight:700;">👁️ ตัวอย่างการแสดงผลจริง:</div>` +
        `<div style="display:inline-flex;flex-direction:column;align-items:center;justify-content:center;max-width:100%;background:linear-gradient(135deg,${cur.bg_color},${cur.bg_color2});color:${cur.text_color};padding:${sh.pad};border-radius:${sh.radius};${borderCss}box-shadow:0 3px 12px rgba(15,23,42,.15);${sh.extra}">` +
        `<div style="font-weight:700;font-size:14px;">${escapeHtmlText(mainTxt)}</div>` +
        (cur.extra_line ? `<div style="font-size:12px;opacity:.9;margin-top:2px;">${escapeHtmlText(cur.extra_line)}</div>` : '') +
        `</div>`;
}

function _fillFooterModalForm(cfgIn) {
    const nc = normFooterSettings(cfgIn);
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    const vis = document.getElementById('ft-visible');
    if (vis) vis.checked = nc.visible !== false;
    setVal('ft-icon', nc.icon || '');
    setVal('ft-owner', nc.owner || '');
    setVal('ft-note', nc.note || '');
    setVal('ft-version', nc.version || '');
    setVal('ft-extra', nc.extra_line || '');
    setVal('ft-bg1', nc.bg_color);
    setVal('ft-bg2', nc.bg_color2);
    setVal('ft-tx', nc.text_color);
    setVal('ft-bd', nc.border_color);
    setVal('ft-shape', nc.shape || 'pill');
    _paintFooterModalPreview();
}

function _bindFooterModalControls() {
    if (_footerModalBound) return;
    _footerModalBound = true;

    const emojiBox = document.getElementById('ft-emojis');
    if (emojiBox) {
        emojiBox.innerHTML = FOOTER_EMOJIS.map((em) =>
            `<button type="button" class="ft-em-btn" data-em="${escapeHtmlText(em)}" style="min-width:34px;padding:4px 6px;font-size:15px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;cursor:pointer;">${escapeHtmlText(em)}</button>`
        ).join('') + `<button type="button" class="ft-em-btn" data-em="" style="padding:4px 8px;font-size:12px;border-radius:6px;border:1px solid #cbd5e1;background:#f8fafc;color:#475569;cursor:pointer;">🚫 ไม่ใส่ไอคอน</button>`;
        emojiBox.querySelectorAll('.ft-em-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const ic = document.getElementById('ft-icon');
                if (ic) ic.value = btn.getAttribute('data-em') || '';
                _paintFooterModalPreview();
            });
        });
    }

    const themeBox = document.getElementById('ft-themes');
    if (themeBox) {
        themeBox.innerHTML = FOOTER_THEMES.map((t, idx) =>
            `<button type="button" class="ft-th-btn" data-th="${idx}" style="background:linear-gradient(135deg,${t.bg1},${t.bg2});color:${t.tx};border:2px solid ${t.bd};border-radius:6px;padding:5px 9px;font-size:12px;font-weight:700;cursor:pointer;">${escapeHtmlText(t.name)}</button>`
        ).join('');
        themeBox.querySelectorAll('.ft-th-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const t = FOOTER_THEMES[Number(btn.getAttribute('data-th'))];
                if (!t) return;
                const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
                setVal('ft-bg1', t.bg1);
                setVal('ft-bg2', t.bg2);
                setVal('ft-tx', t.tx);
                setVal('ft-bd', t.bd);
                _paintFooterModalPreview();
            });
        });
    }

    ['ft-visible', 'ft-icon', 'ft-owner', 'ft-note', 'ft-version', 'ft-extra', 'ft-bg1', 'ft-bg2', 'ft-tx', 'ft-bd', 'ft-shape'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('input', _paintFooterModalPreview);
        el.addEventListener('change', _paintFooterModalPreview);
    });
}

function applyFooterPreset(kind) {
    const d = getDefaultFooterSettings();
    const cur = _readFooterModalForm();
    if (kind === 'default') {
        _fillFooterModalForm(d);
    } else if (kind === 'standard') {
        _fillFooterModalForm({
            ...cur,
            visible: true,
            icon: '©',
            owner: d.owner,
            note: 'ระบบบันทึกกิจกรรมประจำวัน',
            version: 'v2.0',
            extra_line: 'ข้อมูลซิงก์อัตโนมัติทุกอุปกรณ์'
        });
    } else if (kind === 'short') {
        _fillFooterModalForm({
            ...cur,
            visible: true,
            icon: '📅',
            owner: d.owner,
            note: '',
            version: '',
            extra_line: ''
        });
    }
}

async function openFooterSettingsModal() {
    if (!window.auth?.currentUser) {
        showToast('❌ กรุณาเข้าสู่ระบบก่อน', 'error');
        return;
    }
    await refreshAdminRole();
    if (!window.isAppAdmin || !window.isAppApproved) {
        showToast('❌ เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่แก้ไข Footer ได้', 'error');
        return;
    }
    _bindFooterModalControls();
    _fillFooterModalForm(getActiveFooterSettings());
    const modal = document.getElementById('footerSettingsModal');
    if (modal) modal.style.display = 'flex';
}

function closeFooterSettingsModal() {
    const modal = document.getElementById('footerSettingsModal');
    if (modal) modal.style.display = 'none';
}

async function saveFooterSettings() {
    if (!window.auth?.currentUser || !window.db) {
        showToast('❌ กรุณาเข้าสู่ระบบก่อน', 'error');
        return;
    }
    await refreshAdminRole();
    if (!window.isAppAdmin || !window.isAppApproved) {
        showToast('❌ เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่บันทึก Footer ได้', 'error');
        closeFooterSettingsModal();
        return;
    }
    const btn = document.getElementById('ft-save-btn');
    if (btn) { btn.disabled = true; btn.textContent = '⏳ กำลังบันทึก...'; }
    try {
        const cfg = _readFooterModalForm();
        const payload = {
            ...cfg,
            updatedBy: window.auth.currentUser.email || window.auth.currentUser.uid,
            updatedAt: window.serverTimestamp ? window.serverTimestamp() : new Date().toISOString(),
            updatedMs: Date.now()
        };
        await window.setDoc(window.doc(window.db, FOOTER_DOC_COLLECTION, FOOTER_DOC_ID), payload);
        applyFooterSettings(cfg);
        closeFooterSettingsModal();
        showToast('✅ บันทึกแถบ Footer แล้ว — ทุกบัญชีและทุกเครื่องอัปเดตตรงกันทันที!', 'success');
    } catch (err) {
        console.error('saveFooterSettings error:', err);
        showToast('❌ บันทึก Footer ไม่สำเร็จ: ' + (err && err.message ? err.message : 'ไม่มีสิทธิ์หรือออฟไลน์'), 'error');
    } finally {
        if (btn) { btn.disabled = false; btn.textContent = '💾 บันทึก Footer (ใช้ทุกเครื่อง)'; }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    try { applyFooterSettings(); } catch (e) { console.warn(e); }
    try { checkAndShowInstallPrompt(); } catch (e) { console.warn(e); }
});
