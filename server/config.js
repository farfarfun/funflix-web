// 配置文件解析：`--config` 按扩展名选择解析器（.json / .toml / .env）。
// 只覆盖本 CLI 用得到的四个扁平字段（host/port/backend/staticDir），
// 不是通用 TOML/dotenv 实现——不支持 [section]、数组、内联表。
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export function defaultConfigPath() {
  return path.join(os.homedir(), '.farfarfun', 'funflix', 'web', 'config.toml')
}

function parseBool(raw, fieldName) {
  if (typeof raw === 'boolean') return raw
  const normalized = String(raw).trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false
  throw new Error(`配置文件中的 ${fieldName} 无效：${raw}（需为布尔值）`)
}

function pick(raw) {
  const out = {}
  if (raw.host !== undefined) out.host = String(raw.host)
  if (raw.port !== undefined) {
    const port = Number(raw.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(`配置文件中的 port 无效：${raw.port}（需为 1-65535 的整数）`)
    }
    out.port = port
  }
  if (raw.backend !== undefined) out.backend = String(raw.backend)
  const staticDir = raw.static_dir ?? raw.staticDir
  if (staticDir !== undefined) out.staticDir = String(staticDir)
  const exposeDocs = raw.expose_docs ?? raw.exposeDocs
  if (exposeDocs !== undefined) out.exposeDocs = parseBool(exposeDocs, 'expose_docs')
  const proxyTimeoutMs = raw.proxy_timeout_ms ?? raw.proxyTimeoutMs
  if (proxyTimeoutMs !== undefined) {
    const ms = Number(proxyTimeoutMs)
    if (!Number.isInteger(ms) || ms < 0) {
      throw new Error(`配置文件中的 proxy_timeout_ms 无效：${proxyTimeoutMs}（需为非负整数毫秒）`)
    }
    out.proxyTimeoutMs = ms
  }
  return out
}

function parseJson(text) {
  return pick(JSON.parse(text))
}

// KEY=value 一行一条，兼容本项目已有的 FUNFLIX_WEB_* / FUNFLIX_API_BASE_URL 环境变量命名。
function parseEnv(text) {
  const raw = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '')
    raw[key] = value
  }
  return pick({
    host: raw.FUNFLIX_WEB_HOST,
    port: raw.FUNFLIX_WEB_PORT,
    backend: raw.FUNFLIX_API_BASE_URL,
    static_dir: raw.FUNFLIX_WEB_STATIC_DIR,
    expose_docs: raw.FUNFLIX_WEB_EXPOSE_DOCS,
    proxy_timeout_ms: raw.FUNFLIX_WEB_PROXY_TIMEOUT_MS,
  })
}

function parseToml(text) {
  const raw = {}
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('[')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (value.startsWith('"')) {
      const end = value.indexOf('"', 1)
      if (end !== -1) value = value.slice(1, end)
    } else if (value.startsWith("'")) {
      const end = value.indexOf("'", 1)
      if (end !== -1) value = value.slice(1, end)
    } else {
      const commentIdx = value.indexOf('#')
      if (commentIdx !== -1) value = value.slice(0, commentIdx).trim()
      if (/^-?\d+$/.test(value)) {
        value = Number(value)
      }
    }
    raw[key] = value
  }
  return pick(raw)
}

// explicit=true（用户传了 --config）时缺文件是错误；用默认路径时缺文件只是「没配置」。
export function loadConfig(configPath, explicit) {
  if (!existsSync(configPath)) {
    if (explicit) throw new Error(`配置文件不存在：${configPath}`)
    return {}
  }
  const text = readFileSync(configPath, 'utf8')
  const ext = path.extname(configPath).toLowerCase()
  switch (ext) {
    case '.json':
      return parseJson(text)
    case '.env':
      return parseEnv(text)
    case '.toml':
      return parseToml(text)
    default:
      throw new Error(`不支持的配置文件类型：${configPath}（只支持 .json / .toml / .env）`)
  }
}
