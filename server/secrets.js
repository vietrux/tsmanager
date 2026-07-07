// Secret store — values are always encrypted at rest, never plaintext.
//
//  - Inside Electron with a working OS keychain, Electron's safeStorage is used
//    (AES, with the key held by the OS keyring — the strongest option).
//  - Otherwise (plain `node`, or no keychain) it falls back to AES-256-GCM with
//    a random 32-byte key stored next to the secrets file (<file>.key, mode
//    0600). That encrypts the file itself; it does not protect against something
//    already running as your user that can also read the key file.
//
// Each entry records how it was written: { enc: 'os' | 'aes', v: <base64> }.
// Legacy entries are still read: { enc: true } was an old safeStorage blob and
// { enc: false } (or no enc) was plaintext.
import fs from 'node:fs';
import crypto from 'node:crypto';

let safeStorage = null;
try {
  const electron = await import('electron');
  if (electron && electron.safeStorage) safeStorage = electron.safeStorage;
} catch { /* running under plain node — no Electron API */ }

function osAvailable() {
  try { return !!safeStorage && safeStorage.isEncryptionAvailable(); } catch { return false; }
}

export function createSecrets(file) {
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  // writeFileSync's mode only applies when the file is *created*, so also
  // tighten a pre-existing store here and re-tighten on every save.
  const save = () => { fs.writeFileSync(file, JSON.stringify(data, null, 2), { mode: 0o600 }); fs.chmodSync(file, 0o600); };
  try { if (fs.existsSync(file)) fs.chmodSync(file, 0o600); } catch { /* best effort */ }

  // Lazily-created AES key for the non-keychain fallback, kept beside the store.
  const keyFile = `${file}.key`;
  let keyCache = null;
  function aesKey() {
    if (keyCache) return keyCache;
    try { keyCache = fs.readFileSync(keyFile); fs.chmodSync(keyFile, 0o600); }
    catch { keyCache = crypto.randomBytes(32); fs.writeFileSync(keyFile, keyCache, { mode: 0o600 }); }
    return keyCache;
  }
  function aesEncrypt(str) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', aesKey(), iv);
    const ct = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64'); // iv | tag | ciphertext
  }
  function aesDecrypt(b64) {
    const buf = Buffer.from(b64, 'base64');
    const iv = buf.subarray(0, 12), tag = buf.subarray(12, 28), ct = buf.subarray(28);
    const d = crypto.createDecipheriv('aes-256-gcm', aesKey(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
  }

  // How an entry is encrypted at rest: 'os' | 'aes' | 'plain' | null (absent).
  function scheme(key) {
    const e = data[key];
    if (!e) return null;
    if (e.enc === 'os' || e.enc === true) return 'os';
    if (e.enc === 'aes') return 'aes';
    return 'plain';
  }

  function get(key) {
    const e = data[key];
    if (!e) return null;
    switch (scheme(key)) {
      case 'os':
        if (!osAvailable()) return null; // encrypted under a keychain we can't reach here
        try { return safeStorage.decryptString(Buffer.from(e.v, 'base64')); } catch { return null; }
      case 'aes':
        try { return aesDecrypt(e.v); } catch { return null; }
      default:
        return e.v; // legacy plaintext
    }
  }

  // Encrypt with the strongest scheme available in this process.
  function encrypt(v) {
    if (osAvailable()) return { enc: 'os', v: safeStorage.encryptString(v).toString('base64') };
    return { enc: 'aes', v: aesEncrypt(v) };
  }

  // Upgrade every entry to the strongest scheme available here — legacy
  // plaintext ({enc:false}), legacy OS blobs ({enc:true}), and AES entries once
  // the keychain is reachable. Entries we can't decrypt here (an 'os' blob under
  // plain node) are left untouched — rewriting them would destroy the value.
  {
    const best = osAvailable() ? 'os' : 'aes';
    let changed = false;
    for (const key of Object.keys(data)) {
      if (data[key].enc === best) continue;
      const v = get(key);
      if (v == null) continue;
      data[key] = encrypt(v);
      changed = true;
    }
    if (changed) save();
  }

  return {
    get,
    set(key, value) {
      data[key] = encrypt(String(value));
      save();
    },
    delete(key) { delete data[key]; save(); },
    keys() { return Object.keys(data); },
    scheme,
    isEncrypted(key) { const s = scheme(key); return s === 'os' || s === 'aes'; },
    // Can this entry actually be read here? (An 'os' blob needs the keychain.)
    readable(key) { return get(key) != null; },
    // Is the strongest (OS keychain) encryption available in this process?
    osEncryption: osAvailable,
    // set() always encrypts (OS or AES), so the store is always encrypted at rest.
    encrypted() { return true; },
  };
}
