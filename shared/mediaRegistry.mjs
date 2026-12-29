import path from 'node:path'

const SPRITE_JSDELIVR = 'https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon'
const SPRITE_RAW = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon'
const CRIES_JSDELIVR_MAIN = 'https://cdn.jsdelivr.net/gh/PokeAPI/cries@main/cries/pokemon'
const CRIES_JSDELIVR_MASTER = 'https://cdn.jsdelivr.net/gh/PokeAPI/cries@master/cries/pokemon'
const CRIES_RAW_MAIN = 'https://raw.githubusercontent.com/PokeAPI/cries/main/cries/pokemon'
const CRIES_RAW_MASTER = 'https://raw.githubusercontent.com/PokeAPI/cries/master/cries/pokemon'

export const ALL_MEDIA_EXTS = Object.freeze(['png', 'gif', 'webp', 'jpg', 'jpeg', 'ogg', 'mp3'])

export const ASSET_IMAGE_CATEGORIES = Object.freeze([
  'trainer',
  'badge',
  'item',
  'location-map',
  'location-scene',
])

export const IMAGE_VARIANTS = {
  artwork: {
    contentType: 'image/png',
    ext: 'png',
    maxId: 1025,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/other/official-artwork/${id}.png`,
      `${SPRITE_RAW}/other/official-artwork/${id}.png`,
    ],
  },
  'artwork-shiny': {
    contentType: 'image/png',
    ext: 'png',
    maxId: 1025,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/other/official-artwork/shiny/${id}.png`,
      `${SPRITE_RAW}/other/official-artwork/shiny/${id}.png`,
    ],
  },
  home: {
    contentType: 'image/png',
    ext: 'png',
    maxId: 1025,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/other/home/${id}.png`,
      `${SPRITE_RAW}/other/home/${id}.png`,
    ],
  },
  'home-shiny': {
    contentType: 'image/png',
    ext: 'png',
    maxId: 1025,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/other/home/shiny/${id}.png`,
      `${SPRITE_RAW}/other/home/shiny/${id}.png`,
    ],
  },
  'home-female': {
    contentType: 'image/png',
    ext: 'png',
    maxId: 1025,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/other/home/female/${id}.png`,
      `${SPRITE_RAW}/other/home/female/${id}.png`,
    ],
  },
  showdown: {
    contentType: 'image/gif',
    ext: 'gif',
    maxId: 1025,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/other/showdown/${id}.gif`,
      `${SPRITE_RAW}/other/showdown/${id}.gif`,
    ],
  },
  'showdown-shiny': {
    contentType: 'image/gif',
    ext: 'gif',
    maxId: 1025,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/other/showdown/shiny/${id}.gif`,
      `${SPRITE_RAW}/other/showdown/shiny/${id}.gif`,
    ],
  },
  'sprite-gen1': {
    contentType: 'image/png',
    ext: 'png',
    maxId: 151,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/versions/generation-i/red-blue/transparent/${id}.png`,
      `${SPRITE_JSDELIVR}/versions/generation-i/yellow/transparent/${id}.png`,
      `${SPRITE_RAW}/versions/generation-i/red-blue/${id}.png`,
    ],
  },
  'sprite-gen2': {
    contentType: 'image/png',
    ext: 'png',
    maxId: 251,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/versions/generation-ii/crystal/transparent/${id}.png`,
      `${SPRITE_JSDELIVR}/versions/generation-ii/gold/transparent/${id}.png`,
      `${SPRITE_RAW}/versions/generation-ii/crystal/${id}.png`,
    ],
  },
  'sprite-gen3': {
    contentType: 'image/png',
    ext: 'png',
    maxId: 386,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/versions/generation-iii/emerald/${id}.png`,
      `${SPRITE_JSDELIVR}/versions/generation-iii/ruby-sapphire/${id}.png`,
      `${SPRITE_RAW}/versions/generation-iii/emerald/${id}.png`,
    ],
  },
  'sprite-gen4': {
    contentType: 'image/png',
    ext: 'png',
    maxId: 493,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/versions/generation-iv/platinum/${id}.png`,
      `${SPRITE_JSDELIVR}/versions/generation-iv/diamond-pearl/${id}.png`,
      `${SPRITE_RAW}/versions/generation-iv/platinum/${id}.png`,
    ],
  },
  'sprite-gen5': {
    contentType: 'image/gif',
    ext: 'gif',
    maxId: 649,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/versions/generation-v/black-white/animated/${id}.gif`,
      `${SPRITE_RAW}/versions/generation-v/black-white/animated/${id}.gif`,
      `${SPRITE_JSDELIVR}/versions/generation-v/black-white/${id}.png`,
    ],
  },
  'sprite-gen6': {
    contentType: 'image/png',
    ext: 'png',
    maxId: 721,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/versions/generation-vi/x-y/${id}.png`,
      `${SPRITE_JSDELIVR}/versions/generation-vi/omega-ruby-alpha-sapphire/${id}.png`,
      `${SPRITE_RAW}/versions/generation-vi/x-y/${id}.png`,
      `${SPRITE_RAW}/versions/generation-vi/omega-ruby-alpha-sapphire/${id}.png`,
    ],
  },
  'sprite-gen7': {
    contentType: 'image/gif',
    ext: 'gif',
    maxId: 809,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/versions/generation-vii/ultra-sun-ultra-moon/${id}.gif`,
      `${SPRITE_JSDELIVR}/versions/generation-vii/icons/${id}.png`,
      `${SPRITE_RAW}/versions/generation-vii/ultra-sun-ultra-moon/${id}.gif`,
      `${SPRITE_RAW}/versions/generation-vii/icons/${id}.png`,
    ],
  },
  'sprite-gen8': {
    contentType: 'image/webp',
    ext: 'webp',
    maxId: 898,
    urls: (id) => [
      `${SPRITE_JSDELIVR}/versions/generation-viii/sword-shield/${id}.webp`,
      `${SPRITE_JSDELIVR}/versions/generation-viii/brilliant-diamond-shining-pearl/${id}.webp`,
      `${SPRITE_JSDELIVR}/${id}.png`,
      `${SPRITE_RAW}/versions/generation-viii/sword-shield/${id}.webp`,
      `${SPRITE_RAW}/${id}.png`,
    ],
  },
}

