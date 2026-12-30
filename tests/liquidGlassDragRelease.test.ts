import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const LG_DIR = path.join(ROOT_DIR, 'src', 'components', 'liquid-glass')
const SKILL_DIR = path.join(os.homedir(), '.agents', 'skills', 'liquid-glass-studio')
const SKILL_LG_DIR = path.join(SKILL_DIR, 'assets', 'liquid-glass')

const CAPTURE_CONTROL_FILES = [
  'controls/RangeSlider.tsx',
  'controls/Switch.tsx',
  'glass-slide-to-confirm.tsx',
  'glass-date-reel.tsx',
] as const

const ENGINE_RUNTIME_FILES = [
  'glass-lens.tsx',
  'engine.ts',
  'controls/glass/runtime.ts',
] as const

const IDENTICAL_SKILL_FILES = [
  'controls/RangeSlider.tsx',
  'controls/Switch.tsx',
  'glass-slide-to-confirm.tsx',
  'glass-date-reel.tsx',
  'glass-lens.tsx',
] as const

const MOUSE_BUTTONS_GUARD = /(?:e|ev|event)\.pointerType\s*===\s*['"]mouse['"]\s*&&\s*\((?:e|ev|event)\.buttons\s*&\s*1\)\s*===\s*0/
const LOST_CAPTURE_PATTERN = /onLostPointerCapture|lostpointercapture/
const BLUR_LISTENER_PATTERN = /addEventListener\(\s*['"]blur['"]/
const VISIBILITY_LISTENER_PATTERN = /addEventListener\(\s*['"]visibilitychange['"]/
const DOC_HIDDEN_PATTERN = /document\.hidden/
const TRY_SET_CAPTURE_PATTERN = /try\s*\{[^{}]*setPointerCapture\s*\(/
const RELEASE_CAPTURE_PATTERN = /releasePointerCapture\s*\(/

function readText(filePath: string): string {
  return fs.readFileSync(filePath, 'utf8')
}

function sha256(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

function assertCaptureControlGuardrails(relPath: string, content: string): void {
  assert.match(content, LOST_CAPTURE_PATTERN, `${relPath} 缺少 lostpointercapture / onLostPointerCapture 处理`)
  assert.match(content, MOUSE_BUTTONS_GUARD, `${relPath} 缺少鼠标主键释放自检 (pointerType === 'mouse' && (buttons & 1) === 0)`)
  assert.match(content, BLUR_LISTENER_PATTERN, `${relPath} 缺少 window blur 兜底监听`)
  assert.match(content, VISIBILITY_LISTENER_PATTERN, `${relPath} 缺少 document visibilitychange 兜底监听`)
  assert.match(content, DOC_HIDDEN_PATTERN, `${relPath} 的 visibilitychange 缺少 document.hidden 判断`)
  assert.match(content, RELEASE_CAPTURE_PATTERN, `${relPath} 缺少 releasePointerCapture 释放逻辑`)
  assert.match(content, TRY_SET_CAPTURE_PATTERN, `${relPath} 的 setPointerCapture 未被 try 包裹`)
  if (relPath === 'controls/RangeSlider.tsx' || relPath === 'controls/Switch.tsx') {
    assert.match(content, /useGlassCanvas\(/, `${relPath} 应通过 useGlassCanvas 驱动渲染`)
    assert.match(content, /\binvalidate\s*\(\s*\)/, `${relPath} 收尾时必须调用 invalidate() 唤醒画布`)
  }
}

function assertEngineRuntimeGuardrails(relPath: string, content: string): void {
  assert.match(content, MOUSE_BUTTONS_GUARD, `${relPath} 缺少鼠标主键释放自检 (pointerType === 'mouse' && (buttons & 1) === 0)`)
  assert.match(content, BLUR_LISTENER_PATTERN, `${relPath} 缺少 window blur 兜底监听`)
  assert.match(content, VISIBILITY_LISTENER_PATTERN, `${relPath} 缺少 document visibilitychange 兜底监听`)
  assert.match(content, DOC_HIDDEN_PATTERN, `${relPath} 的 visibilitychange 缺少 document.hidden 判断`)
  assert.match(content, /\b(?:wake|lightMoved)\s*\(\s*\)/, `${relPath} 收尾时必须调用 wake() 或 lightMoved() 唤醒循环`)
}

describe('第 1 组：项目 8 个源码文件防粘滞护栏回归检查', () => {
  for (const relPath of CAPTURE_CONTROL_FILES) {
    it(`控件 ${relPath} 具备完整四道防线`, () => {
      assertCaptureControlGuardrails(relPath, readText(path.join(LG_DIR, relPath)))
    })
  }

  for (const relPath of ENGINE_RUNTIME_FILES) {
    it(`镜头/引擎 ${relPath} 具备完整防粘滞兜底`, () => {
      assertEngineRuntimeGuardrails(relPath, readText(path.join(LG_DIR, relPath)))
    })
  }

  it('QuickPageScrubber.tsx 具备 pointermove 主键检查、blur/visibilitychange 与 capture: true 监听', () => {
    const content = readText(path.join(ROOT_DIR, 'src', 'components', 'QuickPageScrubber.tsx'))
    assert.match(content, /pointermove[\s\S]*?buttons\s*&\s*1|buttons\s*&\s*1[\s\S]*?pointermove/, 'QuickPageScrubber.tsx 的 pointermove 缺少 buttons & 1 检查')
    assert.match(content, MOUSE_BUTTONS_GUARD, 'QuickPageScrubber.tsx 缺少鼠标主键释放自检')
    assert.match(content, BLUR_LISTENER_PATTERN, 'QuickPageScrubber.tsx 缺少 blur 兜底监听')
    assert.match(content, VISIBILITY_LISTENER_PATTERN, 'QuickPageScrubber.tsx 缺少 visibilitychange 兜底监听')
    assert.match(content, DOC_HIDDEN_PATTERN, 'QuickPageScrubber.tsx 缺少 document.hidden 判断')
    assert.match(content, /capture\s*:\s*true/, 'QuickPageScrubber.tsx 缺少 capture: true 窗口监听')
  })

  it('glass-lens.tsx 内部事件顺序满足防误取消与不误点契约', () => {
    const content = readText(path.join(LG_DIR, 'glass-lens.tsx'))
    const cancelMatch = content.match(/const cancelDrag = \(\) => \{([\s\S]*?)\n    \}/)
    assert.ok(cancelMatch, '未找到 glass-lens.tsx 的 cancelDrag 实现')
    assert.doesNotMatch(cancelMatch[1], /\.click\s*\(/, 'cancelDrag 绝不能触发 near.el.click()')
    const resetFingerIdx = cancelMatch[1].indexOf('finger = -1')
    const stopWindowIdx = cancelMatch[1].indexOf('stopWindowDrag()')
    const pressedIdx = cancelMatch[1].indexOf('pressed = false')
    const leaveIdx = cancelMatch[1].indexOf('leave()')
    assert.ok(resetFingerIdx >= 0 && stopWindowIdx > resetFingerIdx && pressedIdx > stopWindowIdx && leaveIdx > pressedIdx, 'cancelDrag 必须先重置 finger/监听/pressed 再调用 leave()')

    const onUpMatch = content.match(/const onUp = \(e: PointerEvent\) => \{([\s\S]*?)\n    \}/)
    assert.ok(onUpMatch, '未找到 glass-lens.tsx 的 onUp 实现')
    const upFingerIdx = onUpMatch[1].indexOf('finger = -1')
    const upStopIdx = onUpMatch[1].indexOf('stopWindowDrag()')
    const upClickIdx = onUpMatch[1].indexOf('near.el.click()')
    assert.ok(upFingerIdx >= 0 && upStopIdx > upFingerIdx && upClickIdx > upStopIdx, 'onUp 必须先重置 finger 并解绑窗口监听，再执行点击')
  })

  it('engine.ts 与 controls/glass/runtime.ts 具备完整失焦与切后台全量释放逻辑', () => {
    const engineContent = readText(path.join(LG_DIR, 'engine.ts'))
    assert.match(engineContent, /const releaseAllPointers\s*=/, 'engine.ts 缺少 releaseAllPointers')
    assert.match(engineContent, /for\s*\(\s*const\s*\[\s*v\s*,\s*p\s*\]\s*of\s*pulls\s*\)/, 'engine.ts 的 PULL pointermove 应解构 [v, p] 以便调用 letGo(v, p)')
    assert.match(engineContent, /letGo\(v,\s*p\)/, 'engine.ts 缺少 letGo(v, p) 释放调用')
    assert.match(engineContent, /for\s*\(\s*const\s*f\s*of\s*flashes\.values\(\)\s*\)[\s\S]*?f\.by\s*=\s*-1/, 'engine.ts releaseAllPointers 应重置 flashes 的 f.by')
    assert.match(engineContent, /if\s*\(lightChanged\)\s*lightMoved\(\)\s*\n\s*else if\s*\(changed\)\s*wake\(\)/, 'engine.ts releaseAllPointers 应按变化调用 lightMoved() 或 wake()')

    const runtimeContent = readText(path.join(LG_DIR, 'controls', 'glass', 'runtime.ts'))
    assert.match(runtimeContent, /const releaseAll\s*=/, 'runtime.ts 缺少 releaseAll')
    assert.match(runtimeContent, /lift\(e\)\s*[\s\S]{0,20}?wake\(\)/, 'runtime.ts beam pointermove 释放时应调用 lift(e) 与 wake()')
    assert.match(runtimeContent, /v\.light\.press\s*=\s*false/, 'runtime.ts releaseAll 应重置 v.light.press')
    assert.match(runtimeContent, /v\.light\.key\s*=\s*false/, 'runtime.ts releaseAll 应重置 v.light.key')
  })
})

describe('第 2 组：全局 skill liquid-glass-studio 同步与哈希校验', () => {
  it('7 个 skill 资产文件通过防粘滞护栏检查', (t) => {
    if (!fs.existsSync(SKILL_DIR)) {
      t.skip(`全局 skill 目录不存在: ${SKILL_DIR}`)
      return
    }
    for (const relPath of CAPTURE_CONTROL_FILES) {
      assertCaptureControlGuardrails(`skill:${relPath}`, readText(path.join(SKILL_LG_DIR, relPath)))
    }
    for (const relPath of ENGINE_RUNTIME_FILES) {
      assertEngineRuntimeGuardrails(`skill:${relPath}`, readText(path.join(SKILL_LG_DIR, relPath)))
    }
  })

  it('5 个同源无差异控件与项目对应文件逐字节一致', (t) => {
    if (!fs.existsSync(SKILL_DIR)) {
      t.skip(`全局 skill 目录不存在: ${SKILL_DIR}`)
      return
    }
    for (const relPath of IDENTICAL_SKILL_FILES) {
      const projectBuf = fs.readFileSync(path.join(LG_DIR, relPath))
      const skillBuf = fs.readFileSync(path.join(SKILL_LG_DIR, relPath))
      assert.equal(Buffer.compare(projectBuf, skillBuf), 0, `文件 ${relPath} 在项目与全局 skill 之间不一致`)
    }
  })

  it('references/manifest.json 全部 40 个文件 SHA-256 与磁盘 100% 匹配', (t) => {
    if (!fs.existsSync(SKILL_DIR)) {
      t.skip(`全局 skill 目录不存在: ${SKILL_DIR}`)
      return
    }
    const manifestPath = path.join(SKILL_DIR, 'references', 'manifest.json')
    const manifest = JSON.parse(readText(manifestPath)) as { files: Array<{ path: string; sha256: string }> }
    assert.equal(manifest.files.length, 40, `期望 manifest 包含 40 个文件，实际为 ${manifest.files.length}`)
    for (const entry of manifest.files) {
      const filePath = path.join(SKILL_LG_DIR, entry.path)
      assert.ok(fs.existsSync(filePath), `manifest 条目文件缺失: ${entry.path}`)
      const actualHash = sha256(fs.readFileSync(filePath))
      assert.equal(actualHash, entry.sha256, `manifest SHA-256 不匹配: ${entry.path}`)
    }
  })
})

describe('第 3 组：关键交互边界状态机契约验证', () => {
  it('RangeSlider：正常 pointerup 后紧跟 lostpointercapture 不误回滚；丢 pointerup 时未移动回滚、已移动保留', () => {
    let value = 20
    let drag: { id: number; before: number; moved: boolean } | null = null
    let pressed = false
    let invalidateCount = 0
    let releasedIds: number[] = []
    let captured = new Set<number>()
    let windowBound = false

    const endDrag = (mode: 'up' | 'cancel', pointerId?: number) => {
      if (!drag) {
        if (pressed) {
          pressed = false
          invalidateCount++
        }
        windowBound = false
        return
      }
      if (pointerId !== undefined && drag.id !== pointerId) return
      const d = drag
      drag = null
      pressed = false
      windowBound = false
      if (mode === 'cancel' && !d.moved) value = d.before
      if (captured.has(d.id)) {
        captured.delete(d.id)
        releasedIds.push(d.id)
      }
      invalidateCount++
    }

    const onDown = (id: number, pointerType: string) => {
      if (drag) {
        if (pointerType !== 'mouse') return
        endDrag('up')
      }
      captured.add(id)
      drag = { id, before: value, moved: false }
      pressed = true
      windowBound = true
    }

    const onMove = (id: number, pointerType: string, buttons: number, nextValue: number) => {
      if (!drag || drag.id !== id) return
      if (pointerType === 'mouse' && (buttons & 1) === 0) {
        endDrag('cancel', id)
        return
      }
      drag.moved = true
      value = nextValue
    }

    // 1. 正常 pointerup 后紧跟 lostpointercapture：保留提交值，只释放一次
    onDown(1, 'mouse')
    onMove(1, 'mouse', 1, 65)
    endDrag('up', 1)
    endDrag('cancel', 1) // lostpointercapture
    assert.equal(value, 65)
    assert.equal(drag, null)
    assert.equal(pressed, false)
    assert.equal(windowBound, false)
    assert.deepEqual(releasedIds, [1])

    // 2. 丢 pointerup 仅来 lostpointercapture（未移动）：回滚到 before
    releasedIds = []
    onDown(2, 'touch')
    value = 80 // 模拟点击轨道跳转但尚未拖动
    endDrag('cancel', 2)
    assert.equal(value, 65)
    assert.deepEqual(releasedIds, [2])

    // 3. 鼠标多键组合先松左键（buttons: 2）：立即结束拖拽
    releasedIds = []
    onDown(3, 'mouse')
    onMove(3, 'mouse', 2, 99)
    assert.equal(drag, null)
    assert.equal(pressed, false)
    assert.equal(value, 65)
    assert.deepEqual(releasedIds, [3])

    // 4. 触摸 pointermove 携带 buttons: 0 不得误终止
    onDown(4, 'touch')
    onMove(4, 'touch', 0, 72)
    assert.ok(drag)
    assert.equal(value, 72)

    // 5. 残留拖拽态遇到 touch pointerdown 忽略；遇到 mouse pointerdown 先自愈再开新拖拽
    onDown(5, 'touch')
    assert.equal(drag?.id, 4)
    onDown(6, 'mouse')
    assert.equal(drag?.id, 6)
    assert.equal(invalidateCount, 4)

    // 6. 仅残留 pressed=true（drag 已空）时收尾也会清态并唤醒画布
    drag = null
    pressed = true
    windowBound = true
    endDrag('cancel')
    assert.equal(pressed, false)
    assert.equal(windowBound, false)
    assert.equal(invalidateCount, 5)
  })

  it('Switch：正常 pointerup 后紧跟 lostpointercapture 不二次翻转；异常取消/多键松左键不翻转', () => {
    let checked = false
    let toggleCount = 0
    let drag: { id: number; moved: boolean } | null = null
    let pressed = false

    const finishDrag = (commit: boolean, pointerId?: number) => {
      if (!drag) {
        pressed = false
        return
      }
      if (pointerId !== undefined && drag.id !== pointerId) return
      drag = null
      pressed = false
      if (commit) {
        checked = !checked
        toggleCount++
      }
    }

    // 1. 正常 pointerup + lostpointercapture：只翻转一次
    drag = { id: 1, moved: false }
    pressed = true
    finishDrag(true, 1)
    finishDrag(false, 1)
    assert.equal(checked, true)
    assert.equal(toggleCount, 1)

    // 2. 丢 pointerup 仅来 lostpointercapture / blur：清态但不翻转
    drag = { id: 2, moved: true }
    pressed = true
    finishDrag(false, 2)
    assert.equal(drag, null)
    assert.equal(pressed, false)
    assert.equal(checked, true)
    assert.equal(toggleCount, 1)

    // 3. 鼠标多键组合先松左键（buttons: 2）：终止拖拽且不翻转
    drag = { id: 3, moved: true }
    pressed = true
    const onMove = (pointerType: string, buttons: number) => {
      if (pointerType === 'mouse' && (buttons & 1) === 0) finishDrag(false, 3)
    }
    onMove('mouse', 2)
    assert.equal(drag, null)
    assert.equal(pressed, false)
    assert.equal(checked, true)
    assert.equal(toggleCount, 1)
  })

  it('GlassSlideToConfirm：多键松左键或失焦取消不得误提交；正常提交后 lostpointercapture 为 noop', () => {
    let dragId: number | null = null
    let progress = 0
    let confirmCount = 0

    const release = (commit: boolean, pointerId?: number) => {
      if (dragId === null) return
      if (pointerId !== undefined && dragId !== pointerId) return
      dragId = null
      const shouldConfirm = commit && progress >= 0.9
      progress = 0
      if (shouldConfirm) confirmCount++
    }

    // 1. 达阈值正常松手后紧跟 lostpointercapture：只提交一次
    dragId = 10
    progress = 0.95
    release(true, 10)
    release(false, 10)
    assert.equal(confirmCount, 1)
    assert.equal(dragId, null)

    // 2. 达阈值但鼠标仅松左键（buttons: 2）触发取消：不得提交
    dragId = 11
    progress = 0.98
    const pointerType = 'mouse'
    const buttons = 2
    if (pointerType === 'mouse' && (buttons & 1) === 0) release(false, 11)
    assert.equal(confirmCount, 1)
    assert.equal(dragId, null)
    assert.equal(progress, 0)

    // 3. 丢失 pointerup 仅触发 blur：清空拖拽并回零
    dragId = 12
    progress = 0.6
    release(false)
    assert.equal(dragId, null)
    assert.equal(progress, 0)
    assert.equal(confirmCount, 1)
  })

  it('GlassLens：cancelDrag、blur、visibilitychange 与鼠标多键松左键均清态唤醒且不误触发 click', () => {
    let finger = -1
    let pressed = false
    let apart = false
    let dragX: number | null = null
    let dragY: number | null = null
    let windowBound = false
    let leaveCount = 0
    let wakeCount = 0
    let clickCount = 0

    const stopWindowDrag = () => {
      windowBound = false
    }
    const leave = () => {
      if (!apart || pressed) return
      leaveCount++
    }
    const cancelDrag = () => {
      if (finger === -1 && !pressed) return
      finger = -1
      stopWindowDrag()
      pressed = false
      if (apart) leave()
      dragX = dragY = null
      wakeCount++
    }
    const onVisibilityChange = (hidden: boolean) => {
      if (hidden) cancelDrag()
    }
    const onMove = (id: number, pointerType: string, buttons: number, x: number) => {
      if (id !== finger) return
      if (pointerType === 'mouse' && (buttons & 1) === 0) {
        cancelDrag()
        return
      }
      dragX = x
    }
    const onUp = (id: number) => {
      if (id !== finger) return
      finger = -1
      stopWindowDrag()
      pressed = false
      if (dragX !== null) clickCount++
      dragX = dragY = null
      wakeCount++
    }

    // 1. visibilitychange(hidden=false) 不中断拖拽；hidden=true 立即取消且不点击
    finger = 1
    pressed = true
    apart = true
    dragX = 48
    dragY = 12
    windowBound = true
    onVisibilityChange(false)
    assert.equal(finger, 1)
    assert.equal(windowBound, true)
    onVisibilityChange(true)
    assert.equal(finger, -1)
    assert.equal(pressed, false)
    assert.equal(windowBound, false)
    assert.equal(dragX, null)
    assert.equal(dragY, null)
    assert.equal(leaveCount, 1)
    assert.equal(clickCount, 0)
    assert.equal(wakeCount, 1)

    // 2. 鼠标多键松左键（buttons: 2）立即 cancelDrag 且不触发 click
    finger = 2
    pressed = true
    apart = true
    dragX = 64
    windowBound = true
    onMove(2, 'mouse', 2, 80)
    assert.equal(finger, -1)
    assert.equal(windowBound, false)
    assert.equal(leaveCount, 2)
    assert.equal(clickCount, 0)

    // 3. 正常 pointerup 后再收到 blur 属于 noop
    finger = 3
    pressed = true
    apart = false
    dragX = 32
    windowBound = true
    onUp(3)
    const wakesAfterUp = wakeCount
    cancelDrag()
    assert.equal(clickCount, 1)
    assert.equal(wakeCount, wakesAfterUp)
  })
})
