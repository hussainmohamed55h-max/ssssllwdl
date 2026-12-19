const CACHE_NAME = 'pos-offline-v64';
const PRODUCT_IMAGES_CACHE = 'pos-product-images-v1';
const APP_ROOT = self.registration.scope;
const APP_SHELL = new URL('index.html', APP_ROOT).href;
const REQUIRED_APP_FILES = [
    './manifest.json',
    './style.css?v=6.10.0',
    './script.js?v=6.10.0',
    './version.json',
    './convex-config.js',
    './vendor/convex.browser.bundle.js',
    './vendor/html2canvas.min.js',
    './icon-192.png',
    './icon-512.png'
].map(path => new URL(path, APP_ROOT).href);
let preparingOfflineCache;

function prepareOfflineCache() {
    if (preparingOfflineCache) return preparingOfflineCache;
    preparingOfflineCache = (async () => {
        const cache = await caches.open(CACHE_NAME);
        const missing = (await Promise.all(REQUIRED_APP_FILES.map(async url =>
            (await cache.match(url)) ? null : url
        ))).filter(Boolean);
        if (missing.length) {
            await cache.addAll(missing.map(url => new Request(url, { cache: 'reload' })));
        }
        if (!(await cache.match(APP_SHELL))) {
            for (const url of [APP_SHELL, APP_ROOT]) {
                const response = await fetch(url, { cache: 'reload' }).catch(() => null);
                if (response?.ok && response.headers.get('content-type')?.includes('text/html')) {
                    await cache.put(APP_SHELL, response);
                    return;
                }
            }
            throw new Error('Offline startup page is unavailable');
        }
    })().finally(() => { preparingOfflineCache = null; });
    return preparingOfflineCache;
}

self.addEventListener('install', event => {
    event.waitUntil(prepareOfflineCache().then(() => self.skipWaiting()));
});

async function cacheProductImages(urls) {
    const imageCache = await caches.open(PRODUCT_IMAGES_CACHE);
    const uniqueUrls = [...new Set((Array.isArray(urls) ? urls : []).filter(url =>
        typeof url === 'string' && /^https:\/\//i.test(url)
    ))];
    let nextIndex = 0;

    async function cacheNextImage() {
        while (nextIndex < uniqueUrls.length) {
            const url = uniqueUrls[nextIndex++];
            try {
                if (await imageCache.match(url)) continue;
                const request = new Request(url, { mode: 'no-cors', credentials: 'omit' });
                const response = await fetch(request);
                if (response && (response.ok || response.type === 'opaque')) {
                    await imageCache.put(request, response.clone());
                }
            } catch (error) {
                // تبقى الصورة قابلة للتنزيل في المحاولة التالية عند عودة الاتصال.
            }
        }
    }

    const workerCount = Math.min(4, uniqueUrls.length);
    await Promise.all(Array.from({ length: workerCount }, () => cacheNextImage()));
}

self.addEventListener('message', event => {
    if (event.data?.type === 'PREPARE_OFFLINE') {
        event.waitUntil(prepareOfflineCache().then(
            () => event.ports[0]?.postMessage({ ready: true }),
            () => event.ports[0]?.postMessage({ ready: false })
        ));
        return;
    }
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
        return;
    }
    if (event.data && event.data.type === 'CACHE_PRODUCT_IMAGES') {
        event.waitUntil(cacheProductImages(event.data.urls));
    }
});

function isRemoteProductImage(request) {
    if (request.method !== 'GET' || request.destination !== 'image') return false;
    const hostname = new URL(request.url).hostname;
    return hostname === 'i.ibb.co' || hostname.endsWith('.i.ibb.co') ||
        hostname.endsWith('.convex.cloud') || hostname.endsWith('.convex.site');
}

function createOfflineImagePlaceholder() {
    const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
            <rect width="400" height="400" fill="#2a2a2a"/>
            <path d="M105 285l70-80 50 55 35-40 55 65H105z" fill="#777"/>
            <circle cx="145" cy="135" r="30" fill="#777"/>
        </svg>`;
    return new Response(svg, {
        headers: {
            'Content-Type': 'image/svg+xml',
            'Cache-Control': 'no-store'
        }
    });
}

async function getCachedProductImage(request) {
    const imageCache = await caches.open(PRODUCT_IMAGES_CACHE);
    const cachedImage = await imageCache.match(request);
    if (cachedImage) return cachedImage;

    try {
        const networkImage = await fetch(request);
        if (networkImage && (networkImage.ok || networkImage.type === 'opaque')) {
            await imageCache.put(request, networkImage.clone());
        }
        return networkImage;
    } catch (error) {
        return createOfflineImagePlaceholder();
    }
}

async function loadAppNavigation(request) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
        const response = await fetch(request, { signal: controller.signal });
        if (response.ok) return response;
        return (await caches.match(APP_SHELL, { cacheName: CACHE_NAME })) || response;
    } catch {
        return (await caches.match(APP_SHELL, { cacheName: CACHE_NAME })) ||
            new Response('اتصل بالإنترنت مرة واحدة لتجهيز التشغيل دون إنترنت.', {
                status: 503,
                headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
    } finally {
        clearTimeout(timeout);
    }
}

self.addEventListener('fetch', event => {
    const requestUrl = new URL(event.request.url);
    if (event.request.method === 'GET' && requestUrl.pathname.endsWith('/version.json')) {
        event.respondWith(
            fetch(new Request(event.request, { cache: 'no-store' }))
                .catch(() => caches.match('./version.json'))
        );
        return;
    }

    if (isRemoteProductImage(event.request)) {
        event.respondWith(getCachedProductImage(event.request));
        return;
    }

    if (event.request.mode === 'navigate' && event.request.method === 'GET' &&
        (requestUrl.origin + requestUrl.pathname === APP_ROOT || requestUrl.origin + requestUrl.pathname === APP_SHELL)) {
        event.respondWith(loadAppNavigation(event.request));
        return;
    }

    event.respondWith(
        caches.match(event.request)
            .then(response => {
                // If found in cache, return it
                if (response) {
                    return response;
                }
                // Otherwise fetch from network and cache it dynamically
                return fetch(event.request).then(fetchRes => {
                    if (!fetchRes || fetchRes.status !== 200 || fetchRes.type !== 'basic' && fetchRes.type !== 'cors') {
                        return fetchRes;
                    }
                    if (event.request.method === 'GET' && event.request.url.startsWith('http')) {
                        let responseToCache = fetchRes.clone();
                        caches.open(CACHE_NAME).then(cache => {
                            cache.put(event.request, responseToCache);
                        });
                    }
                    return fetchRes;
                }).catch(err => {
                    console.log('Offline fetch failed for: ', event.request.url);
                    return new Response('', { status: 503, statusText: 'Offline' });
                });
            })
    );
});

self.addEventListener('activate', event => {
    const cacheWhitelist = [CACHE_NAME, PRODUCT_IMAGES_CACHE];
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames.map(cacheName => {
                    if (cacheName.startsWith('pos-offline-') && !cacheWhitelist.includes(cacheName)) {
                        return caches.delete(cacheName);
                    }
                })
            );
        }).then(() => self.clients.claim())
    );
});
