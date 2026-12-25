import { useCallback, useEffect, useState } from 'react'
import { loadPokedexIndex, loadPokedexMeta, loadPokemonDetail } from '@/lib/dataLoader'
import type { PokedexMeta, PokemonDetail, PokemonIndexItem } from '@/types/pokemon'

export function usePokedexIndex() {
  const [items, setItems] = useState<PokemonIndexItem[]>([])
  const [meta, setMeta] = useState<PokedexMeta | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async (force = false) => {
    setLoading(true)
    setError(null)
    try {
      const [indexData, metaData] = await Promise.all([loadPokedexIndex(force), loadPokedexMeta()])
      setItems(indexData)
      setMeta(metaData)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载图鉴索引失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload(false)
  }, [reload])

  return { items, meta, loading, error, reload }
}

export function usePokemonDetail(idOrPadded: string | number | undefined) {
  const [detail, setDetail] = useState<PokemonDetail | null>(null)
  const [loading, setLoading] = useState(Boolean(idOrPadded))
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(
    async (force = false) => {
      if (!idOrPadded) {
        setDetail(null)
        setLoading(false)
        setError('未指定宝可梦编号')
        return
      }
      setLoading(true)
      setError(null)
      try {
        const data = await loadPokemonDetail(idOrPadded, force)
        setDetail(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载宝可梦详情失败')
      } finally {
        setLoading(false)
      }
    },
    [idOrPadded],
  )

  useEffect(() => {
    void reload(false)
  }, [reload])

  return { detail, loading, error, reload }
}
