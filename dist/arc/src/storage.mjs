import { createState, validateState, applyAction } from './domain.mjs';

const databaseName = 'arc-standalone-v1';

export class ConflictError extends Error {
  constructor() { super('Данные изменились в другой вкладке. Текст сохранён в форме. Закрой её и открой запись заново, чтобы учесть изменения.'); this.name = 'ConflictError'; }
}

function storageError(error) {
  if (error instanceof ConflictError || error?.arcValidation) return error;
  const message = error?.name === 'QuotaExceededError' ? 'В браузере закончилось место. Экспортируй резервную копию и освободи место перед повтором.' : 'Браузер не смог сохранить данные. Введённый текст остаётся в форме; попробуй ещё раз.';
  return new Error(message, { cause: error });
}

export function createStore() {
  let connection;
  let opening;
  const listeners = new Set();
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('arc-standalone-profile') : null;
  if (channel) channel.onmessage = event => { if (event.data?.type === 'profile-updated') for (const listener of listeners) listener(); };

  function open() {
    if (!opening) opening = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error('Для сохранения ARC нужен браузер с IndexedDB. Открой сайт в обычной вкладке браузера.')); return; }
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('profiles');
      request.onerror = () => { opening = null; reject(storageError(request.error)); };
      request.onblocked = () => reject(new Error('Другая вкладка удерживает хранилище ARC. Закрой старую вкладку и повтори.'));
      request.onsuccess = () => {
        connection = request.result;
        connection.onversionchange = () => { connection.close(); opening = null; };
        resolve(connection);
      };
    });
    return opening;
  }

  async function load() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('profiles', 'readonly');
      const request = tx.objectStore('profiles').get('current');
      let state;
      request.onsuccess = () => {
        try { state = request.result ? validateState(request.result) : createState(); }
        catch (error) { reject(new Error('Не удалось прочитать профиль ARC. Сохрани имеющуюся резервную копию и импортируй её заново.', { cause: error })); }
      };
      tx.oncomplete = () => resolve(state);
      tx.onabort = () => reject(storageError(tx.error));
    });
  }

  async function change(transform, expectedRevision) {
    const db = await open();
    return new Promise((resolve, reject) => {
      let tx;
      try { tx = db.transaction('profiles', 'readwrite'); }
      catch (error) { reject(storageError(error)); return; }
      let next;
      let problem;
      const store = tx.objectStore('profiles');
      const request = store.get('current');
      request.onsuccess = () => {
        try {
          const current = request.result ? validateState(request.result) : createState();
          if (current.revision !== expectedRevision) throw new ConflictError();
          next = transform(current);
          next.revision = current.revision + 1;
          next = validateState(next);
          store.put(next, 'current');
        } catch (error) { error.arcValidation = true; problem = error; tx.abort(); }
      };
      tx.oncomplete = () => { channel?.postMessage({ type: 'profile-updated', revision: next.revision }); resolve(next); };
      tx.onabort = () => reject(problem || storageError(tx.error));
    });
  }

  return {
    load,
    dispatch: (action, expectedRevision, options) => change(current => applyAction(current, action, options), expectedRevision),
    replace: (value, expectedRevision) => { const clean = validateState(value); return change(() => structuredClone(clean), expectedRevision); },
    subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); },
    close: () => { connection?.close(); channel?.close(); listeners.clear(); }
  };
}
