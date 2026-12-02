export const PROGRESS_DATABASE = 'lichnoe-delo.progress.v2plus';
export const PROGRESS_STORE = 'snapshots';
export const PROGRESS_RECORD = 'current';
export const PROGRESS_LEGACY = 'legacy';

const noLegacy = Symbol('no legacy seed');
const synchronous = value => value && typeof value === 'object' && typeof value.then !== 'function';

export function createProgressStore({ indexedDB = globalThis.indexedDB, storage, storageKey, backupKey, databaseName = PROGRESS_DATABASE, validate = () => true } = {}) {
  let opening;
  function open() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      if (!indexedDB) return reject(new Error('IndexedDB недоступна. Изменения не сохранены.'));
      const request = indexedDB.open(databaseName, 1);
      let abandoned = false;
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(PROGRESS_STORE)) request.result.createObjectStore(PROGRESS_STORE);
      };
      request.onerror = () => reject(request.error || new Error('Не удалось открыть хранилище прогресса.'));
      request.onblocked = () => { abandoned = true; reject(new Error('Обновление хранилища заблокировано другой вкладкой. Закрой её и повтори сохранение.')); };
      request.onsuccess = () => {
        if (abandoned) { request.result.close(); return; }
        request.result.onversionchange = () => { request.result.close(); opening = null; };
        resolve(request.result);
      };
    }).catch(error => { opening = null; throw error; });
    return opening;
  }
  function snapshot(value, recover = false) {
    if (value === undefined) return { raw: null, revision: -1 };
    if (!value || typeof value.raw !== 'string' || !Number.isSafeInteger(value.revision) || value.revision < 0 || !validate(value.raw)) {
      if (recover) return { raw: typeof value?.raw === 'string' ? value.raw : null, revision: Number.isSafeInteger(value?.revision) && value.revision >= 0 ? value.revision : -1 };
      throw new Error('Сохранение IndexedDB не прошло проверку. Восстанови проверенную резервную копию.');
    }
    return value;
  }
  async function transact(mode, change, { recover = false, legacyRaw = noLegacy, requireLegacy = false } = {}) {
    const database = await open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(PROGRESS_STORE, mode);
      const table = transaction.objectStore(PROGRESS_STORE);
      let result, failure, mirrored = false, backedUp = false, previousMirror = null, previousBackup = null;
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = event => { failure ||= event.target.error; };
      transaction.onabort = () => {
        let rollbackError = '';
        for (const [changed, key, raw] of [[mirrored, storageKey, previousMirror], [backedUp, backupKey, previousBackup]]) {
          if (!changed) continue;
          try { raw === null ? storage.removeItem(key) : storage.setItem(key, raw); }
          catch { rollbackError = ' Не удалось восстановить совместимую копию. Основное сохранение IndexedDB не изменено.'; }
        }
        reject(new Error(`${failure?.message || transaction.error?.message || 'Транзакция сохранения отменена.'}${rollbackError}`));
      };
      const abort = error => { failure = error; transaction.abort(); };
      const apply = current => {
        try {
          const update = change(current);
          if (!synchronous(update)) throw new Error('Изменение сохранения должно выполняться синхронно.');
          result = { snapshot: current, result: update.result, changed: false };
          if (!Object.hasOwn(update, 'raw')) return;
          if (typeof update.raw !== 'string' || !validate(update.raw)) throw new Error('Новое сохранение не прошло проверку. Предыдущие данные не изменены.');
          const minimumRevision = update.minimumRevision ?? -1;
          const revision = Math.max(current.revision, minimumRevision) + 1;
          if (!Number.isSafeInteger(minimumRevision) || minimumRevision < -1 || !Number.isSafeInteger(revision)) throw new Error('Номер сохранения не прошёл проверку. Предыдущие данные не изменены.');
          const next = { raw: update.raw, revision };
          if (update.mirror !== false) {
            previousMirror = storage.getItem(storageKey);
            if (update.backup) {
              previousBackup = storage.getItem(backupKey);
              storage.setItem(backupKey, update.backupRaw ?? current.raw ?? previousMirror ?? '');
              backedUp = true;
            }
            storage.setItem(storageKey, update.raw);
            mirrored = true;
          }
          table.put(next, PROGRESS_RECORD);
          result = { snapshot: next, result: update.result, changed: true };
        } catch (error) { abort(error); }
      };
      const request = table.get(PROGRESS_RECORD);
      request.onsuccess = () => {
        try {
          const current = snapshot(request.result, recover);
          if (mode === 'readonly') { apply(current); return; }
          const legacy = table.get(PROGRESS_LEGACY);
          legacy.onsuccess = () => {
            try {
              if (legacy.result === undefined) {
                if (legacyRaw === noLegacy) {
                  if (requireLegacy) throw new Error('Сначала инициализируй хранилище прогресса. Изменения не сохранены.');
                } else table.add(legacyRaw, PROGRESS_LEGACY);
              }
              apply(current);
            } catch (error) { abort(error); }
          };
        } catch (error) { abort(error); }
      };
    });
  }
  return {
    async initialize(seedRaw, { legacyRaw = seedRaw } = {}) {
      if (seedRaw !== null && typeof seedRaw !== 'string' || legacyRaw !== null && typeof legacyRaw !== 'string') throw new Error('Исходное сохранение должно быть строкой или null.');
      return (await transact('readwrite', current => current.raw === null && seedRaw !== null ? { raw: seedRaw, mirror: false } : {}, { legacyRaw })).snapshot;
    },
    async read() { return (await transact('readonly', () => ({}))).snapshot; },
    async readLegacy() {
      const database = await open();
      return new Promise((resolve, reject) => {
        const transaction = database.transaction(PROGRESS_STORE, 'readonly');
        const request = transaction.objectStore(PROGRESS_STORE).get(PROGRESS_LEGACY);
        let raw = null;
        request.onsuccess = () => { raw = request.result === undefined ? null : request.result; };
        transaction.oncomplete = () => typeof raw === 'string' || raw === null ? resolve(raw) : reject(new Error('Исходная резервная копия не прошла проверку.'));
        transaction.onabort = () => reject(transaction.error || new Error('Не удалось прочитать исходную резервную копию.'));
      });
    },
    write(change, { backup = false, backupRaw, recover = false, minimumRevision = -1 } = {}) {
      return transact('readwrite', current => {
        const update = change(current.raw);
        if (!synchronous(update)) throw new Error('Изменение сохранения должно выполняться синхронно.');
        return { ...update, backup, backupRaw, minimumRevision };
      }, { recover, requireLegacy: true });
    },
    async close() { if (opening) { const database = await opening; database.close(); opening = null; } },
  };
}
