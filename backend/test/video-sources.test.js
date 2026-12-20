import test from 'node:test'
import assert from 'node:assert/strict'
import { parseFolder, listVideoSources } from '../src/creator-tools/studio/video-sources.js'

const entry = (id, href, title) => `<div class="flip-entry" id="entry-${id}" tabindex="0" role="link"><div class="flip-entry-info"><a href="${href}" target="_blank"><div class="flip-entry-visual"></div><div class="flip-entry-title">${title}</div></a></div></div>`
const page = (...entries) => `<html><head><title>x</title></head><body><div class="flip-entries">${entries.join('')}</div></body></html>`

test('reads folders, videos and pictures from Drive\'s public folder view', () => {
  const items = parseFolder(page(entry('f1', 'https://drive.google.com/drive/folders/f1', '까페'), entry('v1', 'https://drive.google.com/file/d/v1/view', 'FOODIE_1.MP4'), entry('i1', 'https://drive.google.com/file/d/i1/view', 'IMG_&amp;1.JPG')))
  assert.deepEqual(items, [{ id: 'f1', name: '까페', kind: 'folder' }, { id: 'v1', name: 'FOODIE_1.MP4', kind: 'video' }, { id: 'i1', name: 'IMG_&1.JPG', kind: 'image' }])
})

test('each filled sub-folder is a group, loose files come last as 기타, empty folders are left out', async () => {
  const pages = {
    top: page(entry('cafe', 'https://drive.google.com/drive/folders/cafe', '까페'), entry('view', 'https://drive.google.com/drive/folders/view', '풍경'), entry('v1', 'https://drive.google.com/file/d/v1/view', 'a.mp4')),
    cafe: page(entry('v2', 'https://drive.google.com/file/d/v2/view', 'b.mov')),
    view: page(),
  }
  const fetcher = async url => ({ ok: true, text: async () => pages[new URL(url).searchParams.get('id')] })
  const sources = await listVideoSources({ folder: 'top', fetcher })
  assert.equal(sources.folderUrl, 'https://drive.google.com/drive/folders/top')
  assert.deepEqual(sources.groups, [{ name: '까페', items: [{ id: 'v2', name: 'b.mov', kind: 'video' }] }, { name: '기타', items: [{ id: 'v1', name: 'a.mp4', kind: 'video' }] }])
  const alone = await listVideoSources({ folder: 'view', fetcher: async () => ({ ok: true, text: async () => page(entry('v1', 'https://drive.google.com/file/d/v1/view', 'a.mp4')) }) })
  assert.deepEqual(alone.groups.map(g => g.name), [''])
})
