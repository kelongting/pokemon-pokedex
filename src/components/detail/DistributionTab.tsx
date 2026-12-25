import { useMemo, useState } from 'react'
import { BookOpen, MapPin, Search, Square, Volume2 } from 'lucide-react'
import { GlassButton } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { toast } from '@/components/liquid-glass/glass-toast'
import { useAudioActivity } from '@/components/AudioControls'
import { isSpeechSupported, speakDexText, stopSpeaking } from '@/lib/speech'
import { GENERATIONS } from '@/lib/typeColors'
import type { PokemonDetail, PokemonFormProfile } from '@/types/pokemon'

interface DistributionTabProps {
  detail: PokemonDetail
  activeForm: PokemonFormProfile
}

function getFormFilterKeyword(form: PokemonFormProfile): string {
  if (form.key === 'default' || !form.name) return ''
  const cleaned = form.name
    .replace(/的样子|形态|面具|模样|状态$/g, '')
    .trim()
  return cleaned || form.name.trim()
}

export function DistributionTab({ detail, activeForm }: DistributionTabProps) {
  const dexList = detail.distributions?.regionalDexList ?? []
  const availabilityByGen = useMemo(
    () =>
      [...(detail.distributions?.availabilityByGen ?? [])].sort((a, b) => a.gen - b.gen),
    [detail.distributions?.availabilityByGen],
  )
  const flavorTextsByGen = useMemo(
    () =>
      [...(detail.distributions?.flavorTextsByGen ?? [])].sort((a, b) => a.gen - b.gen),
    [detail.distributions?.flavorTextsByGen],
  )

  const availGenMap = useMemo(() => {
    const map = new Map<number, (typeof availabilityByGen)[number]>()
    for (const item of availabilityByGen) {
      map.set(item.gen, item)
    }
    return map
  }, [availabilityByGen])

  const defaultAvailGen = useMemo(() => {
    const withRows = availabilityByGen.filter((g) => (g.rows?.length ?? 0) > 0)
    if (withRows.length === 0) return 0
    return withRows[withRows.length - 1].gen
  }, [availabilityByGen])

  const defaultFlavorGen = useMemo(() => {
    const withEntries = flavorTextsByGen.filter((g) => (g.entries?.length ?? 0) > 0)
    if (withEntries.length === 0) return 0
    return withEntries[withEntries.length - 1].gen
  }, [flavorTextsByGen])

  const [selectedAvailGen, setSelectedAvailGen] = useState<number>(defaultAvailGen)
  const [availKeyword, setAvailKeyword] = useState<string>('')
  const [selectedFlavorGen, setSelectedFlavorGen] = useState<number>(defaultFlavorGen)
  const [speakingKey, setSpeakingKey] = useState<string | null>(null)
  const audioActivity = useAudioActivity()
  const speechAvailable = isSpeechSupported()

  const formKeyword = getFormFilterKeyword(activeForm)

  const matchingFormAvailCount = useMemo(() => {
    if (!formKeyword) return 0
    const kw = formKeyword.toLowerCase()
    let count = 0
    for (const g of availabilityByGen) {
      for (const row of g.rows ?? []) {
        const hay = [row.form, row.versions, row.location, row.method, row.note]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (hay.includes(kw)) count++
      }
    }
    return count
  }, [availabilityByGen, formKeyword])

  const flattenedAvailRows = useMemo(() => {
    const targetGens =
      selectedAvailGen === 0
        ? availabilityByGen
        : availabilityByGen.filter((g) => g.gen === selectedAvailGen)

    const q = availKeyword.trim().toLowerCase()
    const rows: Array<{
      gen: number
      genLabel: string
      form?: string
      versions: string
      location: string
      method: string
      note: string
    }> = []

    for (const g of targetGens) {
      for (const row of g.rows ?? []) {
        const joined = [row.form, row.versions, row.location, row.method, row.note]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (q && !joined.includes(q)) continue
        rows.push({
          gen: g.gen,
          genLabel: g.genLabel || `第 ${g.gen} 世代`,
          ...row,
        })
      }
    }
    return rows
  }, [availabilityByGen, selectedAvailGen, availKeyword])

  const flavorGenMap = useMemo(() => {
    const map = new Map<number, (typeof flavorTextsByGen)[number]>()
    for (const item of flavorTextsByGen) map.set(item.gen, item)
    return map
  }, [flavorTextsByGen])

  const visibleFlavorGroups = useMemo(() => {
    if (selectedFlavorGen === 0) return flavorTextsByGen.filter((g) => g.entries?.length > 0)
    const found = flavorGenMap.get(selectedFlavorGen)
    return found ? [found] : []
  }, [flavorTextsByGen, flavorGenMap, selectedFlavorGen])

  const handleSpeakFlavor = async (key: string, versions: string, text: string) => {
    if (audioActivity.speaking && speakingKey === key) {
      stopSpeaking()
      setSpeakingKey(null)
      return
    }
    setSpeakingKey(key)
    try {
      await speakDexText(`${detail.nameZh}，${versions}图鉴记录。${text}`)
    } catch (err) {
      toast.warning('语音朗读不可用', {
        description: err instanceof Error ? err.message : '当前浏览器未提供中文语音引擎',
      })
    } finally {
      setSpeakingKey((curr) => (curr === key ? null : curr))
    }
  }

  const isFilteredByCurrentForm =
    Boolean(formKeyword) &&
    availKeyword.trim().toLowerCase() === formKeyword.toLowerCase()

  return (
    <div className="flex flex-col gap-6">
      {/* 上半部：地区图鉴编号网格 */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <MapPin className="size-4 text-[var(--dex-text-muted)]" />
            各地区图鉴编号
          </h2>
          <span className="text-xs text-[var(--dex-text-muted)]">
            共收录 {dexList.length} 项地区编号
          </span>
        </div>

        {dexList.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
            {dexList.map((entry, idx) => (
              <div
                key={`${entry.region}-${entry.subRegion ?? ''}-${entry.number}-${idx}`}
                className="flex flex-col gap-1 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/50 px-3.5 py-2.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-xs font-medium text-[var(--dex-text-muted)]">
                    {entry.region}
                  </span>
                  {entry.subRegion && (
                    <span className="shrink-0 rounded-full bg-black/8 px-1.5 py-0.5 text-[10px] font-medium text-[var(--dex-text-muted)] dark:bg-white/10">
                      {entry.subRegion}
                    </span>
                  )}
                </div>
                <span className="lg-num text-lg font-bold text-[var(--dex-text)]">
                  {entry.number}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该宝可梦暂无地区图鉴收录编号。
          </div>
        )}
      </section>

      {/* 中间：第 1～9 世代野生栖息地与获得方式表 */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-[var(--dex-text)]">
            历代野生栖息地与获得方式
          </h2>
          <GlassInput
            size="md"
            value={availKeyword}
            onValueChange={(next) => setAvailKeyword(next)}
            placeholder="过滤版本、地点、获取方式…"
            clearLabel="清除过滤词"
            start={<Search className="size-4" />}
            className="w-full sm:w-64"
            aria-label="过滤获得方式与地点"
          />
        </div>

        {/* 若当前为非默认形态且表格中命中形态备注，提示支持一键筛选 */}
        {formKeyword && matchingFormAvailCount > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-300/70 bg-sky-50/75 px-3.5 py-2 text-xs text-sky-950 dark:border-sky-700/70 dark:bg-sky-950/40 dark:text-sky-100">
            <span>
              检测到与「<strong className="font-semibold">{activeForm.name}</strong>」相关的{' '}
              <strong className="lg-num font-semibold">{matchingFormAvailCount}</strong> 条获得方式记录
            </span>
            <button
              type="button"
              onClick={() => {
                if (isFilteredByCurrentForm) {
                  setAvailKeyword('')
                } else {
                  setSelectedAvailGen(0)
                  setAvailKeyword(formKeyword)
                }
              }}
              className="shrink-0 cursor-pointer rounded-full border border-sky-400/80 bg-white/90 px-2.5 py-0.5 font-semibold text-sky-800 hover:bg-sky-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:border-sky-600 dark:bg-slate-900/80 dark:text-sky-200 dark:hover:bg-sky-900/60"
            >
              {isFilteredByCurrentForm ? '查看全部记录' : '仅看该形态'}
            </button>
          </div>
        )}

        {/* 世代快捷切换条（1～9 代 + 全部） */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="选择获得方式世代">
          <button
            type="button"
            onClick={() => setSelectedAvailGen(0)}
            className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
              selectedAvailGen === 0
                ? 'border-red-600 bg-red-600 text-white dark:border-red-500 dark:bg-red-500'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
            }`}
          >
            全部有记录
          </button>
          {GENERATIONS.map((g) => {
            const count = availGenMap.get(g.gen)?.rows?.length ?? 0
            const active = selectedAvailGen === g.gen
            return (
              <button
                key={g.gen}
                type="button"
                onClick={() => setSelectedAvailGen(g.gen)}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                  active
                    ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : count > 0
                      ? 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                      : 'border-dashed border-[var(--dex-border)] bg-transparent text-[var(--dex-text-muted)] opacity-70 hover:opacity-100'
                }`}
              >
                {g.shortLabel}
                {count > 0 && <span className="ml-1 opacity-75">({count})</span>}
              </button>
            )
          })}
        </div>

        {/* 高可读获得方式表格 */}
        {flattenedAvailRows.length > 0 ? (
          <div className="dex-table-scroll dex-scroll rounded-2xl border border-[var(--dex-border)]">
            <table className="w-full min-w-[600px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/80 text-xs font-semibold text-[var(--dex-text-muted)]">
                  {selectedAvailGen === 0 && <th className="px-3 py-2.5 whitespace-nowrap">世代</th>}
                  <th className="px-3 py-2.5 whitespace-nowrap">形态</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">游戏版本</th>
                  <th className="px-3 py-2.5">具体地点</th>
                  <th className="px-3 py-2.5">获取方式</th>
                  <th className="px-3 py-2.5">条件备注</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--dex-border)]">
                {flattenedAvailRows.map((row, idx) => (
                  <tr
                    key={`${row.gen}-${row.versions}-${idx}`}
                    className="bg-[var(--dex-panel-bg)] hover:bg-[var(--dex-panel-subtle)]/40"
                  >
                    {selectedAvailGen === 0 && (
                      <td className="px-3 py-2.5 text-xs font-medium whitespace-nowrap text-[var(--dex-text-muted)]">
                        第 {row.gen} 代
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap text-[var(--dex-text-muted)]">
                      {row.form || '常规'}
                    </td>
                    <td className="px-3 py-2.5 text-xs font-semibold text-[var(--dex-text)]">
                      {row.versions || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[var(--dex-text)]">
                      {row.location || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[var(--dex-text)]">
                      {row.method || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-[var(--dex-text-muted)]">
                      {row.note || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-5 text-center text-sm text-[var(--dex-text-muted)]">
            {availKeyword.trim()
              ? '没有匹配该关键词的栖息地或获得方式记录。'
              : selectedAvailGen === 0
                ? '该宝可梦暂无分布与获得方式记录。'
                : `第 ${selectedAvailGen} 世代暂无此宝可梦的获得方式记录。`}
          </div>
        )}
      </section>

      {/* 下半部：历代官方图鉴词条 */}
      <section className="flex flex-col gap-3 border-t border-[var(--dex-border)] pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--dex-text)]">
            <BookOpen className="size-4 text-[var(--dex-text-muted)]" />
            历代官方图鉴介绍
          </h2>
          <span className="text-xs text-[var(--dex-text-muted)]">
            {speechAvailable ? '点击条目右侧可中文朗读' : '当前环境暂不支持语音朗读'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="选择图鉴介绍世代">
          <button
            type="button"
            onClick={() => setSelectedFlavorGen(0)}
            className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
              selectedFlavorGen === 0
                ? 'border-red-600 bg-red-600 text-white dark:border-red-500 dark:bg-red-500'
                : 'border-[var(--dex-border)] bg-[var(--dex-panel-subtle)] text-[var(--dex-text)] hover:border-red-400'
            }`}
          >
            全部展开
          </button>
          {GENERATIONS.map((g) => {
            const count = flavorGenMap.get(g.gen)?.entries?.length ?? 0
            if (count === 0) return null
            const active = selectedFlavorGen === g.gen
            return (
              <button
                key={g.gen}
                type="button"
                onClick={() => setSelectedFlavorGen(g.gen)}
                className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                  active
                    ? 'border-sky-600 bg-sky-600 text-white dark:border-sky-500 dark:bg-sky-500 dark:text-slate-950'
                    : 'border-[var(--dex-border)] bg-[var(--dex-panel-bg)] text-[var(--dex-text)] hover:border-sky-400'
                }`}
              >
                {g.shortLabel}
              </button>
            )
          })}
        </div>

        {visibleFlavorGroups.length > 0 ? (
          <div className="flex flex-col gap-3">
            {visibleFlavorGroups.map((group) => (
              <div
                key={group.gen}
                className="flex flex-col gap-2 rounded-2xl border border-[var(--dex-border)] bg-[var(--dex-panel-subtle)]/45 p-3.5"
              >
                <div className="text-xs font-bold tracking-wide text-[var(--dex-text-muted)]">
                  {group.genLabel || `第 ${group.gen} 世代`}
                </div>
                <div className="flex flex-col gap-2">
                  {(group.entries ?? []).map((entry, idx) => {
                    const key = `${group.gen}-${idx}`
                    const isThisSpeaking = audioActivity.speaking && speakingKey === key
                    return (
                      <div
                        key={key}
                        className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--dex-border)] bg-[var(--dex-panel-bg)] p-3 sm:flex-row sm:items-start"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="inline-block rounded-full bg-black/6 px-2 py-0.5 text-[11px] font-semibold text-[var(--dex-text-muted)] dark:bg-white/10">
                            {entry.versions || '图鉴记录'}
                          </span>
                          <p className="mt-1.5 text-sm leading-relaxed text-[var(--dex-text)]">
                            {entry.text}
                          </p>
                        </div>
                        <GlassButton
                          size="sm"
                          disabled={!speechAvailable}
                          icon={isThisSpeaking ? <Square /> : <Volume2 />}
                          iconPosition="start"
                          className="shrink-0 self-start"
                          onClick={() =>
                            void handleSpeakFlavor(key, entry.versions || '图鉴', entry.text)
                          }
                          aria-label={
                            isThisSpeaking
                              ? '停止朗读该条图鉴介绍'
                              : `朗读${entry.versions || '该版本'}图鉴介绍`
                          }
                        >
                          {isThisSpeaking ? '停止' : '朗读'}
                        </GlassButton>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--dex-border)] p-4 text-sm text-[var(--dex-text-muted)]">
            该词条暂无官方图鉴介绍记录。
          </div>
        )}
      </section>
    </div>
  )
}
