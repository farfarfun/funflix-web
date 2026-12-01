// 静态文件服务 + SPA 回退，照搬原 Python 包 `funflix_web/spa.py` 的规则：
// - `assets/**`（Vite 产物，文件名带内容 hash）未命中时直接 404，不回退 index.html，
//   否则浏览器会把一个本该是 JS/CSS 的 404 当成 HTML 解析，报错跟真实原因对不上。
// - 其他看起来像文件的路径（最后一段带 `.`，例如 favicon.ico）同样直接 404。
// - 除此之外的未命中一律回退到 index.html，交给前端路由处理。
import { createReadStream } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib'

const gzipAsync = promisify(gzip)
const brotliAsync = promisify(brotliCompress)

const ASSETS_PREFIX = 'assets/'
const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable'
const NO_CACHE = 'no-cache'
const COMPRESS_MIN_SIZE = 1024
const COMPRESS_MAX_SIZE = 5 * 1024 * 1024
const MAX_COMPRESS_CACHE_ENTRIES = 128

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
}

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.map'])

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
}

export const BUILD_HINT =
  '前端尚未构建。请先执行：\n' +
  '    pnpm install && pnpm build\n' +
  '构建产物会写入 dist/，之后重启服务即可。'

export async function frontendReady(staticDir) {
  try {
    const s = await stat(path.join(staticDir, 'index.html'))
    return s.isFile()
  } catch {
    return false
  }
}

function looksLikeFile(urlPath) {
  const name = urlPath.split('/').pop() ?? ''
  if (name === '' || name === '.' || name === '..') return false
  return name.includes('.')
}

// 把请求路径安全地解析到 staticDir 内部，拒绝 `..` 逃逸。
function safeResolve(staticDir, relPath) {
  const resolved = path.normalize(path.join(staticDir, relPath))
  const base = path.normalize(staticDir + path.sep)
  if (resolved !== path.normalize(staticDir) && !resolved.startsWith(base)) {
    return null
  }
  return resolved
}

async function statFileInside(staticDirReal, filePath) {
  try {
    const resolvedReal = await realpath(filePath)
    const base = staticDirReal.endsWith(path.sep) ? staticDirReal : staticDirReal + path.sep
    if (resolvedReal !== staticDirReal && !resolvedReal.startsWith(base)) {
      return null
    }
    const s = await stat(resolvedReal)
    return s.isFile() ? s : null
  } catch {
    return null
  }
}

function makeEtag(fileStat, encoding) {
  const suffix = encoding ? `-${encoding}` : ''
  return `W/"${fileStat.size.toString(16)}-${Math.trunc(fileStat.mtimeMs).toString(16)}${suffix}"`
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch) return false
  const raw = String(ifNoneMatch).trim()
  if (raw === '*') return true
  const stripWeak = (v) => v.trim().replace(/^W\//, '')
  const target = stripWeak(etag)
  return raw.split(',').some((candidate) => stripWeak(candidate) === target)
}

function pickEncoding(acceptEncoding) {
  if (/\bbr\b/.test(acceptEncoding)) return 'br'
  if (/\bgzip\b/.test(acceptEncoding)) return 'gzip'
  return null
}

