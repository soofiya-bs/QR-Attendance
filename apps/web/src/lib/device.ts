'use client';
/**
 * The phone's identity: a signing key the browser creates and will not reveal, not even to this page.
 * Copying cookies or storage to another phone therefore does not copy the ability to mark attendance.
 */
const open = () => new Promise<IDBDatabase>((ok, fail) => {
  const r = indexedDB.open('attendance', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('keys');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
async function store<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, fail) => {
      const tx = db.transaction('keys', mode);
      const r = run(tx.objectStore('keys'));
      tx.oncomplete = () => ok(r.result);
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  } finally {
    db.close();
  }
}

let pair: Promise<CryptoKeyPair> | undefined;
function keyPair() {
  pair ??= (async () => {
    const saved = await store<CryptoKeyPair | undefined>('readonly', (s) => s.get('device'));
    if (saved) return saved;
    const fresh = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    await store('readwrite', (s) => s.put(fresh, 'device'));
    void navigator.storage?.persist?.(); // asks the browser not to clear it when space runs low
    return fresh;
  })();
  pair.catch(() => (pair = undefined));
  return pair;
}

export async function deviceKey(): Promise<{ x: string; y: string }> {
  const { x, y } = await crypto.subtle.exportKey('jwk', (await keyPair()).publicKey);
  return { x: x!, y: y! };
}

export async function signCode(code: string): Promise<string> {
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, (await keyPair()).privateKey, new TextEncoder().encode(`att-scan:v1:${code}`));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
