// =============================================
// SERVICE WORKER - co-manpai-atvt
// Version: 379
// ปรับปรุง: รองรับ Firebase Modular SDK + Offline เต็มรูปแบบ
// แก้ไข: ป้องกัน Service Worker ดักจับ Firebase/Google API Requests
// =============================================

// =============================================
// 1. CACHE NAMES
// =============================================

const staticCacheName = 'account-app-static-v385';
const dynamicCacheName = 'account-app-dynamic-v385';

// =============================================
// 2. ASSETS TO CACHE (Static Files)
// =============================================

const assets = [
  // Main App Files
  './',
  './index.html',
  './manifest.json',
  './style.css',
  './auth-session.js',
  './script.js',
  './datetime-combo.js',
  
  // Icons
  './192.png',
  './512.png',

  // External Libraries (for offline support)
  'https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.3.2/papaparse.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',

  // =============================================
  // 🔥 FIREBASE MODULAR SDK (v9+) - เปลี่ยนจาก Compat
  // =============================================
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js',
];

// =============================================
// 3. INSTALL EVENT
// =============================================

self.addEventListener('install', evt => {
  console.log('📦 SW Installing...');
  
  evt.waitUntil(
    caches.open(staticCacheName)
      .then(cache => {
        console.log('📦 Caching static assets...');
        return cache.addAll(assets);
      })
      .then(() => {
        console.log('✅ Static assets cached successfully');
      })
      .catch(err => {
        console.error('❌ CACHE ERROR:', err);
      })
  );
  
  // Force activate immediately
  self.skipWaiting();
});

// =============================================
// 4. ACTIVATE EVENT
// =============================================

self.addEventListener('activate', evt => {
  console.log('🚀 SW Activated');
  
  evt.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(k => k !== staticCacheName && k !== dynamicCacheName)
            .map(k => {
              console.log(`🗑️ Deleting old cache: ${k}`);
              return caches.delete(k);
            })
      );
    })
    .then(() => {
      console.log('✅ Old caches cleaned up');
      // Claim all clients
      return self.clients.claim();
    })
  );
});

// =============================================
// 5. FETCH EVENT - MAIN LOGIC
// =============================================

