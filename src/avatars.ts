import { open, readdir, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { findOrcaCli } from './orca-cli.ts'
import type { Avatar } from './protocol.ts'

type Entry = { files?: Record<string, Entry>; offset?: string; size?: number; unpacked?: boolean }
type Asset = { path: string; size: number; offset: number; mime: string; fingerprint?: string }
type Picture = { avatar: Avatar; asset?: Asset }
const MAX_PNG = 2 * 1024 * 1024
// Electron's Node worker treats app.asar as a virtual directory. Use its raw FS
// for archive reads without disabling ASAR handling for anything else in the worker.
const archiveFs: Pick<typeof import('node:fs/promises'), 'open' | 'stat'> = process.versions.electron
  ? createRequire(import.meta.url)('original-fs').promises
  : { open, stat }
const fingerprint = (file: { ino: number; size: number; mtimeMs: number; ctimeMs: number }) =>
  `${file.ino}:${file.size}:${file.mtimeMs}:${file.ctimeMs}`

async function bytes(path: string, length: number, offset = 0, opener = open): Promise<Buffer> {
  const file = await opener(path, 'r')
  try {
    const buffer = Buffer.alloc(length)
    let read = 0
    while (read < length) {
      const part = await file.read(buffer, read, length - read, offset + read)
      if (!part.bytesRead) throw new Error('Incomplete image or ASAR header')
      read += part.bytesRead
    }
    return buffer
  } finally {
    await file.close()
  }
}

function installedArchive(): string | undefined {
  const cli = findOrcaCli()
  if (cli) {
    const folder = dirname(realpathSync(cli))
    return process.platform === 'darwin'
      ? resolve(folder, '../app.asar')
      : resolve(folder, '../resources/app.asar')
  }
}

function botRoot(): string {
  const custom = process.env.ORCA_USER_DATA_PATH
  const home = homedir()
  const appData = process.platform === 'darwin' ? join(home, 'Library', 'Application Support')
    : process.platform === 'win32' ? process.env.APPDATA ?? join(home, 'AppData', 'Roaming')
      : process.env.XDG_CONFIG_HOME ?? join(home, '.config')
  const shared = join(home, '.orca')
  const profiles = [shared, join(appData, 'Orca'), join(appData, 'Orca-dev')]
  if (process.env.XDG_DATA_HOME) profiles.push(join(process.env.XDG_DATA_HOME, 'Orca'))
  const profile = custom && resolve(custom).toLowerCase()
  return join(profile && !profiles.some(path => path.toLowerCase() === profile) ? custom! : shared, 'bots')
}

// Read the installed renderer's WebP index and only the matching mascot's bytes.
async function mascotIndex(path: string): Promise<Map<string, Asset>> {
  const header = await bytes(path, 16, 0, archiveFs.open)
  const start = 8 + header.readUInt32LE(4)
  const length = header.readUInt32LE(12)
  if (length > 16 * 1024 * 1024 || start < length + 16) throw new Error('Invalid ASAR header')
  const root = JSON.parse((await bytes(path, length, 16, archiveFs.open)).toString()) as Entry
  const files = root.files?.out?.files?.renderer?.files?.assets?.files ?? {}
  const result = new Map<string, Asset>()
  for (const [name, entry] of Object.entries(files)) {
    const mascot = /^([A-Z][1-9])-[\w-]{8}\.webp$/.exec(name)?.[1]
    if (!mascot || !entry.size || entry.size > MAX_PNG) continue
    const offset = Number(entry.offset)
    if (entry.unpacked) {
      result.set(mascot, { path: join(path + '.unpacked', 'out', 'renderer', 'assets', name), size: entry.size, offset: 0, mime: 'image/webp' })
    } else if (Number.isSafeInteger(offset) && offset >= 0) {
      result.set(mascot, { path, size: entry.size, offset: start + offset, mime: 'image/webp' })
    }
  }
  return result
}

export function createAvatarReader(root = botRoot(), archive = installedArchive()) {
  let pictureByBot = new Map<string, Picture>()
  let version = ''
  let mascots = new Map<string, Asset>()
  const cache = new Map<string, { key: string; data: string }>()

  async function scan(ids: Set<string>): Promise<Map<string, Avatar>> {
    const archiveStat = archive ? await archiveFs.stat(archive).catch(() => null) : null
    const nextVersion = archiveStat ? `${archiveStat.size}.${archiveStat.mtimeMs}` : ''
    if (nextVersion !== version) {
      mascots = archive && nextVersion ? await mascotIndex(archive).catch(() => new Map()) : new Map()
      version = nextVersion
    }
    const folders = await readdir(root, { withFileTypes: true }).catch(() => [])
    const pictures = new Map<string, Picture>()
    for (const folder of folders) {
      if (!folder.isDirectory()) continue
      const path = join(root, folder.name)
      try {
        const metadata = join(path, 'bot.json')
        const meta = await stat(metadata)
        if (!meta.isFile() || meta.size > 256 * 1024) continue
        const { id, avatar, avatarColor } = JSON.parse((await bytes(metadata, meta.size)).toString())
        if (!ids.has(id) || typeof avatar !== 'string' || !avatar) continue
        const color = typeof avatarColor === 'string' && /^#[0-9a-f]{6}$/i.test(avatarColor) ? avatarColor : undefined
        if (avatar.startsWith('mascot:')) {
          const asset = mascots.get(avatar.slice(7))
          if (asset) pictures.set(id, { avatar: { key: `${avatar}:${version}`, color }, asset })
        } else if (/^upload:[\w-]{1,100}$/.test(avatar)) {
          const image = join(path, 'avatar.png')
          const file = await stat(image)
          if (file.isFile() && file.size > 8 && file.size <= MAX_PNG) {
            const revision = fingerprint(file)
            pictures.set(id, {
              avatar: { key: `${avatar}:${revision}`, color },
              asset: { path: image, size: file.size, offset: 0, mime: 'image/png', fingerprint: revision },
            })
          }
        } else if (avatar.length <= 24 && /\p{Extended_Pictographic}/u.test(avatar)) {
          pictures.set(id, { avatar: { key: avatar, emoji: avatar, color } })
        }
      } catch {
        // A missing/replaced record or picture is retried on the next scan.
      }
    }
    pictureByBot = pictures
    for (const [id, item] of cache) {
      if (pictures.get(id)?.avatar.key !== item.key) cache.delete(id)
    }
    return new Map([...pictures].map(([id, picture]) => [id, picture.avatar]))
  }

  async function image(id: string, key: string): Promise<string | null> {
    const picture = pictureByBot.get(id)
    if (!picture?.asset || picture.avatar.key !== key) return null
    const remembered = cache.get(id)
    if (remembered?.key === key) return remembered.data
    const { path, size, offset, mime } = picture.asset
    try {
      const image = await bytes(path, size, offset, path === archive ? archiveFs.open : open)
      if (picture.asset.fingerprint && fingerprint(await stat(path)) !== picture.asset.fingerprint) return null
      if (pictureByBot.get(id)?.avatar.key !== key) return null
      if (mime === 'image/png' && image.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') return null
      if (mime === 'image/webp' && image.toString('ascii', 8, 12) !== 'WEBP') return null
      const data = `data:${mime};base64,${image.toString('base64')}`
      if (cache.size >= 24) cache.delete(cache.keys().next().value!)
      cache.set(id, { key, data })
      return data
    } catch {
      return null
    }
  }

  return { scan, image }
}
