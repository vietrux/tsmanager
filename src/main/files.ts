import { protocol, dialog, type BrowserWindow } from 'electron'
import { Readable } from 'node:stream'
import { basename } from 'node:path'
import type { Stats } from 'ssh2'
import { connections } from './connections'
import type { FileEntry, ReadResult } from '../shared/types'

const TEXT_LIMIT = 2 * 1024 * 1024 // read/edit cap for text files

const S_IFMT = 0o170000
const S_IFDIR = 0o040000
const S_IFLNK = 0o120000

function joinPosix(dir: string, name: string): string {
  return dir === '/' ? `/${name}` : `${dir}/${name}`
}

export async function homeDir(serverId: string): Promise<string> {
  const sftp = await connections.sftp(serverId)
  return new Promise((resolve, reject) =>
    sftp.realpath('.', (err, path) => (err ? reject(err) : resolve(path)))
  )
}

export async function listDir(serverId: string, path: string): Promise<FileEntry[]> {
  const sftp = await connections.sftp(serverId)
  const raw = await new Promise<Array<{ filename: string; attrs: { mode: number; size: number; mtime: number } }>>(
    (resolve, reject) => sftp.readdir(path, (err, list) => (err ? reject(err) : resolve(list)))
  )

  return Promise.all(
    raw.map(async (e): Promise<FileEntry> => {
      const fmt = e.attrs.mode & S_IFMT
      const type = fmt === S_IFDIR ? 'dir' : fmt === S_IFLNK ? 'symlink' : 'file'
      let targetDir = false
      if (type === 'symlink') {
        // stat follows the link; a broken link just stays a plain entry
        targetDir = await new Promise<boolean>((resolve) =>
          sftp.stat(joinPosix(path, e.filename), (err: Error | undefined, st: Stats) =>
            resolve(!err && (st.mode & S_IFMT) === S_IFDIR)
          )
        )
      }
      return {
        name: e.filename,
        type,
        size: e.attrs.size,
        mtime: e.attrs.mtime * 1000,
        targetDir: targetDir || undefined
      }
    })
  )
}

export async function readFile(serverId: string, path: string): Promise<ReadResult> {
  const sftp = await connections.sftp(serverId)
  const size = await new Promise<number>((resolve, reject) =>
    sftp.stat(path, (err, st) => (err ? reject(err) : resolve(st.size)))
  )

  const chunks: Buffer[] = []
  await new Promise<void>((resolve, reject) => {
    const stream = sftp.createReadStream(path, { start: 0, end: Math.min(size, TEXT_LIMIT) - 1 })
    stream.on('data', (d: string | Buffer) => chunks.push(Buffer.from(d)))
    stream.on('end', resolve)
    stream.on('error', reject)
  })

  const buf = Buffer.concat(chunks)
  const binary = buf.includes(0)
  return {
    size,
    truncated: size > TEXT_LIMIT,
    binary,
    content: binary ? undefined : buf.toString('utf8')
  }
}

export async function writeFile(serverId: string, path: string, content: string): Promise<void> {
  const sftp = await connections.sftp(serverId)
  return new Promise((resolve, reject) =>
    sftp.writeFile(path, content, (err) => (err ? reject(err) : resolve()))
  )
}

export async function downloadFile(
  win: BrowserWindow,
  serverId: string,
  remotePath: string
): Promise<string | null> {
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    defaultPath: basename(remotePath)
  })
  if (canceled || !filePath) return null
  const sftp = await connections.sftp(serverId)
  await new Promise<void>((resolve, reject) =>
    sftp.fastGet(remotePath, filePath, (err) => (err ? reject(err) : resolve()))
  )
  return filePath
}

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon',
  avif: 'image/avif',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac',
  m4a: 'audio/mp4',
  pdf: 'application/pdf'
}

function mimeFor(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  return MIME[ext] ?? 'application/octet-stream'
}

/** Must run before app ready. */
export function registerFileScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'mfs', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
  ])
}

/**
 * mfs://<serverId>/<path> streams remote files over SFTP with Range
 * support, so <video> can seek and the PDF viewer can lazy-load pages
 * without pulling the whole file first.
 */
export function registerFileProtocol(): void {
  protocol.handle('mfs', async (request) => {
    try {
      const url = new URL(request.url)
      const serverId = url.hostname
      const path = decodeURIComponent(url.pathname)
      const sftp = await connections.sftp(serverId)

      const size = await new Promise<number>((resolve, reject) =>
        sftp.stat(path, (err, st) => (err ? reject(err) : resolve(st.size)))
      )

      const headers: Record<string, string> = {
        'Content-Type': mimeFor(path),
        'Accept-Ranges': 'bytes'
      }

      const range = request.headers.get('Range')?.match(/bytes=(\d+)-(\d*)/)
      let start = 0
      let end = size - 1
      let status = 200
      if (range) {
        start = Number(range[1])
        end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
        status = 206
        headers['Content-Range'] = `bytes ${start}-${end}/${size}`
      }
      headers['Content-Length'] = String(Math.max(0, end - start + 1))

      const stream = sftp.createReadStream(path, { start, end })
      return new Response(Readable.toWeb(stream) as ReadableStream, { status, headers })
    } catch (e) {
      return new Response(e instanceof Error ? e.message : 'Failed to read file', { status: 502 })
    }
  })
}
