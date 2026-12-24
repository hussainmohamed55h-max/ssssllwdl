// إعداد قاعدة البيانات IndexedDB ذات المساحة المفتوحة
const APP_VERSION = '6.10.8';
const IDB_NAME = 'POSAppDB_AbuAmir';
const IDB_STORE = 'appStorage';
const IDB_PRODUCTS_STORE = 'products';
const IDB_SYNC_QUEUE_STORE = 'syncQueue';
const INVOICE_RETENTION_DAYS = 40;
const INVOICE_RETENTION_MS = INVOICE_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const INVOICE_RETENTION_CHECK_KEY = 'invoiceRetentionLastCheckAt';
const INVOICE_RETENTION_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const IDB_VERSION = 3;

function initIndexedDB() {
    return new Promise((resolve, reject) => {
        let request = indexedDB.open(IDB_NAME, IDB_VERSION);
        request.onupgradeneeded = function(e) {
            let db = e.target.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
                db.createObjectStore(IDB_STORE);
            }
            if (!db.objectStoreNames.contains(IDB_PRODUCTS_STORE)) {
                db.createObjectStore(IDB_PRODUCTS_STORE, { keyPath: 'id' });
            }
            if (!db.objectStoreNames.contains(IDB_SYNC_QUEUE_STORE)) {
                db.createObjectStore(IDB_SYNC_QUEUE_STORE, { keyPath: 'id' });
            }
        };
        request.onsuccess = function(e) { resolve(e.target.result); };
        request.onerror = function(e) { reject(e.target.error); };
    });
}

async function saveToIndexedDB(key, data) {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        let transaction = idb.transaction(IDB_STORE, 'readwrite');
        let store = transaction.objectStore(IDB_STORE);
        let request = store.put(JSON.parse(JSON.stringify(data)), key);
        request.onsuccess = () => resolve();
        request.onerror = (e) => reject(e.target.error);
    });
}

async function getFromIndexedDB(key) {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        let transaction = idb.transaction(IDB_STORE, 'readonly');
        let store = transaction.objectStore(IDB_STORE);
        let request = store.get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = (e) => reject(e.target.error);
    });
}

async function getProductsFromIndexedDB() {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        let transaction = idb.transaction(IDB_PRODUCTS_STORE, 'readonly');
        let request = transaction.objectStore(IDB_PRODUCTS_STORE).getAll();
        request.onsuccess = () => resolve(request.result || []);
        request.onerror = (e) => reject(e.target.error);
    });
}

function normalizeProductForStorage(product) {
    let storedProduct = { ...product };
    delete storedProduct.img;
    let safeExternalUrl = value => typeof value === 'string' && !value.startsWith('data:') ? value : '';
    storedProduct.imageUrl = safeExternalUrl(storedProduct.imageUrl);
    storedProduct.imageId = storedProduct.imageId || null;
    storedProduct.storageId = typeof storedProduct.storageId === 'string' ? storedProduct.storageId : '';
    storedProduct.thumbUrl = safeExternalUrl(storedProduct.thumbUrl);
    storedProduct.mediumUrl = safeExternalUrl(storedProduct.mediumUrl);
    storedProduct.deleteUrl = safeExternalUrl(storedProduct.deleteUrl);
    storedProduct.localId = storedProduct.localId || createLocalId('product');
    storedProduct.updatedAt = Number(storedProduct.updatedAt || 0);
    storedProduct.allowHalfCarton = storedProduct.allowHalfCarton === true;
    storedProduct.imageScale = Math.min(5, Math.max(1, Number(storedProduct.imageScale) || 1));
    storedProduct.imagePanX = Number.isFinite(Number(storedProduct.imagePanX)) ? Number(storedProduct.imagePanX) : 0;
    storedProduct.imagePanY = Number.isFinite(Number(storedProduct.imagePanY)) ? Number(storedProduct.imagePanY) : 0;
    return storedProduct;
}

async function saveProductToIndexedDB(product) {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        let transaction = idb.transaction(IDB_PRODUCTS_STORE, 'readwrite');
        let storedProduct = normalizeProductForStorage(product);
        transaction.objectStore(IDB_PRODUCTS_STORE).put(JSON.parse(JSON.stringify(storedProduct)));
        transaction.oncomplete = () => resolve();
        transaction.onerror = (e) => reject(e.target.error);
        transaction.onabort = (e) => reject(e.target.error);
    });
}

async function deleteProductFromIndexedDB(id) {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        let transaction = idb.transaction(IDB_PRODUCTS_STORE, 'readwrite');
        transaction.objectStore(IDB_PRODUCTS_STORE).delete(id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = (e) => reject(e.target.error);
        transaction.onabort = (e) => reject(e.target.error);
    });
}

async function replaceProductsInIndexedDB(products) {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        let transaction = idb.transaction(IDB_PRODUCTS_STORE, 'readwrite');
        let store = transaction.objectStore(IDB_PRODUCTS_STORE);
        store.clear();
        products.forEach(product => {
            let storedProduct = normalizeProductForStorage(product);
            store.put(JSON.parse(JSON.stringify(storedProduct)));
        });
        transaction.oncomplete = () => resolve();
        transaction.onerror = (e) => reject(e.target.error);
        transaction.onabort = (e) => reject(e.target.error);
    });
}

function getAppDataWithoutProducts() {
    const { products, ...appData } = db;
    return { ...appData, editingInvoiceId };
}

function createSyncQueueItem(type, entityId, action, payload) {
    return {
        id: `${type}:${entityId}:${action}:${Date.now()}:${Math.random().toString(36).slice(2)}`,
        type,
        entityId,
        action,
        payload: JSON.parse(JSON.stringify(payload)),
        createdAt: new Date().toISOString(),
        retryCount: 0,
        status: 'pending'
    };
}

function createLocalId(prefix) {
    if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
        return globalThis.crypto.randomUUID();
    }
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function normalizeCustomerNameKey(name) {
    return String(name || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ar');
}

// Only record a verified alias returned by the server or discovered when two
// records were matched by the existing customer merge rules. Never guess a
// financial association merely because a name resembles another name.
function canonicalCustomerId(id) {
    let current = String(id || '');
    const seen = new Set();
    while (current && !seen.has(current) && Object.prototype.hasOwnProperty.call(db.customerAliases || {}, current)) {
        seen.add(current);
        current = String(db.customerAliases[current] || current);
    }
    return current;
}

function rememberCustomerAlias(previous, canonical) {
    const from = String(previous || ''), to = canonicalCustomerId(canonical);
    if (!from || !to || from === to) return;
    db.customerAliases = { ...(db.customerAliases || {}), [from]: to };
}

function resolveCustomerReference(payload) {
    return payload?.customerLocalId ? { ...payload, customerLocalId: canonicalCustomerId(payload.customerLocalId) } : payload;
}

function normalizeCustomerSearchText(name) {
    return String(name || '')
        .normalize('NFKD')
        .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gi, '')
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .trim()
        .replace(/\s+/g, ' ')
        .toLocaleLowerCase('ar');
}

function isWithinOneSearchEdit(first, second) {
    if (Math.abs(first.length - second.length) > 1) return false;
    let firstIndex = 0;
    let secondIndex = 0;
    let edits = 0;
    while (firstIndex < first.length && secondIndex < second.length) {
        if (first[firstIndex] === second[secondIndex]) {
            firstIndex += 1;
            secondIndex += 1;
            continue;
        }
        edits += 1;
        if (edits > 1) return false;
        if (first.length > second.length) firstIndex += 1;
        else if (second.length > first.length) secondIndex += 1;
        else {
            firstIndex += 1;
            secondIndex += 1;
        }
    }
    if (firstIndex < first.length || secondIndex < second.length) edits += 1;
    return edits <= 1;
}

function matchesCustomerSearch(customerName, rawQuery) {
    const name = normalizeCustomerSearchText(customerName);
    const query = normalizeCustomerSearchText(rawQuery);
    if (!query || name.startsWith(query)) return true;
    if (query.length < 3 || !name || name[0] !== query[0]) return false;
    return [query.length - 1, query.length, query.length + 1]
        .filter(length => length > 0 && length <= name.length)
        .some(length => isWithinOneSearchEdit(name.slice(0, length), query));
}

function normalizeCustomerForStorage(customer) {
    const name = String(customer && customer.name || '').trim().replace(/\s+/g, ' ');
    const rawDebtAdjustment = Math.round(Number(customer && customer.debtAdjustment || 0));
    const rawArchivedDebt = Math.round(Number(customer && customer.archivedDebt || 0));
    return {
        localId: String(customer && customer.localId || createLocalId('customer')),
        id: Number(customer && customer.id || Date.now()),
        name,
        nameKey: normalizeCustomerNameKey(name),
        phone: String(customer && customer.phone || ''),
        address: String(customer && customer.address || ''),
        debtAdjustment: Number.isSafeInteger(rawDebtAdjustment) ? rawDebtAdjustment : 0,
        archivedDebt: Number.isSafeInteger(rawArchivedDebt) ? rawArchivedDebt : 0,
        updatedAt: Number(customer && customer.updatedAt || customer && customer.id || 0),
        ...(customer && customer.isDeleted ? { isDeleted: true } : {})
    };
}

function normalizePaymentForStorage(payment) {
    return {
        localId: String(payment && payment.localId || createLocalId('payment')),
        id: Number(payment && payment.id || Date.now()),
        customerLocalId: String(payment && payment.customerLocalId || ''),
        customerName: String(payment && payment.customerName || '').trim(),
        amount: Math.max(0, Math.round(Number(payment && payment.amount || 0))),
        date: String(payment && payment.date || ''),
        time: String(payment && payment.time || ''),
        updatedAt: Number(payment && payment.updatedAt || Date.now()),
        ...(payment && payment.isDeleted ? { isDeleted: true } : {})
    };
}

