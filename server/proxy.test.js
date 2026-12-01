// 覆盖反向代理层：正常转发，以及后端不可达时的 502 错误路径
// （组织规范 §8.2：故障要带上下文，不能是一个没头没脑的失败）。
import { createServer } from 'node:http'
import { request as httpRequest } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'

import { createServer as createAppServer } from './app.js'
import { createProxyHandler } from './proxy.js'

let frontend
let backend

afterEach(async () => {
  if (frontend) await new Promise((resolve) => frontend.close(resolve))
  if (backend) await new Promise((resolve) => backend.close(resolve))
  frontend = undefined
  backend = undefined
})

function rawRequest(port, reqPath) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path: reqPath, method: 'GET' }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }))
    })
    req.on('error', reject)
    req.end()
  })
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

describe('createProxyHandler', () => {
  it('正常把请求转发到后端并透传响应体与状态码', async () => {
    backend = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ path: req.url }))
    })
    const backendPort = await listen(backend)

    frontend = createServer(createProxyHandler(`http://127.0.0.1:${backendPort}`))
    const frontendPort = await listen(frontend)

    const res = await rawRequest(frontendPort, '/api/v1/media')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ path: '/api/v1/media' })
  })

  it('默认不暴露 /docs 与 /openapi.json，显式开启 exposeDocs 后再转发并附带 X-Forwarded-* 头', async () => {
    backend = createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({
          path: req.url,
          proto: req.headers['x-forwarded-proto'],
          host: req.headers['x-forwarded-host'],
        }),
      )
    })
    const backendPort = await listen(backend)

    // 默认关闭 docs 反代，防止私密站点泄露接口文档
    frontend = createAppServer({ backendBaseUrl: `http://127.0.0.1:${backendPort}` })
    let frontendPort = await listen(frontend)
    expect((await rawRequest(frontendPort, '/docs')).status).toBe(404)
    expect((await rawRequest(frontendPort, '/openapi.json')).status).toBe(404)
    await new Promise((resolve) => frontend.close(resolve))

    frontend = createAppServer({
      backendBaseUrl: `http://127.0.0.1:${backendPort}`,
      exposeDocs: true,
    })
    frontendPort = await listen(frontend)

    const docs = await rawRequest(frontendPort, '/docs')
    expect(docs.status).toBe(200)
    expect(JSON.parse(docs.body).path).toBe('/docs')
    expect(JSON.parse(docs.body).proto).toBe('http')

    const openapi = await rawRequest(frontendPort, '/openapi.json')
    expect(openapi.status).toBe(200)
    expect(JSON.parse(openapi.body).path).toBe('/openapi.json')
  })

  it('上游响应超过 timeoutMs 时返回 504 Gateway Timeout', async () => {
    backend = createServer(() => {
      // 故意不响应触发代理超时
    })
    const backendPort = await listen(backend)

    frontend = createServer(createProxyHandler(`http://127.0.0.1:${backendPort}`, { timeoutMs: 80 }))
    const frontendPort = await listen(frontend)

    const res = await rawRequest(frontendPort, '/api/v1/stats')
    expect(res.status).toBe(504)
    expect(res.body).toContain('Gateway Timeout')
  })

  it('后端不可达时返回 502，且不会回显连接凭据或查询参数', async () => {
    // 先监听再立刻关闭，拿到一个本机大概率没人用、连接必失败的端口。
    const probe = createServer()
    const deadPort = await listen(probe)
    await new Promise((resolve) => probe.close(resolve))

    frontend = createServer(createProxyHandler(`http://user:secret@127.0.0.1:${deadPort}?token=private`))
    const frontendPort = await listen(frontend)

    const res = await rawRequest(frontendPort, '/healthz')
    expect(res.status).toBe(502)
    expect(res.body).toContain(String(deadPort))
    expect(res.body).not.toContain('user')
    expect(res.body).not.toContain('secret')
    expect(res.body).not.toContain('token')
    expect(res.body).not.toContain('private')
  })

  it('剥离 hop-by-hop 请求头并拼接非根 backend.pathname', async () => {
    let seenHeaders
    let seenPath
    backend = createServer((req, res) => {
      seenHeaders = req.headers
      seenPath = req.url
      res.writeHead(200, {
        'Content-Type': 'application/json',
        Connection: 'x-resp-hop',
        'x-resp-hop': 'strip-resp',
        'Keep-Alive': 'timeout=999',
      })
      res.end(JSON.stringify({ ok: true }))
    })
    const backendPort = await listen(backend)

    frontend = createServer(createProxyHandler(`http://127.0.0.1:${backendPort}/prefix`))
    const frontendPort = await listen(frontend)

    const res = await new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port: frontendPort,
          path: '/api/v1/health',
          method: 'GET',
          headers: { Connection: 'x-custom-hop', 'x-custom-hop': 'strip-me', 'x-keep': 'yes' },
        },
        (r) => {
          const chunks = []
          r.on('data', (c) => chunks.push(c))
          r.on('end', () => resolve({ status: r.statusCode, headers: r.headers }))
        },
      )
      req.on('error', reject)
      req.end()
    })
    expect(res.status).toBe(200)
    expect(seenPath).toBe('/prefix/api/v1/health')
    expect(seenHeaders['x-custom-hop']).toBeUndefined()
    expect(seenHeaders['x-keep']).toBe('yes')
    expect(res.headers['x-resp-hop']).toBeUndefined()
    expect(res.headers['keep-alive']).not.toBe('timeout=999')
  })
})
