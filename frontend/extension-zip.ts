import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import type { Plugin } from 'vite'

const FOLDER = fileURLToPath(new URL('./extension/', import.meta.url))
const FILE = 'smartrecruit-extension.zip'
/** 1 January 2026: the same sources always give the same archive. */
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1

/** ZIP without compression: a few small files do not deserve a dependency. */
export function zip(files: { name: string; data: Buffer }[]): Buffer {
  const parts: Buffer[] = []
  const directory: Buffer[] = []
  let offset = 0
  for (const { name, data } of files) {
    const path = Buffer.from(name)
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0) // version needed
    common.writeUInt16LE(DOS_DATE, 8)
    common.writeUInt32LE(crc32(data), 10)
    common.writeUInt32LE(data.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(path.length, 22)
    parts.push(Buffer.from('PK\x03\x04'), common, path, data)
    const place = Buffer.alloc(14)
    place.writeUInt32LE(offset, 10)
    directory.push(Buffer.from('PK\x01\x02\x14\x00'), common, place, path)
    offset += 4 + common.length + path.length + data.length
  }
  const entries = Buffer.concat(directory)
  const end = Buffer.alloc(18)
  end.writeUInt16LE(files.length, 4)
  end.writeUInt16LE(files.length, 6)
  end.writeUInt32LE(entries.length, 8)
  end.writeUInt32LE(offset, 12)
  return Buffer.concat([...parts, entries, Buffer.from('PK\x05\x06'), end])
}

const archive = () =>
  zip(readdirSync(FOLDER).sort().map((name) => ({ name: `smartrecruit-extension/${name}`, data: readFileSync(FOLDER + name) })))

/** FE-TRACK-09: serves the browser extension of `extension/` for download, always in step with the application. */
export function extensionZip(): Plugin {
  return {
    name: 'smartrecruit-extension-zip',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: FILE, source: archive() })
    },
    configureServer(server) {
      server.middlewares.use(`/${FILE}`, (_request, response) => {
        response.setHeader('Content-Type', 'application/zip')
        response.end(archive())
      })
    },
  }
}
