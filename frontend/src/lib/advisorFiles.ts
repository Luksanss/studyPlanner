// The bytes of the files attached in Poradce. A chat message keeps only a record (AttachmentMeta in
// lib/attachments.ts); the bytes live here, in IndexedDB, so a reload keeps them without filling
// the localStorage quota that StudyState needs. Like the conversation, they stay in this browser,
// never reach backups, and go when the conversation or the app is reset. Without IndexedDB
// (private windows in some browsers) they live only in memory for this visit.

import {
  cleanName, isAttachmentType, MAX_FILE_BYTES, sniffType,
  type AttachmentMeta, type AttachmentType,
} from './attachments.ts'

export const FILES_DB = 'semester-v2-advisor-files'
const STORE = 'files'

/** Claude reads images best up to this long edge; bigger ones only cost more. */
export const IMAGE_MAX_EDGE = 1568
/** An image the browser can send as it is: a known kind, small, and not too large to look at. */
const KEEP_IMAGE_BYTES = 1_000_000

interface FileRecord {
  id: string
  mediaType: AttachmentType
  data: string
}

const memory = new Map<string, FileRecord>()
let opening: Promise<IDBDatabase | null> | null = null

function database(): Promise<IDBDatabase | null> {
  opening ??= new Promise(resolve => {
    try {
      const request = indexedDB.open(FILES_DB, 1)
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' })
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
      request.onblocked = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return opening
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await database()
  if (!db) return undefined
  return new Promise(resolve => {
    try {
      const tx = db.transaction(STORE, mode)
      const request = work(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(request ? request.result : undefined)
      tx.onerror = () => resolve(undefined)
      tx.onabort = () => resolve(undefined)
    } catch {
      resolve(undefined)
    }
  })
}

/** Keeps the bytes of newly attached files: at once in memory, then in IndexedDB. */
export function keepFiles(files: { id: string; mediaType: AttachmentType; data: string }[]): Promise<void> {
  for (const f of files) memory.set(f.id, { id: f.id, mediaType: f.mediaType, data: f.data })
  return run('readwrite', store => { for (const f of files) store.put({ id: f.id, mediaType: f.mediaType, data: f.data }) }).then(() => undefined)
}

/** The bytes of these files that this browser still has: id → base64. */
export async function loadFiles(ids: string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  const missing: string[] = []
  for (const id of new Set(ids)) {
    const hit = memory.get(id)
    if (hit) found.set(id, hit.data)
    else missing.push(id)
  }
  for (const id of missing) {
    const record = await run<FileRecord | undefined>('readonly', store => store.get(id))
    if (record && typeof record.data === 'string' && isAttachmentType(record.mediaType)) {
      memory.set(id, record)
      found.set(id, record.data)
    }
  }
  return found
}

/** Drops every file the conversation no longer refers to. */
export async function forgetFilesExcept(keep: string[]): Promise<void> {
  const wanted = new Set(keep)
  for (const id of memory.keys()) if (!wanted.has(id)) memory.delete(id)
  const stored = await run<IDBValidKey[]>('readonly', store => store.getAllKeys())
  const stale = (stored ?? []).filter(key => !wanted.has(String(key)))
  if (stale.length) await run('readwrite', store => { for (const key of stale) store.delete(key) })
}

/** Removes every attached file (a new conversation, or the app's reset). */
export async function clearFiles(): Promise<void> {
  memory.clear()
  await run('readwrite', store => store.clear())
}

/** A blob: URL to show or open a file; the caller revokes it. */
export function fileUrl(mediaType: AttachmentType, data: string): string {
  const bin = atob(data)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: mediaType }))
}

// ---- Preparing a file -----------------------------------------------------------------------

export interface PreparedFile {
  meta: AttachmentMeta
  data: string
}

/** The size that fits within `max` on the long edge, keeping the aspect ratio. */
export function fitWithin(width: number, height: number, max = IMAGE_MAX_EDGE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** The name for a converted image: the same stem with ".jpg". */
export const asJpegName = (name: string) => `${name.replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'obrázek'}.jpg`

function base64Of(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function head(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, 12).arrayBuffer())
}

/** Draws an image smaller (or just re-encodes one Claude does not read, e.g. HEIC in Safari) as JPEG. */
async function toJpeg(file: Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file)
    const { width, height } = fitWithin(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const g = canvas.getContext('2d')
    if (!g) return null
    // JPEG has no transparency: a transparent screenshot would otherwise turn black.
    g.fillStyle = '#ffffff'
    g.fillRect(0, 0, width, height)
    g.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    return await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85))
  } catch {
    return null
  }
}

/**
 * Turns a chosen, pasted or dropped file into an attachment, or says in Czech why it cannot be
 * one. PDFs go as they are, up to MAX_FILE_BYTES. Images that are big, large or of a kind Claude
 * does not read are drawn smaller and sent as JPEG; small ones go as they are.
 */
export async function prepareFile(file: File): Promise<PreparedFile | { error: string }> {
  const name = cleanName(file.name || 'obrázek.png')
  const sniffed = sniffType(await head(file))
  const pdf = sniffed === 'application/pdf' || (!sniffed && /\.pdf$/i.test(name))
  if (pdf) {
    if (sniffed !== 'application/pdf') return { error: `„${name}“ se tváří jako PDF, ale není to platné PDF.` }
    if (file.size > MAX_FILE_BYTES) return { error: `„${name}“ má ${(file.size / 1_000_000).toFixed(1).replace('.', ',')} MB, Poradce vezme PDF do ${MAX_FILE_BYTES / 1_000_000} MB.` }
    return { meta: { id: crypto.randomUUID(), name, mediaType: 'application/pdf', size: file.size }, data: await base64Of(file) }
  }
  if (!file.type.startsWith('image/') && !sniffed) return { error: `„${name}“ není obrázek ani PDF. Poradce vezme JPEG, PNG, GIF, WebP a PDF.` }

  let size = { width: 0, height: 0 }
  try {
    const bitmap = await createImageBitmap(file)
    size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
  } catch {
    return { error: `Obrázek „${name}“ se nepodařilo načíst.` }
  }
  if (sniffed && file.size <= KEEP_IMAGE_BYTES && Math.max(size.width, size.height) <= IMAGE_MAX_EDGE) {
    return { meta: { id: crypto.randomUUID(), name, mediaType: sniffed, size: file.size }, data: await base64Of(file) }
  }

  const jpeg = await toJpeg(file)
  if (!jpeg) return { error: `Obrázek „${name}“ se nepodařilo zmenšit.` }
  if (jpeg.size > MAX_FILE_BYTES) return { error: `Obrázek „${name}“ je i po zmenšení moc velký.` }
  return { meta: { id: crypto.randomUUID(), name: asJpegName(name), mediaType: 'image/jpeg', size: jpeg.size }, data: await base64Of(jpeg) }
}