export const AUDIO_VARIANTS = {
  'cry-latest': {
    contentType: 'audio/ogg',
    ext: 'ogg',
    maxId: 1025,
    urls: (id, slug) => {
      const list = [
        `${CRIES_JSDELIVR_MAIN}/latest/${id}.ogg`,
        `${CRIES_JSDELIVR_MASTER}/latest/${id}.ogg`,
        `${CRIES_RAW_MAIN}/latest/${id}.ogg`,
        `${CRIES_RAW_MASTER}/latest/${id}.ogg`,
      ]
      if (slug) list.push(`https://play.pokemonshowdown.com/audio/cries/${slug}.mp3`)
      return list
    },
  },
  'cry-legacy': {
    contentType: 'audio/ogg',
    ext: 'ogg',
    maxId: 649,
    urls: (id) => {
      const numericId = Number.parseInt(String(id), 10)
      if (!Number.isFinite(numericId) || numericId <= 0 || numericId > 649) {
        return []
      }
      return [
        `${CRIES_JSDELIVR_MAIN}/legacy/${id}.ogg`,
        `${CRIES_JSDELIVR_MASTER}/legacy/${id}.ogg`,
        `${CRIES_RAW_MAIN}/legacy/${id}.ogg`,
        `${CRIES_RAW_MASTER}/legacy/${id}.ogg`,
      ]
    },
  },
}

export const IMAGE_VARIANT_NAMES = Object.freeze(Object.keys(IMAGE_VARIANTS))
export const AUDIO_VARIANT_NAMES = Object.freeze(Object.keys(AUDIO_VARIANTS))

export function detectMediaContentType(filePath, fallback) {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.png') return 'image/png'
  if (ext === '.gif') return 'image/gif'
  if (ext === '.webp') return 'image/webp'
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.svg') return 'image/svg+xml'
  if (ext === '.ogg') return 'audio/ogg'
  if (ext === '.mp3') return 'audio/mpeg'
  return fallback
}

export function extFromUrlAndHeader(url, headerType, fallback) {
  const lowerUrl = String(url ?? '').toLowerCase().split('?')[0]
  const lowerHeader = String(headerType ?? '').toLowerCase()
  if (lowerUrl.endsWith('.mp3') || lowerHeader.includes('mpeg')) return 'mp3'
  if (lowerUrl.endsWith('.ogg') || lowerHeader.includes('ogg')) return 'ogg'
  if (lowerUrl.endsWith('.gif') || lowerHeader.includes('gif')) return 'gif'
  if (lowerUrl.endsWith('.webp') || lowerHeader.includes('webp')) return 'webp'
  if (lowerUrl.endsWith('.png') || lowerHeader.includes('png')) return 'png'
  return fallback
}

export function isAcceptableUpstreamContentType(kind, headerType) {
  const lower = String(headerType ?? '').toLowerCase()
  if (!lower) return true
  if (lower.includes('text/html') || lower.includes('application/json') || lower.includes('text/plain')) {
    return false
  }
  if (kind === 'image') {
    return lower.startsWith('image/') || lower.includes('octet-stream')
  }
  return lower.startsWith('audio/') || lower.includes('ogg') || lower.includes('mpeg') || lower.includes('octet-stream')
}

/**
 * 根据二进制魔数识别真实图片扩展名，避免 CDN（如 52poke thumb/*.png 实为 image/webp）扩展名失配。
 * @param {Buffer | Uint8Array | null | undefined} buf
 * @returns {'webp' | 'png' | 'gif' | 'jpg' | null}
 */
export function detectImageMagicExt(buf) {
  if (!buf || buf.length < 3) return null
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  if (buf.length < 4) return null
  // PNG: 89 50 4E 47
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png'
  // GIF: GIF8
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'gif'
  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) {
    return 'webp'
  }
  return null
}

export function hasValidMediaMagic(kind, buf) {
  if (!buf || buf.length < 3) return false

  if (kind === 'image') {
    return detectImageMagicExt(buf) !== null
  }

  if (buf.length < 4) return false

  if (kind === 'audio') {
    // OGG: OggS
    if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) return true
    // MP3: ID3 tag
    if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) return true
    // MP3: MPEG audio frame sync (covers 0xFF 0xFB / 0xF3 / 0xF2 / 0xE0)
    if (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) return true
    return false
  }

  return false
}