self.addEventListener('fetch', evt => {
  const request = evt.request;
  const url = request.url;

  // =============================================
  // 5.1 EXCLUDE FIREBASE/GOOGLE API REQUESTS
  // =============================================
  // ป้องกัน Service Worker ยุ่งเกี่ยวกับ Firebase/Google APIs
  // เพื่อให้ Firestore Real-time Connection ทำงานปกติ
  // =============================================
  
  // ไฟล์ Firebase SDK (JS ที่ตายตัวตามเวอร์ชัน) ให้ใช้จากแคชได้ เพื่อให้เปิดแอปออฟไลน์ได้
  // (ก่อนหน้านี้ถูกข้ามเพราะ gstatic.com อยู่ในรายการยกเว้น จึงไม่เคยถูกเสิร์ฟจากแคชที่โหลดไว้ตอนติดตั้ง)
  if (request.method === 'GET' && url.startsWith('https://www.gstatic.com/firebasejs/')) {
    evt.respondWith(
      caches.match(request).then(cached => {
        if (cached) return cached;
        return fetch(request).then(res => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(staticCacheName).then(c => c.put(request, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  if (url.includes('firestore.googleapis.com') || 
      url.includes('googleapis.com') ||
      url.includes('identitytoolkit') ||
      url.includes('firebaseio.com') ||
      url.includes('firebaseapp.com') ||
      url.includes('google.com') ||
      url.includes('gstatic.com') ||
      url.includes('googleapis.com/firestore') ||
      url.includes('firebase.googleapis.com') ||
      url.includes('firestore.googleapis.com') ||
      url.includes('googleapis.com/identitytoolkit') ||
      url.includes('googleapis.com/v1/projects') ||
      url.includes('googleapis.com/v1beta1/projects') ||
      url.includes('oauth2.googleapis.com')) {
    
    // 🔥 ส่งผ่าน Network โดยตรง - ไม่ผ่าน Cache
    // ไม่ต้องใช้ caches.match() หรือ cache.put()
    // เพื่อป้องกันการรบกวนการเชื่อมต่อ Real-time
    return; // Let browser handle it directly
  }

  // =============================================
  // 5.2 SKIP NON-HTTP REQUESTS
  // =============================================
  
  if (!url.startsWith('http')) return;

  // ไม่ยุ่งกับ request ที่ไม่ใช่ GET (POST/PUT/DELETE ฯลฯ) และ Telegram API
  // Cache API รองรับเฉพาะ GET และ Telegram ไม่ควรถูกแคช (URL มี bot token)
  if (request.method !== 'GET' || url.includes('api.telegram.org')) return;

  // =============================================
  // 5.2.1 NETWORK-FIRST สำหรับไฟล์ของแอปเอง (index.html, script.js, style.css ฯลฯ)
  // =============================================
  // เดิมใช้ cache-first กับทุกไฟล์ ทำให้ script.js ที่แก้ใหม่ไม่ถูกโหลด (เบราว์เซอร์ยังใช้ไฟล์เก่าในแคช)
  // เปลี่ยนเป็น: ถ้าออนไลน์ให้ดึงไฟล์ล่าสุดจากเซิร์ฟเวอร์เสมอ (cache: 'no-cache' = ตรวจสอบกับเซิร์ฟเวอร์ทุกครั้ง
  // ไม่ใช้แคชของเบราว์เซอร์ที่ Firebase Hosting ตั้งไว้ ~1 ชั่วโมง) แล้วอัปเดตแคชไว้ใช้ตอนออฟไลน์
  // ถ้าออฟไลน์/เซิร์ฟเวอร์ล่ม จึงค่อยใช้ไฟล์ในแคช (ยังใช้งานออฟไลน์ได้เหมือนเดิม)
  // =============================================

  let isOwnFile = false;
  try {
    isOwnFile = new URL(url).origin === self.location.origin;
  } catch (e) {}

  if (isOwnFile && request.method === 'GET') {
    evt.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then(networkRes => {
          if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
            const copy = networkRes.clone();
            caches.open(staticCacheName).then(cache => cache.put(request, copy)).catch(() => {});
          }
          return networkRes;
        })
        .catch(() =>
          caches.match(request, { ignoreSearch: true }).then(cacheRes => {
            if (cacheRes) return cacheRes;
            if (request.destination === 'document') return caches.match('./index.html');
            return new Response('Offline - Resource not available', { status: 503, statusText: 'Service Unavailable' });
          })
        )
    );
    return;
  }

  // =============================================
  // 5.3 CACHE-FIRST STRATEGY (ไลบรารีภายนอก เช่น PapaParse, xlsx, html2canvas)
  // =============================================
  
  evt.respondWith(
    caches.match(request)
      .then(cacheRes => {
        // If found in cache, return cached version
        if (cacheRes) {
          console.log(`📦 Cache hit: ${url}`);
          return cacheRes;
        }

        // =============================================
        // 5.4 NETWORK FALLBACK WITH CLONE
        // =============================================
        // Use clone() to prevent "Response body already used" error
        // =============================================
        
        return fetch(request.clone())
          .then(networkRes => {
            // Check if response is valid
            if (!networkRes || networkRes.status !== 200) {
              return networkRes;
            }

            // =============================================
            // 5.5 CACHE DYNAMIC REQUESTS
            // =============================================
            // Cache only successful responses
            // Use clone() to store a copy while returning the original
            // =============================================
            
            const responseClone = networkRes.clone();
            
            caches.open(dynamicCacheName)
              .then(cache => {
                // ตรวจสอบอีกครั้งว่าไม่ใช่ Firebase API ก่อน Cache
                if (!url.includes('firebase') && 
                    !url.includes('google') && 
                    !url.includes('gstatic') &&
                    !url.includes('googleapis.com')) {
                  cache.put(request, responseClone);
                  console.log(`💾 Cached dynamic: ${url}`);
                }
              })
              .catch(err => {
                console.warn(`⚠️ Could not cache ${url}:`, err);
              });

            return networkRes;
          })
          .catch(() => {
            // =============================================
            // 5.6 OFFLINE FALLBACK
            // =============================================
            // If offline and no cache, return index.html
            // =============================================
            
            if (request.destination === 'document') {
              console.log(`📄 Offline fallback: ${url}`);
              return caches.match('./index.html');
            }
            
            // For other resources, return nothing
            return new Response('Offline - Resource not available', {
              status: 503,
              statusText: 'Service Unavailable'
            });
          });
      })
  );
});

// =============================================
// 6. MESSAGE EVENT
// =============================================

self.addEventListener('message', evt => {
  if (evt.data && evt.data.type === 'SKIP_WAITING') {
    console.log('⏭️ Skipping waiting...');
    self.skipWaiting();
  }
  
  if (evt.data && evt.data.type === 'CLEAR_CACHE') {
    console.log('🧹 Clearing cache...');
    caches.delete(dynamicCacheName)
      .then(() => {
        console.log('✅ Dynamic cache cleared');
      })
      .catch(err => {
        console.error('❌ Error clearing cache:', err);
      });
  }
  
  if (evt.data && evt.data.type === 'GET_CACHE_STATUS') {
    console.log('📊 Getting cache status...');
    caches.keys()
      .then(keys => {
        evt.ports[0].postMessage({
          staticCache: staticCacheName,
          dynamicCache: dynamicCacheName,
          caches: keys
        });
      })
      .catch(err => {
        console.error('❌ Error getting cache status:', err);
      });
  }

  // =============================================
  // 6.1 NETWORK STATUS UPDATE
  // =============================================
  
  if (evt.data && evt.data.type === 'NETWORK_STATUS') {
    console.log(`🌐 Network status: ${evt.data.status}`);
    // Broadcast to all clients
    self.clients.matchAll().then(clients => {
      clients.forEach(client => {
        client.postMessage({
          type: 'NETWORK_STATUS',
          status: evt.data.status
        });
      });
    });
  }
});

// =============================================
// 7. PERIODIC CLEANUP
// =============================================

// Clean up old dynamic cache entries periodically
// This runs when the service worker is activated
// and can be triggered by other events

async function cleanupOldCache() {
  try {
    const cache = await caches.open(dynamicCacheName);
    const keys = await cache.keys();
    
    // Keep only the most recent 100 dynamic entries
    // This prevents cache from growing too large
    if (keys.length > 100) {
      const toDelete = keys.slice(100);
      await Promise.all(toDelete.map(key => cache.delete(key)));
      console.log(`🧹 Cleaned up ${toDelete.length} old cache entries`);
    }
  } catch (err) {
    console.warn('⚠️ Cache cleanup error:', err);
  }
}

// Run cleanup periodically (every hour)
setInterval(() => {
  cleanupOldCache();
}, 60 * 60 * 1000);

// =============================================
// 8. BACKGROUND SYNC (Optional)
// =============================================

// If you need to sync data when coming back online
// Uncomment this section

/*
self.addEventListener('sync', event => {
  if (event.tag === 'sync-activities') {
    event.waitUntil(syncActivities());
  }
});

async function syncActivities() {
  console.log('🔄 Syncing activities...');
  // Implement your sync logic here
  // This would typically send pending data to Firebase
}
*/

// =============================================
// 9. PUSH NOTIFICATIONS (Optional)
// =============================================

// If you want to implement push notifications
// Uncomment this section

/*
self.addEventListener('push', event => {
  const data = event.data.json();
  const options = {
    body: data.body || 'มีกิจกรรมใหม่!',
    icon: './192.png',
    badge: './192.png',
    vibrate: [200, 100, 200],
    data: {
      url: data.url || './'
    }
  };
  
  event.waitUntil(
    self.registration.showNotification('📋 บันทึกกิจกรรม', options)
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data.url || './';
  
  event.waitUntil(
    clients.matchAll({ type: 'window' })
      .then(windowClients => {
        for (let client of windowClients) {
          if (client.url === url && 'focus' in client) {
            return client.focus();
          }
        }
        if (clients.openWindow) {
          return clients.openWindow(url);
        }
      })
  );
});
*/

// =============================================
// 10. ERROR HANDLING
// =============================================

self.addEventListener('error', event => {
  console.error('❌ Service Worker Error:', event.error || event.message);
});

self.addEventListener('unhandledrejection', event => {
  console.error('❌ Unhandled Promise Rejection:', event.reason);
});

// =============================================
// 11. NETWORK STATUS MONITORING
// =============================================

// Optional: Monitor network status and notify clients
self.addEventListener('online', () => {
  console.log('🌐 Network is online');
  // Notify all clients that network is back
  self.clients.matchAll().then(clients => {
    clients.forEach(client => {
      client.postMessage({
        type: 'NETWORK_STATUS',
        status: 'online'
      });
    });
  });
});

self.addEventListener('offline', () => {
  console.log('📴 Network is offline');
  // Notify all clients that network is down
  self.clients.matchAll().then(clients => {
    clients.forEach(client => {
      client.postMessage({
        type: 'NETWORK_STATUS',
        status: 'offline'
      });
    });
  });
});

// =============================================
// 12. FIRESTORE CONNECTION HELPER
// =============================================

// ฟังก์ชันช่วยตรวจสอบว่า URL เป็น Firebase Request หรือไม่
function isFirebaseRequest(url) {
  const firebasePatterns = [
    'firestore.googleapis.com',
    'googleapis.com',
    'identitytoolkit',
    'firebaseio.com',
    'firebaseapp.com',
    'google.com',
    'gstatic.com',
    'googleapis.com/firestore',
    'firebase.googleapis.com',
    'firestore.googleapis.com',
    'googleapis.com/identitytoolkit',
    'googleapis.com/v1/projects',
    'googleapis.com/v1beta1/projects',
    'oauth2.googleapis.com'
  ];
  
  return firebasePatterns.some(pattern => url.includes(pattern));
}

// =============================================
// 13. LOGGING
// =============================================

console.log('✅ Service Worker loaded successfully');
console.log(`📦 Static Cache: ${staticCacheName}`);
console.log(`📦 Dynamic Cache: ${dynamicCacheName}`);
console.log('🔧 Version: 2.1.1');
console.log('📱 Support: Offline + Firebase Modular SDK');
console.log('🔒 Firebase API Requests: Bypass Cache (Real-time Support)');