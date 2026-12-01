// start/stop/restart/status 生命周期管理，照搬 `scripts/lib/service.sh` 的语义
// （PID 文件规则、优雅停止不自动 SIGKILL 等），从 bash 移植到 Node。
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { frontendReady, BUILD_HINT } from './static.js'
import { redactUrl } from './url.js'

const STARTUP_GRACE_MS = Number(process.env.FUNFLIX_WEB_STARTUP_GRACE_MS ?? 1000)
const STOP_TIMEOUT_MS = Number(process.env.FUNFLIX_WEB_STOP_TIMEOUT_MS ?? 10000)
const STOP_POLL_MS = 200

const CLI_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'cli.js')

function stateDir() {
  const dir = process.env.FUNFLIX_WEB_STATE_DIR ?? path.join(os.homedir(), '.farfarfun', 'funflix', 'web')
  mkdirSync(dir, { recursive: true })
  return dir
}

function pidFile() {
  return path.join(stateDir(), 'funflix-web.pid')
}

function metaFile() {
  return path.join(stateDir(), 'funflix-web.meta.json')
}

function logFile() {
  return path.join(stateDir(), 'funflix-web.log')
}

// 只认纯数字且 >1 的 PID，对应 bash 版 read_pid。
function readPid() {
  const file = pidFile()
  if (!existsSync(file)) return null
  const raw = readFileSync(file, 'utf8').trim()
  if (!/^[0-9]+$/.test(raw)) return null
  const pid = Number(raw)
  return pid > 1 ? pid : null
}

export function processIdentity(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return null
  if (process.platform === 'linux') {
    try {
      const stat = readFileSync('/proc/' + pid + '/stat', 'utf8')
      const fields = stat.slice(stat.lastIndexOf(') ') + 2).split(' ')
      const boot = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
      return fields[0] !== 'Z' && fields[19] ? boot + ':' + fields[19] : null
    } catch {
      return null
    }
  }
  const info = spawnSync('ps', ['-p', String(pid), '-o', 'lstart=', '-o', 'command='], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  })
  return info.status === 0 ? info.stdout.trim() || null : null
}

function matchesProcess(pid, meta) {
  return meta?.pid === pid && Boolean(meta.identity) && processIdentity(pid) === meta.identity
}

function readMeta() {
  const file = metaFile()
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function writeState(pid, meta) {
  const dir = stateDir()
  const tmpPid = pidFile() + '.tmp'
  writeFileSync(tmpPid, String(pid))
  renameSync(tmpPid, pidFile())
  const tmpMeta = metaFile() + '.tmp'
  writeFileSync(tmpMeta, JSON.stringify(meta, null, 2))
  renameSync(tmpMeta, metaFile())
  void dir
}

function clearState() {
  rmSync(pidFile(), { force: true })
  rmSync(metaFile(), { force: true })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function tailLog(lines = 20) {
  const file = logFile()
  if (!existsSync(file)) return ''
  const content = readFileSync(file, 'utf8').split('\n')
  return content.slice(-lines - 1).join('\n')
}

export async function start(opts = {}) {
  const host = opts.host ?? '127.0.0.1'
  const port = opts.port ?? 8810
  // 环境变量已经在 bin/cli.js 的 resolveOpts() 里按 CLI > 环境变量 > 配置文件
  // 的顺序并入 opts.backendBaseUrl，这里只补最后一档代码默认值，不能再单独
  // 读一遍 process.env——那会让配置文件的值意外盖过环境变量。
  const backendBaseUrl = opts.backendBaseUrl ?? 'http://127.0.0.1:18810'
  const staticDir = opts.staticDir

  const existingPid = readPid()
  if (existingPid && matchesProcess(existingPid, readMeta())) {
    throw new Error(`已在运行（PID ${existingPid}）。先执行 stop，或改用 restart。`)
  }
  if (existingPid) {
    // 陈旧的 PID 文件：进程已不在，清掉再继续。
    clearState()
  }

  const ready = await frontendReady(staticDir ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist'))
  if (!ready) {
    throw new Error(BUILD_HINT)
  }

  const args = ['server', 'run', '--host', host, '--port', String(port), '--backend', backendBaseUrl]
  if (staticDir) args.push('--static-dir', staticDir)

  const logFd = openSync(logFile(), 'a')
  const child = spawn(process.execPath, [CLI_PATH, ...args], {
    detached: true,
    stdio: ['ignore', logFd, logFd],
  })
  child.unref()

  const identity = processIdentity(child.pid)
  if (!identity) {
    child.kill('SIGTERM')
    throw new Error('无法确认服务进程身份，请检查启动日志。')
  }
  writeState(child.pid, {
    identity,
    pid: child.pid,
    host,
    port,
    backendBaseUrl: redactUrl(backendBaseUrl),
    startedAt: opts.now ?? new Date().toISOString(),
  })

  await sleep(STARTUP_GRACE_MS)

  if (processIdentity(child.pid) !== identity) {
    clearState()
    throw new Error(`启动失败，进程未存活。最近日志：\n${tailLog(20)}`)
  }

  return { pid: child.pid, host, port, backendBaseUrl: redactUrl(backendBaseUrl), logFile: logFile() }
}

export async function stop() {
  const pid = readPid()
  const meta = readMeta()
  if (!pid || !matchesProcess(pid, meta)) {
    clearState()
    return { stopped: false, message: '未在运行' }
  }

  process.kill(pid, 'SIGTERM')

  const deadline = Date.now() + STOP_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (!matchesProcess(pid, meta)) {
      clearState()
      return { stopped: true, message: `已停止（PID ${pid}）` }
    }
    await sleep(STOP_POLL_MS)
  }

  // 超时不自动 SIGKILL：强杀是调用方的策略决定，脚本不代为决定。
  throw new Error(`停止超时（${STOP_TIMEOUT_MS}ms），PID ${pid} 仍存活。如需强制终止，请自行 kill -9 ${pid}。`)
}

export async function restart(opts = {}) {
  try {
    await stop()
  } catch (err) {
    throw new Error(`restart 中断：停止旧进程失败 —— ${err.message}`, { cause: err })
  }
  return start(opts)
}

export function status() {
  const pid = readPid()
  const meta = readMeta()

  if (pid && matchesProcess(pid, meta)) {
    return {
      state: 'running',
      pid,
      host: meta?.host,
      port: meta?.port,
      backendBaseUrl: meta?.backendBaseUrl,
      logFile: logFile(),
    }
  }

  if (pid) {
    return { state: 'stale', pid, message: 'PID 文件存在但进程身份已失效，下次 start 会自动清理', logFile: logFile() }
  }

  if (meta) {
    return { state: 'stopped', port: meta.port, backendBaseUrl: meta.backendBaseUrl, logFile: logFile() }
  }

  return { state: 'stopped', logFile: logFile() }
}
