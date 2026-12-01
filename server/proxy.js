// 反向代理到 funflix-api 后端（`funflix-api start`）。只用内置 http/https，不加第三方依赖。
// 存在的理由：funflix-api 自身没有 CORS 中间件，前端独立部署后必须走同源，
// 由这一层把 /api、/healthz 转发到真实后端，浏览器眼里全程只有一个源。
import http from 'node:http'
import https from 'node:https'
import { redactUrl } from './url.js'

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

function stripHopByHop(headers) {
  const out = {}
  const connTokens = new Set()
  const conn = headers.connection
  if (typeof conn === 'string') {
    for (const token of conn.split(',')) {
      const name = token.trim().toLowerCase()
      if (name) connTokens.add(name)
    }
  }
  for (const [k, v] of Object.entries(headers)) {
    const lower = k.toLowerCase()
    if (HOP_BY_HOP_HEADERS.has(lower) || connTokens.has(lower)) continue
    out[k] = v
  }
  return out
}

/**
 * 创建将请求转发至 funflix-api 的处理函数。
 *
 * @param {string} backendBaseUrl 后端服务的 HTTP(S) 基础地址。
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void} 请求处理函数；后端连接失败时返回 502。
 */
export function createProxyHandler(backendBaseUrl, opts = {}) {
  const backend = new URL(backendBaseUrl)
  const isHttps = backend.protocol === 'https:'
  const basePath = backend.pathname === '/' ? '' : backend.pathname.replace(/\/+$/, '')
  const transport = isHttps ? https : http
  const agent = isHttps
    ? new https.Agent({ keepAlive: true, maxSockets: 64, maxFreeSockets: 16 })
    : new http.Agent({ keepAlive: true, maxSockets: 64, maxFreeSockets: 16 })
  const timeoutMs = opts.timeoutMs ?? 120_000

  function handleProxy(req, res) {
    const remoteAddr = req.socket?.remoteAddress
    const priorFor = req.headers['x-forwarded-for']
    const forwardedFor = priorFor
      ? `${priorFor}, ${remoteAddr ?? ''}`
      : remoteAddr
    const headers = {
      ...stripHopByHop(req.headers),
      host: backend.host,
      'x-forwarded-host': req.headers['x-forwarded-host'] ?? req.headers.host ?? backend.host,
      'x-forwarded-proto': req.headers['x-forwarded-proto'] ?? (req.socket?.encrypted ? 'https' : 'http'),
      ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
    }

    const reqPath = req.url ?? '/'
    const targetPath = basePath ? `${basePath}${reqPath.startsWith('/') ? reqPath : `/${reqPath}`}` : reqPath

    const proxyReq = transport.request(
      {
        protocol: backend.protocol,
        hostname: backend.hostname,
        port: backend.port || (isHttps ? 443 : 80),
        method: req.method,
        path: targetPath,
        headers,
        agent,
      },
      (proxyRes) => {
        proxyRes.on('error', () => {
          if (!res.destroyed) res.destroy()
        })
        if (res.destroyed || res.writableEnded) {
          proxyRes.resume()
          return
        }
        res.writeHead(proxyRes.statusCode ?? 502, stripHopByHop(proxyRes.headers))
        proxyRes.pipe(res)
      },
    )

    if (timeoutMs > 0) {
      proxyReq.setTimeout(timeoutMs, () => {
        proxyReq.destroy(Object.assign(new Error('Gateway Timeout'), { code: 'ETIMEDOUT' }))
      })
    }

    req.on('error', () => {
      proxyReq.destroy()
    })

    res.on('close', () => {
      if (!res.writableEnded) {
        proxyReq.destroy()
      }
    })

    proxyReq.on('error', (err) => {
      if (res.destroyed || res.writableEnded) return
      if (res.headersSent) {
        res.destroy()
        return
      }
      if (err?.code === 'ETIMEDOUT') {
        res.writeHead(504, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end(`Gateway Timeout: 后端响应超时 ${redactUrl(backendBaseUrl)}`)
        return
      }
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' })
      res.end(`Bad Gateway: 无法连接后端 ${redactUrl(backendBaseUrl)}`)
    })

    req.pipe(proxyReq)
  }

  handleProxy.close = () => agent.destroy()
  return handleProxy
}
