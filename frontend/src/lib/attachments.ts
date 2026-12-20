// Images and PDFs attached to a Poradce message: the kinds Claude reads, the size limits, and the
// checks both sides run. Shared by the chat (src/lib/advisor.ts, advisorFiles.ts) and the server
// (server/advisor.ts), so it imports nothing.
//
// The limits follow from the hosting, not from Claude: a Vercel function takes at most 4.5 MB of
// request body, and base64 makes a file a third bigger, so one request carries at most 3 MB of
// attachments. Images are scaled down in the browser first (advisorFiles.ts), so this mostly
// bounds PDFs.

export const ATTACHMENT_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'application/pdf'] as const
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number]

/** Files one message can carry. */
export const MAX_ATTACHMENTS = 4
/** Files one request can carry, from all the recent turns together. */
export const MAX_REQUEST_ATTACHMENTS = 10
/** Decoded bytes of one file, and of all files in one request. */
export const MAX_FILE_BYTES = 3_000_000
export const MAX_REQUEST_ATTACHMENT_BYTES = 3_000_000
export const MAX_ATTACHMENT_NAME = 120

/** A file as a chat message keeps it; the bytes live apart (advisorFiles.ts). */
export interface AttachmentMeta {
  id: string
  name: string
  mediaType: AttachmentType
  /** Decoded bytes. */
  size: number
}

/** A file as POST /api/advisor carries it: base64 without the data: prefix. */
export interface WireAttachment {
  name: string
  mediaType: AttachmentType
  data: string
}

export const isAttachmentType = (v: unknown): v is AttachmentType => ATTACHMENT_TYPES.includes(v as AttachmentType)
export const isImage = (type: AttachmentType) => type !== 'application/pdf'

/** A file name fit for a label: no control characters or angle brackets, at most MAX_ATTACHMENT_NAME. */
export function cleanName(name: string, fallback = 'příloha'): string {
  // eslint-disable-next-line no-control-regex
  const clean = name.replace(/\s+/g, ' ').replace(/[\u0000-\u001f\u007f<>]/g, '').trim()
  if (!clean) return fallback
  if (clean.length <= MAX_ATTACHMENT_NAME) return clean
  const dot = clean.lastIndexOf('.')
  const ext = dot > 0 && clean.length - dot <= 6 ? clean.slice(dot) : ''
  return `${clean.slice(0, MAX_ATTACHMENT_NAME - ext.length - 1).trimEnd()}…${ext}`
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/** Bytes a base64 string decodes to, or null when it is not base64. */
export function decodedSize(data: string): number | null {
  if (data.length % 4 !== 0 || !BASE64.test(data)) return null
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
  return (data.length / 4) * 3 - padding
}

/** The kind the first bytes say a file is, whatever its name or declared type. */
export function sniffType(head: Uint8Array): AttachmentType | null {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, j) => head[i + j] === b)
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return 'application/pdf' // %PDF-
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif' // GIF8
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp' // RIFF....WEBP
  return null
}

/** The first bytes of base64 data (16 characters are 12 bytes, enough for every signature). */
export function headOf(data: string): Uint8Array {
  try {
    const bin = atob(data.slice(0, 16))
    return Uint8Array.from(bin, c => c.charCodeAt(0))
  } catch {
    return new Uint8Array()
  }
}

/** Why a file cannot go to Poradce, in Czech, or null when it can. */
export function attachmentProblem(file: { name: string; mediaType: string; data: string }): string | null {
  const name = cleanName(file.name)
  if (!isAttachmentType(file.mediaType)) return `Příloha „${name}“ není obrázek ani PDF.`
  const size = decodedSize(file.data)
  if (size === null || size === 0) return `Příloha „${name}“ je poškozená.`
  if (size > MAX_FILE_BYTES) return `Příloha „${name}“ je větší než ${MAX_FILE_BYTES / 1_000_000} MB.`
  if (sniffType(headOf(file.data)) !== file.mediaType) return `Příloha „${name}“ není ${file.mediaType === 'application/pdf' ? 'PDF' : 'obrázek'}, za který se vydává.`
  return null
}

/** "1,2 MB", "340 kB". */
export function formatSize(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1).replace('.', ',')} MB`
  return `${Math.max(1, Math.round(bytes / 1000))} kB`
}
