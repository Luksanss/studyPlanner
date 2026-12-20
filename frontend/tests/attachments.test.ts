import test from 'node:test'
import assert from 'node:assert/strict'
import { attachmentProblem, cleanName, decodedSize, formatSize, headOf, MAX_ATTACHMENT_NAME, sniffType } from '../src/lib/attachments.ts'
import { asJpegName, fitWithin, IMAGE_MAX_EDGE } from '../src/lib/advisorFiles.ts'

const bytes = (...b: number[]) => Uint8Array.from(b)
const ascii = (text: string) => Uint8Array.from(Buffer.from(text))

test('Files are recognised by their first bytes, not their names', () => {
  assert.equal(sniffType(ascii('%PDF-1.7')), 'application/pdf')
  assert.equal(sniffType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)), 'image/png')
  assert.equal(sniffType(bytes(0xff, 0xd8, 0xff, 0xe0)), 'image/jpeg')
  assert.equal(sniffType(ascii('GIF89a')), 'image/gif')
  assert.equal(sniffType(ascii('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp')
  assert.equal(sniffType(ascii('RIFF\0\0\0\0WAVEfmt ')), null, 'a WAV is not a WebP')
  assert.equal(sniffType(ascii('<svg xmlns=')), null)
  assert.deepEqual([...headOf(Buffer.from('%PDF-1.4 and more').toString('base64'))].slice(0, 5), [...ascii('%PDF-')])
})

test('Base64 sizes are exact, and anything that is not base64 is refused', () => {
  assert.equal(decodedSize(''), 0)
  assert.equal(decodedSize('QQ=='), 1)
  assert.equal(decodedSize('QUI='), 2)
  assert.equal(decodedSize('QUJD'), 3)
  assert.equal(decodedSize(Buffer.alloc(1000).toString('base64')), 1000)
  for (const bad of ['QUJ', 'QU=D', 'data:application/pdf;base64,QUJD', 'QUJD\n']) assert.equal(decodedSize(bad), null, bad)
})

test('Names are cleaned for labels and shortened keeping the extension', () => {
  assert.equal(cleanName('  Snímek\tobrazovky\n2026.png '), 'Snímek obrazovky 2026.png')
  assert.equal(cleanName('<b>rozvrh</b>.pdf'), 'brozvrh/b.pdf')
  assert.equal(cleanName('\u0000'), 'příloha')
  const long = cleanName(`${'a'.repeat(300)}.pdf`)
  assert.equal(long.length, MAX_ATTACHMENT_NAME)
  assert.ok(long.endsWith('….pdf'))
})

test('A file\'s problem is said in Czech, or there is none', () => {
  const pdf = Buffer.from('%PDF-1.4 test').toString('base64')
  assert.equal(attachmentProblem({ name: 'a.pdf', mediaType: 'application/pdf', data: pdf }), null)
  assert.match(attachmentProblem({ name: 'a.png', mediaType: 'image/png', data: pdf })!, /„a\.png“ není obrázek, za který se vydává/)
  assert.match(attachmentProblem({ name: 'a.heic', mediaType: 'image/heic', data: pdf })!, /není obrázek ani PDF/)
  assert.match(attachmentProblem({ name: 'a.pdf', mediaType: 'application/pdf', data: '' })!, /poškozená/)
})

test('Sizes read the Czech way', () => {
  assert.equal(formatSize(340_123), '340 kB')
  assert.equal(formatSize(12), '1 kB')
  assert.equal(formatSize(1_234_567), '1,2 MB')
})

test('Images are scaled to Claude\'s long edge, never up', () => {
  assert.deepEqual(fitWithin(4032, 3024), { width: IMAGE_MAX_EDGE, height: 1176 })
  assert.deepEqual(fitWithin(1000, 4000), { width: 392, height: IMAGE_MAX_EDGE })
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 })
  assert.equal(asJpegName('IMG_0042.HEIC'), 'IMG_0042.jpg')
  assert.equal(asJpegName('Snímek obrazovky.png'), 'Snímek obrazovky.jpg')
  assert.equal(asJpegName('.png'), 'obrázek.jpg')
})
