import { useCallback, useEffect, useState } from 'react'
import type { QuizBankFile } from '@/types/quiz'

const QUIZ_BANK_URL = '/data/quiz-bank.json'

let bankCache: QuizBankFile | null = null
let bankPromise: Promise<QuizBankFile> | null = null

async function fetchQuizBankJson(): Promise<QuizBankFile> {
  const res = await fetch(QUIZ_BANK_URL, { headers: { Accept: 'application/json' } })
  const contentType = res.headers.get('content-type') ?? ''
  if (!res.ok) {
    throw new Error(`小游戏题库暂未就绪（HTTP ${res.status}）。请先生成或检查 public/data/quiz-bank.json。`)
  }
  if (!contentType.includes('json')) {
    throw new Error('小游戏题库返回了非 JSON 内容，可能是题库数据文件尚未生成。')
  }
  const data = (await res.json()) as QuizBankFile
  if (
    !data ||
    typeof data !== 'object' ||
    !data.entries ||
    typeof data.entries !== 'object' ||
    Array.isArray(data.entries)
  ) {
    throw new Error('小游戏题库数据格式不正确。')
  }
  return data
}

export async function loadQuizBank(force = false): Promise<QuizBankFile> {
  if (!force && bankCache) return bankCache
  if (!force && bankPromise) return bankPromise

  const pending = fetchQuizBankJson()
    .then((data) => {
      bankCache = data
      return data
    })
    .catch((err) => {
      if (bankPromise === pending) {
        bankPromise = null
      }
      throw err
    })

  bankPromise = pending
  return pending
}

export function useQuizBank(): {
  bank: QuizBankFile | null
  loading: boolean
  error: string | null
  reload: () => void
} {
  const [bank, setBank] = useState<QuizBankFile | null>(() => bankCache)
  const [loading, setLoading] = useState<boolean>(() => !bankCache)
  const [error, setError] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  const reload = useCallback(() => {
    setRevision((prev) => prev + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    const force = revision > 0

    if (!force && bankCache) {
      setBank(bankCache)
      setLoading(false)
      setError(null)
      return () => {
        cancelled = true
      }
    }

    setLoading(true)
    setError(null)

    loadQuizBank(force)
      .then((data) => {
        if (cancelled) return
        setBank(data)
        setError(null)
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : '加载小游戏题库失败')
      })
      .finally(() => {
        if (cancelled) return
        setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [revision])

  return { bank, loading, error, reload }
}