async function sendFile(res, req, filePath, fileStat, cacheControl, compressCache) {
  const ext = path.extname(filePath).toLowerCase()
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream'
  const isHead = req.method === 'HEAD'

  const acceptEncoding = req.headers['accept-encoding'] ?? ''
  const isCompressible =
    fileStat.size >= COMPRESS_MIN_SIZE &&
    fileStat.size <= COMPRESS_MAX_SIZE &&
    COMPRESSIBLE_EXTS.has(ext)
  const encoding = isCompressible ? pickEncoding(acceptEncoding) : null
  const etag = makeEtag(fileStat, encoding)
  const varyHeader = isCompressible ? { Vary: 'Accept-Encoding' } : {}

  if (etagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, {
      ...SECURITY_HEADERS,
      ETag: etag,
      'Cache-Control': cacheControl,
      ...varyHeader,
    })
    res.end()
    return
  }

  if (!encoding) {
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': contentType,
      'Content-Length': fileStat.size,
      'Cache-Control': cacheControl,
      ETag: etag,
      ...varyHeader,
    })
    if (isHead) {
      res.end()
      return
    }
    await new Promise((resolve, reject) => {
      const stream = createReadStream(filePath)
      const onResClose = () => {
        if (!stream.destroyed) stream.destroy()
      }
      res.once('close', onResClose)
      stream.on('error', (err) => {
        res.off('close', onResClose)
        reject(err)
      })
      stream.on('close', () => {
        res.off('close', onResClose)
        resolve()
      })
      stream.pipe(res)
    })
    return
  }

  const cacheKey = `${encoding}:${filePath}:${fileStat.size}:${Math.trunc(fileStat.mtimeMs)}`
  let compressed = compressCache.get(cacheKey)
  if (compressed) {
    // 命中时刷新 LRU 顺序
    compressCache.delete(cacheKey)
    compressCache.set(cacheKey, compressed)
  } else {
    const raw = await readFile(filePath)
    compressed =
      encoding === 'br'
        ? await brotliAsync(raw, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } })
        : await gzipAsync(raw)
    if (compressCache.size >= MAX_COMPRESS_CACHE_ENTRIES) {
      const oldestKey = compressCache.keys().next().value
      if (oldestKey !== undefined) compressCache.delete(oldestKey)
    }
    compressCache.set(cacheKey, compressed)
  }

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Encoding': encoding,
    'Content-Length': compressed.length,
    'Cache-Control': cacheControl,
    ETag: etag,
    Vary: 'Accept-Encoding',
  })
  res.end(isHead ? undefined : compressed)
}

// webPrefix 例如 '/web'；staticDir 是 dist/ 的绝对路径。
export function createStaticHandler(staticDir, webPrefix) {
  const compressCache = new Map()
  let cachedStaticDirReal = null

  async function resolveStaticDirReal() {
    if (cachedStaticDirReal !== null) return cachedStaticDirReal
    const resolved = await realpath(staticDir)
    cachedStaticDirReal = resolved
    return resolved
  }

  return async function handleStatic(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, {
        ...SECURITY_HEADERS,
        Allow: 'GET, HEAD',
        'Content-Type': 'text/plain; charset=utf-8',
      })
      res.end('Method Not Allowed')
      return
    }

    if (!(await frontendReady(staticDir))) {
      cachedStaticDirReal = null
      res.writeHead(503, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(BUILD_HINT)
      return
    }

    let url
    let relPath
    try {
      url = new URL(req.url ?? '/', 'http://internal')
      relPath = decodeURIComponent(url.pathname.slice(webPrefix.length))
    } catch {
      res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' })
      res.end('Bad Request')
      return
    }
    if (relPath.startsWith('/')) relPath = relPath.slice(1)
    if (relPath === '') relPath = 'index.html'

    const staticDirReal = await resolveStaticDirReal()
    const servedFromAssets = relPath.startsWith(ASSETS_PREFIX)

    let target = safeResolve(staticDir, relPath)
    let fileStat = target ? await statFileInside(staticDirReal, target) : null

    if (!fileStat && relPath.endsWith('/')) {
      target = safeResolve(staticDir, relPath + 'index.html')
      fileStat = target ? await statFileInside(staticDirReal, target) : null
    }

    let servedIndexFallback = false
    if (!fileStat) {
      if (servedFromAssets || looksLikeFile(relPath)) {
        res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not Found')
        return
      }
      target = path.join(staticDir, 'index.html')
      fileStat = await statFileInside(staticDirReal, target)
      servedIndexFallback = true
      if (!fileStat) {
        res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('Not Found')
        return
      }
    }

    const cacheControl = servedFromAssets && !servedIndexFallback ? IMMUTABLE_CACHE : NO_CACHE
    await sendFile(res, req, target, fileStat, cacheControl, compressCache)
  }
}
