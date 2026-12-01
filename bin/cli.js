#!/usr/bin/env node
// funflix-web CLI。
//
// 子命令分两组（参照 service-release-governance 的 entrypoint 约定）：
//   server <start|stop|restart|status|run>   运行时生命周期
//   upgrade / rollback / uninstall            CLI 自身的包管理（走 npm，不是 setup.sh 的事）
import { readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { runServe } from '../server/app.js'
import { start, stop, restart, status } from '../server/lifecycle.js'
import { defaultConfigPath, loadConfig } from '../server/config.js'
import { redactUrl } from '../server/url.js'

const PKG_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PKG = JSON.parse(readFileSync(path.join(PKG_DIR, 'package.json'), 'utf8'))

const USAGE = `用法：funflix-web <命令> [选项]

运行时（server 组）：
  funflix-web server start    [选项]   后台运行，PID/日志见 ~/.farfarfun/funflix/web/
  funflix-web server stop              停止后台进程（SIGTERM，等待超时不会自动强杀）
  funflix-web server restart  [选项]   stop + start
  funflix-web server status            查看运行状态与版本
  funflix-web server run      [选项]   前台运行，Ctrl-C 停止

包自身管理：
  funflix-web upgrade [版本号]   安装最新版或指定版本（npm install -g）
  funflix-web rollback <版本号>  回退到指定的旧版本
  funflix-web uninstall          先停止正在运行的 server，再卸载

选项（server start/restart/run 均支持）：
  --config <path>     配置文件（.json/.toml/.env），默认 ${defaultConfigPath()}
  --host <host>        监听地址，默认 127.0.0.1
  --port <port>        监听端口，默认 8810
  --backend <url>      后端地址，默认 $FUNFLIX_API_BASE_URL 或配置文件 backend 或 http://127.0.0.1:18810
  --static-dir <dir>   前端产物目录，默认包内 dist/
  --expose-docs        允许反代 /docs、/redoc、/openapi.json（默认关闭，仅调试开启）
  --proxy-timeout <ms> 反代上游超时毫秒数，默认 120000（0 表示不超时）

优先级：命令行参数 > 环境变量（仅 backend 有对应的 FUNFLIX_API_BASE_URL）> 配置文件 > 命令内置默认值。`

function parseOptionArgs(argv) {
  const opts = {}
  const nextVal = (flag, idx) => {
    if (idx + 1 >= argv.length) throw new Error(`参数 ${flag} 缺少取值`)
    return argv[idx + 1]
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    switch (arg) {
      case '--config':
        opts.config = nextVal(arg, i)
        i += 1
        break
      case '--host':
        opts.host = nextVal(arg, i)
        i += 1
        break
      case '--port': {
        const raw = nextVal(arg, i)
        i += 1
        const port = Number(raw)
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          throw new Error(`--port 必须是 1-65535 的整数，收到：${raw}`)
        }
        opts.port = port
        break
      }
      case '--backend':
        opts.backendBaseUrl = nextVal(arg, i)
        i += 1
        break
      case '--static-dir':
        opts.staticDir = nextVal(arg, i)
        i += 1
        break
      case '--expose-docs':
        opts.exposeDocs = true
        break
      case '--proxy-timeout': {
        const raw = nextVal(arg, i)
        i += 1
        const ms = Number(raw)
        if (!Number.isInteger(ms) || ms < 0) {
          throw new Error(`--proxy-timeout 必须是非负整数毫秒，收到：${raw}`)
        }
        opts.proxyTimeoutMs = ms
        break
      }
      default:
        throw new Error(`未知参数：${arg}`)
    }
  }
  return opts
}

// 配置文件字段 -> resolve() 用的字段名；CLI flag 已经用的是后者，这里做个映射。
//
// 优先级必须是 CLI 参数 > 环境变量 > 配置文件 > 代码默认值（组织规范 §9.3）。
// backend 是唯一有对应环境变量（FUNFLIX_API_BASE_URL）的字段，所以环境变量
// 必须在这里、也就是配置文件之前被考虑，不能留到 server 层再兜底 ——
// 那样配置文件写了 backend 就会盖过环境变量，顺序反了。
function parseEnvBool(raw) {
  if (raw === undefined || raw === '') return undefined
  const normalized = raw.trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false
  return undefined
}

function parseEnvNonNegInt(raw) {
  if (raw === undefined || raw === '') return undefined
  const ms = Number(raw)
  return Number.isInteger(ms) && ms >= 0 ? ms : undefined
}

export function resolveOpts(cliOpts) {
  const configPath = cliOpts.config ?? defaultConfigPath()
  const fileConfig = loadConfig(configPath, Boolean(cliOpts.config))

  return {
    host: cliOpts.host ?? fileConfig.host,
    port: cliOpts.port ?? fileConfig.port,
    backendBaseUrl: cliOpts.backendBaseUrl ?? process.env.FUNFLIX_API_BASE_URL ?? fileConfig.backend,
    staticDir: cliOpts.staticDir ?? fileConfig.staticDir,
    exposeDocs:
      cliOpts.exposeDocs ?? parseEnvBool(process.env.FUNFLIX_WEB_EXPOSE_DOCS) ?? fileConfig.exposeDocs,
    proxyTimeoutMs:
      cliOpts.proxyTimeoutMs ??
      parseEnvNonNegInt(process.env.FUNFLIX_WEB_PROXY_TIMEOUT_MS) ??
      fileConfig.proxyTimeoutMs,
  }
}

