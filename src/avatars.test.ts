import { assert, test } from 'orca/testing'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createAvatarReader } from './avatars.ts'

test('avatar scan uses Bot ID, refreshes replaced uploads and falls back for missing images', async () => {
  const root = await mkdtemp(join(tmpdir(), 'session-monitor-images-'))
  try {
    const folder = join(root, 'renamed-home')
    await mkdir(folder)
    const record = join(folder, 'bot.json')
    const file = join(folder, 'avatar.png')
    const ids = new Set(['bot-a'])
    const reader = createAvatarReader(root, join(root, 'absent.asar'))
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRmcAAAAASUVORK5CYII=', 'base64')
    await writeFile(record, JSON.stringify({ id: 'bot-a', avatar: 'upload:rev1', avatarColor: '#ffeedd' }))
    assert.equal((await reader.scan(ids)).size, 0)
    await writeFile(file, png)
    const photo = (await reader.scan(ids)).get('bot-a')!
    assert.equal(photo.color, '#ffeedd')
    assert.equal(await reader.image('bot-a', photo.key), `data:image/png;base64,${png.toString('base64')}`)
    assert.equal(await reader.image('other-id', photo.key), null)
    await writeFile(record, JSON.stringify({ id: 'bot-a', avatar: 'upload:rev2' }))
    const updated = (await reader.scan(ids)).get('bot-a')!
    assert.notEqual(updated.key, photo.key)
    assert.equal(await reader.image('bot-a', photo.key), null)
    await rm(file)
    assert.equal((await reader.scan(ids)).size, 0)
    assert.equal(await reader.image('bot-a', updated.key), null)
    await writeFile(record, JSON.stringify({ id: 'bot-a', avatar: '🦊' }))
    assert.equal((await reader.scan(ids)).get('bot-a')?.emoji, '🦊')
  } finally {
    await rm(root, { force: true, recursive: true })
  }
})
