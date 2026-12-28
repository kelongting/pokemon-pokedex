#!/usr/bin/env node
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const DIST_ANDROID_DIR = path.join(ROOT_DIR, 'dist-android')
const ANDROID_DIR = path.join(ROOT_DIR, 'android')
const ANDROID_ASSETS_PUBLIC_DIR = path.join(ANDROID_DIR, 'app', 'src', 'main', 'assets', 'public')
const RELEASE_ANDROID_DIR = path.join(ROOT_DIR, 'release-android')

const DEFAULT_JDK21_CANDIDATES = [
  '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home',
  '/usr/local/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home',
]

function fail(message) {
  console.error(`[android-build] 错误: ${message}`)
  process.exit(1)
}

function findJavaHomeOptional() {
  const envHome = process.env.JAVA_HOME?.trim()
  if (envHome && fs.existsSync(path.join(envHome, 'bin', 'java'))) {
    const check = spawnSync(path.join(envHome, 'bin', 'java'), ['-version'], { encoding: 'utf8' })
    const out = `${check.stdout ?? ''}${check.stderr ?? ''}`
    if (/version "21\./.test(out)) {
      return envHome
    }
  }
  for (const candidate of DEFAULT_JDK21_CANDIDATES) {
    if (fs.existsSync(path.join(candidate, 'bin', 'java'))) {
      return candidate
    }
  }
  if (envHome && fs.existsSync(path.join(envHome, 'bin', 'java'))) {
    return envHome
  }
  return null
}

function findAndroidSdkOptional() {
  const candidates = [
    process.env.ANDROID_HOME?.trim(),
    process.env.ANDROID_SDK_ROOT?.trim(),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
  ].filter(Boolean)

  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      return dir
    }
  }
  return null
}

function buildEnv(needAndroidToolchain) {
  const env = { ...process.env }
  const nodeBinDir = path.dirname(process.execPath)
  const pathParts = [nodeBinDir]

  const javaHome = findJavaHomeOptional()
  const androidHome = findAndroidSdkOptional()

  if (needAndroidToolchain) {
    if (!javaHome) {
      fail('未找到 JDK 21，请安装 openjdk@21 或设置 JAVA_HOME')
    }
    if (!androidHome) {
      fail('未找到 Android SDK，请设置 ANDROID_HOME 或安装至 ~/Library/Android/sdk')
    }
  }

  if (javaHome) {
    env.JAVA_HOME = javaHome
    pathParts.push(path.join(javaHome, 'bin'))
  }
  if (androidHome) {
    env.ANDROID_HOME = androidHome
    env.ANDROID_SDK_ROOT = androidHome
    pathParts.push(
      path.join(androidHome, 'platform-tools'),
      path.join(androidHome, 'cmdline-tools', 'latest', 'bin'),
    )
  }

  if (env.PATH) {
    pathParts.push(env.PATH)
  }
  env.PATH = pathParts.join(path.delimiter)
  return env
}

function runCommand(cmd, args, options = {}) {
  const { cwd = ROOT_DIR, env = process.env } = options
  console.log(`[android-build] > ${cmd} ${args.join(' ')}`)
  const result = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: 'inherit',
  })
  if (result.error) {
    fail(`命令执行失败 (${cmd}): ${result.error.message}`)
  }
  if (result.status !== 0) {
    fail(`命令退出码非零 (${result.status}): ${cmd} ${args.join(' ')}`)
  }
}

function removeDsStoreRecursively(dir) {
  if (!fs.existsSync(dir)) return 0
  let removed = 0
  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop()
    const entries = fs.readdirSync(current, { withFileTypes: true })
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(fullPath)
      } else if (entry.name === '.DS_Store') {
        fs.rmSync(fullPath, { force: true })
        removed += 1
      }
    }
  }
  return removed
}

