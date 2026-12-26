import {
  createCollection,
  createDefaultMeta,
  createItem,
  migrateState,
  slugify,
} from './schema.js';

const DB_NAME = 'folio_organizer_db';
const DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_COLLECTIONS = 'collections';
const STORE_ITEMS = 'items';
const STORE_BLOBS = 'blobs';
const FALLBACK_KEY = 'folio_organizer_fallback_v1';

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    if (!blob) {
      resolve('');
      return;
    }
    if (typeof blob === 'string') {
      resolve(blob);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return null;
  }
  try {
    const [header, data] = dataUrl.split(',');
    const mimeMatch = header.match(/data:([^;]+)/);
    const mimeType = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const isBase64 = header.includes(';base64');
    const binary = isBase64 ? atob(data) : decodeURIComponent(data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  } catch {
    return null;
  }
}

const objectUrlCache = new Map();

export function getItemMediaUrl(item) {
  if (!item) return '';
  if (item.blob instanceof Blob) {
    const cached = objectUrlCache.get(item.id);
    if (cached && cached.blob === item.blob) return cached.url;
    if (cached?.url) {
      try { URL.revokeObjectURL(cached.url); } catch {}
    }
    const url = URL.createObjectURL(item.blob);
    objectUrlCache.set(item.id, { blob: item.blob, url });
    return url;
  }
  if (item.dataUrl) return item.dataUrl;
  if (item.thumbnailUrl) return item.thumbnailUrl;
  return '';
}

function revokeItemUrl(id) {
  const cached = objectUrlCache.get(id);
  if (cached?.url) {
    try { URL.revokeObjectURL(cached.url); } catch {}
  }
  objectUrlCache.delete(id);
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(STORE_COLLECTIONS)) db.createObjectStore(STORE_COLLECTIONS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_ITEMS)) db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_BLOBS)) db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

function idbGetAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function idbPut(db, storeName, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function idbDelete(db, storeName, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

class PortfolioStore {
  constructor() {
    this._db = null;
    this._initialized = false;
    this._listeners = new Set();
    this._meta = createDefaultMeta();
    this._collections = [];
    this._items = [];
  }

  getState() {
    const collections = this._collections
      .filter((c) => !c.deletedAt)
      .sort((a, b) => (a.order - b.order) || (a.createdAt - b.createdAt));
    const items = this._items
      .filter((i) => !i.deletedAt)
      .sort((a, b) => (a.order - b.order) || (a.createdAt - b.createdAt));
    return {
      meta: { ...this._meta },
      collections,
      items,
      allCollections: this._collections.map((c) => ({ ...c })),
      allItems: this._items.map((i) => ({ ...i })),
    };
  }

  subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit(type, payload, { fromSync = false } = {}) {
    const snapshot = this.getState();
    const event = { type, payload, fromSync: Boolean(fromSync) };
    for (const listener of this._listeners) {
      try {
        listener(snapshot, event);
      } catch (err) {
        console.error('Store subscriber error:', err);
      }
    }
  }

  async _persistAll() {
    if (this._db) {
      await idbPut(this._db, STORE_META, { key: 'portfolio', value: this._meta });
      for (const col of this._collections) {
        await idbPut(this._db, STORE_COLLECTIONS, col);
      }
      for (const item of this._items) {
        await this._persistItem(item);
      }
      return;
    }
    this._persistFallback();
  }

  async _persistMeta() {
    if (this._db) {
      await idbPut(this._db, STORE_META, { key: 'portfolio', value: this._meta });
      return;
    }
    this._persistFallback();
  }

  async _persistCollection(col) {
    if (this._db) {
      await idbPut(this._db, STORE_COLLECTIONS, col);
      return;
    }
    this._persistFallback();
  }

  async _persistItem(item) {
    if (this._db) {
      const { blob, ...record } = item;
      await idbPut(this._db, STORE_ITEMS, record);
      if (blob instanceof Blob && !item.deletedAt) {
        await idbPut(this._db, STORE_BLOBS, { id: item.id, blob });
      } else if (item.deletedAt) {
        await idbDelete(this._db, STORE_BLOBS, item.id).catch(() => {});
      }
      return;
    }
    this._persistFallback();
  }

  _persistFallback() {
    try {
      const serializableItems = this._items.map(({ blob, ...rest }) => rest);
      localStorage.setItem(
        FALLBACK_KEY,
        JSON.stringify({
          meta: this._meta,
          collections: this._collections,
          items: serializableItems,
        })
      );
    } catch {
      // Ignore storage quota issues in fallback mode
    }
  }

  async init(seedFn) {
    if (this._initialized) return this.getState();
    try {
      this._db = await openDatabase();
      const [metaRows, colRows, itemRows, blobRows] = await Promise.all([
        idbGetAll(this._db, STORE_META),
        idbGetAll(this._db, STORE_COLLECTIONS),
        idbGetAll(this._db, STORE_ITEMS),
        idbGetAll(this._db, STORE_BLOBS),
      ]);
      const blobMap = new Map(blobRows.map((row) => [row.id, row.blob]));
      const metaEntry = metaRows.find((r) => r.key === 'portfolio')?.value;
      const migrated = migrateState({
        meta: metaEntry,
        collections: colRows,
        items: itemRows.map((item) => ({
          ...item,
          blob: blobMap.get(item.id) || (item.dataUrl ? dataUrlToBlob(item.dataUrl) : null),
        })),
      });
      this._meta = migrated.meta;
      this._collections = migrated.collections;
      this._items = migrated.items;
    } catch {
      this._db = null;
      try {
        const raw = JSON.parse(localStorage.getItem(FALLBACK_KEY) || 'null');
        const migrated = migrateState(raw);
        this._meta = migrated.meta;
        this._collections = migrated.collections;
        this._items = migrated.items.map((item) => ({
          ...item,
          blob: item.dataUrl ? dataUrlToBlob(item.dataUrl) : null,
        }));
      } catch {
        this._meta = createDefaultMeta();
        this._collections = [];
        this._items = [];
      }
    }

    const hasAnyRecords = this._collections.length > 0 || this._items.length > 0;
    if (!hasAnyRecords && !this._meta.seeded && !this._meta.samplesCleared && typeof seedFn === 'function') {
      const seed = await seedFn();
      this._meta = createDefaultMeta({
        ...seed.meta,
        seeded: true,
        samplesCleared: false,
      });
      this._collections = (seed.collections || []).map((c, idx) => createCollection({ ...c, order: idx, isSample: true }));
      this._items = (seed.items || []).map((it, idx) => createItem({ ...it, order: idx, isSample: true }));
      if (!this._meta.coverItemId) {
        const firstImage = this._items.find((i) => i.kind === 'image' && !i.deletedAt);
        if (firstImage) this._meta.coverItemId = firstImage.id;
      }
      await this._persistAll();
    }

    this._initialized = true;
    return this.getState();
  }

  async updateMeta(patch = {}, opts = {}) {
    this._meta = {
      ...this._meta,
      ...patch,
      updatedAt: opts.fromSync && patch.updatedAt ? patch.updatedAt : Date.now(),
    };
    await this._persistMeta();
    this._emit('meta:updated', { meta: this._meta }, opts);
    return this._meta;
  }

  async addCollection(partial, opts = {}) {
    const activeCount = this._collections.filter((c) => !c.deletedAt).length;
    const col = createCollection({
      order: activeCount,
      ...partial,
      slug: partial.slug || slugify(partial.name || 'collection'),
    });
    const idx = this._collections.findIndex((c) => c.id === col.id);
    if (idx >= 0) this._collections[idx] = col;
    else this._collections.push(col);
    await this._persistCollection(col);
    this._emit('collection:added', { collection: col }, opts);
    return col;
  }

  async updateCollection(id, patch = {}, opts = {}) {
    const idx = this._collections.findIndex((c) => c.id === id);
    if (idx < 0) return null;
    const nextName = patch.name !== undefined ? String(patch.name).trim() || this._collections[idx].name : this._collections[idx].name;
    const updated = {
      ...this._collections[idx],
      ...patch,
      name: nextName,
      slug: patch.name !== undefined ? slugify(nextName) : this._collections[idx].slug,
      updatedAt: opts.fromSync && patch.updatedAt ? patch.updatedAt : Date.now(),
    };
    this._collections[idx] = updated;
    await this._persistCollection(updated);
    this._emit('collection:updated', { collection: updated }, opts);
    return updated;
  }

  async mergeCollections(srcId, dstId, opts = {}) {
    if (!srcId || !dstId || srcId === dstId) return false;
    const src = this._collections.find((c) => c.id === srcId && !c.deletedAt);
    const dst = this._collections.find((c) => c.id === dstId && !c.deletedAt);
    if (!src || !dst) return false;
    const now = Date.now();
    const movedItems = [];
    for (const item of this._items) {
      if (item.collectionId === srcId && !item.deletedAt) {
        item.collectionId = dstId;
        item.updatedAt = now;
        await this._persistItem(item);
        movedItems.push(item);
      }
    }
    src.deletedAt = now;
    src.updatedAt = now;
    await this._persistCollection(src);
    this._emit('collection:merged', { srcId, dstId, movedItems, collection: src }, opts);
    return true;
  }

  async deleteCollection(id, fallbackId = '', opts = {}) {
    const col = this._collections.find((c) => c.id === id && !c.deletedAt);
    if (!col) return false;
    const now = Date.now();
    let targetId = fallbackId;
    if (!targetId) {
      const other = this._collections.find((c) => c.id !== id && !c.deletedAt);
      if (other) targetId = other.id;
    }
    for (const item of this._items) {
      if (item.collectionId === id && !item.deletedAt) {
        item.collectionId = targetId || '';
        item.updatedAt = now;
        await this._persistItem(item);
      }
    }
    col.deletedAt = now;
    col.updatedAt = now;
    await this._persistCollection(col);
    this._emit('collection:deleted', { id, collection: col }, opts);
    return true;
  }

  async addItems(arr = [], opts = {}) {
    const added = [];
    const baseOrder = this._items.filter((i) => !i.deletedAt).length;
    for (let i = 0; i < arr.length; i += 1) {
      const raw = arr[i];
      const item = createItem({
        order: typeof raw.order === 'number' ? raw.order : baseOrder + i,
        ...raw,
      });
      if (!item.blob && item.dataUrl) {
        item.blob = dataUrlToBlob(item.dataUrl);
      }
      const existingIdx = this._items.findIndex((x) => x.id === item.id);
      if (existingIdx >= 0) this._items[existingIdx] = item;
      else this._items.push(item);
      await this._persistItem(item);
      added.push(item);
    }
    if (!this._meta.coverItemId) {
      const firstImg = added.find((i) => i.kind === 'image' && !i.deletedAt);
      if (firstImg) {
        this._meta.coverItemId = firstImg.id;
        this._meta.updatedAt = Date.now();
        await this._persistMeta();
      }
    }
    this._emit('items:added', { items: added }, opts);
    return added;
  }

  async updateItem(id, patch = {}, opts = {}) {
    const idx = this._items.findIndex((i) => i.id === id);
    if (idx < 0) return null;
    const updated = {
      ...this._items[idx],
      ...patch,
      updatedAt: opts.fromSync && patch.updatedAt ? patch.updatedAt : Date.now(),
    };
    this._items[idx] = updated;
    await this._persistItem(updated);
    this._emit('item:updated', { item: updated }, opts);
    return updated;
  }

  async moveItem(id, collectionId, opts = {}) {
    return this.updateItem(id, { collectionId }, opts);
  }

  async deleteItem(id, opts = {}) {
    const idx = this._items.findIndex((i) => i.id === id);
    if (idx < 0) return false;
    const now = Date.now();
    this._items[idx] = {
      ...this._items[idx],
      deletedAt: now,
      updatedAt: now,
      blob: null,
    };
    revokeItemUrl(id);
    if (this._meta.coverItemId === id) {
      const nextImg = this._items.find((i) => !i.deletedAt && i.kind === 'image');
      this._meta.coverItemId = nextImg?.id || '';
      this._meta.updatedAt = now;
      await this._persistMeta();
    }
    await this._persistItem(this._items[idx]);
    this._emit('item:deleted', { id, item: this._items[idx] }, opts);
    return true;
  }

  async reorderItems(collectionId, orderedIds = [], opts = {}) {
    const now = Date.now();
    const orderMap = new Map(orderedIds.map((id, idx) => [id, idx]));
    const updated = [];
    for (const item of this._items) {
      if (item.deletedAt) continue;
      if (orderMap.has(item.id)) {
        item.order = orderMap.get(item.id);
        item.updatedAt = now;
        await this._persistItem(item);
        updated.push(item);
      }
    }
    this._emit('items:reordered', { collectionId, orderedIds, items: updated }, opts);
  }

  async clearSamples(opts = {}) {
    const now = Date.now();
    for (const item of this._items) {
      if (item.isSample && !item.deletedAt) {
        item.deletedAt = now;
        item.updatedAt = now;
        item.blob = null;
        revokeItemUrl(item.id);
        await this._persistItem(item);
      }
    }
    for (const col of this._collections) {
      const hasNonSample = this._items.some((i) => !i.deletedAt && !i.isSample && i.collectionId === col.id);
      if (col.isSample && !col.deletedAt && !hasNonSample) {
        col.deletedAt = now;
        col.updatedAt = now;
        await this._persistCollection(col);
      }
    }
    this._meta.samplesCleared = true;
    this._meta.seeded = true;
    const coverAlive = this._items.some((i) => i.id === this._meta.coverItemId && !i.deletedAt);
    if (!coverAlive) {
      const nextImg = this._items.find((i) => !i.deletedAt && i.kind === 'image');
      this._meta.coverItemId = nextImg?.id || '';
    }
    this._meta.updatedAt = now;
    await this._persistMeta();
    this._emit('samples:cleared', {}, opts);
  }

  async restoreSamples(seedFn, opts = {}) {
    if (typeof seedFn !== 'function') return;
    const seed = await seedFn();
    const now = Date.now();
    for (const rawCol of seed.collections || []) {
      const existing = this._collections.find((c) => c.id === rawCol.id);
      if (existing) {
        Object.assign(existing, rawCol, { deletedAt: null, updatedAt: now, isSample: true });
        await this._persistCollection(existing);
      } else {
        const col = createCollection({ ...rawCol, isSample: true, updatedAt: now });
        this._collections.push(col);
        await this._persistCollection(col);
      }
    }
    for (const rawItem of seed.items || []) {
      const existing = this._items.find((i) => i.id === rawItem.id);
      if (existing) {
        Object.assign(existing, rawItem, { deletedAt: null, updatedAt: now, isSample: true });
        await this._persistItem(existing);
      } else {
        const item = createItem({ ...rawItem, isSample: true, updatedAt: now });
        this._items.push(item);
        await this._persistItem(item);
      }
    }
    this._meta.samplesCleared = false;
    this._meta.seeded = true;
    if (!this._meta.coverItemId) {
      const firstImg = this._items.find((i) => !i.deletedAt && i.kind === 'image');
      if (firstImg) this._meta.coverItemId = firstImg.id;
    }
    this._meta.updatedAt = now;
    await this._persistMeta();
    this._emit('samples:restored', {}, opts);
  }

  async replaceStateFromBackup(backupData) {
    const migrated = migrateState(backupData);
    for (const old of this._items) revokeItemUrl(old.id);
    this._meta = createDefaultMeta({ ...migrated.meta, seeded: true, updatedAt: Date.now() });
    this._collections = migrated.collections;
    this._items = migrated.items.map((item) => ({
      ...item,
      blob: item.blob || (item.dataUrl ? dataUrlToBlob(item.dataUrl) : null),
    }));
    await this._persistAll();
    this._emit('state:restored', {});
  }

  async exportSyncPayload() {
    const serializedItems = [];
    for (const item of this._items) {
      const { blob, ...rest } = item;
      let dataUrl = rest.dataUrl || '';
      if (!dataUrl && blob instanceof Blob && !item.deletedAt) {
        dataUrl = await blobToDataUrl(blob);
      }
      serializedItems.push({ ...rest, dataUrl });
    }
    return {
      meta: { ...this._meta },
      collections: this._collections.map((c) => ({ ...c })),
      items: serializedItems,
    };
  }

  async mergeSyncSnapshot(payload) {
    if (!payload || typeof payload !== 'object') return;
    let changed = false;

    if (payload.meta && (payload.meta.updatedAt || 0) > (this._meta.updatedAt || 0)) {
      this._meta = createDefaultMeta({ ...this._meta, ...payload.meta });
      await this._persistMeta();
      changed = true;
    }

    for (const remoteCol of payload.collections || []) {
      const idx = this._collections.findIndex((c) => c.id === remoteCol.id);
      if (idx < 0) {
        const created = createCollection(remoteCol);
        this._collections.push(created);
        await this._persistCollection(created);
        changed = true;
      } else if ((remoteCol.updatedAt || 0) > (this._collections[idx].updatedAt || 0)) {
        const merged = createCollection({ ...this._collections[idx], ...remoteCol });
        this._collections[idx] = merged;
        await this._persistCollection(merged);
        changed = true;
      }
    }

    for (const remoteItem of payload.items || []) {
      const idx = this._items.findIndex((i) => i.id === remoteItem.id);
      if (idx < 0) {
        const blob = !remoteItem.deletedAt && remoteItem.dataUrl ? dataUrlToBlob(remoteItem.dataUrl) : null;
        const created = createItem({ ...remoteItem, blob });
        this._items.push(created);
        await this._persistItem(created);
        changed = true;
      } else if ((remoteItem.updatedAt || 0) > (this._items[idx].updatedAt || 0)) {
        const blob = !remoteItem.deletedAt
          ? (remoteItem.dataUrl ? dataUrlToBlob(remoteItem.dataUrl) : this._items[idx].blob)
          : null;
        if (remoteItem.deletedAt) revokeItemUrl(remoteItem.id);
        const merged = createItem({ ...this._items[idx], ...remoteItem, blob });
        this._items[idx] = merged;
        await this._persistItem(merged);
        changed = true;
      }
    }

    if (changed) {
      this._emit('sync:merged', {}, { fromSync: true });
    }
  }

  async applySyncDelta(delta) {
    return this.mergeSyncSnapshot(delta);
  }
}

export const portfolioStore = new PortfolioStore();
