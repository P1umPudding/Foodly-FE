// Reads single entries of a ZIP straight from the file (#647): only its directory and the entry asked for are ever in
// memory, so a 500 MB export opens on a phone. fflate only inflates; its own readers want the whole file or a pass over
// all of it per lookup. Layout: PKWARE APPNOTE 4.3. The file is foreign: every size and offset is checked.
import { Inflate } from 'fflate'

export type ZipEntry = {
  path: string
  // `maxBytes` holds for what really comes out, whatever the directory claims.
  read: (maxBytes: number) => Promise<Uint8Array<ArrayBuffer>>
}

export class ZipError extends Error {
  constructor(readonly kind: 'broken' | 'encrypted' | 'too-large') {
    super(`ZIP ${kind}`)
    this.name = 'ZipError'
  }
}

const END_SIGNATURE = 0x06054b50
const DIRECTORY_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50
const END_BYTES = 22
const DIRECTORY_BYTES = 46
const LOCAL_BYTES = 30
const MAX_COMMENT = 0xffff
// Some 100 bytes per entry: enough for far more files than a recipe export has.
const MAX_DIRECTORY = 20_000_000
const STORED = 0
const DEFLATED = 8
const PIECE = 256 * 1024
// Deflate grows a byte to at most 1032, so one of these puts out 16 MB at worst before the limit is checked.
const STEP = 16 * 1024

export async function isZip(file: Blob): Promise<boolean> {
  const head = await viewOf(file, 0, 4)
  // An empty ZIP has nothing but its end record.
  return head.byteLength === 4 && [LOCAL_SIGNATURE, END_SIGNATURE].includes(head.getUint32(0, true))
}

export async function readZip(file: Blob): Promise<ZipEntry[]> {
  const tail = await viewOf(file, Math.max(0, file.size - END_BYTES - MAX_COMMENT), file.size)
  let end = tail.byteLength - END_BYTES
  while (end >= 0 && tail.getUint32(end, true) !== END_SIGNATURE) end--
  if (end < 0) throw new ZipError('broken')
  const count = tail.getUint16(end + 10, true)
  const size = tail.getUint32(end + 12, true)
  const start = tail.getUint32(end + 16, true)
  // Also ZIP64, whose real values sit elsewhere: no file within our limit needs it.
  if (start + size > file.size || size > MAX_DIRECTORY) throw new ZipError('broken')

  const directory = await viewOf(file, start, start + size)
  const entries: ZipEntry[] = []
  let at = 0
  for (let i = 0; i < count; i++) {
    if (at + DIRECTORY_BYTES > size || directory.getUint32(at, true) !== DIRECTORY_SIGNATURE)
      throw new ZipError('broken')
    const encrypted = (directory.getUint16(at + 8, true) & 1) === 1
    const method = directory.getUint16(at + 10, true)
    const packed = directory.getUint32(at + 20, true)
    const nameLength = directory.getUint16(at + 28, true)
    const next =
      at + DIRECTORY_BYTES + nameLength + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true)
    const offset = directory.getUint32(at + 42, true)
    if (next > size) throw new ZipError('broken')
    const path = new TextDecoder().decode(new Uint8Array(directory.buffer, at + DIRECTORY_BYTES, nameLength))
    // Some Windows tools write backslashes.
    entries.push({
      path: path.replace(/\\/g, '/'),
      read: (maxBytes) => readEntry(file, { encrypted, method, packed, offset }, maxBytes),
    })
    at = next
  }
  return entries
}

async function readEntry(
  file: Blob,
  { encrypted, method, packed, offset }: { encrypted: boolean; method: number; packed: number; offset: number },
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  if (encrypted) throw new ZipError('encrypted')
  const local = await viewOf(file, offset, offset + LOCAL_BYTES)
  if (local.byteLength < LOCAL_BYTES || local.getUint32(0, true) !== LOCAL_SIGNATURE) throw new ZipError('broken')
  // The local header's own lengths: its extra field may differ from the directory's.
  const start = offset + LOCAL_BYTES + local.getUint16(26, true) + local.getUint16(28, true)
  if (start + packed > file.size) throw new ZipError('broken')
  const data = file.slice(start, start + packed)
  if (method === STORED) {
    if (packed > maxBytes) throw new ZipError('too-large')
    return new Uint8Array(await data.arrayBuffer())
  }
  if (method !== DEFLATED) throw new ZipError('broken')
  return inflate(data, maxBytes)
}

// Piece by piece, so an entry that blows up stops at the limit instead of filling the memory.
async function inflate(data: Blob, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> {
  const pieces: Uint8Array[] = []
  let length = 0
  let finished = false
  const inflater = new Inflate((piece, final) => {
    length += piece.length
    if (length > maxBytes) throw new ZipError('too-large')
    pieces.push(piece)
    finished = final
  })
  for (let at = 0; at < data.size && !finished; at += PIECE) {
    const packed = new Uint8Array(await data.slice(at, at + PIECE).arrayBuffer())
    try {
      for (let from = 0; from < packed.length && !finished; from += STEP)
        inflater.push(packed.subarray(from, from + STEP), at + from + STEP >= data.size)
    } catch (e) {
      throw e instanceof ZipError ? e : new ZipError('broken')
    }
  }
  if (!finished) throw new ZipError('broken')
  const all = new Uint8Array(length)
  let at = 0
  for (const piece of pieces) {
    all.set(piece, at)
    at += piece.length
  }
  return all
}

async function viewOf(file: Blob, start: number, end: number): Promise<DataView<ArrayBuffer>> {
  return new DataView(await file.slice(start, end).arrayBuffer())
}
