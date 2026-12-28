import { useEffect, useRef } from 'react'

/** 返回 true（或无返回值）表示已消费本次返回键；返回 false 继续冒泡给下一层 */
export type BackHandlerFn = () => boolean | void

export interface BackHandlerOptions {
  /** 数值越大越优先（默认 0；内联草稿确认框用 20，普通弹窗/抽屉用 10，页面局部状态用 0） */
  priority?: number
  id?: string
}

interface BackHandlerEntry {
  seq: number
  priority: number
  id?: string
  handler: BackHandlerFn
}

const registry = new Map<number, BackHandlerEntry>()
let nextSeq = 1

export function registerBackHandler(
  handler: BackHandlerFn,
  options?: BackHandlerOptions,
): () => void {
  const seq = nextSeq
  nextSeq += 1
  const priority =
    typeof options?.priority === 'number' && Number.isFinite(options.priority)
      ? options.priority
      : 0

  registry.set(seq, {
    seq,
    priority,
    id: options?.id,
    handler,
  })

  return () => {
    registry.delete(seq)
  }
}

export function useBackHandler(
  enabled: boolean,
  handler: BackHandlerFn,
  options?: BackHandlerOptions,
): void {
  const handlerRef = useRef<BackHandlerFn>(handler)
  handlerRef.current = handler

  const priority = options?.priority
  const id = options?.id

  useEffect(() => {
    if (!enabled) return
    return registerBackHandler(() => handlerRef.current(), { priority, id })
  }, [enabled, priority, id])
}

/** 按 priority 降序、同 priority 按 LIFO 倒序依次执行；返回 true 表示已被消费 */
export function dispatchHardwareBack(): boolean {
  if (registry.size === 0) return false

  const ordered = Array.from(registry.values()).sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority
    return b.seq - a.seq
  })

  for (const entry of ordered) {
    // 防止更高优先级回调已注销后续条目
    if (!registry.has(entry.seq)) continue
    const result = entry.handler()
    if (result !== false) {
      return true
    }
  }

  return false
}

export function getBackHandlerCount(): number {
  return registry.size
}