async function queueCustomerSyncBatch(customers, action = 'create') {
    if (!Array.isArray(customers) || customers.length === 0) return;
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        const transaction = idb.transaction([IDB_STORE, IDB_SYNC_QUEUE_STORE], 'readwrite');
        transaction.objectStore(IDB_STORE).put(
            JSON.parse(JSON.stringify(getAppDataWithoutProducts())),
            'pos_db_abu_amir'
        );
        const queueStore = transaction.objectStore(IDB_SYNC_QUEUE_STORE);
        customers.forEach(customer => {
            const normalized = normalizeCustomerForStorage(customer);
            queueStore.put(createSyncQueueItem('customer', normalized.id, action, normalized));
        });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

function createInvoiceLocalId() {
    return createLocalId('invoice');
}

async function saveAppDataAndQueueOperation(type, entityId, action, payload) {
    const idb = await initIndexedDB();
    const queueItem = createSyncQueueItem(type, entityId, action, payload);

    return new Promise((resolve, reject) => {
        let transaction = idb.transaction([IDB_STORE, IDB_SYNC_QUEUE_STORE], 'readwrite');
        transaction.objectStore(IDB_STORE).put(
            JSON.parse(JSON.stringify(getAppDataWithoutProducts())),
            'pos_db_abu_amir'
        );
        transaction.objectStore(IDB_SYNC_QUEUE_STORE).put(queueItem);
        transaction.oncomplete = () => resolve(queueItem);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

async function saveCustomerAndRelatedInvoices(customer, customerAction, invoices) {
    const idb = await initIndexedDB();
    const relatedInvoices = Array.isArray(invoices) ? invoices : [];
    return new Promise((resolve, reject) => {
        const transaction = idb.transaction([IDB_STORE, IDB_SYNC_QUEUE_STORE], 'readwrite');
        transaction.objectStore(IDB_STORE).put(
            JSON.parse(JSON.stringify(getAppDataWithoutProducts())),
            'pos_db_abu_amir'
        );
        const queueStore = transaction.objectStore(IDB_SYNC_QUEUE_STORE);
        queueStore.put(createSyncQueueItem('customer', customer.id, customerAction, { ...customer, ...(customerAction === 'update' ? { syncChangeKind: 'profile' } : {}) }));
        relatedInvoices.forEach(invoice => {
            queueStore.put(createSyncQueueItem('invoice', invoice.id, 'updateCustomerMetadata', invoice));
        });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

async function saveProductAndQueueOperation(product, action, changedFields) {
    const idb = await initIndexedDB();
    const storedProduct = normalizeProductForStorage(product);
    const queueItem = createSyncQueueItem('product', storedProduct.id, action, { ...storedProduct, ...(changedFields ? { syncChangedFields: changedFields } : {}) });
    return new Promise((resolve, reject) => {
        const transaction = idb.transaction([IDB_PRODUCTS_STORE, IDB_STORE, IDB_SYNC_QUEUE_STORE], 'readwrite');
        transaction.objectStore(IDB_PRODUCTS_STORE).put(JSON.parse(JSON.stringify(storedProduct)));
        transaction.objectStore(IDB_STORE).put(
            JSON.parse(JSON.stringify(getAppDataWithoutProducts())),
            'pos_db_abu_amir'
        );
        transaction.objectStore(IDB_SYNC_QUEUE_STORE).put(queueItem);
        transaction.oncomplete = () => resolve(queueItem);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

async function deleteProductAndQueueOperation(product, productOrderPayload = null) {
    const idb = await initIndexedDB();
    const queueItem = createSyncQueueItem('product', product.id, 'delete', product);
    return new Promise((resolve, reject) => {
        const transaction = idb.transaction(
            [IDB_PRODUCTS_STORE, IDB_STORE, IDB_SYNC_QUEUE_STORE],
            'readwrite'
        );
        transaction.objectStore(IDB_PRODUCTS_STORE).delete(product.id);
        transaction.objectStore(IDB_STORE).put(
            JSON.parse(JSON.stringify(getAppDataWithoutProducts())),
            'pos_db_abu_amir'
        );
        const queueStore = transaction.objectStore(IDB_SYNC_QUEUE_STORE);
        queueStore.put(queueItem);
        if (productOrderPayload) {
            queueStore.put(createSyncQueueItem('productOrder', 'pos-product-order', 'upsert', productOrderPayload));
        }
        transaction.oncomplete = () => resolve(queueItem);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

let syncQueueInProgress = false;
let syncRequestedWhileRunning = false;
let syncQueueHasErrors = false;
let pendingSyncCount = 0;

function updateSyncStatus() {
    const status = document.getElementById('sharedSyncStatus');
    if (!status) return;
    const connected = liveSharedDataClient?.connectionState?.()?.isWebSocketConnected;
    status.textContent = !navigator.onLine ? '🔴 غير متصل — الحفظ المحلي فعال' :
        syncQueueHasErrors ? '🟡 عمليات محفوظة محلياً بانتظار إعادة المحاولة' :
        syncQueueInProgress || pendingSyncCount || !connected || !liveSharedDataIsReady() ?
            '🟡 جاري المزامنة' : '🔵 متصل — المزامنة الفورية فعالة';
}

async function getPendingSyncItems() {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        const transaction = idb.transaction(IDB_SYNC_QUEUE_STORE, 'readonly');
        const request = transaction.objectStore(IDB_SYNC_QUEUE_STORE).getAll();
        request.onsuccess = () => resolve((request.result || [])
            .filter(item => ['invoice', 'product', 'category', 'customer', 'payment', 'productOrder', 'appSettings'].includes(item.type) && item.status === 'pending')
            .sort((a, b) => {
                const customerPriority = Number(b.type === 'customer') - Number(a.type === 'customer');
                return customerPriority || String(a.createdAt).localeCompare(String(b.createdAt));
            }));
        request.onerror = () => reject(request.error);
    });
}

async function removeSyncQueueItem(id) {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        const transaction = idb.transaction(IDB_SYNC_QUEUE_STORE, 'readwrite');
        transaction.objectStore(IDB_SYNC_QUEUE_STORE).delete(id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

async function incrementSyncQueueRetry(id) {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        const transaction = idb.transaction(IDB_SYNC_QUEUE_STORE, 'readwrite');
        const store = transaction.objectStore(IDB_SYNC_QUEUE_STORE);
        const request = store.get(id);
        request.onsuccess = () => {
            if (!request.result) return;
            store.put({
                ...request.result,
                retryCount: Number(request.result.retryCount || 0) + 1,
                status: 'pending'
            });
        };
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

function normalizeInvoiceForConvex(invoice) {
    const optionalString = (target, key, value) => {
        if (typeof value === 'string') target[key] = value;
    };
    const normalizedInvoice = {
        localId: String(invoice.localId),
        id: Number(invoice.id),
        customer: String(invoice.customer || ''),
        phone: String(invoice.phone || ''),
        date: String(invoice.date || ''),
        time: String(invoice.time || ''),
        status: String(invoice.status || ''),
        statusColor: String(invoice.statusColor || ''),
        total: Number(invoice.total || 0),
        items: (Array.isArray(invoice.items) ? invoice.items : []).map(item => {
            const normalizedItem = {
                id: Number(item.id),
                name: String(item.name || ''),
                price: Number(item.price || 0),
                qty: Number(item.qty || 0)
            };
            optionalString(normalizedItem, 'category', item.category);
            optionalString(normalizedItem, 'imageUrl', item.imageUrl);
            if (typeof item.imageId === 'string' || item.imageId === null) normalizedItem.imageId = item.imageId;
            optionalString(normalizedItem, 'storageId', item.storageId);
            optionalString(normalizedItem, 'thumbUrl', item.thumbUrl);
            optionalString(normalizedItem, 'mediumUrl', item.mediumUrl);
            optionalString(normalizedItem, 'deleteUrl', item.deleteUrl);
            if (typeof item.isHidden === 'boolean') normalizedItem.isHidden = item.isHidden;
            optionalString(normalizedItem, 'note', item.note);
            return normalizedItem;
        })
    };
    optionalString(normalizedInvoice, 'customerLocalId', invoice.customerLocalId);
    optionalString(normalizedInvoice, 'representativeName', invoice.representativeName);
    if (Number.isFinite(Number(invoice.createdAt)) && Number(invoice.createdAt) > 0) {
        normalizedInvoice.createdAt = Number(invoice.createdAt);
    }
    if (typeof invoice.isHiddenFromLedger === 'boolean') {
        normalizedInvoice.isHiddenFromLedger = invoice.isHiddenFromLedger;
    }
    return normalizedInvoice;
}

async function sendInvoiceSyncItem(client, item) {
    const invoiceApi = convex.anyApi.invoices;
    if (!item.payload || !item.payload.localId) throw new Error('Invoice sync item is missing localId');
    if (item.action === 'create') {
        return client.mutation(invoiceApi.createInvoice, normalizeInvoiceForConvex(resolveCustomerReference(item.payload)));
    }
    if (item.action === 'update') {
        return client.mutation(invoiceApi.updateInvoice, normalizeInvoiceForConvex(resolveCustomerReference(item.payload)));
    }
    if (item.action === 'updateCustomerMetadata') {
        const invoice = resolveCustomerReference(item.payload);
        return client.mutation(invoiceApi.updateInvoiceCustomer, { localId: invoice.localId, customerLocalId: invoice.customerLocalId, customer: invoice.customer, phone: invoice.phone });
    }
    if (item.action === 'delete') {
        return client.mutation(invoiceApi.deleteInvoice, { localId: String(item.payload.localId) });
    }
    throw new Error(`Unsupported invoice sync action: ${item.action}`);
}

function normalizeProductForConvex(product) {
    return {
        localId: String(product.localId),
        id: Number(product.id),
        name: String(product.name || ''),
        price: Number(product.price || 0),
        category: String(product.category || ''),
        imageUrl: typeof product.imageUrl === 'string' && !product.imageUrl.startsWith('data:') ? product.imageUrl : '',
        imageId: typeof product.imageId === 'string' ? product.imageId : null,
        ...(typeof product.storageId === 'string' && product.storageId ? { storageId: product.storageId } : {}),
        thumbUrl: typeof product.thumbUrl === 'string' && !product.thumbUrl.startsWith('data:') ? product.thumbUrl : '',
        mediumUrl: typeof product.mediumUrl === 'string' && !product.mediumUrl.startsWith('data:') ? product.mediumUrl : '',
        deleteUrl: typeof product.deleteUrl === 'string' && !product.deleteUrl.startsWith('data:') ? product.deleteUrl : '',
        updatedAt: Number(product.updatedAt || Date.now()),
        ...(typeof product.isHidden === 'boolean' ? { isHidden: product.isHidden } : {}),
        ...(typeof product.isDeleted === 'boolean' ? { isDeleted: product.isDeleted } : {}),
        allowHalfCarton: product.allowHalfCarton === true,
        imageScale: Math.min(5, Math.max(1, Number(product.imageScale) || 1)),
        imagePanX: Number.isFinite(Number(product.imagePanX)) ? Number(product.imagePanX) : 0,
        imagePanY: Number.isFinite(Number(product.imagePanY)) ? Number(product.imagePanY) : 0
    };
}

async function sendProductSyncItem(client, item) {
    const productApi = convex.anyApi.products;
    if (!item.payload || !item.payload.localId) throw new Error('Product sync item is missing localId');
    if (item.action === 'create') return client.mutation(productApi.createProduct, normalizeProductForConvex(item.payload));
    if (item.action === 'update') return client.mutation(productApi.updateProduct, { ...normalizeProductForConvex(item.payload), ...(item.payload.syncChangedFields ? { changedFields: item.payload.syncChangedFields } : {}) });
    if (item.action === 'delete') return client.mutation(productApi.deleteProductV2, normalizeProductForConvex({
        ...item.payload,
        isDeleted: true,
        updatedAt: Number(item.payload.updatedAt || Date.now())
    }));
    throw new Error(`Unsupported product sync action: ${item.action}`);
}

async function sendCategorySyncItem(client, item) {
    const categoryApi = convex.anyApi.categories;
    if (!item.payload || !item.payload.localId) throw new Error('Category sync item is missing localId');
    const payload = {
        localId: String(item.payload.localId),
        id: Number(item.payload.id),
        name: String(item.payload.name || ''),
        updatedAt: Number(item.payload.updatedAt || Date.now())
    };
    if (item.action === 'create') return client.mutation(categoryApi.createCategory, payload);
    if (item.action === 'update') return client.mutation(categoryApi.updateCategory, payload);
    if (item.action === 'delete') return client.mutation(categoryApi.deleteCategory, { localId: payload.localId });
    throw new Error(`Unsupported category sync action: ${item.action}`);
}

function normalizeCustomerForConvex(customer, isDeleted = false) {
    const normalized = normalizeCustomerForStorage(customer);
    return {
        localId: normalized.localId,
        id: normalized.id,
        name: normalized.name,
        nameKey: normalized.nameKey,
        phone: normalized.phone,
        address: normalized.address,
        debtAdjustment: normalized.debtAdjustment,
        updatedAt: Number(normalized.updatedAt || Date.now()),
        ...(isDeleted || normalized.isDeleted ? { isDeleted: true } : {})
    };
}

async function sendCustomerSyncItem(client, item) {
    const customerApi = convex.anyApi.customers;
    if (!item.payload || !item.payload.localId) throw new Error('Customer sync item is missing localId');
    const payload = normalizeCustomerForConvex(item.payload, item.action === 'delete');
    if (item.action === 'create' || item.action === 'update') {
        const result = await client.mutation(customerApi.upsertCustomer, { ...payload, ...(item.payload.syncChangeKind ? { changeKind: item.payload.syncChangeKind } : {}) });
        if (result?.localId && result.localId !== payload.localId) {
            rememberCustomerAlias(payload.localId, result.localId);
            await saveToIndexedDB('pos_db_abu_amir', getAppDataWithoutProducts());
        }
        return result;
    }
    if (item.action === 'delete') return client.mutation(customerApi.deleteCustomer, payload);
    throw new Error(`Unsupported customer sync action: ${item.action}`);
}

async function sendPaymentSyncItem(client, item) {
    if (!item.payload || !item.payload.localId) throw new Error('Payment sync item is missing localId');
    const payload = normalizePaymentForStorage({
        ...resolveCustomerReference(item.payload),
        ...(item.action === 'delete' ? { isDeleted: true } : {})
    });
    if (item.action === 'create' || item.action === 'update') {
        return client.mutation(convex.anyApi.payments.upsertPayment, payload);
    }
    if (item.action === 'delete') return client.mutation(convex.anyApi.payments.deletePayment, payload);
    throw new Error(`Unsupported payment sync action: ${item.action}`);
}

function normalizeProductOrderPayload(payload) {
    return {
        key: 'pos-product-order',
        productLocalIds: [...new Set((Array.isArray(payload && payload.productLocalIds)
            ? payload.productLocalIds
            : []).map(String).filter(Boolean))],
        productIds: (Array.isArray(payload && payload.productIds) ? payload.productIds : [])
            .map(Number)
            .filter(Number.isFinite),
        updatedAt: Number(payload && payload.updatedAt || Date.now())
    };
}

function resolveDownloadedProductOrder(payload) {
    const normalized = normalizeProductOrderPayload(payload);
    const productsByLocalId = new Map(db.products.map(product => [String(product.localId), product]));
    const productsById = new Map(db.products.map(product => [Number(product.id), product]));
    const resolved = normalized.productLocalIds.map((localId, index) =>
        productsByLocalId.get(localId) || productsById.get(normalized.productIds[index])
    );
    return [...new Set(resolved.filter(Boolean).map(product => String(product.localId)))];
}

async function sendProductOrderSyncItem(client, item) {
    if (!item.payload) throw new Error('Product order sync item is missing its payload');
    return client.mutation(
        convex.anyApi.productOrder.upsertProductOrder,
        normalizeProductOrderPayload(item.payload)
    );
}

async function sendAppSettingsSyncItem(client, item) {
    const productsAdminCodeHash = String(item.payload && item.payload.productsAdminCodeHash || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(productsAdminCodeHash)) {
        throw new Error('Products admin code hash is invalid');
    }
    return client.mutation(convex.anyApi.settings.upsertProductsAdminSettings, { productsAdminCodeHash });
}

async function applyAssignedInvoiceNumber(item, result) {
    const invoiceNumber = Number(result && result.invoiceNumber);
    const localId = String(item && item.payload && item.payload.localId || '');
    if (!Number.isSafeInteger(invoiceNumber) || invoiceNumber < 1 || !localId) return;
    const invoice = db.invoices.find(current => String(current.localId || '') === localId);
    if (!invoice || Number(invoice.id) === invoiceNumber) return;
    invoice.id = invoiceNumber;
    await saveToIndexedDB('pos_db_abu_amir', getAppDataWithoutProducts());
}

async function sendSyncQueueItem(client, item) {
    if (item.type === 'invoice') return sendInvoiceSyncItem(client, item);
    if (item.type === 'product') return sendProductSyncItem(client, item);
    if (item.type === 'category') return sendCategorySyncItem(client, item);
    if (item.type === 'customer') return sendCustomerSyncItem(client, item);
    if (item.type === 'payment') return sendPaymentSyncItem(client, item);
    if (item.type === 'productOrder') return sendProductOrderSyncItem(client, item);
    if (item.type === 'appSettings') return sendAppSettingsSyncItem(client, item);
    throw new Error(`Unsupported sync type: ${item.type}`);
}

async function syncPendingChangesToConvex(watchedInvoiceId) {
    if (!navigator.onLine) return;
    if (syncQueueInProgress) {
        syncRequestedWhileRunning = true;
        return;
    }
    syncQueueInProgress = true;
    updateSyncStatus();
    const missingInvoiceIds = new Set();
    const failedEntities = new Set();
    const failedCustomerIds = new Set();
    let remaining = 0;
    try {
        if (!globalThis.CONVEX_URL || !globalThis.convex || !convex.ConvexHttpClient) {
            throw new Error('Convex client is not configured');
        }
        const client = new convex.ConvexHttpClient(globalThis.CONVEX_URL);
        const pendingItems = await getPendingSyncItems();
        remaining = pendingItems.length;
        pendingSyncCount = remaining;
        for (const item of pendingItems) {
            if (!navigator.onLine) break;
            const invoiceId = item.type === 'invoice' ? item.payload?.localId : undefined;
            const entityKey = `${item.type}:${item.payload?.localId || item.entityId}`;
            if (failedEntities.has(entityKey) || (item.payload?.customerLocalId && failedCustomerIds.has(item.payload.customerLocalId))) continue;
            try {
                const result = await sendSyncQueueItem(client, item);
                if (item.type === 'invoice') {
                    if (item.action === 'create') await applyAssignedInvoiceNumber(item, result);
                    const invoice = db.invoices.find(current => current.localId === item.payload?.localId);
                    if (invoice && Number(result?.updatedAt) > Number(invoice.updatedAt || 0)) {
                        invoice.updatedAt = Number(result.updatedAt);
                        await saveToIndexedDB('pos_db_abu_amir', getAppDataWithoutProducts());
                    }
                }
                await removeSyncQueueItem(item.id);
                remaining--;
            } catch (error) {
                failedEntities.add(entityKey);
                if (item.type === 'customer') failedCustomerIds.add(item.payload?.localId);
                if (invoiceId && item.action === 'update' && String(error?.message || error).includes('Invoice not found')) {
                    missingInvoiceIds.add(invoiceId);
                    console.warn('تعديل فاتورة بانتظار توفر الفاتورة الأصلية؛ لم تُنشأ فاتورة جديدة.');
                    continue;
                }
                await incrementSyncQueueRetry(item.id);
                console.error('تعذرت مزامنة العملية، وستتم إعادة المحاولة لاحقًا.', error);
            }
        }
    } catch (error) {
        console.error('تعذر بدء المزامنة.', error);
        remaining = Math.max(1, remaining);
    } finally {
        pendingSyncCount = remaining;
        syncQueueHasErrors = remaining > 0;
        syncQueueInProgress = false;
        updateSyncStatus();
        if (liveSharedDataApplyRequested) {
            liveSharedDataApplyRequested = false;
            scheduleLiveSharedDataApply();
        }
        if (syncRequestedWhileRunning) {
            syncRequestedWhileRunning = false;
            syncPendingChangesToConvex();
        }
    }
    return watchedInvoiceId && missingInvoiceIds.has(watchedInvoiceId) ? 'invoice-missing' : undefined;
}

function syncChangesIfOnline() {
    if (navigator.onLine) syncPendingChangesToConvex();
}

let catalogDownloadInProgress = false;
let liveSharedDataClient = null;
let liveSharedDataUnsubscribers = [];
let liveSharedDataApplyInProgress = false;
let liveSharedDataApplyRequested = false;
let liveSharedDataGeneration = 0;
let liveSharedDataApplyTimer = null;
let liveSharedDataSnapshots = createEmptyLiveSharedDataSnapshots();

function createEmptyLiveSharedDataSnapshots() {
    return {
        ready: new Set(),
        dirty: new Set(),
        products: [],
        deletedProducts: [],
        categories: [],
        invoices: [],
        customers: [],
        payments: [],
        productOrder: null,
        appSettings: null
    };
}

function normalizeDownloadedProduct(product) {
    return normalizeProductForStorage({
        localId: String(product.localId),
        id: Number(product.id),
        name: String(product.name || ''),
        price: Number(product.price || 0),
        category: String(product.category || ''),
        imageUrl: product.imageUrl,
        imageId: typeof product.imageId === 'string' ? product.imageId : null,
        storageId: typeof product.storageId === 'string' ? product.storageId : '',
        thumbUrl: product.thumbUrl,
        mediumUrl: product.mediumUrl,
        deleteUrl: product.deleteUrl,
        ...(typeof product.isHidden === 'boolean' ? { isHidden: product.isHidden } : {}),
        ...(typeof product.isDeleted === 'boolean' ? { isDeleted: product.isDeleted } : {}),
        allowHalfCarton: product.allowHalfCarton === true,
        imageScale: Number(product.imageScale || 1),
        imagePanX: Number(product.imagePanX || 0),
        imagePanY: Number(product.imagePanY || 0),
        updatedAt: Number(product.updatedAt || product._creationTime || 0)
    });
}

function normalizeDownloadedCategory(category) {
    return {
        localId: String(category.localId),
        id: Number(category.id),
        name: String(category.name || ''),
        updatedAt: Number(category.updatedAt || category._creationTime || 0),
        ...(category.isDeleted === true ? { isDeleted: true } : {})
    };
}

function normalizeDownloadedInvoice(invoice) {
    const normalizedInvoice = {
        localId: String(invoice.localId),
        id: Number(invoice.id),
        customer: String(invoice.customer || ''),
        ...(typeof invoice.customerLocalId === 'string' && invoice.customerLocalId
            ? { customerLocalId: invoice.customerLocalId }
            : {}),
        ...(typeof invoice.representativeName === 'string' && invoice.representativeName
            ? { representativeName: invoice.representativeName }
            : {}),
        phone: String(invoice.phone || ''),
        date: String(invoice.date || ''),
        time: String(invoice.time || ''),
        status: String(invoice.status || ''),
        statusColor: String(invoice.statusColor || ''),
        total: Number(invoice.total || 0),
        createdAt: Number(invoice.createdAt || invoice._creationTime || 0),
        updatedAt: Number(invoice.updatedAt || invoice._creationTime || 0),
        items: (Array.isArray(invoice.items) ? invoice.items : []).map(item => ({
            ...item,
            id: Number(item.id),
            name: String(item.name || ''),
            price: Number(item.price || 0),
            qty: Number(item.qty || 0)
        }))
    };
    if (typeof invoice.isHiddenFromLedger === 'boolean') {
        normalizedInvoice.isHiddenFromLedger = invoice.isHiddenFromLedger;
    }
    if (invoice.isDeleted === true) normalizedInvoice.isDeleted = true;
    return normalizedInvoice;
}

function normalizeDownloadedCustomer(customer) {
    return normalizeCustomerForStorage({
        localId: customer.localId,
        id: customer.id,
        name: customer.name,
        nameKey: customer.nameKey,
        phone: customer.phone,
        address: customer.address,
        debtAdjustment: customer.debtAdjustment,
        archivedDebt: customer.archivedDebt,
        updatedAt: customer.updatedAt || customer._creationTime,
        isDeleted: customer.isDeleted
    });
}

function addMissingCustomersFromInvoices(invoices, blockedNameKeys = new Set()) {
    const knownNames = new Set(db.customers.map(customer => normalizeCustomerNameKey(customer.name)));
    let nextCustomerId = db.customers.length
        ? Math.max(...db.customers.map(customer => Number(customer.id) || 0)) + 1
        : 1;
    const addedCustomers = [];
    invoices.forEach(invoice => {
        const customerName = String(invoice.customer || '').trim();
        const customerNameKey = normalizeCustomerNameKey(customerName);
        if (!customerName || customerName === 'زبون نقدي' || knownNames.has(customerNameKey) || blockedNameKeys.has(customerNameKey)) return;
        const customer = normalizeCustomerForStorage({
            ...(typeof invoice.customerLocalId === 'string' && invoice.customerLocalId
                ? { localId: invoice.customerLocalId }
                : {}),
            id: nextCustomerId++,
            name: customerName,
            phone: String(invoice.phone || ''),
            address: '',
            updatedAt: Number(invoice.id || 0)
        });
        db.customers.push(customer);
        addedCustomers.push(customer);
        knownNames.add(customerNameKey);
    });
    return addedCustomers;
}

function mergeDownloadedCustomers(remoteCustomers, pendingItems) {
    const pendingLocalIds = new Set(
        pendingItems
            .filter(item => item.status === 'pending' && item.type === 'customer')
            .map(item => String(item.payload && item.payload.localId || ''))
    );
    const pendingNameKeys = new Set(
        pendingItems
            .filter(item => item.status === 'pending' && item.type === 'customer')
            .map(item => normalizeCustomerNameKey(item.payload && item.payload.name))
    );
    const byLocalId = new Map(db.customers.map(customer => [customer.localId, customer]));
    const byNameKey = new Map(db.customers.map(customer => [normalizeCustomerNameKey(customer.name), customer]));

    remoteCustomers.forEach(remoteValue => {
        if (!remoteValue || typeof remoteValue.localId !== 'string') return;
        for (const alias of Array.isArray(remoteValue.localIdAliases) ? remoteValue.localIdAliases : []) {
            rememberCustomerAlias(alias, remoteValue.localId);
        }
        const remote = normalizeDownloadedCustomer(remoteValue);
        const local = byLocalId.get(remote.localId) || byNameKey.get(remote.nameKey);
        const hasPendingChange = Boolean(local && pendingLocalIds.has(local.localId)) || pendingNameKeys.has(remote.nameKey);

        if (remote.isDeleted) {
            if (local && !hasPendingChange && remote.updatedAt >= Number(local.updatedAt || 0)) {
                db.customers = db.customers.filter(customer => customer !== local);
                byLocalId.delete(local.localId);
                byNameKey.delete(remote.nameKey);
            }
            return;
        }

        if (!local) {
            if (hasPendingChange) return;
            db.customers.push(remote);
            byLocalId.set(remote.localId, remote);
            byNameKey.set(remote.nameKey, remote);
            return;
        }

        if (!hasPendingChange && remote.updatedAt >= Number(local.updatedAt || 0)) {
            const previousLocalId = local.localId;
            rememberCustomerAlias(previousLocalId, remote.localId);
            Object.assign(local, remote);
            byLocalId.delete(previousLocalId);
            byLocalId.set(local.localId, local);
        } else if (local.localId !== remote.localId) {
            rememberCustomerAlias(local.localId, remote.localId);
            byLocalId.delete(local.localId);
            local.localId = remote.localId;
            byLocalId.set(local.localId, local);
        }
    });

    const newestByName = new Map();
    db.customers.forEach(customer => {
        const key = normalizeCustomerNameKey(customer.name);
        const existing = newestByName.get(key);
        if (!existing || Number(customer.updatedAt || 0) >= Number(existing.updatedAt || 0)) newestByName.set(key, customer);
    });
    db.customers = [...newestByName.values()];
}

async function persistDownloadedCatalog(changedProducts, deletedProductIds = []) {
    const idb = await initIndexedDB();
    return new Promise((resolve, reject) => {
        const transaction = idb.transaction([IDB_PRODUCTS_STORE, IDB_STORE], 'readwrite');
        const productStore = transaction.objectStore(IDB_PRODUCTS_STORE);
        changedProducts.forEach(product => {
            productStore.put(JSON.parse(JSON.stringify(normalizeProductForStorage(product))));
        });
        deletedProductIds.forEach(productId => productStore.delete(Number(productId)));
        transaction.objectStore(IDB_STORE).put(
            JSON.parse(JSON.stringify(getAppDataWithoutProducts())),
            'pos_db_abu_amir'
        );
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
    });
}

function applyDownloadedProductsAdminSettings(remoteAppSettings, pendingItems) {
    if (!remoteAppSettings || typeof remoteAppSettings !== 'object') return;
    const hash = String(remoteAppSettings.productsAdminCodeHash || '').trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(hash)) return;
    const hasPendingSettings = pendingItems.some(item =>
        item.status === 'pending' && item.type === 'appSettings'
    );
    if (hasPendingSettings) return;
    localStorage.setItem(PRODUCTS_ADMIN_CODE_HASH_STORAGE_KEY, hash);
    localStorage.removeItem(PRODUCTS_ADMIN_CODE_STORAGE_KEY);
}

async function mergeDownloadedCatalog(remoteProducts, remoteDeletedProducts, remoteCategories, remoteInvoices, remoteCustomers, remotePayments, remoteProductOrder, remoteAppSettings, pendingItems) {
    // Financial reads must be complete together: never calculate debt using
    // a new invoice snapshot with missing customers or payment records.
    const completeFinance = [remoteInvoices, remoteCustomers, remotePayments].every(Array.isArray);
    remoteProducts = Array.isArray(remoteProducts) ? remoteProducts : [];
    remoteDeletedProducts = Array.isArray(remoteDeletedProducts) ? remoteDeletedProducts : [];
    remoteCategories = Array.isArray(remoteCategories) ? remoteCategories : [];
    remoteInvoices = completeFinance ? remoteInvoices : [];
    remoteCustomers = completeFinance ? remoteCustomers : [];
    remotePayments = completeFinance ? remotePayments : null;
    const pendingLocalIds = new Set(
        pendingItems
            .filter(item => item.status === 'pending' && ['product', 'category', 'invoice', 'customer'].includes(item.type))
            .map(item => `${item.type}:${item.payload && item.payload.localId}`)
    );
    const previousProducts = JSON.parse(JSON.stringify(db.products));
    const previousCart = JSON.parse(JSON.stringify(db.cart));
    const previousCategories = JSON.parse(JSON.stringify(db.categories));
    const previousInvoices = JSON.parse(JSON.stringify(db.invoices));
    const previousCustomers = JSON.parse(JSON.stringify(db.customers));
    const previousCustomerAliases = { ...(db.customerAliases || {}) };
    const previousPayments = JSON.parse(JSON.stringify(db.payments));
    const previousProductOrder = [...db.posProductOrder];
    const previousProductOrderUpdatedAt = Number(db.posProductOrderUpdatedAt || 0);
    const productsByLocalId = new Map(db.products.map(product => [product.localId, product]));
    const categoriesByLocalId = new Map(db.categories.map(category => [category.localId, category]));
    const invoicesByLocalId = new Map(db.invoices.map(invoice => [invoice.localId, invoice]));
    const changedProducts = [];
    const deletedProductIds = [];
    const seenProductIds = new Set();
    const seenCategoryIds = new Set();
    const seenInvoiceIds = new Set();

    remoteProducts.forEach(remote => {
        if (!remote || typeof remote.localId !== 'string' || typeof remote.id !== 'number' || seenProductIds.has(remote.localId)) return;
        seenProductIds.add(remote.localId);
        if (pendingLocalIds.has(`product:${remote.localId}`)) return;
        const downloaded = normalizeDownloadedProduct(remote);
        const local = productsByLocalId.get(downloaded.localId);
        if (!local) {
            if (db.products.some(product => product.id === downloaded.id && product.localId !== downloaded.localId)) return;
            db.products.push(downloaded);
            productsByLocalId.set(downloaded.localId, downloaded);
            changedProducts.push(downloaded);
        } else if (downloaded.updatedAt > Number(local.updatedAt || 0)) {
            Object.assign(local, downloaded);
            changedProducts.push(local);
        }
    });

    remoteDeletedProducts.forEach(remote => {
        if (!remote || typeof remote.localId !== 'string') return;
        if (pendingLocalIds.has(`product:${remote.localId}`)) return;
        const local = productsByLocalId.get(remote.localId);
        if (!local) return;
        db.products = db.products.filter(product => product !== local);
        db.cart = db.cart.filter(item => item.id !== local.id);
        db.posProductOrder = db.posProductOrder.filter(localId => String(localId) !== String(local.localId));
        productsByLocalId.delete(remote.localId);
        deletedProductIds.push(local.id);
    });

    remoteCategories.forEach(remote => {
        if (!remote || typeof remote.localId !== 'string' || typeof remote.id !== 'number' || seenCategoryIds.has(remote.localId)) return;
        seenCategoryIds.add(remote.localId);
        if (pendingLocalIds.has(`category:${remote.localId}`)) return;
        const downloaded = normalizeDownloadedCategory(remote);
        const local = categoriesByLocalId.get(downloaded.localId);
        if (downloaded.isDeleted) {
            if (local) {
                db.categories = db.categories.filter(category => category !== local);
                categoriesByLocalId.delete(downloaded.localId);
            }
            return;
        }
        if (!local) {
            if (db.categories.some(category => category.id === downloaded.id && category.localId !== downloaded.localId)) return;
            db.categories.push(downloaded);
            categoriesByLocalId.set(downloaded.localId, downloaded);
        } else if (downloaded.updatedAt > Number(local.updatedAt || 0)) {
            Object.assign(local, downloaded);
        }
    });

    remoteInvoices.forEach(remote => {
        if (!remote || typeof remote.localId !== 'string' || typeof remote.id !== 'number' || seenInvoiceIds.has(remote.localId)) return;
        seenInvoiceIds.add(remote.localId);
        if (pendingLocalIds.has(`invoice:${remote.localId}`)) return;
        const downloaded = normalizeDownloadedInvoice(remote);
        const local = invoicesByLocalId.get(downloaded.localId);
        if (local && downloaded.updatedAt < Number(local.updatedAt || 0)) return;
        if (downloaded.isDeleted) {
            if (local) {
                db.invoices = db.invoices.filter(invoice => invoice !== local);
                invoicesByLocalId.delete(downloaded.localId);
            }
            return;
        }
        if (!local) {
            db.invoices.push(downloaded);
            invoicesByLocalId.set(downloaded.localId, downloaded);
        } else {
            Object.assign(local, downloaded);
        }
    });

    const remoteInvoiceLocalIds = new Set(remoteInvoices
        .filter(invoice => invoice && typeof invoice.localId === 'string')
        .map(invoice => String(invoice.localId)));
    const pendingCustomerLocalIds = new Set(pendingItems
        .filter(item => item.status === 'pending' && item.type === 'customer')
        .map(item => String(item.payload && item.payload.localId || '')));
    const pendingCustomerNameKeys = new Set(pendingItems
        .filter(item => item.status === 'pending' && item.type === 'customer')
        .map(item => normalizeCustomerNameKey(item.payload && item.payload.name)));
    const retentionCutoff = Date.now() - INVOICE_RETENTION_MS;
    if (completeFinance) db.invoices = db.invoices.filter(invoice => {
        const localId = String(invoice && invoice.localId || '');
        if (!localId || remoteInvoiceLocalIds.has(localId) || pendingLocalIds.has(`invoice:${localId}`)) return true;
        if ((invoice.customerLocalId && pendingCustomerLocalIds.has(String(invoice.customerLocalId))) ||
            pendingCustomerNameKeys.has(normalizeCustomerNameKey(invoice.customer))) return true;
        const createdAt = Number(invoice && invoice.createdAt || 0);
        return !createdAt || createdAt > retentionCutoff;
    });

    if (completeFinance) {
        mergeDownloadedCustomers(remoteCustomers, pendingItems);
        mergeDownloadedPayments(remotePayments, pendingItems);
    }
    const hasPendingProductOrder = pendingItems.some(item =>
        item.status === 'pending' && item.type === 'productOrder'
    );
    if (remoteProductOrder && !hasPendingProductOrder) {
        const downloadedOrder = normalizeProductOrderPayload(remoteProductOrder);
        db.posProductOrder = resolveDownloadedProductOrder(downloadedOrder);
        db.posProductOrderUpdatedAt = downloadedOrder.updatedAt;
    }
    const blockedCustomerNameKeys = new Set([
        ...remoteCustomers
            .filter(customer => customer && customer.isDeleted)
            .map(customer => normalizeCustomerNameKey(customer.name)),
        ...pendingItems
            .filter(item => item.status === 'pending' && item.type === 'customer' && item.action === 'delete')
            .map(item => normalizeCustomerNameKey(item.payload && item.payload.name))
    ]);
    const hasSharedCustomers = remoteCustomers.some(customer => customer && !customer.isDeleted);
    const inferredCustomers = completeFinance && !hasSharedCustomers && db.customers.length === 0
        ? addMissingCustomersFromInvoices(db.invoices, blockedCustomerNameKeys)
        : [];

    try {
        await persistDownloadedCatalog(changedProducts, deletedProductIds);
        await queueCustomerSyncBatch(inferredCustomers, 'create');
        applyDownloadedProductsAdminSettings(remoteAppSettings, pendingItems);
    } catch (error) {
        db.products = previousProducts;
        db.cart = previousCart;
        db.categories = previousCategories;
        db.invoices = previousInvoices;
        db.customers = previousCustomers;
        db.customerAliases = previousCustomerAliases;
        db.payments = previousPayments;
        db.posProductOrder = previousProductOrder;
        db.posProductOrderUpdatedAt = previousProductOrderUpdatedAt;
        throw error;
    }
}

const SHARED_PAGE_SIZE = 100;

async function readCompleteSharedTable(client, table) {
    const records = [];
    let cursor = null;
    do {
        const read = typeof client.consistentQuery === 'function' ? client.consistentQuery.bind(client) : client.query.bind(client);
        let page;
        try {
            page = await read(convex.anyApi.sharedSync.readPage, {
                table, paginationOpts: { numItems: SHARED_PAGE_SIZE, cursor }
            });
        } catch (error) {
            // The local preview can still read the previous backend before the
            // matching release is deployed; never treat a capped reply as full.
            if (cursor !== null || !/Could not find public function|Function .* not found/i.test(String(error?.message || error))) throw error;
            const legacy = table === 'products'
                ? (await Promise.all([read(convex.anyApi.products.getProducts, {limit: 5000}), read(convex.anyApi.products.getDeletedProducts, {limit: 5000})])).flat()
                : await read(convex.anyApi[table][{categories:'getCategories', invoices:'getInvoices', customers:'getCustomers', payments:'getPayments'}[table]], {limit: 5000});
            if (!Array.isArray(legacy) || legacy.length >= 5000) throw new Error(`Legacy read incomplete: ${table}`);
            return legacy;
        }
        if (!page || !Array.isArray(page.page) || (!page.isDone && (!page.continueCursor || page.continueCursor === cursor))) {
            throw new Error(`Incomplete page for ${table}`);
        }
        records.push(...page.page);
        if (page.isDone) return records;
        cursor = page.continueCursor;
    } while (navigator.onLine);
    throw new Error('Connection interrupted during shared read');
}

async function pruneExpiredInvoicesFromConvex(client) {
    let lastCheckAt = 0;
    try {
        lastCheckAt = Number(localStorage.getItem(INVOICE_RETENTION_CHECK_KEY) || 0);
    } catch (error) {
        console.warn('تعذر قراءة وقت آخر تنظيف للفواتير.', error);
    }
    if (lastCheckAt && Date.now() - lastCheckAt < INVOICE_RETENTION_CHECK_INTERVAL_MS) return;

    try {
        for (let batch = 0; batch < 50; batch += 1) {
            const result = await client.mutation(convex.anyApi.invoices.pruneExpiredInvoices, { limit: 100 });
            if (!result || !result.hasMore) break;
        }
        try {
            localStorage.setItem(INVOICE_RETENTION_CHECK_KEY, String(Date.now()));
        } catch (error) {
            console.warn('تعذر حفظ وقت تنظيف الفواتير.', error);
        }
    } catch (error) {
        console.warn('تعذر تنظيف الفواتير الأقدم من 40 يوماً؛ ستتم إعادة المحاولة لاحقاً.', error);
    }
}

async function downloadCatalogFromConvex() {
    if (!navigator.onLine || catalogDownloadInProgress) return false;
    catalogDownloadInProgress = true;
    try {
        if (!globalThis.CONVEX_URL || !globalThis.convex || !convex.ConvexHttpClient) return false;
        const client = new convex.ConvexHttpClient(globalThis.CONVEX_URL);
        await pruneExpiredInvoicesFromConvex(client);
        const read = promise => promise.catch(error => { console.warn('تعذرت قراءة قسم من البيانات المشتركة.', error); return null; });
        const [products, remoteCategories, remoteInvoices, remoteCustomers, remotePayments, remoteProductOrder, remoteAppSettings] = await Promise.all([
            read(readCompleteSharedTable(client, 'products')),
            read(readCompleteSharedTable(client, 'categories')),
            read(readCompleteSharedTable(client, 'invoices')),
            read(readCompleteSharedTable(client, 'customers')),
            read(readCompleteSharedTable(client, 'payments')),
            read(client.query(convex.anyApi.productOrder.getProductOrder, { key: 'pos-product-order' })),
            read(client.query(convex.anyApi.settings.getProductsAdminSettings, {}))
        ]);
        const remoteProducts = products?.filter(product => !product.isDeleted) ?? null;
        const remoteDeletedProducts = products?.filter(product => product.isDeleted) ?? null;
        if (![products, remoteCategories, remoteInvoices, remoteCustomers, remotePayments, remoteProductOrder, remoteAppSettings].some(value => value !== null)) return false;
        const pendingItems = await getPendingSyncItems();
        await mergeDownloadedCatalog(
            remoteProducts,
            remoteDeletedProducts,
            remoteCategories,
            remoteInvoices,
            remoteCustomers,
            remotePayments,
            products ? remoteProductOrder : null,
            remoteAppSettings,
            pendingItems
        );
        return true;
    } catch (error) {
        console.warn('تعذر تنزيل بيانات Convex، وسيستمر استخدام البيانات المحلية.', error);
        return false;
    } finally {
        catalogDownloadInProgress = false;
    }
}

function renderSharedDataViews() {
    renderCategories();
    renderProducts();
    renderCustomers();
    renderSettlementsTab();
    updateCartCustomerSelect();
    const ledgerModal = document.getElementById('customerLedgerModal');
    if (ledgerModal && ledgerModal.style.display === 'flex' && activeLedgerCustomerLocalId) {
        const ledgerCustomer = db.customers.find(customer =>
            canonicalCustomerId(customer.localId) === canonicalCustomerId(activeLedgerCustomerLocalId)
        );
        if (ledgerCustomer) openLedger(ledgerCustomer.name, ledgerCustomer.id);
    }
}

function liveSharedDataIsReady(snapshots = liveSharedDataSnapshots) {
    return ['products', 'deletedProducts', 'categories', 'invoices', 'customers', 'payments', 'productOrder', 'appSettings']
        .every(key => snapshots.ready.has(key));
}

function scheduleLiveSharedDataApply(generation = liveSharedDataGeneration) {
    if (liveSharedDataApplyTimer !== null) return;
    liveSharedDataApplyTimer = setTimeout(() => {
        liveSharedDataApplyTimer = null;
        applyLiveSharedDataSnapshots(generation);
    }, 0);
}

async function applyLiveSharedDataSnapshots(generation = liveSharedDataGeneration) {
    const snapshots = liveSharedDataSnapshots;
    if (generation !== liveSharedDataGeneration || !navigator.onLine) return;
    if (liveSharedDataApplyInProgress || sharedDataRefreshInProgress || syncQueueInProgress) {
        liveSharedDataApplyRequested = true;
        return;
    }
    const financeKeys = ['invoices', 'customers', 'payments'];
    const financeReady = financeKeys.every(key => snapshots.ready.has(key));
    const financeDirty = financeReady && financeKeys.some(key => snapshots.dirty.has(key));
    const productsReady = ['products', 'deletedProducts'].every(key => snapshots.ready.has(key));
    const keys = [...snapshots.dirty].filter(key => snapshots.ready.has(key) &&
        (!financeKeys.includes(key) || financeReady) &&
        (!['products', 'deletedProducts', 'productOrder'].includes(key) || productsReady));
    if (!keys.length) return;
    const selected = key => (financeKeys.includes(key) ? financeDirty : key === 'productOrder'
        ? productsReady && snapshots.ready.has(key) && (keys.includes(key) || keys.includes('products') || keys.includes('deletedProducts'))
        : keys.includes(key)) ? snapshots[key] : null;
    const values = ['products', 'deletedProducts', 'categories', 'invoices', 'customers', 'payments', 'productOrder', 'appSettings'].map(selected);
    keys.forEach(key => snapshots.dirty.delete(key));
    liveSharedDataApplyInProgress = true;
    try {
        const pendingItems = await getPendingSyncItems();
        if (generation !== liveSharedDataGeneration || snapshots !== liveSharedDataSnapshots) return;
        await mergeDownloadedCatalog(...values, pendingItems);
        lastSharedDataRefreshAt = Date.now();
        renderSharedDataViews();
        updateSyncStatus();
    } catch (error) {
        keys.forEach(key => snapshots.dirty.add(key));
        console.warn('تعذر تطبيق تحديث Convex الفوري، وسيبقى الفحص الدوري فعالاً.', error);
    } finally {
        liveSharedDataApplyInProgress = false;
        if (liveSharedDataApplyRequested && generation === liveSharedDataGeneration) {
            liveSharedDataApplyRequested = false;
            applyLiveSharedDataSnapshots(generation);
        }
    }
}

// Each page has its own live subscription. If a cursor changes, rebuild only
// the affected suffix and do not present an incomplete table as complete.
function subscribeSharedTable(client, table, generation, publish, onError) {
    const pages = [];
    const cancelFrom = index => {
        const removed = pages.splice(index);
        removed.forEach(page => { page.active = false; page.unsubscribe?.(); });
    };
    const openPage = (index, cursor) => {
        const entry = { active: true, value: null, unsubscribe: null };
        pages[index] = entry;
        entry.unsubscribe = client.onUpdate(convex.anyApi.sharedSync.readPage, {
            table, paginationOpts: { numItems: SHARED_PAGE_SIZE, cursor }
        }, value => {
            if (!entry.active || generation !== liveSharedDataGeneration) return;
            if (!value || !Array.isArray(value.page) || (!value.isDone && (!value.continueCursor || value.continueCursor === cursor))) {
                onError(new Error(`Invalid shared page: ${table}`));
                return;
            }
            const old = entry.value;
            entry.value = value;
            if (value.isDone) cancelFrom(index + 1);
            else if (!old || old.isDone || old.continueCursor !== value.continueCursor || !pages[index + 1]) {
                cancelFrom(index + 1);
                publish(null);
                openPage(index + 1, value.continueCursor);
            }
            if (pages.every(page => page.value) && pages[pages.length - 1]?.value.isDone) {
                const records = pages.flatMap(page => page.value.page);
                publish([...new Map(records.map(record => [record._id || record.localId, record])).values()]);
            }
        }, error => { if (entry.active && generation === liveSharedDataGeneration) onError(error); });
        if (!entry.active) entry.unsubscribe?.();
    };
    openPage(0, null);
    return () => cancelFrom(0);
}

function startLiveSharedDataSync() {
    if (!localDatabaseReady || !navigator.onLine || liveSharedDataClient) return false;
    if (!globalThis.CONVEX_URL || !globalThis.convex || !convex.ConvexClient) {
        console.warn('عميل Convex الفوري غير متوفر؛ سيستمر الفحص الدوري.');
        return false;
    }

    const generation = ++liveSharedDataGeneration;
    liveSharedDataSnapshots = createEmptyLiveSharedDataSnapshots();
    try {
        liveSharedDataClient = new convex.ConvexClient(globalThis.CONVEX_URL, {
            unsavedChangesWarning: false
        });
        const client = liveSharedDataClient;
        const publish = (key, value, ready = true) => {
            if (generation !== liveSharedDataGeneration) return;
            if (!ready) { liveSharedDataSnapshots.ready.delete(key); updateSyncStatus(); return; }
            liveSharedDataSnapshots[key] = value;
            liveSharedDataSnapshots.ready.add(key);
            liveSharedDataSnapshots.dirty.add(key);
            scheduleLiveSharedDataApply(generation);
        };
        const subscribeWithRetry = (keys, open) => {
            let close = null, retryTimer = null, stopped = false;
            const retry = error => {
                if (stopped || generation !== liveSharedDataGeneration || retryTimer !== null) return;
                console.warn(`تعذر الاشتراك في ${keys.join(',')}.`, error);
                keys.forEach(key => publish(key, null, false));
                retryTimer = setTimeout(() => {
                    retryTimer = null;
                    if (stopped || generation !== liveSharedDataGeneration || !navigator.onLine) return;
                    close?.();
                    start();
                }, 10000);
            };
            const start = () => { try { close = open(retry); } catch (error) { retry(error); } };
            start();
            liveSharedDataUnsubscribers.push(() => { stopped = true; clearTimeout(retryTimer); close?.(); });
        };
        for (const table of ['products', 'categories', 'invoices', 'customers', 'payments']) {
            const keys = table === 'products' ? ['products', 'deletedProducts'] : [table];
            subscribeWithRetry(keys, onError => subscribeSharedTable(client, table, generation, records => {
                if (!records) keys.forEach(key => publish(key, null, false));
                else if (table === 'products') {
                    publish('products', records.filter(product => !product.isDeleted));
                    publish('deletedProducts', records.filter(product => product.isDeleted));
                } else publish(table, records);
            }, onError));
        }
        const subscribe = (key, query, args) => subscribeWithRetry([key], onError => client.onUpdate(query, args, value => publish(key, value), onError));
        subscribe('productOrder', convex.anyApi.productOrder.getProductOrder, { key: 'pos-product-order' });
        subscribe('appSettings', convex.anyApi.settings.getProductsAdminSettings, {});
        updateSyncStatus();
        return true;
    } catch (error) {
        console.warn('تعذر تشغيل مزامنة Convex الفورية؛ سيستمر الفحص الدوري.', error);
        stopLiveSharedDataSync();
        return false;
    }
}

function stopLiveSharedDataSync() {
    liveSharedDataGeneration += 1;
    liveSharedDataApplyRequested = false;
    clearTimeout(liveSharedDataApplyTimer);
    liveSharedDataApplyTimer = null;
    liveSharedDataUnsubscribers.forEach(unsubscribe => {
        try { unsubscribe(); } catch (error) { console.warn('تعذر إيقاف اشتراك Convex.', error); }
    });
    liveSharedDataUnsubscribers = [];
    if (liveSharedDataClient) {
        const client = liveSharedDataClient;
        liveSharedDataClient = null;
        client.close().catch(error => console.warn('تعذر إغلاق اتصال Convex الفوري.', error));
    }
    liveSharedDataSnapshots = createEmptyLiveSharedDataSnapshots();
    updateSyncStatus();
}

// قاعدة بيانات تتضمن الفئات الآن
let db = {
    products: [],
    customers: [],
    customerAliases: {},
    cart: [],
    invoices: [],
    payments: [],
    categories: [],
    posProductOrder: [],
    posProductOrderUpdatedAt: 0
};
let localDatabaseReady = false;

// استرجاع البيانات من التخزين المحلي (التحديث لاستخدام IndexedDB مع دعم نقل القديم)
async function loadAppDatabase() {
    try {
        let savedDb = await getFromIndexedDB('pos_db_abu_amir');
        
        // التوافقية الرجعية: استيراد البيانات القديمة من localStorage إن وجدت ولم يتم نقلها بعد
        if (!savedDb && localStorage.getItem('pos_db_abu_amir')) {
            savedDb = JSON.parse(localStorage.getItem('pos_db_abu_amir'));
        }

        let customersNeedMetadata = false;
        if(savedDb) {
            db.customerAliases = savedDb.customerAliases && typeof savedDb.customerAliases === 'object' ? savedDb.customerAliases : {};
            const savedCustomers = Array.isArray(savedDb.customers) ? savedDb.customers : [];
            customersNeedMetadata = savedCustomers.some(customer =>
                !customer.localId || !customer.nameKey || typeof customer.updatedAt !== 'number'
            );
            db.customers = savedCustomers
                .map(normalizeCustomerForStorage)
                .filter(customer => customer.name);
            db.cart = savedDb.cart || [];
            editingInvoiceId = typeof savedDb.editingInvoiceId === 'string' && savedDb.editingInvoiceId
                ? savedDb.editingInvoiceId : null;
            db.invoices = savedDb.invoices || [];
            db.payments = (savedDb.payments || [])
                .map(normalizePaymentForStorage)
                .filter(payment => payment.amount > 0);
            db.posProductOrder = Array.isArray(savedDb.posProductOrder) ? savedDb.posProductOrder : [];
            db.posProductOrderUpdatedAt = Number(savedDb.posProductOrderUpdatedAt || 0);
            db.categories = (savedDb.categories || []).map(category => ({
                ...category,
                localId: category.localId || createLocalId('category'),
                updatedAt: Number(category.updatedAt || 0)
            }));
        }

        let storedProducts = await getProductsFromIndexedDB();
        let legacyProducts = savedDb && Array.isArray(savedDb.products) ? savedDb.products : [];

        const productsNeedMetadata = storedProducts.some(product => !product.localId || typeof product.updatedAt !== 'number');
        if (storedProducts.length > 0) {
            db.products = storedProducts.map(normalizeProductForStorage);
            if (productsNeedMetadata) await replaceProductsInIndexedDB(db.products);
        } else if (legacyProducts.length > 0) {
            db.products = legacyProducts.map(normalizeProductForStorage);
            await replaceProductsInIndexedDB(db.products);
        }

        const categoriesNeedMetadata = savedDb && (savedDb.categories || []).some(category => !category.localId || typeof category.updatedAt !== 'number');
        if (savedDb && (Object.prototype.hasOwnProperty.call(savedDb, 'products') || categoriesNeedMetadata)) {
            await saveToIndexedDB('pos_db_abu_amir', getAppDataWithoutProducts());
        }
        if (customersNeedMetadata) await queueCustomerSyncBatch(db.customers, 'create');

        if (navigator.onLine) {
            await syncPendingChangesToConvex();
            await downloadCatalogFromConvex();
        }
    } catch(e) { console.error("خطأ في قراءة البيانات", e); }

    // التشغيل المبدئي للواجهة بعد اكتمال تحميل البيانات
    renderCategories(); renderProducts(); renderCustomers(); renderSettlementsTab(); updateCartCustomerSelect(); updateCartUI();
    initializeSaleGridColumns();
    // Remove the former per-device default; invoices retain their own representative.
    try { localStorage.removeItem('pos_representative_name'); } catch {}
    resetCartRepresentativeName();
    const draftInvoice = findInvoiceForEdit(editingInvoiceId);
    if (draftInvoice) loadInvoiceEditFields(draftInvoice);
}

// دالة لحفظ أي تغيير جديد محلياً فوراً (تم التحديث لـ IndexedDB)
let saveLocalTimeout = null;
function saveLocal() {
    if (saveLocalTimeout) {
        clearTimeout(saveLocalTimeout);
    }
    saveLocalTimeout = setTimeout(() => {
        saveToIndexedDB('pos_db_abu_amir', getAppDataWithoutProducts()).catch(e => {
            console.error("خطأ في الحفظ", e);
            customAlert("حدث خطأ أثناء الحفظ. يرجى التأكد من مساحة الجهاز.");
        });
    }, 150); // تأخير بسيط لمنع التكرار المستمر
}

let activeCategoryFilter = 'الكل'; // متغير لتتبع الفئة المحددة
let editingInvoiceId = null; // المعرّف الثابت للفاتورة قيد التعديل
const SALE_GRID_COLUMNS_STORAGE_KEY = 'pos_sale_grid_columns';
const DECORATIVE_MOTION_STORAGE_KEY = 'pos_hussein_decorative_motion';

function setDecorativeMotion(enabled, options = {}) {
    document.documentElement.classList.toggle('decorative-motion-off', !enabled);
    document.querySelectorAll('[data-decorative-motion]').forEach(button => {
        const active = button.dataset.decorativeMotion === (enabled ? 'on' : 'off');
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
    if (options.persist === false) return;
    try { localStorage.setItem(DECORATIVE_MOTION_STORAGE_KEY, enabled ? 'on' : 'off'); } catch (error) { console.warn('تعذر حفظ إعداد الحركات على الجهاز.', error); }
}

function initializeDecorativeMotion() {
    let enabled = true;
    try { enabled = localStorage.getItem(DECORATIVE_MOTION_STORAGE_KEY) !== 'off'; } catch {}
    setDecorativeMotion(enabled, { persist: false });
}

initializeDecorativeMotion();

function getDefaultSaleGridColumns() {
    return window.matchMedia('(max-width: 767px)').matches ? 2 : 3;
}

function updateSaleGridColumnButtons(columns) {
    document.querySelectorAll('[data-sale-columns]').forEach(button => {
        const isActive = Number(button.dataset.saleColumns) === Number(columns);
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
}

function setSaleGridColumns(columns, options = {}) {
    const normalizedColumns = [2, 3].includes(Number(columns)) ? Number(columns) : getDefaultSaleGridColumns();
    const grid = document.getElementById('pos-products-grid');
    if (grid) grid.dataset.columns = String(normalizedColumns);
    if (grid) applyProductOrderToSalesGrid();
    updateSaleGridColumnButtons(normalizedColumns);
    if (options.persist === false) return;
    try {
        localStorage.setItem(SALE_GRID_COLUMNS_STORAGE_KEY, String(normalizedColumns));
    } catch (error) {
        console.warn('تعذر حفظ عدد أعمدة عرض المنتجات على هذا الجهاز.', error);
    }
}

function initializeSaleGridColumns() {
    let storedColumns = 0;
    try {
        storedColumns = Number(localStorage.getItem(SALE_GRID_COLUMNS_STORAGE_KEY));
    } catch (error) {
        console.warn('تعذر قراءة عدد أعمدة عرض المنتجات المحفوظ.', error);
    }
    setSaleGridColumns([2, 3].includes(storedColumns) ? storedColumns : getDefaultSaleGridColumns(), { persist: false });
}

// ==========================================
// 1. المظهر
// ==========================================
let isLightMode = true;
function toggleTheme() {
    isLightMode = !isLightMode;
    document.body.classList.toggle('light-mode', isLightMode);
    document.getElementById('themeToggleBtn').innerHTML = isLightMode ? '<i class="fas fa-sun"></i> المظهر: نهاري (أساسي)' : '<i class="fas fa-moon"></i> المظهر: ليلي';
}

// ==========================================
// 2. التحكم بالنوافذ والتنقل
// ==========================================
function switchTab(tabId, navElement) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
    document.getElementById(tabId).classList.add('active');
    if(navElement) navElement.classList.add('active');
    if (tabId === 'tab-customers') renderCustomers();
    if (tabId === 'tab-settlements') renderSettlementsTab();
    if (tabId === 'tab-settings') checkForAppUpdate(true);
    if (navigator.onLine && (tabId === 'tab-customers' || tabId === 'tab-settlements')) {
        refreshSharedDataFromServer(true);
    }
    requestAnimationFrame(() => updateTabScrollRail(tabId));
}

function updateTabScrollRail(tabOrId) {
    const tab = typeof tabOrId === 'string' ? document.getElementById(tabOrId) : tabOrId;
    if (!tab) return;
    const rail = tab.querySelector(':scope > .tab-scroll-rail') ||
        (tab.id === 'settlementCustomerResults' ? tab.parentElement?.querySelector('.tab-scroll-rail') : null);
    const thumb = rail?.querySelector('.tab-scroll-thumb');
    if (!rail || !thumb) return;
    const maximumScroll = Math.max(0, tab.scrollHeight - tab.clientHeight);
    rail.classList.toggle('tab-scroll-rail-hidden', maximumScroll <= 1);
    if (maximumScroll <= 1) return;
    const railHeight = rail.clientHeight;
    const thumbHeight = Math.min(railHeight, Math.max(58, Math.round(railHeight * (tab.clientHeight / tab.scrollHeight))));
    const maximumThumbTop = Math.max(0, railHeight - thumbHeight);
    const thumbTop = maximumThumbTop * (tab.scrollTop / maximumScroll);
    thumb.style.height = `${thumbHeight}px`;
    thumb.style.transform = `translateY(${thumbTop}px)`;
}

function initializeTabScrollRails() {
    document.querySelectorAll('.tab-scroll-rail').forEach(rail => {
        const tab = document.getElementById(rail.dataset.scrollTarget);
        const thumb = rail.querySelector('.tab-scroll-thumb');
        if (!tab || !thumb) return;
        let dragState = null;

        tab.addEventListener('scroll', () => updateTabScrollRail(tab), { passive: true });
        rail.addEventListener('pointerdown', event => {
            if (event.target === thumb) return;
            event.preventDefault();
            const railRect = rail.getBoundingClientRect();
            const thumbHeight = thumb.getBoundingClientRect().height;
            const maximumThumbTop = Math.max(1, railRect.height - thumbHeight);
            const requestedTop = Math.min(maximumThumbTop, Math.max(0, event.clientY - railRect.top - thumbHeight / 2));
            const maximumScroll = Math.max(0, tab.scrollHeight - tab.clientHeight);
            tab.scrollTo({ top: maximumScroll * (requestedTop / maximumThumbTop), behavior: 'smooth' });
        });
        thumb.addEventListener('pointerdown', event => {
            event.preventDefault();
            event.stopPropagation();
            thumb.setPointerCapture(event.pointerId);
            dragState = { pointerId: event.pointerId, startY: event.clientY, startScrollTop: tab.scrollTop };
        });
        thumb.addEventListener('pointermove', event => {
            if (!dragState || dragState.pointerId !== event.pointerId) return;
            event.preventDefault();
            const railHeight = rail.clientHeight;
            const thumbHeight = thumb.getBoundingClientRect().height;
            const maximumThumbTop = Math.max(1, railHeight - thumbHeight);
            const maximumScroll = Math.max(0, tab.scrollHeight - tab.clientHeight);
            tab.scrollTop = Math.min(maximumScroll, Math.max(0,
                dragState.startScrollTop + ((event.clientY - dragState.startY) / maximumThumbTop) * maximumScroll
            ));
        });
        const finishDrag = event => {
            if (!dragState || dragState.pointerId !== event.pointerId) return;
            dragState = null;
            if (thumb.hasPointerCapture(event.pointerId)) thumb.releasePointerCapture(event.pointerId);
        };
        thumb.addEventListener('pointerup', finishDrag);
        thumb.addEventListener('pointercancel', finishDrag);
    });
    window.addEventListener('resize', () => {
        document.querySelectorAll('.tab-content.active').forEach(updateTabScrollRail);
        updateTabScrollRail('settlementCustomerResults');
    });
    requestAnimationFrame(() => {
        document.querySelectorAll('.tab-content.active').forEach(updateTabScrollRail);
    });
}

initializeTabScrollRails();
function triggerFlip(btn, callback) {
    if (btn.classList.contains('nav-item')) {
        btn.classList.add('flip-animate');
        if (callback) callback();
        setTimeout(() => btn.classList.remove('flip-animate'), 420);
        return;
    }
    btn.classList.add('flip-animate');
    setTimeout(() => { btn.classList.remove('flip-animate'); if(callback) callback(); }, 400);
}
function openModal(id) { document.getElementById(id).style.display = 'flex'; }
function closeModal(id) {
    if (id === 'addProductModal') {
        productImageUploadSequence++;
        cleanupTemporaryProductImage();
    }
    document.getElementById(id).style.display = 'none';
}

// ==========================================
// 3. إدارة الفئات
// ==========================================
async function saveCategory() {
    let name = document.getElementById('newCategoryName').value;
    if(!name) { customAlert('يرجى إدخال اسم الفئة'); return; }
    const category = { localId: createLocalId('category'), id: Date.now(), name: name, updatedAt: Date.now() };
    db.categories.push(category);
    try {
        await saveAppDataAndQueueOperation('category', category.id, 'create', category);
        syncChangesIfOnline();
    } catch (error) {
        db.categories = db.categories.filter(item => item.id !== category.id);
        customAlert('تعذر حفظ الفئة محليًا.');
        return;
    }
    document.getElementById('newCategoryName').value = '';
    renderCategories();
}

async function deleteCategory(id) {
    const category = db.categories.find(c => c.id === id);
    if (!category) return;
    const previousCategories = JSON.parse(JSON.stringify(db.categories));
    const previousCategoryFilter = activeCategoryFilter;
    db.categories = db.categories.filter(c => c.id !== id);
    if(activeCategoryFilter !== 'الكل' && !db.categories.find(c => c.name === activeCategoryFilter)) {
        activeCategoryFilter = 'الكل';
    }
    try {
        await saveAppDataAndQueueOperation('category', category.id, 'delete', category);
        syncChangesIfOnline();
    } catch (error) {
        db.categories = previousCategories;
        activeCategoryFilter = previousCategoryFilter;
        customAlert('تعذر حفظ حذف الفئة محليًا.');
        return;
    }
    renderCategories();
    renderProducts();
}

function editCategory(id) {
    const cat = db.categories.find(c => c.id == id);
    if (!cat) return;
    customPrompt('تعديل اسم الفئة:', cat.name, async function(newVal) {
        if (!newVal) return;
        const previousName = cat.name;
        const previousUpdatedAt = cat.updatedAt;
        cat.localId = cat.localId || createLocalId('category');
        if (activeCategoryFilter === previousName) activeCategoryFilter = newVal;
        cat.name = newVal;
        cat.updatedAt = Date.now();
        try {
            await saveAppDataAndQueueOperation('category', cat.id, 'update', cat);
            syncChangesIfOnline();
        } catch (error) {
            cat.name = previousName;
            cat.updatedAt = previousUpdatedAt;
            if (activeCategoryFilter === newVal) activeCategoryFilter = previousName;
            customAlert('تعذر حفظ تعديل الفئة محليًا.');
            return;
        }
        renderCategories();
        renderProducts();
    });
}

const DEFAULT_PRODUCTS_ADMIN_CODE_HASH = '6e65014740d620571badde6674b583f9dcca2caad9f3ed17b8aede12d46815de';
const PRODUCTS_ADMIN_CODE_STORAGE_KEY = 'pos_products_admin_code';
const PRODUCTS_ADMIN_CODE_HASH_STORAGE_KEY = 'pos_products_admin_code_hash';
const DEFAULT_APP_LOCK_CODE = '121';
const APP_LOCK_STORAGE_KEY = 'pos_app_locked';
const APP_LOCK_CODE_STORAGE_KEY = 'pos_app_lock_code';
let productsAdminNavElement = null;

async function hashProductsAdminCode(value) {
    if (!globalThis.crypto || !crypto.subtle) throw new Error('Secure hashing is unavailable');
    const bytes = new TextEncoder().encode(String(value || ''));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function getProductsAdminCodeHash() {
    const storedHash = String(localStorage.getItem(PRODUCTS_ADMIN_CODE_HASH_STORAGE_KEY) || '').trim().toLowerCase();
    if (/^[a-f0-9]{64}$/.test(storedHash)) return storedHash;

    const legacyCode = String(localStorage.getItem(PRODUCTS_ADMIN_CODE_STORAGE_KEY) || '').trim();
    if (/^\d{6}$/.test(legacyCode)) {
        const migratedHash = await hashProductsAdminCode(legacyCode);
        localStorage.setItem(PRODUCTS_ADMIN_CODE_HASH_STORAGE_KEY, migratedHash);
        localStorage.removeItem(PRODUCTS_ADMIN_CODE_STORAGE_KEY);
        return migratedHash;
    }
    return DEFAULT_PRODUCTS_ADMIN_CODE_HASH;
}

async function verifyProductsAdminCode(value) {
    const candidate = String(value || '').trim();
    if (!/^\d{6}$/.test(candidate)) return false;
    return await hashProductsAdminCode(candidate) === await getProductsAdminCodeHash();
}

function changeProductsAdminCode() {
    customPrompt('أدخل الرمز الجديد المكوّن من 6 أرقام:', '', value => {
        const newCode = String(value || '').trim();
        if (!/^\d{6}$/.test(newCode)) {
            customAlert('يجب أن يتكون رمز المنتجات من 6 أرقام.');
            return;
        }
        customPrompt('أعد إدخال الرمز الجديد للتأكيد:', '', async confirmation => {
            if (String(confirmation || '').trim() !== newCode) {
                customAlert('الرمزان غير متطابقين. لم يتم تغيير الرمز.');
                return;
            }
            try {
                const previousHash = await getProductsAdminCodeHash();
                const productsAdminCodeHash = await hashProductsAdminCode(newCode);
                localStorage.setItem(PRODUCTS_ADMIN_CODE_HASH_STORAGE_KEY, productsAdminCodeHash);
                localStorage.removeItem(PRODUCTS_ADMIN_CODE_STORAGE_KEY);
                try {
                    await saveAppDataAndQueueOperation(
                        'appSettings',
                        'products-admin-code',
                        'upsert',
                        { productsAdminCodeHash }
                    );
                    syncChangesIfOnline();
                } catch (error) {
                    localStorage.setItem(PRODUCTS_ADMIN_CODE_HASH_STORAGE_KEY, previousHash);
                    customAlert('تعذر حفظ رمز إدارة المنتجات. بقي الرمز السابق فعالاً.');
                    return;
                }
                customAlert(navigator.onLine
                    ? 'تم تغيير رمز إدارة المنتجات وسيصل إلى جميع الأجهزة.'
                    : 'تم تغيير الرمز محلياً، وسيصل إلى جميع الأجهزة عند رجوع الإنترنت.');
            } catch (error) {
                customAlert('تعذر تأمين رمز إدارة المنتجات على هذا الجهاز.');
            }
        });
    });
}

function getApplicationLockCode() {
    return localStorage.getItem(APP_LOCK_CODE_STORAGE_KEY) || DEFAULT_APP_LOCK_CODE;
}

function showApplicationLock() {
    const modal = document.getElementById('applicationLockModal');
    const input = document.getElementById('applicationUnlockCode');
    const error = document.getElementById('applicationUnlockError');
    modal.style.display = 'flex';
    input.value = '';
    error.textContent = '';
    setTimeout(() => input.focus(), 100);
}

function lockApplication() {
    const salesNavElement = document.querySelectorAll('.nav-item')[0];
    switchTab('tab-pos', salesNavElement);
    localStorage.setItem(APP_LOCK_STORAGE_KEY, '1');
    document.querySelectorAll('.modal').forEach(modal => {
        if (modal.id !== 'applicationLockModal') modal.style.display = 'none';
    });
    showApplicationLock();
}

function unlockApplication() {
    const input = document.getElementById('applicationUnlockCode');
    const error = document.getElementById('applicationUnlockError');
    const card = document.getElementById('applicationLockCard');
    if (input.value === getApplicationLockCode()) {
        localStorage.removeItem(APP_LOCK_STORAGE_KEY);
        document.getElementById('applicationLockModal').style.display = 'none';
        input.value = '';
        error.textContent = '';
        return;
    }
    error.textContent = 'الرمز غير صحيح، حاول مرة أخرى.';
    input.value = '';
    card.classList.remove('unlock-error');
    void card.offsetWidth;
    card.classList.add('unlock-error');
    input.focus();
}

function changeApplicationLockCode() {
    customPrompt('أدخل رمزًا محليًا جديدًا من 3 أرقام:', '', value => {
        const newCode = String(value || '').trim();
        if (!/^\d{3}$/.test(newCode)) {
            customAlert('يجب أن يتكون الرمز المحلي من 3 أرقام.');
            return;
        }
        localStorage.setItem(APP_LOCK_CODE_STORAGE_KEY, newCode);
        customAlert('تم تغيير رمز قفل التطبيق بنجاح.');
    });
}

document.getElementById('applicationUnlockCode').addEventListener('keydown', event => {
    if (event.key === 'Enter') unlockApplication();
});

if (localStorage.getItem(APP_LOCK_STORAGE_KEY) === '1') showApplicationLock();

function requestProductsAdminAccess(navElement) {
    productsAdminNavElement = navElement;
    const modal = document.getElementById('productsAdminModal');
    const card = document.getElementById('productsAdminCard');
    const input = document.getElementById('productsAdminCode');
    document.getElementById('productsAdminError').textContent = '';
    input.value = '';
    card.classList.remove('admin-code-error');
    modal.style.display = 'flex';
    setTimeout(() => input.focus(), 250);
}

function closeProductsAdminAccess() {
    document.getElementById('productsAdminModal').style.display = 'none';
    document.getElementById('productsAdminCode').value = '';
    document.getElementById('productsAdminError').textContent = '';
    productsAdminNavElement = null;
}

async function confirmProductsAdminAccess() {
    const input = document.getElementById('productsAdminCode');
    const error = document.getElementById('productsAdminError');
    const card = document.getElementById('productsAdminCard');
    if (await verifyProductsAdminCode(input.value)) {
        const navElement = productsAdminNavElement;
        closeProductsAdminAccess();
        switchTab('tab-products', navElement);
        return;
    }
    error.textContent = 'الرمز غير صحيح، حاول مرة أخرى.';
    input.value = '';
    card.classList.remove('admin-code-error');
    void card.offsetWidth;
    card.classList.add('admin-code-error');
    input.focus();
}

document.getElementById('productsAdminCode').addEventListener('keydown', event => {
    if (event.key === 'Enter') confirmProductsAdminAccess();
});
document.getElementById('productsAdminCode').addEventListener('input', event => {
    event.target.value = event.target.value.replace(/\D/g, '').slice(0, 6);
});

document.getElementById('tab-products').addEventListener('wheel', event => {
    const productsTab = event.currentTarget;
    if (!productsTab.classList.contains('active') || Math.abs(event.deltaY) < 1) return;
    event.preventDefault();
    productsTab.scrollBy({ top: event.deltaY * 0.65, behavior: 'auto' });
}, { passive: false });

function filterProducts(category, element) {
    activeCategoryFilter = category;
    document.querySelectorAll('#pos-categories-pills .pill').forEach(p => p.classList.remove('active'));
    if(element) element.classList.add('active');
    renderProducts();
}

function getOrderedCategories() {
    return [...db.categories].sort((first, second) => {
        const firstOrder = Number(first.updatedAt || first.id || 0);
        const secondOrder = Number(second.updatedAt || second.id || 0);
        if (secondOrder !== firstOrder) return secondOrder - firstOrder;
        return String(first.name || '').localeCompare(String(second.name || ''), 'ar');
    });
}

function renderCategories() {
    const listModal = document.getElementById('categories-list-modal');
    listModal.innerHTML = '';
    if(db.categories.length === 0) {
        listModal.innerHTML = '<p style="text-align:center; color:var(--text-muted);">لا توجد فئات.</p>';
    } else {
        let listHtml = '';
        getOrderedCategories().forEach(c => {
            listHtml += `
                <div class="category-row">
                    <strong>${c.name}</strong>
                    <div class="action-btns" style="margin:0;">
                        <button class="btn-3d btn-blue" style="padding:6px 12px;" onclick="triggerFlip(this, () => editCategory(${c.id}))"><i class="fas fa-pen"></i></button>
                        <button class="btn-3d btn-red" style="padding:6px 12px;" onclick="triggerFlip(this, () => deleteCategory(${c.id}))"><i class="fas fa-trash"></i></button>
                    </div>
                </div>`;
        });
        listModal.innerHTML = listHtml;
    }

    const select = document.getElementById('newProdCategory');
    let selectHtml = '<option value="">اختر الفئة...</option>';
    getOrderedCategories().forEach(c => { selectHtml += `<option value="${c.name}">${c.name}</option>`; });
    select.innerHTML = selectHtml;

    const pills = document.getElementById('pos-categories-pills');
    let pillsHtml = `<div class="pill ${activeCategoryFilter === 'الكل' ? 'active' : ''}" onclick="filterProducts('الكل', this)">الكل</div>`;
    getOrderedCategories().forEach(c => {
        pillsHtml += `<div class="pill ${activeCategoryFilter === c.name ? 'active' : ''}" onclick="filterProducts('${c.name}', this)">${c.name}</div>`; 
    });
    pills.innerHTML = pillsHtml;
}

// ==========================================
// 4. إدارة المنتجات 
// ==========================================
let currentUploadImage = null; // الصورة الأصلية
let selectedProductImageFile = null;
let currentPreviewObjectUrl = '';
let tempProductImageUrl = '';
let tempProductImageId = null;
let tempProductStorageId = '';
let tempProductThumbUrl = '';
let tempProductMediumUrl = '';
let tempProductDeleteUrl = '';
let isProductImageUploading = false;
let productImageUploadFailed = false;
let productImageUploadSequence = 0;
let imgScale = 1;
let imgPanX = 0;
let imgPanY = 0;

const PRODUCT_IMAGE_PLACEHOLDER = 'https://placehold.co/400x400/2a2a2a/ffffff/png?text=No+Image';
// Cards are rendered far below this size. Keeping a 640px source preserves
// sharpness on tablets while reducing upload, download and cache traffic.
const PRODUCT_IMAGE_MAX_DIMENSION = 640;
const PRODUCT_IMAGE_WEBP_QUALITY = 0.80;

function getProductImageUrl(product) {
    let imageUrl = product.thumbUrl && typeof product.thumbUrl === 'string' && !product.thumbUrl.startsWith('data:')
        ? product.thumbUrl
        : product.imageUrl && typeof product.imageUrl === 'string' && !product.imageUrl.startsWith('data:')
            ? product.imageUrl
            : '';
    return imageUrl || PRODUCT_IMAGE_PLACEHOLDER;
}

function getProductMediumImageUrl(product) {
    let imageUrl = product.mediumUrl && typeof product.mediumUrl === 'string' && !product.mediumUrl.startsWith('data:')
        ? product.mediumUrl
        : product.imageUrl && typeof product.imageUrl === 'string' && !product.imageUrl.startsWith('data:')
            ? product.imageUrl
        : '';
    return imageUrl || PRODUCT_IMAGE_PLACEHOLDER;
}

function getProductImageTransformStyle(product) {
    const scale = Math.min(5, Math.max(1, Number(product && product.imageScale) || 1));
    const panX = Number.isFinite(Number(product && product.imagePanX)) ? Number(product.imagePanX) : 0;
    const panY = Number.isFinite(Number(product && product.imagePanY)) ? Number(product.imagePanY) : 0;
    return `transform:translate(${panX}%, ${panY}%) scale(${scale});transform-origin:center center;`;
}

function setProductImageUploadStatus(message, isError = false) {
    let status = document.getElementById('productImageUploadStatus');
    status.textContent = message;
    status.style.display = message ? 'block' : 'none';
    status.style.color = isError ? '#dc3545' : 'var(--text-muted)';
}

function setProductSaveDisabled(disabled) {
    let button = document.getElementById('saveProductBtn');
    button.disabled = disabled;
    button.style.opacity = disabled ? '0.6' : '';
    button.style.cursor = disabled ? 'not-allowed' : '';
}

function canvasToBlob(canvas, type, quality) {
    return new Promise(resolve => canvas.toBlob(resolve, type, quality));
}

async function cleanupUnusedProductImage(storageId) {
    if (!storageId || !globalThis.CONVEX_URL || !globalThis.convex || !convex.ConvexHttpClient) return false;
    try {
        const client = new convex.ConvexHttpClient(globalThis.CONVEX_URL);
        return await client.mutation(convex.anyApi.files.deleteUnusedProductImage, { storageId });
    } catch (error) {
        console.warn('تعذر تنظيف صورة غير مستخدمة.', error);
        return false;
    }
}

function cleanupTemporaryProductImage() {
    const storageId = tempProductStorageId;
    if (!storageId) return;
    const editId = document.getElementById('editProdId').value;
    const persistedProduct = editId ? db.products.find(product => product.id == editId) : null;
    tempProductStorageId = '';
    if (!persistedProduct || persistedProduct.storageId !== storageId) {
        cleanupUnusedProductImage(storageId);
    }
}

async function optimizeProductImage(file) {
    if (!file || !String(file.type || '').startsWith('image/')) {
        throw new Error('الملف المختار ليس صورة صالحة.');
    }

    const objectUrl = URL.createObjectURL(file);
    try {
        const image = await new Promise((resolve, reject) => {
            const source = new Image();
            source.onload = () => resolve(source);
            source.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة.'));
            source.src = objectUrl;
        });
        const largestDimension = Math.max(image.naturalWidth, image.naturalHeight);
        const scale = Math.min(1, PRODUCT_IMAGE_MAX_DIMENSION / largestDimension);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('تعذر تجهيز الصورة للرفع.');
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = 'high';
        context.drawImage(image, 0, 0, canvas.width, canvas.height);

        let optimized = await canvasToBlob(canvas, 'image/webp', PRODUCT_IMAGE_WEBP_QUALITY);
        if (!optimized) optimized = await canvasToBlob(canvas, 'image/jpeg', 0.9);
        if (!optimized) throw new Error('تعذر ضغط الصورة.');
        return optimized;
    } finally {
        URL.revokeObjectURL(objectUrl);
    }
}

async function uploadProductImageToConvex(file, uploadSequence) {
    if (!globalThis.CONVEX_URL || !globalThis.convex || !convex.ConvexHttpClient) {
        throw new Error('خدمة مزامنة الصور غير مهيأة.');
    }

    const optimizedImage = await optimizeProductImage(file);
    if (uploadSequence !== productImageUploadSequence) return;

    const client = new convex.ConvexHttpClient(globalThis.CONVEX_URL);
    const filesApi = convex.anyApi.files;
    const uploadUrl = await client.mutation(filesApi.generateProductImageUploadUrl, {});
    const response = await fetch(uploadUrl, {
        method: 'POST',
        headers: { 'Content-Type': optimizedImage.type || 'image/webp' },
        body: optimizedImage
    });
    if (!response.ok) throw new Error('رفضت خدمة التخزين رفع الصورة.');

    const result = await response.json();
    if (!result || !result.storageId) throw new Error('لم تُرجع خدمة التخزين معرّف الصورة.');
    if (uploadSequence !== productImageUploadSequence) {
        cleanupUnusedProductImage(String(result.storageId));
        return;
    }
    tempProductStorageId = String(result.storageId);
    const imageUrl = await client.query(filesApi.getProductImageUrl, { storageId: result.storageId });
    if (!imageUrl) throw new Error('تعذر إنشاء رابط الصورة.');
    if (uploadSequence !== productImageUploadSequence) {
        cleanupUnusedProductImage(tempProductStorageId);
        tempProductStorageId = '';
        return;
    }

    tempProductImageId = null;
    tempProductImageUrl = imageUrl;
    tempProductThumbUrl = imageUrl;
    tempProductMediumUrl = imageUrl;
    tempProductDeleteUrl = '';
}

function clearProductImagePreviewObjectUrl() {
    if (currentPreviewObjectUrl) {
        URL.revokeObjectURL(currentPreviewObjectUrl);
        currentPreviewObjectUrl = '';
    }
}

document.getElementById('newProdImg').addEventListener('change', async function(e) {
    let file = e.target.files[0];
    if(file) {
        let uploadSequence = ++productImageUploadSequence;
        cleanupUnusedProductImage(tempProductStorageId);
        clearProductImagePreviewObjectUrl();
        selectedProductImageFile = file;
        tempProductImageUrl = '';
        tempProductImageId = null;
        tempProductStorageId = '';
        tempProductThumbUrl = '';
        tempProductMediumUrl = '';
        tempProductDeleteUrl = '';
        isProductImageUploading = true;
        productImageUploadFailed = false;
        setProductSaveDisabled(true);
        setProductImageUploadStatus('جاري تحسين ورفع الصورة');
        currentPreviewObjectUrl = URL.createObjectURL(file);
        let img = new Image();
        img.onload = function() {
            currentUploadImage = img;
            imgScale = 1;
            imgPanX = 0;
            imgPanY = 0;
            document.getElementById('imageZoomContainer').style.display = 'flex';
            document.getElementById('imgZoomSlider').value = 1;
            updateImagePreview();
        };
        img.src = currentPreviewObjectUrl;

        try {
            await uploadProductImageToConvex(file, uploadSequence);
            if (uploadSequence !== productImageUploadSequence) return;
            setProductImageUploadStatus('تم رفع الصورة بنجاح');
        } catch (error) {
            if (uploadSequence !== productImageUploadSequence) return;
            productImageUploadFailed = true;
            cleanupUnusedProductImage(tempProductStorageId);
            tempProductImageUrl = '';
            tempProductImageId = null;
            tempProductStorageId = '';
            tempProductThumbUrl = '';
            tempProductMediumUrl = '';
            tempProductDeleteUrl = '';
            document.getElementById('newProdImg').value = '';
            setProductImageUploadStatus(`فشل رفع الصورة: ${error.message}`, true);
            customAlert(`فشل رفع الصورة: ${error.message}`);
        } finally {
            if (uploadSequence === productImageUploadSequence) {
                isProductImageUploading = false;
                setProductSaveDisabled(false);
            }
        }
    }
});

let isDraggingImg = false;
let startDragX = 0, startDragY = 0;

function updateImagePreview() {
    if(!currentUploadImage) return;
    let preview = document.getElementById('prodImgPreview');
    let baseScale = Math.max(100 / currentUploadImage.width, 100 / currentUploadImage.height);
    
    let finalWidth = currentUploadImage.width * baseScale * imgScale;
    let finalHeight = currentUploadImage.height * baseScale * imgScale;
    
    let maxPanX = Math.max(0, (finalWidth - 100) / 2);
    let maxPanY = Math.max(0, (finalHeight - 100) / 2);
    if(imgPanX > maxPanX) imgPanX = maxPanX;
    if(imgPanX < -maxPanX) imgPanX = -maxPanX;
    if(imgPanY > maxPanY) imgPanY = maxPanY;
    if(imgPanY < -maxPanY) imgPanY = -maxPanY;

    preview.innerHTML = `<img src="${currentUploadImage.src}" style="position: absolute; width: ${finalWidth}px; height: ${finalHeight}px; transform: translate(${imgPanX}px, ${imgPanY}px); max-width: none; pointer-events: none;">`;
}

document.getElementById('imgZoomSlider').addEventListener('input', (e) => {
    imgScale = parseFloat(e.target.value);
    updateImagePreview();
});

function adjustZoom(amt) {
    let s = document.getElementById('imgZoomSlider');
    let v = parseFloat(s.value) + amt;
    if(v < 1) v = 1;
    if(v > 5) v = 5;
    s.value = v;
    imgScale = v;
    updateImagePreview();
}

let previewBox = document.getElementById('prodImgPreview');
function startDrag(clientX, clientY) {
    if(!currentUploadImage) return;
    isDraggingImg = true;
    startDragX = clientX - imgPanX;
    startDragY = clientY - imgPanY;
}
function doDrag(clientX, clientY) {
    if(!isDraggingImg) return;
    imgPanX = clientX - startDragX;
    imgPanY = clientY - startDragY;
    updateImagePreview();
}
function endDrag() { isDraggingImg = false; }

previewBox.addEventListener('mousedown', e => startDrag(e.clientX, e.clientY));
document.addEventListener('mousemove', e => doDrag(e.clientX, e.clientY));
document.addEventListener('mouseup', endDrag);

previewBox.addEventListener('touchstart', e => {
    if(currentUploadImage && e.touches.length === 1) {
        startDrag(e.touches[0].clientX, e.touches[0].clientY);
        e.preventDefault(); 
    }
}, {passive: false});
function preventAppZoom(event) {
    if (event.cancelable) event.preventDefault();
}

// WebKit can dispatch pinch gestures even when the viewport disallows zoom.
document.addEventListener('gesturestart', preventAppZoom, { passive: false });
document.addEventListener('gesturechange', preventAppZoom, { passive: false });
document.addEventListener('touchmove', e => {
    if (e.touches.length > 1) {
        endDrag();
        preventAppZoom(e);
        return;
    }
    if(isDraggingImg && e.touches.length === 1) {
        doDrag(e.touches[0].clientX, e.touches[0].clientY);
    }
}, {passive: false});
document.addEventListener('touchend', endDrag);

let productEditBase = null;

function openAddProductModal() {
    productEditBase = null;
    productImageUploadSequence++;
    clearProductImagePreviewObjectUrl();
    currentUploadImage = null;
    selectedProductImageFile = null;
    imgScale = 1;
    imgPanX = 0;
    imgPanY = 0;
    document.getElementById('imageZoomContainer').style.display = 'none';
    document.getElementById('productModalTitle').innerText = 'إضافة منتج';
    document.getElementById('editProdId').value = '';
    document.getElementById('newProdName').value = '';
    document.getElementById('newProdPrice').value = '';
    document.getElementById('newProdCategory').value = '';
    document.getElementById('newProdAllowHalfCarton').checked = false;
    tempProductImageUrl = '';
    tempProductImageId = null;
    tempProductStorageId = '';
    tempProductThumbUrl = '';
    tempProductMediumUrl = '';
    tempProductDeleteUrl = '';
    isProductImageUploading = false;
    productImageUploadFailed = false;
    setProductSaveDisabled(false);
    setProductImageUploadStatus('');
    document.getElementById('newProdImg').value = '';
    document.getElementById('prodImgPreview').innerHTML = '<i class="fas fa-camera"></i>';
    openModal('addProductModal');
}

function openEditProduct(id) {
    productImageUploadSequence++;
    clearProductImagePreviewObjectUrl();
    currentUploadImage = null;
    selectedProductImageFile = null;
    document.getElementById('imageZoomContainer').style.display = 'none';
    let p = db.products.find(x => x.id == id);
    if (!p) return;
    productEditBase = JSON.parse(JSON.stringify(p));
    document.getElementById('productModalTitle').innerText = 'تعديل منتج';
    document.getElementById('editProdId').value = p.id;
    document.getElementById('newProdName').value = p.name;
    document.getElementById('newProdPrice').value = p.price;
    document.getElementById('newProdCategory').value = p.category || '';
    document.getElementById('newProdAllowHalfCarton').checked = p.allowHalfCarton === true;
    
    tempProductImageUrl = p.imageUrl || '';
    tempProductImageId = p.imageId || null;
    tempProductStorageId = p.storageId || '';
    tempProductThumbUrl = p.thumbUrl || '';
    tempProductMediumUrl = p.mediumUrl || '';
    tempProductDeleteUrl = p.deleteUrl || '';
    isProductImageUploading = false;
    productImageUploadFailed = false;
    setProductSaveDisabled(false);
    setProductImageUploadStatus('');
    document.getElementById('newProdImg').value = '';
    if(tempProductImageUrl) {
        imgScale = Math.min(5, Math.max(1, Number(p.imageScale) || 1));
        imgPanX = Number.isFinite(Number(p.imagePanX)) ? Number(p.imagePanX) : 0;
        imgPanY = Number.isFinite(Number(p.imagePanY)) ? Number(p.imagePanY) : 0;
        let img = new Image();
        img.onload = function() {
            currentUploadImage = img;
            document.getElementById('imageZoomContainer').style.display = 'flex';
            document.getElementById('imgZoomSlider').value = imgScale;
            updateImagePreview();
        };
        img.src = getProductMediumImageUrl(p);
    } else {
        document.getElementById('prodImgPreview').innerHTML = '<i class="fas fa-camera"></i>';
    }
    openModal('addProductModal');
}

async function saveProduct() {
    let name = document.getElementById('newProdName').value;
    let price = parseFloat(document.getElementById('newProdPrice').value);
    let category = document.getElementById('newProdCategory').value;
    let allowHalfCarton = document.getElementById('newProdAllowHalfCarton').checked;
    let editId = document.getElementById('editProdId').value;

    if(!name || isNaN(price)) { customAlert('يرجى إدخال اسم وسعر المنتج بشكل صحيح.'); return; }
    if(isProductImageUploading) { customAlert('يرجى انتظار اكتمال رفع الصورة.'); return; }
    if(productImageUploadFailed) { customAlert('تعذر حفظ المنتج لأن رفع الصورة فشل. يرجى اختيار الصورة من جديد.'); return; }
    
    if(editId) {
        let p = db.products.find(x => x.id == editId);
        if (!p) { customAlert('المنتج لم يعد موجوداً بعد المزامنة.'); return; }
        const previousProduct = JSON.parse(JSON.stringify(p));
        const previousCartItem = db.cart.find(x => x.id == editId);
        const previousCartItemData = previousCartItem ? JSON.parse(JSON.stringify(previousCartItem)) : null;
        p.localId = p.localId || createLocalId('product');
        p.name = name;
        p.price = price;
        p.category = category;
        p.allowHalfCarton = allowHalfCarton;
        p.imageUrl = tempProductImageUrl;
        p.imageId = tempProductImageId;
        p.storageId = tempProductStorageId;
        p.thumbUrl = tempProductThumbUrl;
        p.mediumUrl = tempProductMediumUrl;
        p.deleteUrl = tempProductDeleteUrl;
        p.imageScale = imgScale;
        p.imagePanX = imgPanX;
        p.imagePanY = imgPanY;
        p.isDeleted = false;
        p.updatedAt = Date.now();
        delete p.img;
        const fields = ['name','price','category','allowHalfCarton','imageUrl','imageId','storageId','thumbUrl','mediumUrl','deleteUrl','imageScale','imagePanX','imagePanY'];
        const before = normalizeProductForConvex(productEditBase?.localId === p.localId ? productEditBase : previousProduct);
        const after = normalizeProductForConvex(p);
        const changedFields = fields.filter(field => before[field] !== after[field]);
        const imageFields = ['imageUrl','imageId','storageId','thumbUrl','mediumUrl','deleteUrl','imageScale','imagePanX','imagePanY'];
        if (changedFields.some(field => imageFields.includes(field))) imageFields.forEach(field => { if (!changedFields.includes(field)) changedFields.push(field); });
        fields.filter(field => !changedFields.includes(field)).forEach(field => {
            if (Object.prototype.hasOwnProperty.call(previousProduct, field)) p[field] = previousProduct[field];
            else delete p[field];
        });
        
        let c = db.cart.find(x => x.id == editId);
        if(c) {
            c.name = p.name;
            c.price = p.price;
            c.allowHalfCarton = p.allowHalfCarton;
            if (!p.allowHalfCarton) {
                c.halfDecrementEnabled = false;
                c.isHalfCarton = false;
            }
            updateCartUI();
        }

        try {
            await saveProductAndQueueOperation(p, 'update', changedFields);
            syncChangesIfOnline();
        } catch (error) {
            Object.assign(p, previousProduct);
            if (previousCartItem && previousCartItemData) Object.assign(previousCartItem, previousCartItemData);
            customAlert('تعذر حفظ تعديل المنتج محليًا.');
            return;
        }
        
        customAlert('تم تعديل المنتج بنجاح!');
    } else {
        let product = {
            localId: createLocalId('product'),
            id: Date.now(),
            name: name,
            price: price,
            category: category,
            allowHalfCarton: allowHalfCarton,
            imageUrl: tempProductImageUrl,
            imageId: tempProductImageId,
            storageId: tempProductStorageId,
            thumbUrl: tempProductThumbUrl,
            mediumUrl: tempProductMediumUrl,
            deleteUrl: tempProductDeleteUrl,
            imageScale: imgScale,
            imagePanX: imgPanX,
            imagePanY: imgPanY,
            isDeleted: false,
            updatedAt: Date.now()
        };
        db.products.push(product);
        try {
            await saveProductAndQueueOperation(product, 'create');
            syncChangesIfOnline();
        } catch (error) {
            db.products = db.products.filter(item => item.id !== product.id);
            customAlert('تعذر حفظ المنتج محليًا.');
            return;
        }
        customAlert('تم إضافة المنتج بنجاح!');
    }
    
    clearProductImagePreviewObjectUrl();
    selectedProductImageFile = null;
    currentUploadImage = null;
    tempProductStorageId = '';
    renderProducts(); closeModal('addProductModal');
}

async function deleteProduct(id) {
    const product = db.products.find(p => p.id == id);
    if (!product) return;
    customConfirm(`هل أنت متأكد من حذف المنتج «${product.name}»؟`, () => confirmDeleteProduct(id));
}

async function confirmDeleteProduct(id) {
    const product = db.products.find(p => p.id == id);
    if (!product) return;
    const previousProducts = JSON.parse(JSON.stringify(db.products));
    const previousCart = JSON.parse(JSON.stringify(db.cart));
    const previousOrder = [...db.posProductOrder];
    const previousOrderUpdatedAt = Number(db.posProductOrderUpdatedAt || 0);
    const deletedProduct = { ...product, isDeleted: true, updatedAt: Date.now() };
    db.products = db.products.filter(p => p.id != id);
    db.cart = db.cart.filter(c => c.id != id);
    db.posProductOrder = db.posProductOrder.filter(localId => String(localId) !== String(product.localId));
    db.posProductOrderUpdatedAt = Date.now();
    try {
        const remainingByLocalId = new Map(db.products.map(item => [String(item.localId), item]));
        const productOrderPayload = normalizeProductOrderPayload({
            productLocalIds: db.posProductOrder,
            productIds: db.posProductOrder.map(localId => remainingByLocalId.get(String(localId))).filter(Boolean).map(item => Number(item.id)),
            updatedAt: db.posProductOrderUpdatedAt
        });
        await deleteProductAndQueueOperation(deletedProduct, productOrderPayload);
        syncChangesIfOnline();
    } catch (error) {
        db.products = previousProducts;
        db.cart = previousCart;
        db.posProductOrder = previousOrder;
        db.posProductOrderUpdatedAt = previousOrderUpdatedAt;
        customAlert('تعذر حفظ حذف المنتج محليًا.');
        return;
    }
    renderProducts(); updateCartUI(); customAlert('تم حذف المنتج بنجاح!');
}

async function toggleProductLock(id) {
    let p = db.products.find(x => x.id == id);
    if(p) {
        p.localId = p.localId || createLocalId('product');
        p.isHidden = !p.isHidden;
        p.updatedAt = Date.now();
        await saveProductAndQueueOperation(p, 'update', ['isHidden']);
        syncChangesIfOnline();
        renderProducts();
    }
}

function getOrderedPosProducts() {
    const savedOrder = Array.isArray(db.posProductOrder) ? db.posProductOrder.map(String) : [];
    const orderIndex = new Map(savedOrder.map((id, index) => [id, index]));
    return [...db.products].sort((first, second) => {
        const firstOrder = orderIndex.get(String(first.localId)) ?? orderIndex.get(String(first.id)) ?? Number.MAX_SAFE_INTEGER;
        const secondOrder = orderIndex.get(String(second.localId)) ?? orderIndex.get(String(second.id)) ?? Number.MAX_SAFE_INTEGER;
        if (firstOrder !== secondOrder) return firstOrder - secondOrder;
        return db.products.indexOf(first) - db.products.indexOf(second);
    });
}

function getAdminOrderedProducts() {
    const orderedProducts = getOrderedPosProducts();
    return [
        ...orderedProducts.filter(product => product.isHidden !== true),
        ...orderedProducts.filter(product => product.isHidden === true)
    ];
}

let adminProductDragState = null;

function applyProductOrderToSalesGrid() {
    const posGrid = document.getElementById('pos-products-grid');
    if (!posGrid) return;
    const cardsById = new Map(
        [...posGrid.querySelectorAll('.pos-product-card')].map(card => [String(card.dataset.productId), card])
    );
    if (!cardsById.size) return;
    const count = [2, 3].includes(Number(posGrid.dataset.columns)) ? Number(posGrid.dataset.columns) : getDefaultSaleGridColumns();
    posGrid.dataset.columns = String(count);
    const columns = Array.from({ length: count }, () => {
        const column = document.createElement('div');
        column.className = 'pos-product-column';
        return column;
    });
    let index = 0;
    getOrderedPosProducts().forEach(product => {
        const card = cardsById.get(String(product.id));
        if (card) columns[index++ % count].appendChild(card);
    });
    posGrid.replaceChildren(...columns);
}

function updateAdminProductPositionLabels(grid) {
    grid.querySelectorAll('.admin-product-card').forEach((card, index) => {
        const number = card.querySelector('.admin-product-position');
        if (!number) return;
        number.textContent = String(index + 1);
        number.setAttribute('aria-label', `ترتيب المنتج: ${index + 1}`);
    });
}

function getMovableAdminProductCards(grid) {
    return [...grid.querySelectorAll('.admin-product-card')]
        .filter(card => !card.querySelector('.admin-order-handle-locked'));
}

function requestAdminProductPosition(button) {
    if (adminProductDragState) return;
    const grid = document.getElementById('admin-products-grid');
    const selected = button.closest('.admin-product-card');
    if (!grid || selected?.parentElement !== grid) return;
    const productId = selected.dataset.productId;
    const cards = getMovableAdminProductCards(grid);
    const currentPosition = cards.indexOf(selected) + 1;
    if (currentPosition < 1 || cards.length < 2) return;

    customPrompt(`الترتيب الحالي: ${currentPosition}. النقل إلى رقم (من 1 إلى ${cards.length}):`, '', value => {
        if (adminProductDragState) return;
        const currentCards = getMovableAdminProductCards(grid);
        const card = currentCards.find(item => item.dataset.productId === productId);
        if (!card) {
            customAlert('المنتج غير متاح للترتيب الآن.');
            return;
        }
        const input = String(value).trim().replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15));
        const position = /^\d+$/.test(input) ? Number(input) : 0;
        if (!Number.isSafeInteger(position) || position < 1 || position > currentCards.length) {
            customAlert(`اكتب رقم ترتيب من 1 إلى ${currentCards.length}.`);
            return;
        }
        const from = currentCards.indexOf(card);
        const to = position - 1;
        if (from === to) return;
        const target = currentCards[to];
        if (from < to) target.after(card);
        else target.before(card);
        return saveAdminProductOrder();
    }, { inputMode: 'numeric' });
}

async function saveAdminProductOrder() {
    const adminGrid = document.getElementById('admin-products-grid');
    if (!adminGrid) return;
    updateAdminProductPositionLabels(adminGrid);
    const previousOrder = [...db.posProductOrder];
    const previousUpdatedAt = Number(db.posProductOrderUpdatedAt || 0);
    const productsById = new Map(db.products.map(product => [String(product.id), product]));
    const orderedUnlockedLocalIds = [...adminGrid.querySelectorAll('.admin-product-card')]
        .map(card => productsById.get(String(card.dataset.productId)))
        .filter(product => product && product.isHidden !== true)
        .map(product => String(product.localId));
    const originalOrder = getOrderedPosProducts();
    let unlockedIndex = 0;
    const restoredOrder = originalOrder.map(product => product.isHidden === true
        ? String(product.localId)
        : orderedUnlockedLocalIds[unlockedIndex++]).filter(Boolean);
    const restoredSet = new Set(restoredOrder);
    const missingLocalIds = db.products
        .map(product => String(product.localId))
        .filter(localId => !restoredSet.has(localId));
    db.posProductOrder = [...restoredOrder, ...missingLocalIds];
    db.posProductOrderUpdatedAt = Date.now();
    const productsByLocalId = new Map(db.products.map(product => [String(product.localId), product]));
    const orderedProductIds = db.posProductOrder
        .map(localId => productsByLocalId.get(localId))
        .filter(Boolean)
        .map(product => Number(product.id));
    applyProductOrderToSalesGrid();
    try {
        await saveAppDataAndQueueOperation(
            'productOrder',
            'pos-product-order',
            'upsert',
            normalizeProductOrderPayload({
                productLocalIds: db.posProductOrder,
                productIds: orderedProductIds,
                updatedAt: db.posProductOrderUpdatedAt
            })
        );
        syncChangesIfOnline();
    } catch (error) {
        db.posProductOrder = previousOrder;
        db.posProductOrderUpdatedAt = previousUpdatedAt;
        renderProducts();
        console.error('تعذر حفظ ترتيب المنتجات محليًا.', error);
        customAlert('تعذر حفظ ترتيب المنتجات. حاول مرة أخرى.');
    }
}

function moveAdminProductCard(event) {
    if (!adminProductDragState || event.pointerId !== adminProductDragState.pointerId) return;
    event.preventDefault();
    adminProductDragState.x = event.clientX;
    adminProductDragState.y = event.clientY;
}

function updateAdminProductDrag(timestamp) {
    const state = adminProductDragState;
    if (!state) return;
    const { tab, card: dragged, x, y } = state;
    if (!dragged.isConnected || !tab.classList.contains('active')) {
        cancelAdminProductDrag();
        return;
    }
    const elapsed = state.lastFrame == null ? 16 : Math.min(timestamp - state.lastFrame, 32);
    state.lastFrame = timestamp;
    state.frame = requestAnimationFrame(updateAdminProductDrag);
    if (!state.started && Math.hypot(x - state.startX, y - state.startY) < 6) return;
    state.started = true;

    const rect = tab.getBoundingClientRect();
    const top = Math.max(0, rect.top);
    const navTop = document.querySelector('.bottom-nav')?.getBoundingClientRect().top ?? window.innerHeight;
    const bottom = Math.min(window.innerHeight, rect.bottom, navTop);
    const edge = Math.min(88, (bottom - top) / 4);
    if (edge <= 0) return;
    const speed = y < top + edge ? -Math.min(1, (top + edge - y) / edge)
        : y > bottom - edge ? Math.min(1, (y - bottom + edge) / edge) : 0;
    const beforeScroll = tab.scrollTop;
    const scrollRate = speed < 0 ? 0.92 : 0.65;
    if (speed) tab.scrollTop += Math.sign(speed) * Math.max(1, Math.round(Math.abs(speed) * elapsed * scrollRate));
    if (x === state.hitX && y === state.hitY && beforeScroll === tab.scrollTop) return;
    state.hitX = x;
    state.hitY = y;

    const target = document.elementFromPoint(x, Math.max(top + 2, Math.min(y, bottom - 2)))?.closest('.admin-product-card');
    if (!target || target === dragged || target.parentElement !== dragged.parentElement) return;
    if (target.querySelector('.admin-order-handle-locked')) return;

    const cards = [...dragged.parentElement.querySelectorAll('.admin-product-card')];
    if (cards.indexOf(dragged) < cards.indexOf(target)) target.after(dragged);
    else target.before(dragged);
    adminProductDragState.moved = true;
}

function finishAdminProductDrag(event) {
    if (!adminProductDragState || event.pointerId !== adminProductDragState.pointerId) return;
    if (event.type === 'pointerup') {
        moveAdminProductCard(event);
        cancelAnimationFrame(adminProductDragState.frame);
        updateAdminProductDrag(performance.now());
    }
    endAdminProductDrag(event.type === 'pointerup');
}

function cancelAdminProductDrag() {
    endAdminProductDrag(false);
}

function endAdminProductDrag(commit) {
    const state = adminProductDragState;
    if (!state) return;
    const { tab, card, grid, nextCard, pointerId, moved, needsRender } = state;
    adminProductDragState = null;
    cancelAnimationFrame(state.frame);
    window.removeEventListener('pointermove', moveAdminProductCard);
    window.removeEventListener('pointerup', finishAdminProductDrag);
    window.removeEventListener('pointercancel', finishAdminProductDrag);
    window.removeEventListener('blur', cancelAdminProductDrag);
    tab.removeEventListener('lostpointercapture', finishAdminProductDrag);
    try {
        if (tab.hasPointerCapture?.(pointerId)) tab.releasePointerCapture(pointerId);
    } catch {
        // The browser may have already ended the pointer interaction.
    }
    card.classList.remove('admin-product-dragging');
    document.body.classList.remove('admin-product-reordering');
    if (!commit && moved && card.parentElement === grid) {
        grid.insertBefore(card, nextCard?.parentElement === grid ? nextCard : null);
    }
    if (commit && moved && card.nextElementSibling !== nextCard) saveAdminProductOrder();
    if (needsRender) renderProducts();
}

function startAdminProductDrag(event) {
    if (adminProductDragState || event.isPrimary === false || normalizeProductSearch(document.getElementById('adminProductSearchInput')?.value)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const handle = event.currentTarget;
    const card = handle.closest('.admin-product-card');
    const tab = card?.closest('#tab-products');
    if (!tab || handle.disabled) return;

    event.preventDefault();
    event.stopPropagation();
    adminProductDragState = {
        pointerId: event.pointerId,
        tab,
        card,
        grid: card.parentElement,
        nextCard: card.nextElementSibling,
        startX: event.clientX, x: event.clientX,
        startY: event.clientY, y: event.clientY,
        moved: false
    };
    try {
        tab.setPointerCapture?.(event.pointerId);
    } catch (error) {
        // تستمر مستمعات النافذة بالسحب حتى دون التقاط المؤشر.
    }
    card.classList.add('admin-product-dragging');
    document.body.classList.add('admin-product-reordering');
    window.addEventListener('pointermove', moveAdminProductCard, { passive: false });
    window.addEventListener('pointerup', finishAdminProductDrag);
    window.addEventListener('pointercancel', finishAdminProductDrag);
    window.addEventListener('blur', cancelAdminProductDrag);
    tab.addEventListener('lostpointercapture', finishAdminProductDrag);
    adminProductDragState.frame = requestAnimationFrame(updateAdminProductDrag);
}

let activeProductSearch = '';

function normalizeProductSearch(value) {
    return String(value || '')
        .normalize('NFKD')
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .toLocaleLowerCase()
        .trim()
        .replace(/\s+/g, ' ');
}

function filterSaleProducts(value) {
    activeProductSearch = normalizeProductSearch(value);
    renderProducts();
}

function filterAdminProducts() {
    const grid = document.getElementById('admin-products-grid');
    if (!grid) return;
    const query = normalizeProductSearch(document.getElementById('adminProductSearchInput')?.value);
    const names = new Map(db.products.map(product => [String(product.id), normalizeProductSearch(product.name)]));
    let matches = 0;
    grid.querySelectorAll('.admin-product-card').forEach(card => {
        const visible = !query || (names.get(card.dataset.productId) || '').startsWith(query);
        card.style.display = visible ? '' : 'none';
        if (visible) matches++;
        const handle = card.querySelector('.admin-order-handle:not(.admin-order-handle-locked)');
        if (handle) {
            handle.disabled = Boolean(query);
            handle.title = query ? 'امسح البحث للسحب وإعادة الترتيب' : '';
        }
    });
    const empty = document.getElementById('adminProductSearchEmpty');
    if (empty) empty.hidden = !query || matches > 0;
    requestAnimationFrame(() => updateTabScrollRail('tab-products'));
}

let productMotionObserver = null;

function observeVisibleProductMotion(grid) {
    if (productMotionObserver) productMotionObserver.disconnect();
    if (!grid || typeof IntersectionObserver !== 'function') return;
    productMotionObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => entry.target.classList.toggle('pos-motion-visible', entry.isIntersecting));
    }, { rootMargin: '100px', threshold: 0 });
    document.documentElement.classList.add('pos-viewport-motion');
    grid.querySelectorAll('.pos-product-card').forEach(card => productMotionObserver.observe(card));
}

function renderProducts() {
    if (adminProductDragState) {
        adminProductDragState.needsRender = true;
        return;
    }
    const posGrid = document.getElementById('pos-products-grid');
    const adminGrid = document.getElementById('admin-products-grid');
    const lockedProductsCount = db.products.filter(product => product.isHidden === true).length;
    const availableProductsCount = db.products.length - lockedProductsCount;
    const lockedProductsCountElement = document.getElementById('adminLockedProductsCount');
    const availableProductsCountElement = document.getElementById('adminAvailableProductsCount');

    if (lockedProductsCountElement) lockedProductsCountElement.textContent = lockedProductsCount.toLocaleString();
    if (availableProductsCountElement) availableProductsCountElement.textContent = availableProductsCount.toLocaleString();
    
    // Keep the saved 2/3-column sales setting; only the admin grid is fixed to 3 columns.
    if (posGrid) {
        posGrid.className = 'grid-3';
        posGrid.style.display = 'grid';
        posGrid.style.removeProperty('grid-template-columns');
    }
    if (adminGrid) {
        adminGrid.className = 'grid-3';
        adminGrid.style.display = 'grid';
        adminGrid.style.gridTemplateColumns = 'repeat(3, 1fr)';
    }

    posGrid.innerHTML = ''; adminGrid.innerHTML = '';

    if(db.products.length === 0) {
        posGrid.innerHTML = '<p style="grid-column: 1 / -1; text-align: center; color: var(--text-muted);">لا توجد منتجات حالياً.</p>';
        observeVisibleProductMotion(posGrid);
        adminGrid.innerHTML = '<p style="grid-column: span 3; text-align: center; color: var(--text-muted);">لا توجد منتجات حالياً.</p>';
        filterAdminProducts();
        return;
    }

    let posGridHtml = '';
    let adminGridHtml = '';
    const orderedPosProducts = getOrderedPosProducts();
    const adminOrderedProducts = getAdminOrderedProducts();
    const filteredPosProducts = orderedPosProducts.filter(product => {
        if (product.isHidden) return false;
        if (activeCategoryFilter !== 'الكل' && product.category !== activeCategoryFilter) return false;
        if (!activeProductSearch) return true;
        const searchableProductText = normalizeProductSearch(`${product.name || ''} ${product.category || ''}`);
        return searchableProductText.includes(activeProductSearch);
    });
    let posHasProducts = filteredPosProducts.length > 0;

    adminOrderedProducts.forEach((p, index) => {
        let catBadge = p.category ? `<div style="font-size:11px; color:var(--text-muted); margin-bottom:5px;">${p.category}</div>` : '';
        let halfCartonBadge = p.allowHalfCarton ? '<div class="half-carton-badge"><i class="fas fa-box-open"></i> تنقيص النصف مفعّل</div>' : '';
        let isLocked = p.isHidden ? true : false;
        let imgOpacity = isLocked ? "0.4" : "1";
        let lockIcon = isLocked ? "fa-lock" : "fa-unlock";
        let lockColor = isLocked ? "var(--text-muted)" : "var(--primary-green)";
        
        adminGridHtml += `
            <div class="card admin-product-card" data-product-id="${p.id}" style="position: relative; padding: 8px;">
                <div class="admin-product-badges">
                    <div class="admin-product-lock" style="color: ${lockColor};" onclick="toggleProductLock(${p.id})"><i class="fas ${lockIcon}"></i></div>
                    <button type="button" class="admin-product-position" aria-label="ترتيب المنتج: ${index + 1}" title="${isLocked ? 'افتح قفل المنتج لتغيير ترتيبه' : 'النقل إلى رقم'}" ${isLocked ? 'disabled' : 'onclick="requestAdminProductPosition(this)"'}>${index + 1}</button>
                </div>
                <div class="product-image-frame" style="opacity:${imgOpacity};"><img src="${getProductImageUrl(p)}" alt="صورة" loading="lazy" style="${getProductImageTransformStyle(p)}"></div>
                <h3 style="font-size: 13px; margin: 5px 0; opacity: ${imgOpacity}; transition: opacity 0.3s;">${p.name}</h3>
                <div style="opacity: ${imgOpacity}; transition: opacity 0.3s;">${catBadge}</div>
                <div style="opacity: ${imgOpacity}; transition: opacity 0.3s;">${halfCartonBadge}</div>
                <div class="price" style="font-size: 13px; margin-bottom: 6px; opacity: ${imgOpacity}; transition: opacity 0.3s;">${p.price.toLocaleString()} د.ع</div>
                <div class="action-btns" style="margin-top: auto; display: flex; gap: 4px;">
                    <button class="btn-3d btn-blue" style="flex: 1; padding: 6px; font-size: 12px;" onclick="triggerFlip(this, () => openEditProduct(${p.id}))"><i class="fas fa-pen"></i></button>
                    <button class="btn-3d btn-red" style="flex: 1; padding: 6px; font-size: 12px;" onclick="triggerFlip(this, () => deleteProduct(${p.id}))"><i class="fas fa-trash"></i></button>
                </div>
                ${isLocked
                    ? '<button type="button" class="admin-order-handle admin-order-handle-locked" disabled><i class="fas fa-lock"></i><span>المنتج مقفل</span></button>'
                    : `<button type="button" class="admin-order-handle" aria-label="اسحب لترتيب المنتج" onpointerdown="startAdminProductDrag(event)"><i class="fas fa-grip-lines"></i><span>اسحب للترتيب</span></button>`}
            </div>`;

    });

    filteredPosProducts.forEach(p => {
        let catBadge = p.category ? `<div style="font-size:11px; color:var(--text-muted); margin-bottom:5px;">${p.category}</div>` : '';
        let halfCartonBadge = p.allowHalfCarton ? '<div class="half-carton-badge"><i class="fas fa-box-open"></i> يدعم تنقيص النصف</div>' : '';
        let posActionHtml = getProductCartActionsHtml(p);
        let halfCartonToggleHtml = getHalfCartonToggleHtml(p, db.cart.find(item => item.id == p.id));

        posGridHtml += `
            <div class="card pos-product-card" data-product-id="${p.id}">
                <svg class="pos-card-outline" aria-hidden="true" focusable="false"><rect class="outline-gold" x="0" y="0" width="100%" height="100%" rx="15" fill="none"/><rect class="outline-black" x="0" y="0" width="100%" height="100%" rx="15" fill="none"/></svg>
                <div class="pos-product-main">
                    <div class="pos-product-media">
                        <div class="product-image-frame"><img src="${getProductImageUrl(p)}" alt="صورة" loading="lazy" style="pointer-events:none;${getProductImageTransformStyle(p)}"></div>
                        <div class="pos-product-price">${p.price.toLocaleString()} د.ع</div>
                    </div>
                    <div class="pos-product-info">
                    <div class="pos-product-title-row">
                        <h3 style="pointer-events: none;">${p.name}</h3>
                        <span class="product-half-toggle-slot">${halfCartonToggleHtml}</span>
                    </div>
                    <div class="pos-product-category-slot" style="pointer-events: none;">${catBadge}</div>
                    <div class="pos-half-carton-badge-slot" style="pointer-events: none;">${halfCartonBadge}</div>
                    </div>
                </div>
                <div class="product-cart-actions">${posActionHtml}</div>
            </div>`;
    });

    if (!posHasProducts && db.products.length > 0) {
        const emptyMessage = activeProductSearch ? 'لا توجد منتجات مطابقة للبحث.' : 'لا توجد منتجات مسجلة في هذه الفئة.';
        posGridHtml = `<p style="grid-column: 1 / -1; text-align: center; color: var(--text-muted); margin-top: 20px;">${emptyMessage}</p>`;
    }

    posGrid.innerHTML = posGridHtml;
    applyProductOrderToSalesGrid();
    observeVisibleProductMotion(posGrid);
    adminGrid.innerHTML = adminGridHtml;
    filterAdminProducts();
    requestAnimationFrame(() => {
        updateTabScrollRail('tab-products');
    });
}

function getProductCartActionsHtml(product) {
    const cartItem = db.cart.find(item => item.id == product.id);
    if (!cartItem) {
        return `<button class="btn-3d btn-add-to-cart" onclick="triggerFlip(this, () => addToCart(${product.id}))"><i class="fas fa-cart-plus"></i> أضف للسلة</button>`;
    }
    return `
        <input class="product-cart-note" type="text" placeholder="ملاحظة (اختياري)..." value="${cartItem.note || ''}" onchange="updateItemNote(${product.id}, this.value)">
        <div style="font-size: 12px; color: var(--primary-green); margin-top: 2px; font-weight: bold;">الإجمالي: ${(cartItem.price * cartItem.qty).toLocaleString()} د.ع</div>
        <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 3px; gap: 5px;">
            <button class="btn-3d product-qty-button product-qty-minus" onclick="changeQtyById(${product.id}, -1)" aria-label="إنقاص الكمية">−</button>
            <span class="cart-qty-value" onclick="editQtyById(${product.id})">${cartItem.qty}</span>
            <button class="btn-3d product-qty-button product-qty-plus" onclick="changeQtyById(${product.id}, 1)" aria-label="زيادة الكمية">+</button>
        </div>`;
}

function getHalfCartonToggleHtml(product, cartItem) {
    if (!product || product.allowHalfCarton !== true || !cartItem) return '';
    const isSelected = isHalfDecrementEnabled(cartItem);
    return `<label class="half-carton-toggle${isSelected ? ' selected' : ''}" title="تنقيص نصف كارتون">
        <input type="checkbox" aria-label="تنقيص نصف كارتون" ${isSelected ? 'checked' : ''} onchange="toggleHalfCartonById(${product.id}, this.checked)">
    </label>`;
}

const productCartControlMarkup = new WeakMap();

function updateProductCartControl(element, markup) {
    if (!element || productCartControlMarkup.get(element) === markup) return;
    if (!productCartControlMarkup.has(element)) {
        // Compare normalized HTML on the first refresh so freshly rendered controls stay intact.
        const template = document.createElement('template');
        template.innerHTML = markup;
        if (element.innerHTML !== template.innerHTML) element.innerHTML = markup;
    } else {
        element.innerHTML = markup;
    }
    productCartControlMarkup.set(element, markup);
}

function refreshProductCartActions() {
    document.querySelectorAll('.pos-product-card').forEach(card => {
        const product = db.products.find(item => String(item.id) === String(card.dataset.productId));
        const actions = card.querySelector('.product-cart-actions');
        if (product && actions) updateProductCartControl(actions, getProductCartActionsHtml(product));
        const halfToggleSlot = card.querySelector('.product-half-toggle-slot');
        const cartItem = db.cart.find(item => String(item.id) === String(card.dataset.productId));
        if (product && halfToggleSlot) updateProductCartControl(halfToggleSlot, getHalfCartonToggleHtml(product, cartItem));
    });
}

// ==========================================
// 5. إدارة الزبائن
// ==========================================
function invoiceBelongsToCustomer(invoice, customer) {
    if (!invoice || !customer) return false;
    if (invoice.customerLocalId && customer.localId) {
        return canonicalCustomerId(invoice.customerLocalId) === canonicalCustomerId(customer.localId);
    }
    return normalizeCustomerNameKey(invoice.customer) === normalizeCustomerNameKey(customer.name);
}

function paymentBelongsToCustomer(payment, customer) {
    if (!payment || !customer) return false;
    if (payment.customerLocalId && customer.localId) {
        return canonicalCustomerId(payment.customerLocalId) === canonicalCustomerId(customer.localId);
    }
    return normalizeCustomerNameKey(payment.customerName) === normalizeCustomerNameKey(customer.name);
}

function getCustomerGrossDebt(customer) {
    return db.invoices
        .filter(invoice => invoice.status !== 'واصل' && invoiceBelongsToCustomer(invoice, customer))
        .reduce((sum, invoice) => sum + Number(invoice.total || 0), 0);
}

function getCustomerPaymentTotal(customer, excludedPaymentId = null) {
    return db.payments
        .filter(payment => payment.id != excludedPaymentId && paymentBelongsToCustomer(payment, customer))
        .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
}

function getCustomerAdjustedDebtBase(customer) {
    return Math.max(0,
        getCustomerGrossDebt(customer) +
        Number(customer && customer.debtAdjustment || 0) +
        Number(customer && customer.archivedDebt || 0)
    );
}

function getCustomerOutstandingDebt(customer) {
    return Math.max(0, getCustomerAdjustedDebtBase(customer) - getCustomerPaymentTotal(customer));
}

function getDebtAdjustmentForTargetOutstanding(customer, targetAmount) {
    return Number(targetAmount || 0) +
        getCustomerPaymentTotal(customer) -
        getCustomerGrossDebt(customer) -
        Number(customer && customer.archivedDebt || 0);
}

function linkInvoicesToCustomer(customer, previousCustomerName) {
    const previousNameKey = normalizeCustomerNameKey(previousCustomerName);
    const relatedInvoices = db.invoices.filter(invoice =>
        (invoice.customerLocalId && canonicalCustomerId(invoice.customerLocalId) === canonicalCustomerId(customer.localId)) ||
        (!invoice.customerLocalId && normalizeCustomerNameKey(invoice.customer) === previousNameKey)
    );
    relatedInvoices.forEach(invoice => {
        invoice.localId = invoice.localId || createInvoiceLocalId();
        invoice.customerLocalId = customer.localId;
        invoice.customer = customer.name;
        invoice.phone = customer.phone;
    });
    return relatedInvoices;
}

function openAddCustomerModal() {
    document.getElementById('customerModalTitle').innerText = 'إضافة زبون';
    document.getElementById('editCustId').value = '';
    document.getElementById('newCustName').value = '';
    document.getElementById('newCustPhone').value = '';
    document.getElementById('newCustAddress').value = '';
    updateCustomerSaveState();
    openModal('addCustomerModal');
}

function editCustomer(id, event) {
    event.stopPropagation();
    let c = db.customers.find(x => x.id == id);
    if (!c) return;
    document.getElementById('customerModalTitle').innerText = 'تعديل زبون';
    document.getElementById('editCustId').value = c.id;
    document.getElementById('newCustName').value = c.name;
    document.getElementById('newCustPhone').value = c.phone || '';
    document.getElementById('newCustAddress').value = c.address || '';
    updateCustomerSaveState();
    openModal('addCustomerModal');
}

function updateCustomerSaveState() {
    const name = document.getElementById('newCustName')?.value.trim();
    const phone = document.getElementById('newCustPhone')?.value.trim();
    const address = document.getElementById('newCustAddress')?.value.trim();
    const ready = Boolean(name && phone && address);
    const button = document.getElementById('saveCustomerBtn');
    const hint = document.getElementById('customerRequiredHint');
    if (button) {
        button.classList.toggle('customer-form-save-waiting', !ready);
        button.dataset.ready = ready ? 'true' : 'false';
    }
    if (hint) hint.classList.toggle('ready', ready);
    return ready;
}

function deleteCustomer(id, event) {
    event.stopPropagation();
    const customer = db.customers.find(c => c.id == id);
    if (!customer) return;
    customPrompt('أدخل رمز المنتجات لحذف هذا الزبون:', '', async function(code) {
        if (!await verifyProductsAdminCode(code)) {
            customAlert('رمز المنتجات غير صحيح. لم يتم حذف الزبون.');
            return;
        }
        customPrompt("هل أنت متأكد من حذف هذا الزبون؟ اكتب 'نعم' للتأكيد", "", async function(val) {
            if(val === 'نعم') {
                const previousCustomers = JSON.parse(JSON.stringify(db.customers));
                db.customers = db.customers.filter(c => c.id != id);
                const deletedCustomer = normalizeCustomerForStorage({
                    ...customer,
                    updatedAt: Date.now(),
                    isDeleted: true
                });
                try {
                    await saveAppDataAndQueueOperation('customer', customer.id, 'delete', deletedCustomer);
                    syncChangesIfOnline();
                } catch (error) {
                    db.customers = previousCustomers;
                    customAlert('تعذر حفظ حذف الزبون محلياً. لم يتم حذف الزبون.');
                    return;
                }
                renderCustomers(); renderSettlementsTab(); updateCartCustomerSelect();
                customAlert('تم حذف الزبون بنجاح!');
            }
        });
    }, { type: 'password', inputMode: 'numeric', maxLength: 6 });
}

async function saveCustomer() {
    let name = document.getElementById('newCustName').value.trim().replace(/\s+/g, ' ');
    let phone = document.getElementById('newCustPhone').value.trim();
    let address = document.getElementById('newCustAddress').value.trim();
    if (!name || !phone || !address) {
        updateCustomerSaveState();
        const missingFields = [!name && 'الاسم', !phone && 'رقم الهاتف', !address && 'العنوان'].filter(Boolean);
        customAlert(`أكمل الحقول المطلوبة: ${missingFields.join('، ')}.`);
        return;
    }
    const previousCustomers = JSON.parse(JSON.stringify(db.customers));
    const previousInvoices = JSON.parse(JSON.stringify(db.invoices));
    let editId = document.getElementById('editCustId').value;
    let customer;
    let action;
    let relatedInvoices = [];
    if (editId) {
        customer = db.customers.find(x => x.id == editId);
        if (!customer) return;
        const previousCustomerName = customer.name;
        Object.assign(customer, normalizeCustomerForStorage({
            ...customer,
            name,
            phone,
            address,
            updatedAt: Date.now()
        }));
        relatedInvoices = linkInvoicesToCustomer(customer, previousCustomerName);
        action = 'update';
    } else {
        customer = normalizeCustomerForStorage({
            id: Date.now(),
            name,
            phone,
            address,
            updatedAt: Date.now()
        });
        db.customers.push(customer);
        action = 'create';
    }

    try {
        await saveCustomerAndRelatedInvoices(customer, action, relatedInvoices);
        syncChangesIfOnline();
    } catch (error) {
        db.customers = previousCustomers;
        db.invoices = previousInvoices;
        customAlert('تعذر حفظ بيانات الزبون محلياً. لم يتم فقدان البيانات السابقة.');
        return;
    }

    customAlert(action === 'update' ? 'تم تعديل الزبون بنجاح!' : 'تم حفظ الزبون بنجاح!');
    renderCustomers(); renderSettlementsTab(); updateCartCustomerSelect(); closeModal('addCustomerModal');
    document.getElementById('newCustName').value = ''; 
    document.getElementById('newCustPhone').value = '';
    document.getElementById('newCustAddress').value = '';
    document.getElementById('editCustId').value = '';
}

function renderCustomers() {
    const list = document.getElementById('customers-list'); 
    const searchInput = document.getElementById('customerSearchInput');
    const query = normalizeCustomerSearchText(searchInput ? searchInput.value : '');
    
    if(db.customers.length === 0) { 
        list.innerHTML = '<p style="text-align: center; color: var(--text-muted);">لا يوجد زبائن حالياً.</p>'; 
        return; 
    }

    const latestInvoiceByCustomer = new Map();
    db.invoices.forEach((invoice, index) => {
        const invoiceOrder = Number(invoice.id || index);
        const invoiceKey = invoice.customerLocalId
            ? `id:${invoice.customerLocalId}`
            : `name:${normalizeCustomerNameKey(invoice.customer)}`;
        const currentOrder = latestInvoiceByCustomer.get(invoiceKey) ?? -1;
        if (invoiceOrder > currentOrder) latestInvoiceByCustomer.set(invoiceKey, invoiceOrder);
    });

    const orderedCustomers = [...db.customers].filter(customer =>
        matchesCustomerSearch(customer.name, query)
    ).sort((first, second) => {
        const firstSaleOrder = Math.max(
            latestInvoiceByCustomer.get(`id:${first.localId}`) ?? -1,
            latestInvoiceByCustomer.get(`name:${normalizeCustomerNameKey(first.name)}`) ?? -1
        );
        const secondSaleOrder = Math.max(
            latestInvoiceByCustomer.get(`id:${second.localId}`) ?? -1,
            latestInvoiceByCustomer.get(`name:${normalizeCustomerNameKey(second.name)}`) ?? -1
        );
        if (secondSaleOrder !== firstSaleOrder) return secondSaleOrder - firstSaleOrder;
        const creationOrder = Number(second.id || 0) - Number(first.id || 0);
        if (creationOrder !== 0) return creationOrder;
        return String(first.name || '').localeCompare(String(second.name || ''), 'ar');
    });

    if (!orderedCustomers.length) {
        list.innerHTML = '<p style="text-align:center;color:var(--text-muted);">لا يوجد زبون مطابق للبحث.</p>';
        return;
    }

    let listHtml = '';
    orderedCustomers.forEach((c, index) => {
        let addressText = c.address ? `<div style="font-size: 11px; color: var(--text-muted); margin-top: 3px;"><i class="fas fa-map-marker-alt"></i> ${c.address}</div>` : '';
        listHtml += `
            <div class="card customer-card" onclick="openLedger('${c.name}', ${c.id})">
                <div style="display:flex; align-items:center; gap:10px; min-width:0;">
                    <span class="customer-card-number">${index + 1}</span>
                    <div style="min-width:0;">
                    <h3 class="customer-name" style="margin: 0;"><i class="fas fa-user"></i> ${c.name}</h3>
                    <span style="font-size: 12px; color: var(--text-muted);">${c.phone || ''}</span>
                    ${addressText}
                    </div>
                </div>
                <div class="action-btns" style="margin: 0; display: flex; gap: 5px;">
                    <button class="btn-3d btn-blue" style="padding: 6px 10px;" onclick="editCustomer(${c.id}, event)"><i class="fas fa-pen"></i></button>
                    <button class="btn-3d btn-red" style="padding: 6px 10px;" onclick="deleteCustomer(${c.id}, event)"><i class="fas fa-trash"></i></button>
                </div>
            </div>`;
    });
    list.innerHTML = listHtml;
}

let selectedSettlementCustomerId = null;
let settlementListScrollTop = 0;

function findSettlementCustomer() {
    return db.customers.find(customer => canonicalCustomerId(customer.localId) === canonicalCustomerId(selectedSettlementCustomerId)) || null;
}

function renderSettlementsTab() {
    const results = document.getElementById('settlementCustomerResults');
    const workspace = document.getElementById('settlementWorkspace');
    if (!results || !workspace) return;
    if (!findSettlementCustomer()) renderSettlementCustomers();
    renderSettlementWorkspace();
}

function renderSettlementCustomers() {
    const results = document.getElementById('settlementCustomerResults');
    const search = document.getElementById('settlementCustomerSearch');
    if (!results) return;
    const query = normalizeCustomerSearchText(search ? search.value : '');
    const queryChanged = results.dataset.searchQuery !== query;
    results.dataset.searchQuery = query;
    const matches = [...db.customers]
        .filter(customer => !query || normalizeCustomerSearchText(customer.name).includes(query))
        .sort((first, second) => String(first.name).localeCompare(String(second.name), 'ar'));
    if (!matches.length) {
        results.innerHTML = '<span style="color:var(--text-muted); padding:8px;">لا يوجد زبون مطابق.</span>';
        requestAnimationFrame(() => updateTabScrollRail(results));
        return;
    }
    results.innerHTML = matches.map(customer => `
        <button type="button" class="settlement-customer-chip ${String(customer.localId) === String(selectedSettlementCustomerId) ? 'active' : ''}"
            onclick="selectSettlementCustomer('${customer.localId}')">
            <i class="fas fa-user"></i> ${escapeInvoiceHtml(customer.name)}
        </button>`).join('');
    if (queryChanged) results.scrollTop = 0;
    requestAnimationFrame(() => updateTabScrollRail(results));
}

function selectSettlementCustomer(customerLocalId) {
    if (!db.customers.some(customer => String(customer.localId) === String(customerLocalId))) return;
    settlementListScrollTop = document.getElementById('settlementCustomerResults')?.scrollTop || 0;
    selectedSettlementCustomerId = String(customerLocalId);
    document.getElementById('settlementCustomerSearch')?.blur();
    renderSettlementWorkspace();
    window.scrollTo(0, 0);
}

function returnToSettlementCustomers() {
    selectedSettlementCustomerId = null;
    renderSettlementsTab();
    window.scrollTo(0, 0);
    requestAnimationFrame(() => {
        const results = document.getElementById('settlementCustomerResults');
        if (!results || selectedSettlementCustomerId !== null) return;
        results.scrollTop = settlementListScrollTop;
        updateTabScrollRail(results);
    });
}

function requestCustomerDebtEdit(customerLocalId) {
    const customer = db.customers.find(item => canonicalCustomerId(item.localId) === canonicalCustomerId(customerLocalId));
    if (!customer) {
        customAlert('اختر زبوناً أولاً.');
        return;
    }
    customPrompt('أدخل رمز المنتجات للسماح بتعديل الدين الكلي:', '', async enteredCode => {
        if (!await verifyProductsAdminCode(enteredCode)) {
            customAlert('رمز المنتجات غير صحيح. لم يتم تعديل المبلغ.');
            return;
        }
        const currentDebt = getCustomerOutstandingDebt(customer);
        customPrompt('أدخل مبلغ الدين الكلي الجديد بالدينار العراقي:', currentDebt.toLocaleString('en-US'), async enteredAmount => {
            const amount = normalizeIraqiAmount(enteredAmount);
            if (!Number.isSafeInteger(amount) || amount < 0) {
                customAlert('أدخل مبلغاً صحيحاً يساوي صفراً أو أكبر بالدينار العراقي.');
                return;
            }
            const previousCustomer = { ...customer };
            const debtAdjustment = getDebtAdjustmentForTargetOutstanding(customer, amount);
            Object.assign(customer, normalizeCustomerForStorage({
                ...customer,
                debtAdjustment,
                updatedAt: Date.now()
            }));
            try {
                await saveAppDataAndQueueOperation('customer', customer.id, 'update', { ...customer, syncChangeKind: 'debt' });
                syncChangesIfOnline();
            } catch (error) {
                Object.assign(customer, previousCustomer);
                customAlert('تعذر حفظ مبلغ الدين الجديد. بقي المبلغ السابق كما هو.');
                return;
            }
            renderSettlementWorkspace();
            renderCustomers();
            if (String(activeLedgerCustomerLocalId) === String(customer.localId) && document.getElementById('customerLedgerModal').style.display === 'flex') {
                openLedger(customer.name, customer.id);
            }
            customAlert(navigator.onLine
                ? 'تم تعديل الدين الكلي وحفظه بنجاح.'
                : 'تم تعديل الدين الكلي محلياً، وستتم مزامنته عند توفر الإنترنت.');
        }, { inputMode: 'numeric' });
    }, { type: 'password', inputMode: 'numeric', maxLength: 6 });
}

function requestSettlementDebtEdit() {
    requestCustomerDebtEdit(selectedSettlementCustomerId);
}

function requestLedgerDebtEdit() {
    requestCustomerDebtEdit(activeLedgerCustomerLocalId);
}

function getSelectedCustomerPayments(customer) {
    return db.payments
        .filter(payment => paymentBelongsToCustomer(payment, customer))
        .sort((first, second) => Number(second.id || 0) - Number(first.id || 0));
}

function renderSettlementWorkspace() {
    const workspace = document.getElementById('settlementWorkspace');
    if (!workspace) return;
    const customer = findSettlementCustomer();
    const customerList = document.getElementById('settlementCustomerList');
    if (customerList) customerList.hidden = Boolean(customer);
    if (!customer) {
        if (selectedSettlementCustomerId !== null) {
            selectedSettlementCustomerId = null;
            renderSettlementCustomers();
        }
        requestAnimationFrame(() => updateTabScrollRail('settlementCustomerResults'));
        workspace.innerHTML = '<div class="settlement-empty-state"><i class="fas fa-hand-holding-dollar"></i><p>اختر زبوناً لعرض الدين والتسديدات.</p></div>';
        return;
    }
    const debt = getCustomerOutstandingDebt(customer);
    const payments = getSelectedCustomerPayments(customer);
    const paymentRows = payments.length ? payments.map(payment => `
        <div class="settlement-transaction">
            <div class="settlement-transaction-info">
                <strong>${Number(payment.amount).toLocaleString()} د.ع</strong>
                <small><i class="far fa-calendar-alt"></i> ${escapeInvoiceHtml(payment.date)} ${escapeInvoiceHtml(payment.time)}</small>
            </div>
            <div class="settlement-actions" aria-label="إجراءات التسديد">
                <button class="btn-3d btn-red" type="button" aria-label="حذف" onclick="deleteSettlementPayment(${payment.id})"><i class="fas fa-trash"></i></button>
                <button class="btn-3d" type="button" aria-label="مشاركة" style="background:#3fc2bd;color:#fff;box-shadow:0 5px 0 #269592;" onclick="shareSettlementReceipt(${payment.id})"><i class="fas fa-share-nodes"></i></button>
                <button class="btn-3d btn-blue" type="button" aria-label="عرض PDF" onclick="exportSettlementPDF('${customer.localId}')"><i class="fas fa-file-pdf"></i></button>
                <button class="btn-3d btn-blue" type="button" aria-label="تعديل" onclick="openSettlementPaymentModal(${payment.id})"><i class="fas fa-pen"></i></button>
            </div>
        </div>`).join('') : '<div class="settlement-empty-state" style="min-height:120px;"><i class="fas fa-receipt" style="font-size:35px;"></i><p>لا توجد تسديدات لهذا الزبون.</p></div>';
    workspace.innerHTML = `
        <button class="btn-3d btn-blue settlement-back-button" type="button" onclick="returnToSettlementCustomers()"><i class="fas fa-arrow-right"></i> رجوع إلى أسماء الزبائن</button>
        <h2 class="settlement-customer-title"><i class="fas fa-user-check"></i> ${escapeInvoiceHtml(customer.name)}</h2>
        <div class="settlement-debt-row">
            <div class="settlement-debt-card">
                <div class="settlement-debt-heading"><span>الدين الكلي المتبقي</span><button class="settlement-debt-edit" type="button" onclick="requestSettlementDebtEdit()" aria-label="تعديل الدين الكلي"><i class="fas fa-pen"></i></button></div>
                <strong>${debt.toLocaleString()} د.ع</strong>
            </div>
            <button class="btn-3d settlement-pay-button" type="button" onclick="openSettlementPaymentModal()" ${debt <= 0 ? 'disabled' : ''}><i class="fas fa-hand-holding-dollar"></i><br>تسديد</button>
        </div>
        <div class="settlement-history-title">
            <h3>معاملات التسديد</h3>
            ${payments.length ? `<button class="btn-3d btn-blue" type="button" onclick="exportSettlementPDF('${customer.localId}')"><i class="fas fa-file-pdf"></i> كشف PDF</button>` : ''}
        </div>
        ${paymentRows}`;
}

function normalizeIraqiAmount(value) {
    const arabicDigits = '٠١٢٣٤٥٦٧٨٩';
    const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
    const normalized = String(value || '')
        .replace(/[٠-٩]/g, digit => String(arabicDigits.indexOf(digit)))
        .replace(/[۰-۹]/g, digit => String(persianDigits.indexOf(digit)))
        .replace(/[\s,٬،]/g, '');
    if (!/^\d+$/.test(normalized)) return NaN;
    return Number(normalized);
}

function openSettlementPaymentModal(paymentId = null) {
    const customer = findSettlementCustomer();
    if (!customer) {
        customAlert('اختر زبوناً أولاً.');
        return;
    }
    const payment = paymentId === null ? null : db.payments.find(item => item.id == paymentId);
    const maximum = Math.max(0, getCustomerAdjustedDebtBase(customer) - getCustomerPaymentTotal(customer, payment && payment.id));
    document.getElementById('settlementPaymentModalTitle').textContent = payment ? 'تعديل التسديد' : 'تسديد دين';
    document.getElementById('editSettlementPaymentId').value = payment ? String(payment.id) : '';
    document.getElementById('settlementModalCustomer').textContent = customer.name;
    document.getElementById('settlementAmount').value = payment ? Number(payment.amount).toLocaleString('en-US') : '';
    document.getElementById('settlementPaymentLimit').textContent = `الحد الأعلى: ${maximum.toLocaleString()} د.ع`;
    openModal('settlementPaymentModal');
    setTimeout(() => document.getElementById('settlementAmount').focus(), 100);
}

async function saveSettlementPayment() {
    const customer = findSettlementCustomer();
    if (!customer) return;
    const editId = document.getElementById('editSettlementPaymentId').value;
    const existing = editId ? db.payments.find(payment => payment.id == editId) : null;
    const amount = normalizeIraqiAmount(document.getElementById('settlementAmount').value);
    const maximum = Math.max(0, getCustomerAdjustedDebtBase(customer) - getCustomerPaymentTotal(customer, existing && existing.id));
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        customAlert('أدخل مبلغاً صحيحاً أكبر من صفر بالدينار العراقي.');
        return;
    }
    if (amount > maximum) {
        customAlert(`المبلغ أكبر من الدين المتبقي. الحد الأعلى ${maximum.toLocaleString()} د.ع.`);
        return;
    }
    const previousPayments = JSON.parse(JSON.stringify(db.payments));
    const now = new Date();
    let savedPayment;
    if (existing) {
        Object.assign(existing, normalizePaymentForStorage({
            ...existing,
            customerLocalId: customer.localId,
            customerName: customer.name,
            amount,
            updatedAt: Date.now()
        }));
        savedPayment = existing;
    } else {
        savedPayment = normalizePaymentForStorage({
            localId: createLocalId('payment'),
            id: Date.now(),
            customerLocalId: customer.localId,
            customerName: customer.name,
            amount,
            date: now.toLocaleDateString('ar-IQ'),
            time: now.toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' }),
            updatedAt: Date.now()
        });
        db.payments.push(savedPayment);
    }
    try {
        await saveAppDataAndQueueOperation('payment', savedPayment.id, existing ? 'update' : 'create', savedPayment);
        syncChangesIfOnline();
    } catch (error) {
        db.payments = previousPayments;
        customAlert('تعذر حفظ التسديد محلياً. لم تتغير البيانات.');
        return;
    }
    closeModal('settlementPaymentModal');
    renderSettlementWorkspace();
    renderCustomers();
    customAlert(existing ? 'تم تعديل مبلغ التسديد وإعادة حساب الدين.' : 'تم حفظ التسديد وخصمه من الدين.');
}

function deleteSettlementPayment(paymentId) {
    const payment = db.payments.find(item => item.id == paymentId);
    if (!payment) return;
    customConfirm('هل أنت متأكد من حذف التسديد؟ سيُعاد المبلغ إلى الدين المتبقي.', async () => {
        const previousPayments = JSON.parse(JSON.stringify(db.payments));
        const deletedPayment = normalizePaymentForStorage({
            ...payment,
            updatedAt: Date.now(),
            isDeleted: true
        });
        db.payments = db.payments.filter(item => item.id != paymentId);
        try {
            await saveAppDataAndQueueOperation('payment', payment.id, 'delete', deletedPayment);
            syncChangesIfOnline();
        } catch (error) {
            db.payments = previousPayments;
            customAlert('تعذر حفظ الحذف محلياً. لم تتغير البيانات.');
            return;
        }
        renderSettlementWorkspace();
        renderCustomers();
        customAlert('تم حذف التسديد وإعادة المبلغ إلى الدين.');
    });
}

async function shareSettlementReceipt(paymentId) {
    const payment = db.payments.find(item => item.id == paymentId);
    const customer = payment && db.customers.find(item => paymentBelongsToCustomer(payment, item));
    if (!payment || !customer) return;
    try {
        if (!navigator.share) {
            customAlert('هذا الجهاز أو المتصفح لا يدعم قائمة المشاركة. استخدم كشف PDF.');
            return;
        }
        await navigator.share({
            title: 'إيصال تسديد',
            text: `إيصال تسديد\nالزبون: ${customer.name}\nالمبلغ: ${Number(payment.amount).toLocaleString()} د.ع\nالتاريخ: ${payment.date} ${payment.time}\nالدين المتبقي: ${getCustomerOutstandingDebt(customer).toLocaleString()} د.ع`
        });
    } catch (error) {
        if (!error || error.name !== 'AbortError') customAlert('تعذر فتح قائمة المشاركة على هذا الجهاز.');
    }
}

function normalizeDownloadedPayment(payment) {
    return normalizePaymentForStorage({
        ...payment,
        updatedAt: payment.updatedAt || payment._creationTime
    });
}

function mergeDownloadedPayments(remotePayments, pendingItems) {
    if (!Array.isArray(remotePayments)) return;
    const pendingLocalIds = new Set(
        pendingItems
            .filter(item => item.status === 'pending' && item.type === 'payment')
            .map(item => String(item.payload && item.payload.localId || ''))
    );
    const byLocalId = new Map(db.payments.map(payment => [String(payment.localId), payment]));
    remotePayments.forEach(remoteValue => {
        if (!remoteValue || typeof remoteValue.localId !== 'string') return;
        const remote = normalizeDownloadedPayment(remoteValue);
        const local = byLocalId.get(remote.localId);
        if (pendingLocalIds.has(remote.localId)) return;
        if (remote.isDeleted) {
            if (local && remote.updatedAt >= Number(local.updatedAt || 0)) {
                db.payments = db.payments.filter(payment => payment !== local);
                byLocalId.delete(remote.localId);
            }
            return;
        }
        if (!local) {
            db.payments.push(remote);
            byLocalId.set(remote.localId, remote);
        } else if (remote.updatedAt >= Number(local.updatedAt || 0)) {
            Object.assign(local, remote);
        }
    });
}

function buildSettlementStatementSheetHtml(customer) {
    const payments = getSelectedCustomerPayments(customer);
    const grossDebt = getCustomerGrossDebt(customer);
    const paidTotal = getCustomerPaymentTotal(customer);
    const remainingDebt = getCustomerOutstandingDebt(customer);
    const rows = payments.map((payment, index) => `
        <tr><td>${index + 1}</td><td>${escapeInvoiceHtml(payment.date)}</td><td>${escapeInvoiceHtml(payment.time)}</td><td>${Number(payment.amount).toLocaleString()} د.ع</td></tr>`).join('');
    return `
        <main class="settlement-sheet" id="settlementShareSource">
            <div class="header-info"><h1>مكتب الجوهرة للتجارة لحلويات والمشروبات</h1><p>بإدارة: حسين</p><p>العنوان: ميسان</p><p>أرقام المكتب: 07735277518 | 07744090022</p></div>
            <hr><h2>كشف تسديدات</h2>
            <p class="statement-customer"><strong>الزبون:</strong> ${escapeInvoiceHtml(customer.name)}</p>
            <div class="statement-summary">
                <div><span>دين فواتير الآجل</span><strong>${grossDebt.toLocaleString()} د.ع</strong></div>
                <div><span>إجمالي التسديد</span><strong>${paidTotal.toLocaleString()} د.ع</strong></div>
                <div><span>الدين المتبقي</span><strong>${remainingDebt.toLocaleString()} د.ع</strong></div>
            </div>
            <table><thead><tr><th>ت</th><th>التاريخ</th><th>الوقت</th><th>المبلغ</th></tr></thead><tbody>${rows}</tbody></table>
            <h3 class="statement-total">الدين المتبقي: ${remainingDebt.toLocaleString()} د.ع</h3>
        </main>`;
}

function buildSettlementStatementPreviewHtml(customer) {
    return `
    <html dir="rtl" lang="ar"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>كشف تسديدات - ${escapeInvoiceHtml(customer.name)}</title>
    <style>
        *{box-sizing:border-box}body{margin:0;padding:10px;background:#f3f4f6;color:#111;font-family:Arial,sans-serif;font-size:14px}.preview-actions{position:sticky;top:0;z-index:10;display:flex;gap:8px;padding:10px;margin:0 auto 10px;max-width:900px;background:rgba(255,255,255,.96);box-shadow:0 2px 10px rgba(0,0,0,.12)}.preview-actions button{width:100%;border:0;border-radius:10px;padding:13px;color:#fff;background:#087fce;font:700 16px Arial,sans-serif}.preview-actions .share-button{background:#3fc2bd}.preview-actions .back-button{background:#555}.settlement-sheet{width:100%;max-width:900px;margin:0 auto;padding:20px;background:#fff}.header-info{text-align:center;margin-bottom:20px}.header-info h1{margin:0;font-size:24px}.header-info p{margin:5px 0}hr{border:0;border-top:2px dashed #ddd;margin:20px 0}h2{text-align:center}.statement-customer{font-size:16px}.statement-summary{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:16px 0}.statement-summary div{display:flex;flex-direction:column;gap:5px;padding:12px;border:1px solid #ddd;border-radius:9px;text-align:center}.statement-summary span{font-size:12px;color:#555}.statement-summary strong{font-size:17px}table{width:100%;border-collapse:collapse;margin-top:20px;text-align:center}th{background:#f2f2f2;border:1px solid #ddd;padding:10px}td{border:1px solid #ddd;padding:8px}.statement-total{text-align:left;margin-top:20px}@media(max-width:520px){body{padding:4px}.preview-actions{flex-wrap:wrap}.preview-actions button{flex:1 1 30%}.settlement-sheet{padding:12px 8px}.header-info h1{font-size:20px}.statement-summary{grid-template-columns:1fr}.settlement-sheet table{font-size:12px}th,td{padding:6px 3px}}@media print{body{padding:0;background:#fff}.preview-actions{display:none}.settlement-sheet{max-width:none;padding:0}}
    </style></head><body><div class="preview-actions"><button type="button" class="back-button" id="backToSettlementAppButton">رجوع للبرنامج</button><button type="button" class="share-button" id="shareSettlementButton">مشاركة PDF</button><button type="button" onclick="window.print()">طباعة / حفظ PDF</button></div>${buildSettlementStatementSheetHtml(customer)}</body></html>`;
}

function exportSettlementPDF(customerLocalId) {
    const customer = db.customers.find(item => String(item.localId) === String(customerLocalId));
    if (!customer) return;
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
        customAlert('تعذر فتح كشف التسديدات. اسمح بالنوافذ المنبثقة ثم حاول مجدداً.');
        return;
    }
    printWindow.document.write(buildSettlementStatementPreviewHtml(customer));
    printWindow.document.close();
    printWindow.document.getElementById('shareSettlementButton').onclick = () => shareSettlementPdf(customer, printWindow);
    printWindow.document.getElementById('backToSettlementAppButton').onclick = () => {
        printWindow.close();
        window.focus();
    };
}

async function shareSettlementPdf(customer, previewWindow = window) {
    const shareButton = previewWindow.document.getElementById('shareSettlementButton');
    try {
        const statementSheet = previewWindow.document.getElementById('settlementShareSource');
        if (!statementSheet || typeof window.html2canvas !== 'function') throw new Error('Statement renderer is unavailable.');
        if (shareButton) { shareButton.disabled = true; shareButton.textContent = 'جاري تجهيز PDF...'; }
        if (previewWindow.document.fonts && previewWindow.document.fonts.ready) await previewWindow.document.fonts.ready;
        const statementCanvas = await window.html2canvas(statementSheet, {
            backgroundColor: '#ffffff',
            scale: Math.max(2, Math.min(3, window.devicePixelRatio || 1)),
            logging: false,
            useCORS: true
        });
        const pdfBlob = createInvoicePdfBlob(splitInvoiceCanvasIntoPages(statementCanvas, statementSheet));
        const safeName = invoicePdfText(customer.name).replace(/[^\w\u0600-\u06FF-]+/g, '-');
        const PreviewFile = previewWindow.File || File;
        const pdfFile = new PreviewFile([pdfBlob], `settlements-${safeName || 'customer'}.pdf`, { type: 'application/pdf' });
        const previewNavigator = previewWindow.navigator;
        if (previewNavigator.share && previewNavigator.canShare && previewNavigator.canShare({ files: [pdfFile] })) {
            await previewNavigator.share({ title: `كشف تسديدات ${customer.name}`, files: [pdfFile] });
            return;
        }
        previewWindow.alert('هذا الجهاز أو المتصفح لا يدعم مشاركة ملفات PDF. استخدم زر طباعة / حفظ PDF.');
    } catch (error) {
        if (!error || error.name !== 'AbortError') {
            console.error('تعذر إنشاء أو مشاركة كشف التسديدات.', error);
            previewWindow.alert('تعذرت المشاركة. يمكنك استخدام زر طباعة / حفظ PDF.');
        }
    } finally {
        if (shareButton) { shareButton.disabled = false; shareButton.textContent = 'مشاركة PDF'; }
    }
}

function updateCartCustomerSelect() {
    handleCartCustomerSearch();
}

let cartCustomerSuggestionsForcedOpen = false;

function getSelectedCartCustomer() {
    const input = document.getElementById('cart-customer-input');
    const selectedId = input?.dataset.selectedCustomerLocalId;
    if (!selectedId || !input.value.trim()) return null;
    const customer = db.customers.find(item => !item.isDeleted && item.localId &&
        canonicalCustomerId(item.localId) === canonicalCustomerId(selectedId));
    return customer && normalizeCustomerNameKey(input.value) === normalizeCustomerNameKey(customer.name)
        ? customer : null;
}

function handleCartCustomerInput() {
    const input = document.getElementById('cart-customer-input');
    if (input) delete input.dataset.selectedCustomerLocalId;
    handleCartCustomerSearch();
}

function chooseCartCustomer(customerLocalId) {
    const customer = db.customers.find(item => !item.isDeleted && item.localId && String(item.localId) === String(customerLocalId));
    const input = document.getElementById('cart-customer-input');
    if (!customer || !input) return;
    input.value = customer.name;
    input.dataset.selectedCustomerLocalId = String(customer.localId);
    clearCustomerNameWarning();
    const suggestions = document.getElementById('cart-customer-suggestions');
    const toggleButton = document.getElementById('cart-customer-toggle');
    cartCustomerSuggestionsForcedOpen = false;
    if (suggestions) suggestions.classList.remove('open');
    if (toggleButton) toggleButton.setAttribute('aria-expanded', 'false');
}

function handleCartCustomerSearch() {
    const input = document.getElementById('cart-customer-input');
    const suggestions = document.getElementById('cart-customer-suggestions');
    if (!input || !suggestions) return;
    clearCustomerNameWarning();
    const query = normalizeCustomerSearchText(input.value);
    const matches = [...db.customers]
        .filter(customer => !customer.isDeleted && customer.localId && matchesCustomerSearch(customer.name, query))
        .sort((first, second) => String(first.name).localeCompare(String(second.name), 'ar'));
    suggestions.innerHTML = matches.length
        ? matches.map(customer => `<button type="button" role="option" onclick="chooseCartCustomer('${customer.localId}')"><strong>${escapeInvoiceHtml(customer.name)}</strong><small>${escapeInvoiceHtml(customer.phone || '')}</small></button>`).join('')
        : '<div class="cart-customer-no-result">لا يوجد زبون مطابق.</div>';
    const shouldOpen = cartCustomerSuggestionsForcedOpen || (document.activeElement === input && Boolean(input.value.trim()));
    suggestions.classList.toggle('open', shouldOpen);
    const toggleButton = document.getElementById('cart-customer-toggle');
    if (toggleButton) toggleButton.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
}

function toggleCartCustomerSuggestions(event) {
    event.preventDefault();
    event.stopPropagation();
    const input = document.getElementById('cart-customer-input');
    const suggestions = document.getElementById('cart-customer-suggestions');
    if (!input || !suggestions) return;
    cartCustomerSuggestionsForcedOpen = !suggestions.classList.contains('open');
    if (cartCustomerSuggestionsForcedOpen) {
        input.blur();
        handleCartCustomerSearch();
        return;
    }
    suggestions.classList.remove('open');
    document.getElementById('cart-customer-toggle')?.setAttribute('aria-expanded', 'false');
}

document.addEventListener('click', event => {
    const group = document.getElementById('cart-customer-group');
    const suggestions = document.getElementById('cart-customer-suggestions');
    if (group && suggestions && !group.contains(event.target)) {
        cartCustomerSuggestionsForcedOpen = false;
        suggestions.classList.remove('open');
        document.getElementById('cart-customer-toggle')?.setAttribute('aria-expanded', 'false');
    }
});


// ==========================================
// 6. نظام السلة والحفظ والتصدير
// ==========================================
function isHalfDecrementEnabled(item) {
    if (!item) return false;
    const currentProduct = db.products.find(product => product.id == item.id);
    const halfCartonAllowed = (currentProduct || item).allowHalfCarton === true;
    return halfCartonAllowed && (item.halfDecrementEnabled === true || item.isHalfCarton === true);
}

function isInvoiceItemHalfCarton(item) {
    if (!item) return false;
    const quantity = Number(item.qty);
    return Number.isFinite(quantity) && Math.abs(quantity % 1) === 0.5;
}

function roundCartQuantity(quantity) {
    return Math.round((Number(quantity) + Number.EPSILON) * 100) / 100;
}

function addToCart(productId) {
    let product = db.products.find(p => p.id == productId);
    if (!product) return;
    if (db.cart.length === 0 && !editingInvoiceId) resetCartRepresentativeName();
    let existing = db.cart.find(c => c.id == productId);
    if(existing) {
        existing.allowHalfCarton = product.allowHalfCarton === true;
        existing.qty = roundCartQuantity(existing.qty + 1);
    } else {
        db.cart.push({ ...product, qty: 1, halfDecrementEnabled: false, isHalfCarton: false });
    }
    saveLocal();
    updateCartUI();
}

function toggleHalfCartonById(productId, isSelected) {
    const product = db.products.find(item => item.id == productId);
    if (!product || product.allowHalfCarton !== true) return;
    let cartItem = db.cart.find(item => item.id == productId);
    if (!cartItem) return;
    cartItem.halfDecrementEnabled = isSelected === true;
    cartItem.isHalfCarton = false;
    cartItem.allowHalfCarton = true;

    saveLocal();
    updateCartUI();
}

function changeQtyById(productId, change) {
    let index = db.cart.findIndex(c => c.id == productId);
    if (index !== -1) {
        changeQty(index, change);
    }
}

function updateItemNote(productId, note) {
    let item = db.cart.find(c => c.id == productId);
    if(item) {
        item.note = note;
        saveLocal();
        updateCartUI();
    }
}

function parseArabicLocaleNumber(str) {
    if (!str) return NaN;
    let converted = str.replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d));
    converted = converted.replace(/,/g, '.');
    return parseFloat(converted);
}

function editQtyById(productId) {
    let index = db.cart.findIndex(c => c.id == productId);
    if (index !== -1) {
        customPrompt("أدخل الكمية الجديدة لـ " + db.cart[index].name + ":", db.cart[index].qty, function(newQty) {
            let parsedQty = parseArabicLocaleNumber(newQty);
            if(!isNaN(parsedQty)) { 
                if (parsedQty > 0) {
                    db.cart[index].qty = parsedQty;
                } else {
                    db.cart.splice(index, 1);
                }
                saveLocal();
                updateCartUI();
            }
        });
    }
}

function updateCartUI() {
    let totalQty = db.cart.reduce((sum, item) => sum + item.qty, 0);
    let totalPrice = db.cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
    
    document.getElementById('cart-count').innerText = totalQty; document.getElementById('cart-modal-count').innerText = totalQty;
    document.getElementById('cart-total').innerText = totalPrice.toLocaleString() + ' د.ع';

    let banner = document.getElementById('editing-invoice-banner');
    if (banner) {
        banner.style.display = editingInvoiceId ? 'block' : 'none';
    }

    let container = document.getElementById('cart-items-container');
    let cartHtml = '';
    
    db.cart.forEach((item, index) => {
        cartHtml += `
            <div class="cart-item">
                <div style="flex: 1;">
                    <div style="font-weight: bold; font-size: 15px; margin-bottom: 2px;">${item.name}</div>
                    ${item.note ? `<div style="font-size: 11px; color: var(--primary-green); margin-bottom: 3px;">ملاحظة: ${item.note}</div>` : ''}
                    <div style="font-size: 13px; color: var(--text-muted);">السعر: <span class="editable-price" onclick="editPrice(${index})">${item.price.toLocaleString()}</span></div>
                </div>
                <div class="cart-item-controls">
                    <button onclick="changeQty(${index}, -1)">-</button>
                    <span class="cart-qty-value" onclick="editQtyById(${item.id})">${item.qty}</span>
                    <button onclick="changeQty(${index}, 1)">+</button>
                    <i class="fas fa-trash" style="color: #ff4d4d; margin-right: 10px; cursor: pointer; font-size: 18px;" onclick="removeFromCart(${index})"></i>
                </div>
            </div>`;
    });
    
    container.innerHTML = cartHtml;
    refreshProductCartActions();
}

function changeQty(index, change) {
    if (!db.cart[index]) return;
    const cartItem = db.cart[index];
    const appliedChange = change < 0 && isHalfDecrementEnabled(cartItem) ? -0.5 : change;
    cartItem.qty = roundCartQuantity(cartItem.qty + appliedChange);
    if(cartItem.qty <= 0) db.cart.splice(index, 1);
    saveLocal();
    updateCartUI();
}
function removeFromCart(index) { db.cart.splice(index, 1); saveLocal(); updateCartUI(); }
function editPrice(index) {
    customPrompt("أدخل السعر الجديد لـ " + db.cart[index].name + ":", db.cart[index].price, function(newPrice) {
        let parsedPrice = parseArabicLocaleNumber(newPrice);
        if(!isNaN(parsedPrice) && parsedPrice >= 0) { 
            db.cart[index].price = parsedPrice; 
            saveLocal(); 
            updateCartUI();
        }
    });
}

function selectPayment(btn) {
    document.querySelectorAll('.payment-btn').forEach(b => { b.classList.remove('active'); b.style.background = 'var(--input-bg)'; b.style.color = 'var(--text-light)'; });
    btn.classList.add('active'); btn.style.background = btn.getAttribute('data-color'); btn.style.color = (btn.getAttribute('data-status') === 'واصل') ? '#000' : '#fff';
}

function cancelEditInvoice() {
    editingInvoiceId = null;
    db.cart = [];
    document.getElementById('cart-customer-input').value = '';
    delete document.getElementById('cart-customer-input').dataset.selectedCustomerLocalId;
    clearCustomerNameWarning();
    resetCartRepresentativeName();
    
    // Reset payment button
    document.querySelectorAll('.payment-btn').forEach(b => { 
        b.classList.remove('active'); 
        b.style.background = 'var(--input-bg)'; 
        b.style.color = 'var(--text-light)'; 
        if (b.getAttribute('data-status') === 'واصل') {
            b.classList.add('active');
            b.style.background = b.getAttribute('data-color');
            b.style.color = '#000';
        }
    });

    saveLocal();
    updateCartUI();
    closeModal('cartModal');
    customAlert("تم إلغاء التعديل وتفريغ السلة.");
}

function clearCustomerNameWarning() {
    const input = document.getElementById('cart-customer-input');
    const group = document.getElementById('cart-customer-group');
    const hasCustomerName = Boolean(getSelectedCartCustomer());
    if (group && hasCustomerName) group.classList.remove('customer-name-missing');
    if (input) input.setAttribute('aria-invalid', hasCustomerName ? 'false' : 'true');
    updateCartSaveReadiness();
}

function normalizeRepresentativeName(value) {
    return String(value || '').trim().replace(/\s+/g, ' ');
}

function invoiceRepresentativeNameChanged(invoice, representativeName) {
    return normalizeRepresentativeName(invoice && invoice.representativeName) !== normalizeRepresentativeName(representativeName);
}

function requestInvoiceRepresentativeChangeAuthorization(onAuthorized) {
    customPrompt('أدخل رمز المنتجات للسماح بتغيير اسم المندوب:', '', async enteredCode => {
        if (!await verifyProductsAdminCode(enteredCode)) {
            customAlert('رمز المنتجات غير صحيح. لم يتم تغيير اسم المندوب.');
            return;
        }
        await onAuthorized();
    }, { type: 'password', inputMode: 'numeric', maxLength: 6 });
}

function resetCartRepresentativeName() {
    const input = document.getElementById('cart-representative-input');
    if (!input) return;
    input.value = '';
    document.getElementById('cart-representative-group')?.classList.remove('representative-name-missing');
    clearRepresentativeNameWarning();
}

function handleRepresentativeNameInput() {
    clearRepresentativeNameWarning();
}

function clearRepresentativeNameWarning() {
    const input = document.getElementById('cart-representative-input');
    const group = document.getElementById('cart-representative-group');
    const hasRepresentativeName = Boolean(input && input.value.trim());
    if (group && hasRepresentativeName) group.classList.remove('representative-name-missing');
    if (input) input.setAttribute('aria-invalid', hasRepresentativeName ? 'false' : 'true');
    updateCartSaveReadiness();
}

function updateCartSaveReadiness() {
    const representativeInput = document.getElementById('cart-representative-input');
    const saveButton = document.getElementById('saveOrderBtn');
    const hasCustomerName = Boolean(getSelectedCartCustomer());
    const hasRepresentativeName = Boolean(representativeInput && representativeInput.value.trim());
    const isReady = hasCustomerName && hasRepresentativeName;
    if (saveButton) {
        saveButton.classList.toggle('customer-save-waiting', !isReady);
        saveButton.dataset.customerReady = hasCustomerName ? 'true' : 'false';
        saveButton.dataset.representativeReady = hasRepresentativeName ? 'true' : 'false';
    }
}

function warnMissingCustomerName() {
    const input = document.getElementById('cart-customer-input');
    const group = document.getElementById('cart-customer-group');
    if (!input || !group) return;
    group.classList.remove('customer-name-missing');
    void group.offsetWidth;
    group.classList.add('customer-name-missing');
    input.setAttribute('aria-invalid', 'true');
    input.focus({ preventScroll: true });
    cartCustomerSuggestionsForcedOpen = true;
    handleCartCustomerSearch();
    group.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function warnMissingRepresentativeName() {
    const input = document.getElementById('cart-representative-input');
    const group = document.getElementById('cart-representative-group');
    if (!input || !group) return;
    group.classList.remove('representative-name-missing');
    void group.offsetWidth;
    group.classList.add('representative-name-missing');
    input.setAttribute('aria-invalid', 'true');
    input.focus({ preventScroll: true });
    group.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function saveOrderAndShowDetails(options = {}) {
    if(db.cart.length === 0) { customAlert("السلة فارغة!"); return; }

    const selectedCustomer = getSelectedCartCustomer();
    if (!selectedCustomer) {
        warnMissingCustomerName();
        return;
    }
    const representativeInput = document.getElementById('cart-representative-input');
    const representativeName = representativeInput ? normalizeRepresentativeName(representativeInput.value) : '';
    if (!representativeName) {
        warnMissingRepresentativeName();
        return;
    }
    const editingInvoice = findInvoiceForEdit(editingInvoiceId);
    if (editingInvoiceId && !editingInvoice) {
        customAlert('لم يتم العثور على الفاتورة الأصلية. لم تُنشأ فاتورة ثانية وبقيت السلة كما هي.');
        return;
    }
    if (editingInvoice && invoiceRepresentativeNameChanged(editingInvoice, representativeName) && !options.representativeChangeAuthorized) {
        requestInvoiceRepresentativeChangeAuthorization(() => saveOrderAndShowDetails({ representativeChangeAuthorized: true }));
        return;
    }

    let previousInvoices = JSON.parse(JSON.stringify(db.invoices));
    let previousCart = JSON.parse(JSON.stringify(db.cart));
    let previousEditingInvoiceId = editingInvoiceId;
    
    const custName = selectedCustomer.name;
    const custPhone = selectedCustomer.phone || '';
    const customerLocalId = selectedCustomer.localId;

    let statusBtn = document.querySelector('.payment-btn.active');
    let status = statusBtn ? statusBtn.getAttribute('data-status') : "واصل";
    let statusColor = statusBtn ? statusBtn.getAttribute('data-color') : "var(--primary-green)";
    
    let total = db.cart.reduce((sum, item) => sum + (item.price * item.qty), 0);
    
    let date = new Date();
    let dateString = date.toLocaleDateString('ar-IQ');
    let timeString = date.toLocaleTimeString('ar-IQ', { hour: '2-digit', minute: '2-digit' });

    let order;
    let queueAction = 'create';
    if (editingInvoice) {
        queueAction = 'update';
        order = editingInvoice;
        order.customer = custName;
        order.representativeName = representativeName;
        if (customerLocalId) order.customerLocalId = customerLocalId;
        else delete order.customerLocalId;
        order.phone = custPhone;
        order.status = status;
        order.statusColor = statusColor;
        order.total = total;
        order.items = [...db.cart];
        editingInvoiceId = null;
    } else {
        let orderId = db.invoices.length > 0 ? Math.max(...db.invoices.map(i => parseInt(i.id) || 1000)) + 1 : 1000;
        order = { localId: createInvoiceLocalId(), id: orderId, customer: custName, ...(customerLocalId ? { customerLocalId } : {}), representativeName, phone: custPhone, date: dateString, time: timeString, status: status, statusColor: statusColor, total: total, createdAt: Date.now(), items: [...db.cart] };
        db.invoices.push(order);
    }
    
    db.cart = [];
    let syncResult;

    try {
        await saveAppDataAndQueueOperation('invoice', order.id, queueAction, order);
        if (navigator.onLine) syncResult = await syncPendingChangesToConvex(queueAction === 'update' ? order.localId : undefined);
    } catch (error) {
        db.invoices = previousInvoices;
        db.cart = previousCart;
        editingInvoiceId = previousEditingInvoiceId;
        updateCartUI();
        customAlert('تعذر حفظ الطلب محليًا. لم يتم فقدان بيانات السلة.');
        return;
    }

    updateCartUI();
    resetCartRepresentativeName();
    document.getElementById('cart-customer-input').value = '';
    delete document.getElementById('cart-customer-input').dataset.selectedCustomerLocalId;
    clearCustomerNameWarning();
    closeModal('cartModal');
    showOrderDetails(order);
    if (syncResult === 'invoice-missing') {
        customAlert('حُفظ التعديل محلياً فقط. الفاتورة الأصلية غير موجودة في المزامنة، ولم تُنشأ فاتورة ثانية.');
    } else if (!navigator.onLine) {
        customAlert('تم حفظ العملية محليًا وستتم مزامنتها لاحقًا.');
    }
}

function showOrderDetails(order) {
    document.getElementById('od-id').innerText = "طلب #" + order.id;
    document.getElementById('od-status').innerText = order.status; document.getElementById('od-status').style.background = order.statusColor;
    document.getElementById('od-cust').innerText = order.customer;
    document.getElementById('od-datetime').innerText = order.date + " | " + order.time;
    document.getElementById('od-total').innerText = order.total.toLocaleString() + " د.ع";
    document.getElementById('od-grand-total').innerText = order.total.toLocaleString() + " د.ع";
    document.getElementById('od-total-quantity').innerText = formatInvoiceQuantity(getInvoiceTotalQuantity(order));

    let itemsHtml = "";
    order.items.forEach(item => {
        let itemTotal = item.price * item.qty;
        itemsHtml += `<div class="order-item-row"><span>${item.name} ${isInvoiceItemHalfCarton(item) ? '<span class="invoice-half-carton-label">(نصف كارتون)</span>' : ''} ${item.note ? `<span style="font-size:11px; color:var(--primary-green);">(${item.note})</span>` : ''} <span style="color:var(--text-muted); font-size:11px;">x${item.qty}</span></span><span>${itemTotal.toLocaleString()} د.ع</span></div>`;
    });
    document.getElementById('od-items-list').innerHTML = itemsHtml;

    document.getElementById('btn-export-pdf').onclick = () => { triggerFlip(document.getElementById('btn-export-pdf'), () => exportToPDF(order)); };
    document.getElementById('btn-share-wa').onclick = () => { triggerFlip(document.getElementById('btn-share-wa'), () => shareWhatsApp(order)); };
    document.getElementById('btn-delete-order').onclick = () => { triggerFlip(document.getElementById('btn-delete-order'), () => deleteOrderFromDetails(order)); };

    openModal('orderDetailsModal');
}

async function deleteOrderFromDetails(order) {
    let previousInvoices = JSON.parse(JSON.stringify(db.invoices));
    const orderReference = order.localId || order.id;
    db.invoices = db.invoices.filter(invoice => !invoiceMatchesReference(invoice, orderReference));

    try {
        await saveAppDataAndQueueOperation('invoice', order.id, 'delete', order);
        if (navigator.onLine) await syncPendingChangesToConvex();
        closeModal('orderDetailsModal');
        customAlert(navigator.onLine
            ? 'تم حذف الطلب نهائياً!'
            : 'تم حفظ العملية محليًا وستتم مزامنتها لاحقًا.');
    } catch (error) {
        db.invoices = previousInvoices;
        customAlert('تعذر حفظ حذف الطلب محليًا. لم يتم حذف الطلب.');
    }
}

function invoicePdfText(value) {
    return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function escapeInvoiceHtml(value) {
    return invoicePdfText(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function getInvoiceTotalQuantity(order) {
    return (Array.isArray(order && order.items) ? order.items : []).reduce((sum, item) => {
        const quantity = Number(item && item.qty);
        return Number.isFinite(quantity) ? sum + quantity : sum;
    }, 0);
}

function formatInvoiceQuantity(quantity) {
    return Number(quantity || 0).toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function formatInvoiceItemNameHtml(value) {
    const name = invoicePdfText(value);
    // A mixed Arabic/Latin text range can break into individual glyphs in the PDF canvas.
    const packSize = /[0-9٠-٩۰-۹]+(?:[x×][0-9٠-٩۰-۹]+)*(?:[x×](?![a-z0-9٠-٩۰-۹]))|[0-9٠-٩۰-۹]+(?:[x×][0-9٠-٩۰-۹]+)+/gi;
    let html = '';
    let cursor = 0;
    for (const match of name.matchAll(packSize)) {
        const start = match.index;
        if (start > 0 && /[a-z0-9]/i.test(name[start - 1])) continue;
        const before = name.slice(cursor, start);
        html += escapeInvoiceHtml(before);
        if (before) html += ' ';
        html += `<span class="invoice-pack-size" dir="ltr">${escapeInvoiceHtml(match[0])}</span>`;
        cursor = start + match[0].length;
        if (cursor < name.length) html += ' ';
    }
    return html + escapeInvoiceHtml(name.slice(cursor));
}

function buildInvoiceRowsHtml(order) {
    return (Array.isArray(order.items) ? order.items : []).map((item, index) => {
        const name = formatInvoiceItemNameHtml(item.name);
        const halfCarton = isInvoiceItemHalfCarton(item) ? '<br><strong>نصف كارتون</strong>' : '';
        const note = item.note ? `<br><span class="invoice-item-note">${escapeInvoiceHtml(item.note)}</span>` : '';
        const price = Number(item.price || 0);
        const quantity = Number(item.qty || 0);
        return `<tr><td>${index + 1}</td><td>${name}${halfCarton}${note}</td><td>${escapeInvoiceHtml(item.qty)}</td><td>${price.toLocaleString()}</td><td>${(price * quantity).toLocaleString()}</td></tr>`;
    }).join('');
}

function getInvoicePdfCustomer(order) {
    if (order.customerLocalId) {
        return db.customers.find(customer => String(customer.localId) === String(order.customerLocalId));
    }
    // Older invoices have no customer ID; avoid showing another customer's contact details.
    const nameKey = normalizeCustomerNameKey(order.customer);
    if (!nameKey) return undefined;
    const matches = db.customers.filter(customer => normalizeCustomerNameKey(customer.name) === nameKey);
    return matches.length === 1 ? matches[0] : undefined;
}

function buildInvoiceSheetHtml(order) {
    const customer = getInvoicePdfCustomer(order);
    const address = escapeInvoiceHtml(customer?.address);
    const phone = escapeInvoiceHtml(customer?.phone);
    const representative = escapeInvoiceHtml(order.representativeName);
    return `
        <main class="invoice-sheet" id="invoiceShareSource">
            <div class="header-info">
                <h1>مكتب الجوهرة للتجارة لحلويات والمشروبات</h1>
                <p>بإدارة: حسين</p>
                <p>العنوان: ميسان</p>
                <p>أرقام المكتب: 07735277518 | 07744090022</p>
            </div>
            <hr>
            <h2>فاتورة مبيعات</h2>
            <div class="invoice-meta${representative ? ' invoice-meta-with-representative' : ''}">
                <div><strong>رقم الفاتورة:</strong> ${escapeInvoiceHtml(order.id)}</div>
                ${representative ? `<div class="invoice-meta-representative"><strong>المندوب:</strong> <span dir="auto">${representative}</span></div>` : ''}
                <div><strong>التاريخ:</strong> ${escapeInvoiceHtml(order.date)} - ${escapeInvoiceHtml(order.time)}</div>
            </div>
            <div class="invoice-customer">
                <div><strong>العميل:</strong> ${escapeInvoiceHtml(order.customer)}</div>
                ${address ? `<div class="invoice-customer-details"><strong>عنوان الزبون:</strong> ${address}</div>` : ''}
                ${phone ? `<div class="invoice-customer-details"><strong>رقم الزبون:</strong> <span class="invoice-pack-size" dir="ltr">${phone}</span></div>` : ''}
            </div>
            <table><thead><tr><th>ت</th><th>الصنف</th><th>الكمية</th><th>السعر</th><th>الإجمالي</th></tr></thead><tbody>${buildInvoiceRowsHtml(order)}</tbody></table>
            <div class="invoice-summary">
                <h3 class="invoice-quantity-total">إجمالي الكميات: ${formatInvoiceQuantity(getInvoiceTotalQuantity(order))}</h3>
                <h3 class="invoice-total">الإجمالي الكلي: ${Number(order.total || 0).toLocaleString()} د.ع</h3>
            </div>
            <p class="invoice-status">حالة الدفع: ${escapeInvoiceHtml(order.status)}</p>
        </main>`;
}

function buildInvoicePreviewHtml(order) {
    return `
    <html dir="rtl" lang="ar">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>فاتورة #${escapeInvoiceHtml(order.id)}</title>
        <style>
            *{box-sizing:border-box;}
            body{margin:0; padding:10px; background:#f3f4f6; color:#111; font-family:Arial,sans-serif; font-size:14px;}
            .preview-actions{position:sticky; top:0; z-index:10; display:flex; gap:10px; padding:10px; margin:0 auto 10px; max-width:900px; background:rgba(255,255,255,.96); box-shadow:0 2px 10px rgba(0,0,0,.12);}
            .preview-actions button{flex:1; border:0; border-radius:10px; padding:13px 10px; color:#fff; font:700 16px Arial,sans-serif; cursor:pointer;}
            .share-button{background:#3fc2bd;}
            .print-button{background:#087fce;}
            .back-button{background:#555;}
            .invoice-sheet{width:100%; max-width:900px; margin:0 auto; padding:20px; background:#fff;}
            .header-info{text-align:center; margin-bottom:20px;}
            .header-info h1{margin:0; font-size:24px;}
            .header-info p{margin:5px 0;}
            hr{border:0; border-top:2px dashed #ddd; margin:20px 0;}
            h2{text-align:center;}
            .invoice-meta{display:flex; justify-content:space-between; gap:12px; margin-top:10px;}
            .invoice-meta-with-representative{display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,1fr); align-items:start; overflow-wrap:anywhere;}
            .invoice-meta-with-representative > :last-child{text-align:left;}
            .invoice-meta-representative{text-align:center;}
            .invoice-customer{margin-top:10px; overflow-wrap:anywhere;}
            .invoice-customer-details{margin-top:5px;}
            table{width:100%; border-collapse:collapse; margin-top:20px; text-align:center; table-layout:auto;}
            th{background:#f2f2f2; border:1px solid #ddd; padding:10px;}
            td{border:1px solid #ddd; padding:8px; overflow-wrap:anywhere;}
            .invoice-item-note{font-size:11px; color:#555;}
            .invoice-pack-size{white-space:nowrap; unicode-bidi:isolate;}
            .invoice-summary{display:flex; justify-content:space-between; align-items:center; gap:16px; margin-top:20px;}
            .invoice-summary h3{margin:0;}
            .invoice-quantity-total{text-align:right;}
            .invoice-total{text-align:left;}
            .invoice-status{text-align:left;}
            .invoice-status{margin-top:0;}
            @media(max-width:520px){body{padding:4px;}.preview-actions{padding:6px; gap:6px;}.preview-actions button{font-size:14px; padding:11px 6px;}.invoice-sheet{padding:12px 8px;}.header-info h1{font-size:20px;}.invoice-meta{font-size:12px;}.invoice-sheet table{font-size:12px;}th,td{padding:6px 3px;}}
            @media print{body{padding:0; background:#fff;}.preview-actions{display:none;}.invoice-sheet{max-width:none; padding:0;}}
            @media screen and (max-width:520px){.invoice-meta-with-representative{grid-template-columns:minmax(0,1fr) minmax(0,1fr);}.invoice-meta-with-representative > :last-child{grid-column:2;grid-row:1;}.invoice-meta-representative{grid-column:1/-1;grid-row:2;}}
        </style>
    </head>
    <body>
        <div class="preview-actions">
            <button type="button" class="back-button" id="backToAppButton">رجوع للبرنامج</button>
            <button type="button" class="share-button" id="shareInvoiceButton">مشاركة PDF</button>
            <button type="button" class="print-button" onclick="window.print()">طباعة / حفظ PDF</button>
        </div>
        ${buildInvoiceSheetHtml(order)}
    </body></html>`;
}

function invoiceCanvasToJpegBytes(canvas) {
    const encoded = canvas.toDataURL('image/jpeg', 1).split(',')[1];
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

function getInvoiceCanvasRowBoundaries(sourceCanvas, sourceElement) {
    const elementRect = sourceElement.getBoundingClientRect();
    const canvasScale = sourceCanvas.width / Math.max(1, elementRect.width);
    const boundaries = Array.from(sourceElement.querySelectorAll('tr')).map(row => {
        const rowRect = row.getBoundingClientRect();
        return Math.round((rowRect.bottom - elementRect.top) * canvasScale);
    });
    boundaries.push(sourceCanvas.height);
    return [...new Set(boundaries)]
        .filter(boundary => boundary > 0 && boundary <= sourceCanvas.height)
        .sort((first, second) => first - second);
}

function splitInvoiceCanvasIntoPages(sourceCanvas, sourceElement) {
    const a4Ratio = 841.89 / 595.28;
    const maxPageHeight = Math.max(1, Math.floor(sourceCanvas.width * a4Ratio));
    const rowBoundaries = getInvoiceCanvasRowBoundaries(sourceCanvas, sourceElement);
    const pages = [];
    let sourceY = 0;
    while (sourceY < sourceCanvas.height) {
        const idealEnd = Math.min(sourceCanvas.height, sourceY + maxPageHeight);
        let pageEnd = idealEnd;
        if (idealEnd < sourceCanvas.height) {
            const minimumUsefulEnd = sourceY + Math.floor(maxPageHeight * 0.55);
            const safeBoundary = rowBoundaries
                .filter(boundary => boundary >= minimumUsefulEnd && boundary <= idealEnd)
                .pop();
            if (safeBoundary) pageEnd = safeBoundary;
        }
        const pageHeight = Math.max(1, pageEnd - sourceY);
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = sourceCanvas.width;
        pageCanvas.height = pageHeight;
        const pageContext = pageCanvas.getContext('2d');
        pageContext.fillStyle = '#ffffff';
        pageContext.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        pageContext.drawImage(sourceCanvas, 0, sourceY, sourceCanvas.width, pageHeight, 0, 0, pageCanvas.width, pageHeight);
        pages.push(pageCanvas);
        sourceY = pageEnd;
    }
    return pages;
}

function createInvoicePdfBlob(canvases) {
    const jpegPages = canvases.map(canvas => ({
        width: canvas.width,
        height: canvas.height,
        bytes: invoiceCanvasToJpegBytes(canvas)
    }));
    const encoder = new TextEncoder();
    const ascii = value => encoder.encode(value);
    const objectCount = 2 + jpegPages.length * 3;
    const objects = new Array(objectCount + 1);
    objects[1] = ascii('<< /Type /Catalog /Pages 2 0 R >>');
    const pageRefs = jpegPages.map((_, index) => `${3 + index * 3} 0 R`).join(' ');
    objects[2] = ascii(`<< /Type /Pages /Kids [${pageRefs}] /Count ${jpegPages.length} >>`);

    jpegPages.forEach((page, index) => {
        const pageObject = 3 + index * 3;
        const imageObject = pageObject + 1;
        const contentObject = pageObject + 2;
        const renderedHeight = Math.min(841.89, 595.28 * page.height / page.width);
        const renderedY = 841.89 - renderedHeight;
        const content = ascii(`q\n595.28 0 0 ${renderedHeight.toFixed(2)} 0 ${renderedY.toFixed(2)} cm\n/Im0 Do\nQ`);
        objects[pageObject] = ascii(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${imageObject} 0 R >> >> /Contents ${contentObject} 0 R >>`);
        objects[imageObject] = [
            ascii(`<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.bytes.length} >>\nstream\n`),
            page.bytes,
            ascii('\nendstream')
        ];
        objects[contentObject] = [
            ascii(`<< /Length ${content.length} >>\nstream\n`),
            content,
            ascii('\nendstream')
        ];
    });

    const chunks = [ascii('%PDF-1.4\n%1234\n')];
    const offsets = new Array(objectCount + 1).fill(0);
    let byteLength = chunks[0].length;
    const append = chunk => {
        chunks.push(chunk);
        byteLength += chunk.length;
    };
    for (let id = 1; id <= objectCount; id += 1) {
        offsets[id] = byteLength;
        append(ascii(`${id} 0 obj\n`));
        const bodyChunks = Array.isArray(objects[id]) ? objects[id] : [objects[id]];
        bodyChunks.forEach(append);
        append(ascii('\nendobj\n'));
    }
    const xrefOffset = byteLength;
    append(ascii(`xref\n0 ${objectCount + 1}\n`));
    append(ascii('0000000000 65535 f \n'));
    for (let id = 1; id <= objectCount; id += 1) {
        append(ascii(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`));
    }
    append(ascii(`trailer\n<< /Size ${objectCount + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`));
    return new Blob(chunks, { type: 'application/pdf' });
}

function openInvoicePrintDialog(order) {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
        customAlert('تعذر فتح معاينة الفاتورة. يرجى السماح بالنوافذ المنبثقة ثم المحاولة مجددًا.');
        return;
    }
    printWindow.document.write(buildInvoicePreviewHtml(order));
    printWindow.document.close();
    printWindow.document.getElementById('shareInvoiceButton').onclick = () => shareInvoicePdf(order, printWindow);
    printWindow.document.getElementById('backToAppButton').onclick = () => {
        printWindow.close();
        window.focus();
    };
}

async function shareInvoicePdf(order, previewWindow = window) {
    const shareButton = previewWindow.document.getElementById('shareInvoiceButton');
    try {
        const invoiceSheet = previewWindow.document.getElementById('invoiceShareSource');
        if (!invoiceSheet || typeof window.html2canvas !== 'function') throw new Error('Invoice renderer is unavailable.');
        if (shareButton) {
            shareButton.disabled = true;
            shareButton.textContent = 'جاري تجهيز PDF...';
        }
        if (previewWindow.document.fonts && previewWindow.document.fonts.ready) await previewWindow.document.fonts.ready;
        const invoiceCanvas = await window.html2canvas(invoiceSheet, {
            backgroundColor: '#ffffff',
            scale: Math.max(2, Math.min(3, window.devicePixelRatio || 1)),
            logging: false,
            useCORS: true
        });
        const pdfBlob = createInvoicePdfBlob(splitInvoiceCanvasIntoPages(invoiceCanvas, invoiceSheet));
        const safeInvoiceId = invoicePdfText(order.id).replace(/[^\w\u0600-\u06FF-]+/g, '-');
        const PreviewFile = previewWindow.File || File;
        const pdfFile = new PreviewFile([pdfBlob], `invoice-${safeInvoiceId || 'sale'}.pdf`, { type: 'application/pdf' });
        const shareData = {
            title: `فاتورة #${invoicePdfText(order.id)}`,
            text: `فاتورة العميل ${invoicePdfText(order.customer)}`,
            files: [pdfFile]
        };
        const previewNavigator = previewWindow.navigator;
        if (previewNavigator.share && previewNavigator.canShare && previewNavigator.canShare({ files: [pdfFile] })) {
            await previewNavigator.share(shareData);
            return;
        }
        previewWindow.alert('هذا الجهاز أو المتصفح لا يدعم مشاركة ملفات PDF. استخدم زر طباعة / حفظ PDF.');
    } catch (error) {
        if (!error || error.name !== 'AbortError') {
            console.error('تعذر إنشاء أو مشاركة ملف PDF.', error);
            previewWindow.alert('تعذرت المشاركة. يمكنك استخدام زر طباعة / حفظ PDF.');
        }
    } finally {
        if (shareButton) {
            shareButton.disabled = false;
            shareButton.textContent = 'مشاركة PDF';
        }
    }
}

function exportToPDF(order) {
    openInvoicePrintDialog(order);
}

function shareWhatsApp(order) {
    let text = `*فاتورة مبيعات*\nرقم: ${order.id}\nالعميل: ${order.customer}\nالتاريخ: ${order.date} ${order.time}\n\n*المشتريات:*\n`;
    order.items.forEach((item, i) => { text += `${i+1}. ${item.name}${isInvoiceItemHalfCarton(item) ? ' (نصف كارتون)' : ''}${item.note ? ` (${item.note})` : ''} - العدد: ${item.qty} - السعر: ${(item.price * item.qty).toLocaleString()} د.ع\n`; });
    text += `\n*إجمالي الكميات: ${formatInvoiceQuantity(getInvoiceTotalQuantity(order))}*\n*الإجمالي الكلي: ${order.total.toLocaleString()} د.ع*\nحالة الدفع: ${order.status}`;
    let url = `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
    if(order.phone) url = `https://api.whatsapp.com/send?phone=${order.phone.replace(/^0/, '+964')}&text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
}

function findInvoiceForEdit(localId) {
    if (!localId) return null;
    return db.invoices.find(invoice => invoice.localId === localId && !invoice.isDeleted && !invoice.isHiddenFromLedger) || null;
}

function invoiceMatchesReference(invoice, reference) {
    const normalizedReference = String(reference ?? '');
    if (invoice && invoice.localId && String(invoice.localId) === normalizedReference) return true;
    return invoice && String(invoice.id) === normalizedReference;
}

function deleteInvoice(invoiceReference) {
    let inv = db.invoices.find(invoice => invoiceMatchesReference(invoice, invoiceReference));
    if (!inv) return;
    
    customPrompt("هل تريد حذف هذه الفاتورة من القائمة فقط؟ سيبقى مبلغها محسوباً ضمن دين الزبون. (نعم/لا)", "لا", async function(val) {
        if(val === 'نعم') {
            let previousInvoices = JSON.parse(JSON.stringify(db.invoices));
            inv.isHiddenFromLedger = true;
            try {
                await saveAppDataAndQueueOperation('invoice', inv.id, 'update', inv);
                if (navigator.onLine) await syncPendingChangesToConvex();
            } catch (error) {
                db.invoices = previousInvoices;
                customAlert('تعذر حفظ حذف الفاتورة من القائمة. لم يتغير الدين.');
                return;
            }
            // Refresh ledger if open
            if (document.getElementById('customerLedgerModal').style.display === 'flex') {
                const ledgerCustomer = db.customers.find(customer => invoiceBelongsToCustomer(inv, customer));
                openLedger(ledgerCustomer ? ledgerCustomer.name : inv.customer, ledgerCustomer ? ledgerCustomer.id : undefined);
            }
            customAlert(navigator.onLine
                ? 'تم حذف الفاتورة من القائمة مع إبقاء مبلغها ضمن دين الزبون.'
                : 'تم حذف الفاتورة من القائمة محليًا مع إبقاء مبلغها ضمن الدين، وستتم المزامنة لاحقًا.');
        }
    });
}

function loadInvoiceEditFields(inv) {
    const input = document.getElementById('cart-customer-input');
    const matches = db.customers.filter(customer => !customer.isDeleted && customer.localId &&
        (inv.customerLocalId
            ? canonicalCustomerId(customer.localId) === canonicalCustomerId(inv.customerLocalId)
            : normalizeCustomerNameKey(customer.name) === normalizeCustomerNameKey(inv.customer)));
    const customer = matches.length === 1 ? matches[0] : null;
    input.value = customer ? customer.name : inv.customer;
    if (customer) input.dataset.selectedCustomerLocalId = String(customer.localId);
    else delete input.dataset.selectedCustomerLocalId;
    clearCustomerNameWarning();
    const representativeInput = document.getElementById('cart-representative-input');
    if (representativeInput) representativeInput.value = inv.representativeName || '';
    clearRepresentativeNameWarning();

    document.querySelectorAll('.payment-btn').forEach(button => {
        const isActive = button.getAttribute('data-status') === inv.status;
        button.classList.toggle('active', isActive);
        button.style.background = isActive ? button.getAttribute('data-color') : 'var(--input-bg)';
        button.style.color = isActive ? (inv.status === 'واصل' ? '#000' : '#fff') : 'var(--text-light)';
    });
}

function editInvoice(invoiceReference) {
    if (!findInvoiceForEdit(invoiceReference)) {
        customAlert('لا يمكن تحديد الفاتورة الأصلية بأمان. لم يتم بدء التعديل.');
        return;
    }
    customPrompt("تعديل هذه الفاتورة سيقوم بمسح السلة الحالية. هل أنت متأكد؟ (نعم/لا)", "نعم", function(val) {
        if (val === 'نعم') {
            const inv = findInvoiceForEdit(invoiceReference);
            if (!inv) {
                customAlert('لم يتم العثور على الفاتورة الأصلية. لم تتغير السلة.');
                return;
            }
            db.cart = JSON.parse(JSON.stringify(inv.items));
            editingInvoiceId = inv.localId;
            loadInvoiceEditFields(inv);

            saveLocal();
            updateCartUI();
            closeModal('customerLedgerModal');
            switchTab('tab-pos', document.querySelector('.nav-item')); 
            openModal('cartModal');
            customAlert("تم تحميل الفاتورة إلى السلة للتعديل.");
        }
    });
}

let activeLedgerCustomerLocalId = null;

function openLedger(name, custId) {
    const customer = db.customers.find(item => item.id == custId) ||
        db.customers.find(item => normalizeCustomerNameKey(item.name) === normalizeCustomerNameKey(name)) ||
        { name, localId: '' };
    activeLedgerCustomerLocalId = customer.localId || null;
    document.getElementById('ledger-name').innerText = customer.name;
    let custInvoices = db.invoices.filter(invoice =>
        invoiceBelongsToCustomer(invoice, customer) && !invoice.isHiddenFromLedger
    );
    let debt = getCustomerOutstandingDebt(customer);
    document.getElementById('ledger-debt').innerText = debt.toLocaleString() + " د.ع";
    
    let invHtml = "";
    if(custInvoices.length === 0) { invHtml = `<div class="invoice-row" style="justify-content:center; color:var(--text-muted);">لا توجد معاملات سابقة</div>`; } 
    else {
        custInvoices.forEach(inv => {
            const invoiceReference = encodeURIComponent(String(inv.localId || inv.id));
            const representativeLabel = inv.representativeName
                ? ` - <span class="invoice-representative">المندوب: ${escapeInvoiceHtml(inv.representativeName)}</span>`
                : '';
            invHtml += `
            <div class="invoice-row">
                <div><strong>فاتورة #${inv.id}</strong><br><span style="font-size: 12px; color: var(--text-muted);">${inv.date} ${inv.time}${representativeLabel} - ${inv.status}</span></div>
                <div style="display: flex; gap: 10px;">
                    <button class="btn-3d btn-blue" style="padding: 8px;" onclick="editInvoice(decodeURIComponent('${encodeURIComponent(inv.localId || '')}'))"><i class="fas fa-pen"></i></button>
                    <button class="btn-3d btn-blue" style="padding: 8px;" onclick="exportToPDF(${JSON.stringify(inv).replace(/"/g, '&quot;')})"><i class="fas fa-file-pdf"></i></button>
                    <button class="btn-3d" style="padding: 8px; background:#3fc2bd;" onclick="shareWhatsApp(${JSON.stringify(inv).replace(/"/g, '&quot;')})"><i class="fab fa-whatsapp"></i></button>
                    <button class="btn-3d" style="padding: 8px; background:#e60000; color:white;" onclick="deleteInvoice(decodeURIComponent('${invoiceReference}'))"><i class="fas fa-trash"></i></button>
                </div>
            </div>`;
        });
    }
    document.getElementById('ledger-invoices').innerHTML = invHtml; openModal('customerLedgerModal');
}

// دوال التنبيهات
function customAlert(message) { document.getElementById('customAlertMessage').innerText = message; openModal('customAlertModal'); }
let currentConfirmCallback = null;
function customConfirm(message, callback) {
    document.getElementById('customConfirmMessage').innerText = message;
    currentConfirmCallback = callback;
    openModal('customConfirmModal');
    setTimeout(() => document.getElementById('customConfirmCancelBtn').focus(), 100);
}
function closeCustomConfirm() {
    currentConfirmCallback = null;
    closeModal('customConfirmModal');
}
document.getElementById('customConfirmYesBtn').addEventListener('click', function() {
    const callback = currentConfirmCallback;
    currentConfirmCallback = null;
    closeModal('customConfirmModal');
    if (callback) callback();
});
document.getElementById('customConfirmCancelBtn').addEventListener('click', closeCustomConfirm);
let currentPromptCallback = null;
function customPrompt(message, defaultValue, callback, options = {}) {
    document.getElementById('customPromptMessage').innerText = message; let inputField = document.getElementById('customPromptInput');
    inputField.type = options.type || 'text';
    inputField.inputMode = options.inputMode || 'text';
    if (Number.isInteger(options.maxLength) && options.maxLength > 0) inputField.maxLength = options.maxLength;
    else inputField.removeAttribute('maxlength');
    inputField.value = defaultValue || ''; currentPromptCallback = callback; openModal('customPromptModal'); setTimeout(() => inputField.focus(), 100);
}
document.getElementById('promptConfirmBtn').addEventListener('click', function() {
    let val = document.getElementById('customPromptInput').value; closeModal('customPromptModal'); if(currentPromptCallback) currentPromptCallback(val);
});

function compareAppVersions(firstVersion, secondVersion) {
    const first = String(firstVersion || '').split('.').map(value => Number(value) || 0);
    const second = String(secondVersion || '').split('.').map(value => Number(value) || 0);
    const length = Math.max(first.length, second.length);
    for (let index = 0; index < length; index++) {
        if ((first[index] || 0) > (second[index] || 0)) return 1;
        if ((first[index] || 0) < (second[index] || 0)) return -1;
    }
    return 0;
}

let latestAvailableVersion = APP_VERSION;
let updateCheckInProgress = false;

function setUpdateAvailable(version) {
    latestAvailableVersion = version;
    const banner = document.getElementById('appUpdateBanner');
    const bannerVersion = document.getElementById('appUpdateBannerVersion');
    const settingsButton = document.getElementById('settingsUpdateBtn');
    const status = document.getElementById('appVersionStatus');
    if (banner) banner.hidden = false;
    if (bannerVersion) bannerVersion.textContent = `الإصدار الجديد: ${version}`;
    if (settingsButton) settingsButton.hidden = false;
    if (status) status.textContent = `يتوفر إصدار أحدث: ${version}`;
}

function setAppUpToDate() {
    const banner = document.getElementById('appUpdateBanner');
    const settingsButton = document.getElementById('settingsUpdateBtn');
    const status = document.getElementById('appVersionStatus');
    if (banner) banner.hidden = true;
    if (settingsButton) settingsButton.hidden = true;
    if (status) status.textContent = navigator.onLine ? 'النسخة محدثة.' : 'أنت تعمل دون إنترنت.';
}

async function checkForAppUpdate(silent = false) {
    document.getElementById('currentAppVersion').textContent = `v${APP_VERSION}`;
    const status = document.getElementById('appVersionStatus');
    if (!navigator.onLine) {
        if (status) status.textContent = 'يتطلب فحص التحديث اتصالاً بالإنترنت.';
        return false;
    }
    if (updateCheckInProgress) return false;
    updateCheckInProgress = true;
    if (status && !silent) status.textContent = 'جاري فحص التحديثات…';
    try {
        const response = await fetch(`./version.json?check=${Date.now()}`, { cache: 'no-store' });
        if (!response.ok) throw new Error(`Version check failed: ${response.status}`);
        const release = await response.json();
        const version = String(release.version || '').trim();
        if (!version) throw new Error('Version file is invalid');
        if (compareAppVersions(version, APP_VERSION) > 0) {
            setUpdateAvailable(version);
            return true;
        }
        latestAvailableVersion = APP_VERSION;
        setAppUpToDate();
        return false;
    } catch (error) {
        console.warn('تعذر فحص تحديث التطبيق.', error);
        if (status) status.textContent = 'تعذر فحص التحديث الآن. حاول لاحقاً.';
        return false;
    } finally {
        updateCheckInProgress = false;
    }
}

async function applyAppUpdate() {
    if (!navigator.onLine) {
        customAlert('يجب الاتصال بالإنترنت لتنزيل التحديث.');
        return;
    }
    const updateButtons = [
        document.querySelector('#appUpdateBanner button'),
        document.getElementById('settingsUpdateBtn')
    ].filter(Boolean);
    updateButtons.forEach(button => {
        button.disabled = true;
        button.textContent = 'جاري التحديث…';
    });
    try {
        if ('serviceWorker' in navigator) {
            const registration = await navigator.serviceWorker.getRegistration('./');
            if (registration) {
                await registration.update();
                if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
        }
        const targetVersion = encodeURIComponent(latestAvailableVersion || Date.now());
        window.location.replace(`./?updated=${targetVersion}&time=${Date.now()}`);
    } catch (error) {
        console.error('تعذر تطبيق تحديث التطبيق.', error);
        updateButtons.forEach(button => { button.disabled = false; });
        customAlert('تعذر تنزيل التحديث. تحقق من الإنترنت وحاول مرة أخرى.');
    }
}

// Keep shared additions/deletions responsive across devices while the app is open.
// One minute avoids the long delays caused by mobile browsers throttling background timers.
const SHARED_DATA_REFRESH_INTERVAL_MS = 60 * 1000;
const SHARED_DATA_REPAIR_INTERVAL_MS = 10 * 60 * 1000;
let sharedDataRefreshInProgress = false;
let lastSharedDataRefreshAt = 0;
let lastFullSharedDataRefreshAt = 0;
async function refreshSharedDataFromServer(force = false) {
    if (!localDatabaseReady || !navigator.onLine || sharedDataRefreshInProgress || liveSharedDataApplyInProgress) return;
    if (!force && lastSharedDataRefreshAt && Date.now() - lastSharedDataRefreshAt < SHARED_DATA_REFRESH_INTERVAL_MS) return;
    sharedDataRefreshInProgress = true;
    try {
        await syncPendingChangesToConvex();
        const downloaded = await downloadCatalogFromConvex();
        if (downloaded) {
            lastSharedDataRefreshAt = Date.now();
            lastFullSharedDataRefreshAt = Date.now();
            renderSharedDataViews();
        }
    } finally {
        sharedDataRefreshInProgress = false;
        if (liveSharedDataApplyRequested) {
            liveSharedDataApplyRequested = false;
            applyLiveSharedDataSnapshots();
        }
    }
}

// التشغيل المبدئي
loadAppDatabase().then(() => {
    localDatabaseReady = true;
    document.getElementById('currentAppVersion').textContent = `v${APP_VERSION}`;
    if (navigator.onLine) lastSharedDataRefreshAt = lastFullSharedDataRefreshAt = Date.now();
    startLiveSharedDataSync();
    updateSyncStatus();
    checkForAppUpdate(true);
});

window.addEventListener('online', async () => {
    await refreshSharedDataFromServer(true);
    startLiveSharedDataSync();
    checkForAppUpdate(true);
});

window.addEventListener('offline', stopLiveSharedDataSync);

document.addEventListener('visibilitychange', () => {
    if (!localDatabaseReady || document.visibilityState !== 'visible' || !navigator.onLine) return;
    startLiveSharedDataSync();
    syncChangesIfOnline();
    if (!liveSharedDataIsReady() || !liveSharedDataClient?.connectionState?.()?.isWebSocketConnected) refreshSharedDataFromServer(true);
    checkForAppUpdate(true);
});

window.addEventListener('pageshow', () => {
    if (navigator.onLine) {
        startLiveSharedDataSync();
        if (!liveSharedDataIsReady()) refreshSharedDataFromServer(true);
    }
});

setInterval(() => {
    if (!localDatabaseReady || document.visibilityState !== 'visible' || !navigator.onLine) return;
    startLiveSharedDataSync();
    const liveReady = liveSharedDataIsReady() && liveSharedDataClient?.connectionState?.()?.isWebSocketConnected;
    if (!liveReady || Date.now() - lastFullSharedDataRefreshAt >= SHARED_DATA_REPAIR_INTERVAL_MS) {
        refreshSharedDataFromServer(true);
    }
}, SHARED_DATA_REFRESH_INTERVAL_MS);

// Retrying uploads is independent of successful reads or live traffic.
setInterval(() => {
    if (!localDatabaseReady || document.visibilityState !== 'visible' || !navigator.onLine) return;
    if (!syncQueueInProgress) syncPendingChangesToConvex();
    if (liveSharedDataSnapshots.dirty.size) scheduleLiveSharedDataApply();
    updateSyncStatus();
}, 15000);

setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine) checkForAppUpdate(true);
}, 300000);