function ensureLocalProperties(androidHome) {
  if (!fs.existsSync(ANDROID_DIR)) {
    fail('未找到 android/ 工程目录，请先初始化 Capacitor Android 工程')
  }
  const localPropsPath = path.join(ANDROID_DIR, 'local.properties')
  const escapedSdkDir = androidHome.replace(/\\/g, '\\\\').replace(/:/g, '\\:')
  const expectedLine = `sdk.dir=${escapedSdkDir}`
  if (fs.existsSync(localPropsPath)) {
    const content = fs.readFileSync(localPropsPath, 'utf8')
    if (/^\s*sdk\.dir\s*=/m.test(content)) {
      return
    }
    fs.writeFileSync(localPropsPath, `${content.trimEnd()}\n${expectedLine}\n`, 'utf8')
    return
  }
  fs.writeFileSync(localPropsPath, `${expectedLine}\n`, 'utf8')
  console.log(`[android-build] 已生成 ${path.relative(ROOT_DIR, localPropsPath)}`)
}

function parsePropertiesFile(filePath) {
  const map = {}
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#') || line.startsWith('!')) continue
    const eqIdx = line.indexOf('=')
    if (eqIdx <= 0) continue
    const key = line.slice(0, eqIdx).trim()
    const value = line.slice(eqIdx + 1).trim()
    map[key] = value
  }
  return map
}

function verifyReleaseSigningConfig() {
  const propsPath = path.join(ANDROID_DIR, 'keystore.properties')
  let storeFile = process.env.ANDROID_KEYSTORE_PATH?.trim() || ''
  let storePassword = process.env.ANDROID_KEYSTORE_PASSWORD?.trim() || ''
  let keyAlias = process.env.ANDROID_KEY_ALIAS?.trim() || ''
  let keyPassword = process.env.ANDROID_KEY_PASSWORD?.trim() || ''

  if (fs.existsSync(propsPath)) {
    const props = parsePropertiesFile(propsPath)
    storeFile = storeFile || props.storeFile || ''
    storePassword = storePassword || props.storePassword || ''
    keyAlias = keyAlias || props.keyAlias || ''
    keyPassword = keyPassword || props.keyPassword || ''
  }

  const missing = []
  if (!storeFile) missing.push('storeFile / ANDROID_KEYSTORE_PATH')
  if (!storePassword) missing.push('storePassword / ANDROID_KEYSTORE_PASSWORD')
  if (!keyAlias) missing.push('keyAlias / ANDROID_KEY_ALIAS')
  if (!keyPassword) missing.push('keyPassword / ANDROID_KEY_PASSWORD')

  if (missing.length > 0) {
    fail(
      `缺少正式包签名配置（${missing.join(', ')}）。请创建 android/keystore.properties（已被 .gitignore 忽略）或设置对应环境变量后再执行 android:release。`,
    )
  }

  const resolvedStoreFile = path.isAbsolute(storeFile)
    ? storeFile
    : path.resolve(ANDROID_DIR, storeFile)
  if (!fs.existsSync(resolvedStoreFile)) {
    fail(`签名 Keystore 文件不存在: ${resolvedStoreFile}`)
  }

  return {
    storeFile: resolvedStoreFile,
    keyAlias,
  }
}

function readAndroidVersionInfo() {
  const gradlePath = path.join(ANDROID_DIR, 'app', 'build.gradle')
  if (!fs.existsSync(gradlePath)) {
    fail(`未找到 ${gradlePath}`)
  }
  const content = fs.readFileSync(gradlePath, 'utf8')
  const nameMatch = content.match(/versionName\s+["']([^"']+)["']/)
  const codeMatch = content.match(/versionCode\s+(\d+)/)
  if (!nameMatch) {
    fail('无法从 android/app/build.gradle 解析 versionName')
  }
  return {
    versionName: nameMatch[1],
    versionCode: codeMatch ? Number(codeMatch[1]) : null,
  }
}

