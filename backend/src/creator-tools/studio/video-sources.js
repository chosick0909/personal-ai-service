// 영상 소스: footage students can use, kept in one shared Google Drive folder ("링크가 있는 모든 사용자" 보기).
// Drive's public folder view lists it without any key; each sub-folder becomes a group. Previews play in 훅ai, downloads open Drive.
export const SOURCES_FOLDER = '16RJX87tFmT_nBO-bxe9KFQm1HFK6vAXB'
const KEEP_MS = 10 * 60 * 1000
const decode = text => text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))

// One folder's entries from Drive's embedded folder view: [{ id, name, kind: 'folder'|'video'|'image'|'file' }].
export function parseFolder(html) {
  return [...String(html).matchAll(/<div class="flip-entry" id="entry-([\w-]+)"[\s\S]*?<a href="([^"]*)"[\s\S]*?<div class="flip-entry-title">([^<]*)<\/div>/g)].map(([, id, href, title]) => {
    const name = decode(title).trim()
    const kind = /\/folders\//.test(href) ? 'folder' : /\.(mp4|mov|m4v|webm)$/i.test(name) ? 'video' : /\.(jpe?g|png|heic|webp|gif)$/i.test(name) ? 'image' : 'file'
    return { id, name, kind }
  })
}

const readFolder = async (id, fetcher) => {
  const response = await fetcher(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh) HookAI' }, signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(`drive folder ${response.status}`)
  return parseFolder(await response.text())
}

const publicItem = item => ({ id: item.id, name: item.name, kind: item.kind })

// Each sub-folder (one level down) is its own group, loose files come last. Empty groups are left out.
export async function listVideoSources({ folder = SOURCES_FOLDER, fetcher = fetch } = {}) {
  const top = await readFolder(folder, fetcher)
  const files = top.filter(item => item.kind !== 'folder')
  const folders = await Promise.all(top.filter(item => item.kind === 'folder').map(async sub => ({ name: sub.name, items: (await readFolder(sub.id, fetcher).catch(() => [])).filter(item => item.kind !== 'folder') })))
  const named = folders.filter(group => group.items.length)
  // Loose files sit beside the named groups as '기타'; with no named group they are simply the list.
  const groups = [...named, { name: named.length ? '기타' : '', items: files }].filter(group => group.items.length).map(group => ({ name: group.name, items: group.items.map(publicItem) }))
  return { folderUrl: `https://drive.google.com/drive/folders/${folder}`, groups }
}

let kept = null
// The list as last read, for up to ten minutes; a failed read falls back to the last good list.
export async function videoSources(options = {}, now = Date.now()) {
  if (kept && now - kept.at < KEEP_MS) return kept.value
  try {
    const value = await listVideoSources(options)
    kept = { at: now, value }
    return value
  } catch (error) {
    if (kept) return kept.value
    throw error
  }
}
export const forgetVideoSources = () => { kept = null }