function npmGlobal(args) {
  // 包名带 scope（`@farfarfun/...`），而它发布在私有仓库上：不把 scope 映射
  // 显式传给 npm，`upgrade` / `rollback` 会去默认 registry 上找，报 404。
  // 用 `--@scope:registry=` 而不是 `--registry=`：后者会把依赖也一起改道。
  const scope = PKG.name.startsWith('@') ? PKG.name.split('/')[0] : null
  const registry = PKG.publishConfig?.registry
  const scoped = scope && registry ? [...args, `--${scope}:registry=${registry}`] : args
  const result = spawnSync('npm', scoped, { stdio: 'inherit' })
  if (result.status !== 0) {
    throw new Error(`npm ${args.join(' ')} 失败（exit ${result.status}）`)
  }
}

async function runServerCommand(command, rest) {
  switch (command) {
    case 'run': {
      const opts = resolveOpts(parseOptionArgs(rest))
      const server = await runServe(opts)
      let shuttingDown = false
      const shutdown = () => {
        if (shuttingDown) return
        shuttingDown = true
        server.close(() => process.exit(0))
        setTimeout(() => process.exit(0), 5000).unref()
      }
      process.once('SIGTERM', shutdown)
      process.once('SIGINT', shutdown)
      break
    }
    case 'start': {
      const opts = resolveOpts(parseOptionArgs(rest))
      const result = await start(opts)
      console.log(`已启动（PID ${result.pid}）：http://${result.host}:${result.port}/web`)
      console.log(`后端：${redactUrl(result.backendBaseUrl)}`)
      console.log(`日志：${result.logFile}`)
      break
    }
    case 'stop': {
      const result = await stop()
      console.log(result.message)
      break
    }
    case 'restart': {
      const opts = resolveOpts(parseOptionArgs(rest))
      const result = await restart(opts)
      console.log(`已重启（PID ${result.pid}）：http://${result.host}:${result.port}/web`)
      break
    }
    case 'status': {
      const result = status()
      if (result.state === 'running') {
        console.log(`运行中（${PKG.name}@${PKG.version}）：PID ${result.pid}，http://${result.host}:${result.port}/web，后端 ${redactUrl(result.backendBaseUrl)}`)
      } else if (result.state === 'stale') {
        console.log(`陈旧 PID 文件（PID ${result.pid} 已不存在）：${result.message}`)
      } else if (result.port) {
        console.log(`已停止（${PKG.name}@${PKG.version}，上次监听端口 ${result.port}，后端 ${redactUrl(result.backendBaseUrl)}）`)
      } else {
        console.log(`已停止（${PKG.name}@${PKG.version}）`)
      }
      console.log(`日志：${result.logFile}`)
      break
    }
    default:
      throw new Error(`未知的 server 子命令：${command}`)
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2)

  if (!command || command === '-h' || command === '--help') {
    console.log(USAGE)
    process.exit(command ? 0 : 1)
  }

  try {
    switch (command) {
      case 'server': {
        const [subCommand, ...subRest] = rest
        if (!subCommand) throw new Error('server 需要一个子命令：start|stop|restart|status|run')
        await runServerCommand(subCommand, subRest)
        break
      }
      case 'upgrade': {
        const version = rest[0]
        const target = version ? `${PKG.name}@${version}` : `${PKG.name}@latest`
        console.log(`安装 ${target} ...`)
        npmGlobal(['install', '-g', target])
        break
      }
      case 'rollback': {
        const version = rest[0]
        if (!version) throw new Error('rollback 需要一个版本号，例如：funflix-web rollback 0.1.0')
        console.log(`回退到 ${PKG.name}@${version} ...`)
        npmGlobal(['install', '-g', `${PKG.name}@${version}`])
        break
      }
      case 'uninstall': {
        try {
          await stop()
        } catch (err) {
          throw new Error(`卸载中断：停止运行中的 server 失败 —— ${err.message}`, { cause: err })
        }
        console.log(`卸载 ${PKG.name} ...`)
        npmGlobal(['uninstall', '-g', PKG.name])
        break
      }
      default:
        console.error(`未知命令：${command}`)
        console.error(USAGE)
        process.exit(1)
    }
  } catch (err) {
    console.error(`错误：${err.message}`)
    process.exit(1)
  }
}

// 只有直接执行本文件时才跑 CLI 逻辑；被测试等场景 import 时不应触发 process.exit。
//
// 两边都要先过 realpathSync 再比：包管理器（pnpm/npm -g）放出来的 bin 是一条
// 软链，node 以 realpath 算 import.meta.url，而 argv[1] 还是软链路径，直接比
// 字符串永远不相等 —— main() 不执行、CLI 静默退出 0，start 看着「成功」但端口
// 从不监听。顺带也躲开了手搓 `file://` 不做百分号编码的坑。
function isDirectRun() {
  if (!process.argv[1]) return false
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])
  } catch {
    return false
  }
}

if (isDirectRun()) {
  main()
}