function runSync(env) {
  const binDir = path.join(ROOT_DIR, 'node_modules', '.bin')
  const tscBin = path.join(binDir, 'tsc')
  const viteBin = path.join(binDir, 'vite')
  const capBin = path.join(binDir, 'cap')

  runCommand(tscBin, ['-p', 'tsconfig.app.json', '--noEmit'], { env })
  runCommand(tscBin, ['-p', 'tsconfig.node.json', '--noEmit'], { env })
  runCommand(
    viteBin,
    ['build', '--mode', 'android', '--outDir', 'dist-android', '--emptyOutDir', '--base', '/'],
    { env },
  )

  const removedDist = removeDsStoreRecursively(DIST_ANDROID_DIR)
  if (removedDist > 0) {
    console.log(`[android-build] 已从 dist-android/ 清理 ${removedDist} 个 .DS_Store 文件`)
  }

  if (fs.existsSync(ANDROID_DIR)) {
    runCommand(capBin, ['sync', 'android'], { env })
    const removedAssets = removeDsStoreRecursively(ANDROID_ASSETS_PUBLIC_DIR)
    if (removedAssets > 0) {
      console.log(`[android-build] 已从 android assets/public 清理 ${removedAssets} 个 .DS_Store 文件`)
    }
  } else {
    console.log('[android-build] 提示: 尚未初始化 android/ 目录，跳过 cap sync android')
  }
}

function computeSha256(filePath) {
  const hash = crypto.createHash('sha256')
  hash.update(fs.readFileSync(filePath))
  return hash.digest('hex')
}

function main() {
  const command = process.argv[2]
  if (!command || !['sync', 'debug', 'release'].includes(command)) {
    fail('用法: node scripts/android-build.mjs <sync|debug|release>')
  }

  if (command === 'sync') {
    const env = buildEnv(false)
    runSync(env)
    return
  }

  if (command === 'release') {
    const signing = verifyReleaseSigningConfig()
    console.log(`[android-build] 签名配置校验通过: keyAlias=${signing.keyAlias}, keystore=${signing.storeFile}`)
  }

  const env = buildEnv(true)
  ensureLocalProperties(env.ANDROID_HOME)
  runSync(env)

  const gradlew = path.join(ANDROID_DIR, 'gradlew')
  if (!fs.existsSync(gradlew)) {
    fail(`未找到 Gradle 包装器: ${gradlew}`)
  }

  if (command === 'debug') {
    runCommand(gradlew, ['assembleDebug'], { cwd: ANDROID_DIR, env })
    const apkPath = path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk')
    if (!fs.existsSync(apkPath)) {
      fail(`未找到预期的调试 APK 产物: ${apkPath}`)
    }
    const sizeBytes = fs.statSync(apkPath).size
    const sha256 = computeSha256(apkPath)
    console.log(`[android-build] Debug APK 构建成功: ${apkPath}`)
    console.log(`[android-build] 体积: ${(sizeBytes / (1024 * 1024)).toFixed(2)} MiB (${sizeBytes} B) | SHA-256: ${sha256}`)
    return
  }

  if (command === 'release') {
    runCommand(gradlew, ['assembleRelease'], { cwd: ANDROID_DIR, env })
    const rawApkPath = path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')
    if (!fs.existsSync(rawApkPath)) {
      fail(`未找到预期的签名 Release APK 产物: ${rawApkPath}`)
    }
    const { versionName, versionCode } = readAndroidVersionInfo()
    const targetDir = path.join(RELEASE_ANDROID_DIR, versionName)
    fs.mkdirSync(targetDir, { recursive: true })
    const outFileName = `pokedex-android-v${versionName}${versionCode ? `-vc${versionCode}` : ''}-release.apk`
    const outApkPath = path.join(targetDir, outFileName)
    fs.copyFileSync(rawApkPath, outApkPath)
    const sha256 = computeSha256(outApkPath)
    fs.writeFileSync(path.join(targetDir, `${outFileName}.sha256`), `${sha256}  ${outFileName}\n`, 'utf8')
    const sizeBytes = fs.statSync(outApkPath).size
    console.log(`[android-build] Release APK 已归档: ${outApkPath}`)
    console.log(`[android-build] 体积: ${(sizeBytes / (1024 * 1024)).toFixed(2)} MiB (${sizeBytes} B) | SHA-256: ${sha256}`)
  }
}

main()
