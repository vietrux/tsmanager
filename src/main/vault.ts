import { app } from 'electron'
import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import type { ServerConfig } from '../shared/types'

// Interactive-login cost: ~100ms on a modern CPU, high enough to make
// offline brute-force of a stolen vault file expensive.
const SCRYPT_OPTS = { N: 2 ** 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }

interface VaultFile {
  v: 1
  salt: string
  iv: string
  tag: string
  data: string
}

/**
 * Encrypted-at-rest server store. Master password -> scrypt -> AES-256-GCM.
 * Wrong password is detected by GCM auth-tag failure; no separate hash is stored.
 */
class Vault {
  private key: Buffer | null = null
  private salt: Buffer | null = null
  private servers: ServerConfig[] = []

  private get filePath(): string {
    return join(app.getPath('userData'), 'vault.bin')
  }

  exists(): boolean {
    return existsSync(this.filePath)
  }

  isUnlocked(): boolean {
    return this.key !== null
  }

  create(password: string): void {
    if (this.exists()) throw new Error('Vault already exists')
    this.salt = randomBytes(16)
    this.key = scryptSync(password, this.salt, 32, SCRYPT_OPTS)
    this.servers = []
    this.persist()
  }

  unlock(password: string): boolean {
    const raw = JSON.parse(readFileSync(this.filePath, 'utf8')) as VaultFile
    const salt = Buffer.from(raw.salt, 'base64')
    const key = scryptSync(password, salt, 32, SCRYPT_OPTS)
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(raw.iv, 'base64'))
      decipher.setAuthTag(Buffer.from(raw.tag, 'base64'))
      const plain = Buffer.concat([
        decipher.update(Buffer.from(raw.data, 'base64')),
        decipher.final()
      ])
      this.servers = JSON.parse(plain.toString('utf8'))
      this.salt = salt
      this.key = key
      return true
    } catch {
      return false
    }
  }

  lock(): void {
    this.key = null
    this.salt = null
    this.servers = []
  }

  /**
   * Re-key the vault with a new master password. Verifies `current` against
   * the stored key first; on success derives a fresh key from a new salt and
   * re-encrypts. Requires the vault to be unlocked.
   */
  changePassword(current: string, next: string): boolean {
    this.assertUnlocked()
    // Verify current password matches the derived key in memory
    if (!scryptSync(current, this.salt!, 32, SCRYPT_OPTS).equals(this.key!)) return false
    this.salt = randomBytes(16)
    this.key = scryptSync(next, this.salt, 32, SCRYPT_OPTS)
    this.persist()
    return true
  }

  list(): ServerConfig[] {
    this.assertUnlocked()
    return this.servers
  }

  get(id: string): ServerConfig | undefined {
    this.assertUnlocked()
    return this.servers.find((s) => s.id === id)
  }

  add(server: Omit<ServerConfig, 'id'>): ServerConfig {
    this.assertUnlocked()
    const full: ServerConfig = { ...server, id: randomBytes(8).toString('hex') }
    this.servers.push(full)
    this.persist()
    return full
  }

  update(server: ServerConfig): void {
    this.assertUnlocked()
    const i = this.servers.findIndex((s) => s.id === server.id)
    if (i === -1) throw new Error('Server not found')
    this.servers[i] = server
    this.persist()
  }

  remove(id: string): void {
    this.assertUnlocked()
    this.servers = this.servers.filter((s) => s.id !== id)
    this.persist()
  }

  private assertUnlocked(): void {
    if (!this.key) throw new Error('Vault is locked')
  }

  private persist(): void {
    if (!this.key || !this.salt) throw new Error('Vault is locked')
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, iv)
    const data = Buffer.concat([cipher.update(JSON.stringify(this.servers), 'utf8'), cipher.final()])
    const out: VaultFile = {
      v: 1,
      salt: this.salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data: data.toString('base64')
    }
    // Write-then-rename so a crash mid-write can't corrupt the vault
    const tmp = this.filePath + '.tmp'
    writeFileSync(tmp, JSON.stringify(out), { mode: 0o600 })
    renameSync(tmp, this.filePath)
  }
}

export const vault = new Vault()
