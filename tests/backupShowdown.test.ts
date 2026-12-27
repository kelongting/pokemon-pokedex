import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

import { COMPETITIVE_ITEMS } from '../src/data/competitiveItems.ts'
import { TEAM_TEMPLATES } from '../src/data/teamTemplates.ts'
import { buildRosterKeyMap } from '../src/lib/teamBuilderEngine.ts'
import {
  applyFullBackup,
  BACKUP_FORMAT,
  BACKUP_STORAGE_KEYS,
  BACKUP_VERSION,
  createFullBackupSnapshot,
  formatBackupFilename,
  parseAndValidateBackup,
  serializeFullBackup,
} from '../src/lib/backupManager.ts'
import {
  getGameContextSnapshot,
  setSelectedGameVersion,
  subscribeGameContext,
} from '../src/lib/gameContext.ts'
import {
  getProgressSnapshot,
  restoreProgress,
  subscribeProgress,
} from '../src/lib/storage.ts'
import {
  getCustomTeamsSnapshot,
  subscribeCustomTeams,
} from '../src/lib/teamStorage.ts'
import {
  applyGlassTheme,
  getThemeSnapshot,
  subscribeTheme,
} from '../src/lib/theme.ts'
import {
  exportTeamToShowdown,
  looksLikeShowdownText,
  parseShowdownTeam,
  resolveShowdownSpeciesName,
  translateItemEnToZh,
  translateItemZhToEn,
  type ShowdownCodeLookups,
  type ShowdownExportSlot,
} from '../src/lib/showdownCodec.ts'
import type { BattleRosterDataset } from '../src/types/battle.ts'
import type { AbilityEntry, MoveEntryDict, PokemonIndexItem } from '../src/types/pokemon.ts'
import type { SavedTeam, TeamMemberSlot } from '../src/types/team.ts'

// ---------------------------------------------------------------------------
// 加载真实离线图鉴与对战数据
// ---------------------------------------------------------------------------

const dataDir = path.resolve(process.cwd(), 'public/data')
const rosterDataset = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'battle-roster.json'), 'utf8'),
) as BattleRosterDataset
const speciesList = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'pokedex-index.json'), 'utf8'),
) as PokemonIndexItem[]
const movesList = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'moves.json'), 'utf8'),
) as MoveEntryDict[]
const abilitiesList = JSON.parse(
  fs.readFileSync(path.join(dataDir, 'abilities.json'), 'utf8'),
) as AbilityEntry[]

const rosterMap = buildRosterKeyMap(rosterDataset.entries)
const lookups: ShowdownCodeLookups = {
  rosterMap,
  rosterList: rosterDataset.entries,
  speciesList,
  moves: movesList,
  abilities: abilitiesList,
}

// ---------------------------------------------------------------------------
// 浏览器全局环境 Mock（支持 localStorage、EventTarget、故障注入）
// ---------------------------------------------------------------------------

interface MockEnv {
  store: Map<string, string>
  setFailHook: (fn: ((key: string, value: string, callCount: number) => void) | null) => void
  reset: () => void
}

function installMockBrowserEnv(): MockEnv {
  const store = new Map<string, string>()
  const target = new EventTarget()
  let failHook: ((key: string, value: string, callCount: number) => void) | null = null
  let setCallCount = 0

  const localStorageMock = {
    get length() {
      return store.size
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null
    },
    setItem(key: string, value: string) {
      setCallCount += 1
      if (failHook) {
        failHook(key, String(value), setCallCount)
      }
      store.set(key, String(value))
    },
    removeItem(key: string) {
      store.delete(key)
    },
    clear() {
      store.clear()
    },
  }

  const classSet = new Set<string>()
  const styleMap = new Map<string, string>()
  const mockDocument = {
    documentElement: {
      dataset: {} as Record<string, string>,
      classList: {
        toggle(name: string, force?: boolean) {
          if (force === undefined) {
            if (classSet.has(name)) {
              classSet.delete(name)
              return false
            }
            classSet.add(name)
            return true
          }
          if (force) classSet.add(name)
          else classSet.delete(name)
          return force
        },
        contains(name: string) {
          return classSet.has(name)
        },
      },
      style: {
        setProperty(prop: string, val: string) {
          styleMap.set(prop, val)
        },
        getPropertyValue(prop: string) {
          return styleMap.get(prop) ?? ''
        },
      },
    },
  }

  const mockWindow = {
    localStorage: localStorageMock,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    dispatchEvent: target.dispatchEvent.bind(target),
    setTimeout,
    clearTimeout,
    matchMedia: () => ({ matches: false }),
  }

  Object.defineProperty(globalThis, 'window', {
    value: mockWindow,
    configurable: true,
    writable: true,
  })
  Object.defineProperty(globalThis, 'document', {
    value: mockDocument,
    configurable: true,
    writable: true,
  })

  const syncAllClean = () => {
    failHook = null
    setCallCount = 0
    store.clear()
    restoreProgress({
      favorites: [],
      seen: [],
      caught: [],
      compareIds: [],
      compareForms: [null, null],
      shinyCaught: [],
      formCaught: [],
    })
    setSelectedGameVersion(null)
    applyGlassTheme('light')
    // 刷新 teamStorage 内部缓存至默认空态
    const unsub = subscribeCustomTeams(() => {})
    const evt = new Event('storage')
    Object.defineProperty(evt, 'key', { value: BACKUP_STORAGE_KEYS.teams })
    mockWindow.dispatchEvent(evt)
    unsub()
  }

  return {
    store,
    setFailHook(fn) {
      failHook = fn
      setCallCount = 0
    },
    reset: syncAllClean,
  }
}

const env = installMockBrowserEnv()

function makeSampleTeam(id: string, name: string, entryKey: string, updatedAt: number): SavedTeam {
  return {
    id,
    name,
    members: [
      {
        entryKey,
        ability: '粗糙皮肤',
        moves: ['地震', '龙爪'],
        item: '讲究围巾',
        locked: false,
      },
      null,
      null,
      null,
      null,
      null,
    ],
    sourceTemplateId: null,
    updatedAt,
  }
}

// ---------------------------------------------------------------------------
// 测试套件 A：全站存档一键备份与恢复
// ---------------------------------------------------------------------------

describe('全站存档一键备份与恢复（backupManager）', () => {
  it('正确生成完整快照、摘要与标准备份文件名，支持序列化与解析往返', () => {
    env.reset()
    restoreProgress({
      favorites: [6, 445],
      seen: [1, 6, 445, 892],
      caught: [6, 445],
      compareIds: [6, 445],
      compareForms: ['mega-x', null],
    })
    applyGlassTheme('dark')
    env.store.set(
      BACKUP_STORAGE_KEYS.teams,
      JSON.stringify({
        version: 1,
        activeTeamId: 'team_alpha',
        teams: [makeSampleTeam('team_alpha', '排位主力', '445:default', 1700000001000)],
      }),
    )
    // 刷新 teamStorage 缓存
    const unsubTeam = subscribeCustomTeams(() => {})
    const syncEvt = new Event('storage')
    Object.defineProperty(syncEvt, 'key', { value: BACKUP_STORAGE_KEYS.teams })
    window.dispatchEvent(syncEvt)
    unsubTeam()

    env.store.set(
      BACKUP_STORAGE_KEYS.quizStats,
      JSON.stringify({
        version: 1,
        byMode: {
          silhouette: {
            all: {
              bestStreak: 12,
              currentStreak: 4,
              totalPlayed: 30,
              totalCorrect: 25,
              perfectCorrect: 20,
              shinyEncountered: 1,
              updatedAt: '2026-12-20T10:00:00.000Z',
            },
          },
          cry: {},
          lore: {},
        },
      }),
    )

    const snapshot = createFullBackupSnapshot()
    assert.equal(snapshot.format, BACKUP_FORMAT)
    assert.equal(snapshot.version, BACKUP_VERSION)
    assert.ok(snapshot.exportedAt.includes('T'))
    assert.equal(snapshot.summary.caughtCount, 2)
    assert.equal(snapshot.summary.seenCount, 4)
    assert.equal(snapshot.summary.favoritesCount, 2)
    assert.equal(snapshot.summary.teamCount, 1)
    assert.equal(snapshot.summary.teamMemberCount, 1)
    assert.equal(snapshot.summary.quizScopeCount, 1)
    assert.equal(snapshot.summary.quizBestStreak, 12)
    assert.equal(snapshot.summary.theme, 'dark')

    const filename = formatBackupFilename(new Date(2026, 11, 26, 9, 5))
    assert.equal(filename, 'pokemon-pokedex-backup-20261226-0905.json')

    const serialized = serializeFullBackup(snapshot)
    const parsed = parseAndValidateBackup(serialized)
    assert.equal(parsed.ok, true)
    if (parsed.ok) {
      assert.equal(parsed.preview.summary.caughtCount, 2)
      assert.equal(parsed.preview.summary.quizBestStreak, 12)
      assert.equal(parsed.preview.warnings.length, 0)
    }
  })

  it('严格拒绝损坏 JSON、错误 format 与不兼容高版本，同时过滤非法条目并保留合法数据', () => {
    assert.equal(parseAndValidateBackup('').ok, false)
    assert.equal(parseAndValidateBackup('{broken json').ok, false)
    assert.equal(parseAndValidateBackup('[]').ok, false)

    const wrongFormat = parseAndValidateBackup(
      JSON.stringify({ format: 'other-app', version: 1, data: {} }),
    )
    assert.equal(wrongFormat.ok, false)

    const futureVer = parseAndValidateBackup(
      JSON.stringify({ format: BACKUP_FORMAT, version: 99, data: {} }),
    )
    assert.equal(futureVer.ok, false)
    if (!futureVer.ok) {
      assert.match(futureVer.error, /更高版本/)
    }

    // 含非法条目但主体合法的备份 -> 清洗后通过并带警告
    const dirtyBackup = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: '2026-12-26T00:00:00.000Z',
      data: {
        progress: {
          favorites: [25, -3, 99999, 'bad'],
          seen: [25],
          caught: [150], // 未出现在 seen 中，应自动补入 seen
          compareIds: [25, 150, 6],
          compareForms: ['default', 'mega-y', 'mega-x'],
        },
        teams: {
          version: 1,
          activeTeamId: 'missing_id',
          teams: [
            {
              id: 't1',
              name: '合法队',
              members: [
                { entryKey: 'invalid-key', ability: null, moves: [], item: null },
                { entryKey: '445:default', ability: '粗糙皮肤', moves: ['地震', '地震', '龙爪'], item: '讲究围巾' },
              ],
              updatedAt: 1000,
            },
            'not-a-team',
          ],
        },
        quizStats: {
          version: 1,
          byMode: {
            silhouette: {
              all: { bestStreak: 3, currentStreak: 5, totalPlayed: 10, totalCorrect: 15, perfectCorrect: 12, shinyEncountered: -1, updatedAt: null },
              illegalScope: { bestStreak: 99, currentStreak: 0, totalPlayed: 1, totalCorrect: 1, perfectCorrect: 1, shinyEncountered: 0, updatedAt: null },
            },
            hackMode: {},
          },
        },
        theme: 'neon-invalid',
      },
    })

    const res = parseAndValidateBackup(dirtyBackup)
    assert.equal(res.ok, true)
    if (res.ok) {
      assert.deepEqual(res.backup.data.progress.favorites, [25])
      assert.deepEqual(res.backup.data.progress.caught, [150])
      // 已收服 #150 必须并入 seen
      assert.ok(res.backup.data.progress.seen.includes(150))
      assert.equal(res.backup.data.progress.compareIds.length, 2)
      // 非法槽位被置空，合法槽位保留且招式去重
      assert.equal(res.backup.data.teams.teams.length, 1)
      assert.equal(res.backup.data.teams.teams[0].members[0], null)
      assert.deepEqual(res.backup.data.teams.teams[0].members[1]?.moves, ['地震', '龙爪'])
      assert.equal(res.backup.data.teams.activeTeamId, 't1')
      // 猜谜战绩自动校正 bestStreak >= currentStreak 且 totalCorrect <= totalPlayed
      const allStats = res.backup.data.quizStats.byMode.silhouette.all
      assert.equal(allStats.bestStreak, 5)
      assert.equal(allStats.totalCorrect, 10)
      assert.equal(allStats.perfectCorrect, 10)
      assert.equal(allStats.shinyEncountered, 0)
      assert.equal(res.backup.data.quizStats.byMode.silhouette.illegalScope, undefined)
      assert.ok(res.preview.filteredCount > 0)
      assert.ok(res.preview.warnings.length > 0)
    }
  })

  it('智能合并模式（merge）：并集进度、按 ID 去重合并队伍且上限 24、猜谜取最高分、幂等且触发订阅', () => {
    env.reset()
    // 本地已有状态
    restoreProgress({
      favorites: [1, 6],
      seen: [1, 6],
      caught: [1],
      compareIds: [6],
      compareForms: ['mega-x', null],
    })
    applyGlassTheme('dark')

    const localTeams: SavedTeam[] = [
      makeSampleTeam('team_shared', '本地旧版', '6:default', 1000),
      makeSampleTeam('team_local_only', '本地独有', '25:default', 2000),
    ]
    env.store.set(
      BACKUP_STORAGE_KEYS.teams,
      JSON.stringify({ version: 1, activeTeamId: 'team_local_only', teams: localTeams }),
    )
    const u0 = subscribeCustomTeams(() => {})
    const initEvt = new Event('storage')
    Object.defineProperty(initEvt, 'key', { value: BACKUP_STORAGE_KEYS.teams })
    window.dispatchEvent(initEvt)
    u0()

    env.store.set(
      BACKUP_STORAGE_KEYS.quizStats,
      JSON.stringify({
        version: 1,
        byMode: {
          silhouette: {
            all: {
              bestStreak: 15,
              currentStreak: 2,
              totalPlayed: 20,
              totalCorrect: 18,
              perfectCorrect: 15,
              shinyEncountered: 1,
              updatedAt: '2026-12-20T00:00:00.000Z',
            },
          },
          cry: {},
          lore: {},
        },
      }),
    )

    // 构造待导入备份（含 25 支队伍以验证上限 24，以及相同 ID 新版本与更高猜谜分）
    const incomingTeams: SavedTeam[] = [
      makeSampleTeam('team_shared', '备份新版', '6:mega-x', 5000),
    ]
    for (let i = 1; i <= 25; i += 1) {
      incomingTeams.push(makeSampleTeam(`team_inc_${i}`, `导入队 ${i}`, '445:default', 3000 + i))
    }

    const parsed = parseAndValidateBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt: '2026-12-26T12:00:00.000Z',
        data: {
          progress: {
            favorites: [6, 445],
            seen: [445, 892],
            caught: [445],
            compareIds: [150, 384],
            compareForms: [null, null],
          },
          teams: {
            version: 1,
            activeTeamId: 'team_shared',
            teams: incomingTeams,
          },
          quizStats: {
            version: 1,
            byMode: {
              silhouette: {
                all: {
                  bestStreak: 8,
                  currentStreak: 6,
                  totalPlayed: 12,
                  totalCorrect: 10,
                  perfectCorrect: 9,
                  shinyEncountered: 3,
                  updatedAt: '2026-12-25T00:00:00.000Z',
                },
              },
              cry: {
                'gen-1': {
                  bestStreak: 22,
                  currentStreak: 5,
                  totalPlayed: 40,
                  totalCorrect: 35,
                  perfectCorrect: 30,
                  shinyEncountered: 0,
                  updatedAt: '2026-12-25T00:00:00.000Z',
                },
              },
              lore: {},
            },
          },
          theme: 'light',
        },
      }),
    )
    assert.equal(parsed.ok, true)
    if (!parsed.ok) return

    let progressNotified = 0
    let teamNotified = 0
    let themeNotified = 0
    const unsubP = subscribeProgress(() => {
      progressNotified += 1
    })
    const unsubT = subscribeCustomTeams(() => {
      teamNotified += 1
    })
    const unsubTh = subscribeTheme(() => {
      themeNotified += 1
    })

    const applyRes = applyFullBackup(parsed, 'merge')
    unsubP()
    unsubT()
    unsubTh()

    assert.equal(applyRes.ok, true)
    assert.ok(progressNotified >= 1)
    assert.ok(teamNotified >= 1)
    assert.ok(themeNotified >= 1)

    // 进度取并集，且对比槽保留本地非空槽
    const prog = getProgressSnapshot()
    assert.deepEqual(prog.favorites, [1, 6, 445])
    assert.deepEqual(prog.caught, [1, 445])
    assert.deepEqual(prog.seen, [1, 6, 445, 892])
    assert.deepEqual(prog.compareIds, [6])

    // 队伍按 ID 去重合并（team_shared 取更新的备份新版），总队伍数不超过 24，且保留本地激活队
    const teamStore = getCustomTeamsSnapshot()
    assert.equal(teamStore.teams.length, 24)
    assert.equal(teamStore.activeTeamId, 'team_local_only')
    const shared = teamStore.teams.find((t) => t.id === 'team_shared')
    assert.equal(shared?.name, '备份新版')

    // 猜谜取最高分，本地主题保持 dark
    assert.equal(getThemeSnapshot(), 'dark')
    const quizAfter = JSON.parse(env.store.get(BACKUP_STORAGE_KEYS.quizStats)!)
    assert.equal(quizAfter.byMode.silhouette.all.bestStreak, 15)
    assert.equal(quizAfter.byMode.silhouette.all.totalPlayed, 20)
    assert.equal(quizAfter.byMode.silhouette.all.shinyEncountered, 3)
    assert.equal(quizAfter.byMode.cry['gen-1'].bestStreak, 22)

    // 再次合并同一备份：结果完全幂等（totalPlayed 不翻倍）
    const secondApply = applyFullBackup(parsed, 'merge')
    assert.equal(secondApply.ok, true)
    const quizAfterTwice = JSON.parse(env.store.get(BACKUP_STORAGE_KEYS.quizStats)!)
    assert.equal(quizAfterTwice.byMode.silhouette.all.totalPlayed, 20)
    assert.equal(quizAfterTwice.byMode.cry['gen-1'].totalPlayed, 40)
  })

  it('覆盖模式（replace）完整还原所有模块，写入中途异常时立即事务回滚', () => {
    env.reset()
    restoreProgress({
      favorites: [1, 2, 3],
      seen: [1, 2, 3],
      caught: [1, 2],
      compareIds: [1, 2],
      compareForms: [null, null],
    })
    applyGlassTheme('dark')

    const parsed = parseAndValidateBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt: '2026-12-26T08:00:00.000Z',
        data: {
          progress: {
            favorites: [445],
            seen: [445],
            caught: [445],
            compareIds: [],
            compareForms: [null, null],
          },
          teams: {
            version: 1,
            activeTeamId: 'team_replace_1',
            teams: [makeSampleTeam('team_replace_1', '覆盖恢复队', '892:rapid-strike', 9999)],
          },
          quizStats: {
            version: 1,
            byMode: {
              silhouette: {},
              cry: {},
              lore: {
                all: {
                  bestStreak: 9,
                  currentStreak: 9,
                  totalPlayed: 9,
                  totalCorrect: 9,
                  perfectCorrect: 9,
                  shinyEncountered: 0,
                  updatedAt: '2026-12-26T07:00:00.000Z',
                },
              },
            },
          },
          theme: 'light',
        },
      }),
    )
    assert.equal(parsed.ok, true)
    if (!parsed.ok) return

    // 先测试写入中途抛错 -> 必须完整回滚！
    env.setFailHook((_key, _val, count) => {
      if (count === 3) {
        throw new Error('QuotaExceededError')
      }
    })
    const failedRes = applyFullBackup(parsed, 'replace')
    env.setFailHook(null)
    assert.equal(failedRes.ok, false)
    if (!failedRes.ok) {
      assert.equal(failedRes.rolledBack, true)
      assert.match(failedRes.error, /回滚/)
    }
    // 校验原状态丝毫无损
    assert.deepEqual(getProgressSnapshot().favorites, [1, 2, 3])
    assert.deepEqual(getProgressSnapshot().caught, [1, 2])
    assert.equal(getThemeSnapshot(), 'dark')

    // 取消故障后正常覆盖 -> 完整还原
    const okRes = applyFullBackup(parsed, 'replace')
    assert.equal(okRes.ok, true)
    assert.deepEqual(getProgressSnapshot().favorites, [445])
    assert.deepEqual(getProgressSnapshot().caught, [445])
    assert.equal(getCustomTeamsSnapshot().activeTeamId, 'team_replace_1')
    assert.equal(getCustomTeamsSnapshot().teams.length, 1)
    assert.equal(getThemeSnapshot(), 'light')
  })

  it('v1.3 扩展字段（shinyCaught / formCaught / selectedVersionId）支持导出、合并、覆盖与异常回滚', () => {
    env.reset()
    restoreProgress({
      favorites: [25],
      seen: [6, 25, 128],
      caught: [6, 25],
      compareIds: [],
      compareForms: [null, null],
      shinyCaught: ['25', '6:mega-x'],
      formCaught: ['128:paldea-blaze-breed'],
    })
    setSelectedGameVersion('scarlet')

    // 1. 快照导出包含新字段与摘要计数
    const snap = createFullBackupSnapshot()
    assert.deepEqual(snap.data.progress.shinyCaught, ['6:mega-x', '25'])
    assert.deepEqual(snap.data.progress.formCaught, ['128:paldea-blaze-breed'])
    assert.equal(snap.data.selectedVersionId, 'scarlet')
    assert.equal(snap.summary.shinyCaughtCount, 2)
    assert.equal(snap.summary.formCaughtCount, 1)
    assert.equal(snap.summary.selectedVersionId, 'scarlet')

    const roundTrip = parseAndValidateBackup(serializeFullBackup(snap))
    assert.equal(roundTrip.ok, true)
    if (roundTrip.ok) {
      assert.deepEqual(roundTrip.backup.data.progress.shinyCaught, ['6:mega-x', '25'])
      assert.deepEqual(roundTrip.backup.data.progress.formCaught, ['128:paldea-blaze-breed'])
      assert.equal(roundTrip.backup.data.selectedVersionId, 'scarlet')
      assert.equal(roundTrip.preview.summary.shinyCaughtCount, 2)
      assert.equal(roundTrip.preview.summary.selectedVersionId, 'scarlet')
    }

    // 2. 智能合并：异色与形态键取并集（清洗并规范化 :default 与非法项），本地已有游玩版本保留
    const incomingParsed = parseAndValidateBackup(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: 1,
        exportedAt: '2026-12-26T15:00:00.000Z',
        data: {
          progress: {
            favorites: [445],
            seen: [445],
            caught: [445],
            compareIds: [],
            compareForms: [null, null],
            shinyCaught: ['25:default', '445', 'bad:key!!', '0'],
            formCaught: ['128:paldea-aqua-breed', '38:alola'],
          },
          teams: { version: 1, activeTeamId: 'team_default', teams: [] },
          quizStats: { version: 1, byMode: { silhouette: {}, cry: {}, lore: {} } },
          selectedVersionId: 'violet',
          theme: 'light',
        },
      }),
    )
    assert.equal(incomingParsed.ok, true)
    if (!incomingParsed.ok) return
    assert.deepEqual(incomingParsed.backup.data.progress.shinyCaught, ['25', '445'])
    assert.ok(incomingParsed.preview.filteredCount >= 2)

    let gameContextNotified = 0
    const unsubGc = subscribeGameContext(() => {
      gameContextNotified += 1
    })

    const mergeRes = applyFullBackup(incomingParsed, 'merge')
    assert.equal(mergeRes.ok, true)
    assert.deepEqual(getProgressSnapshot().shinyCaught, ['6:mega-x', '25', '445'])
    assert.deepEqual(getProgressSnapshot().formCaught, [
      '38:alola',
      '128:paldea-aqua-breed',
      '128:paldea-blaze-breed',
    ])
    // 本地已选 scarlet，合并模式保留本地游玩版本
    assert.equal(getGameContextSnapshot().selectedVersionId, 'scarlet')

    // 若本地未选游玩版本，合并模式自动补入备份中的 selectedVersionId 并通知订阅
    setSelectedGameVersion(null)
    gameContextNotified = 0
    const mergeEmptyVer = applyFullBackup(incomingParsed, 'merge')
    assert.equal(mergeEmptyVer.ok, true)
    assert.equal(getGameContextSnapshot().selectedVersionId, 'violet')
    assert.ok(gameContextNotified >= 1)

    // 3. 覆盖模式：完全替换为备份中的异色、形态与游玩版本，且写入失败时事务回滚
    setSelectedGameVersion('scarlet')
    env.setFailHook((_key, _val, count) => {
      if (count === 4) throw new Error('QuotaExceededError')
    })
    const failReplace = applyFullBackup(incomingParsed, 'replace')
    env.setFailHook(null)
    assert.equal(failReplace.ok, false)
    assert.equal(getGameContextSnapshot().selectedVersionId, 'scarlet')
    assert.deepEqual(getProgressSnapshot().shinyCaught, ['6:mega-x', '25', '445'])

    const okReplace = applyFullBackup(incomingParsed, 'replace')
    unsubGc()
    assert.equal(okReplace.ok, true)
    assert.deepEqual(getProgressSnapshot().shinyCaught, ['25', '445'])
    assert.deepEqual(getProgressSnapshot().formCaught, ['38:alola', '128:paldea-aqua-breed'])
    assert.equal(getGameContextSnapshot().selectedVersionId, 'violet')
  })

  it('向后兼容 v1.2 旧备份（缺少 shinyCaught / formCaught / selectedVersionId 不报错且不误清空现有异色与版本）', () => {
    env.reset()
    restoreProgress({
      favorites: [25],
      seen: [25],
      caught: [25],
      compareIds: [],
      compareForms: [null, null],
      shinyCaught: ['25', '6:mega-x'],
      formCaught: ['38:alola'],
    })
    setSelectedGameVersion('legends-za')

    const legacyV12Backup = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: '2026-10-01T12:00:00.000Z',
      data: {
        progress: {
          favorites: [150],
          seen: [150],
          caught: [150],
          compareIds: [150],
          compareForms: [null, null],
        },
        teams: {
          version: 1,
          activeTeamId: 'team_legacy',
          teams: [makeSampleTeam('team_legacy', 'v1.2 旧队', '150:default', 1690000000000)],
        },
        quizStats: { version: 1, byMode: { silhouette: {}, cry: {}, lore: {} } },
        theme: 'dark',
      },
    })

    const parsed = parseAndValidateBackup(legacyV12Backup)
    assert.equal(parsed.ok, true)
    if (!parsed.ok) return
    assert.equal(parsed.preview.warnings.length, 0)
    assert.equal(parsed.backup.data.progress.shinyCaught, undefined)
    assert.equal(parsed.backup.data.progress.formCaught, undefined)
    assert.equal(parsed.backup.data.selectedVersionId, undefined)

    // 合并旧备份：不报错、保留本地异色/形态/游玩版本，同时合入旧备份收服与队伍
    const merged = applyFullBackup(parsed, 'merge')
    assert.equal(merged.ok, true)
    assert.deepEqual(getProgressSnapshot().caught, [25, 150])
    assert.deepEqual(getProgressSnapshot().shinyCaught, ['6:mega-x', '25'])
    assert.deepEqual(getProgressSnapshot().formCaught, ['38:alola'])
    assert.equal(getGameContextSnapshot().selectedVersionId, 'legends-za')

    // 覆盖旧备份：旧备份不包含新字段时，不误清空本地异色/形态与游玩版本，核心旧字段按旧备份覆盖
    const replaced = applyFullBackup(parsed, 'replace')
    assert.equal(replaced.ok, true)
    assert.deepEqual(getProgressSnapshot().caught, [150])
    assert.deepEqual(getProgressSnapshot().favorites, [150])
    assert.deepEqual(getProgressSnapshot().shinyCaught, ['6:mega-x', '25'])
    assert.deepEqual(getProgressSnapshot().formCaught, ['38:alola'])
    assert.equal(getGameContextSnapshot().selectedVersionId, 'legends-za')
  })
})

// ---------------------------------------------------------------------------
// 测试套件 B：Showdown 文本双向导入导出
// ---------------------------------------------------------------------------

describe('冠军配队 Showdown 文本双向导入导出（showdownCodec）', () => {
  it('COMPETITIVE_ITEMS 全部道具均有准确英文映射且中英可逆', () => {
    for (const item of COMPETITIVE_ITEMS) {
      const en = translateItemZhToEn(item.nameZh)
      assert.ok(en, `缺少英文映射：${item.nameZh}`)
      const backZh = translateItemEnToZh(en)
      assert.equal(backZh, item.nameZh, `道具映射不可逆：${item.nameZh} -> ${en} -> ${backZh}`)
    }
  })

  it('精准映射 Mega、地区形态、灵兽、武道熊师连击流、厄诡椪面具与雄雌形态到标准 Showdown 文本', () => {
    const cases: Array<[string, string]> = [
      ['6:mega-x', 'Charizard-Mega-X'],
      ['150:mega-y', 'Mewtwo-Mega-Y'],
      ['38:alola', 'Ninetales-Alola'],
      ['145:galar', 'Zapdos-Galar'],
      ['59:hisui', 'Arcanine-Hisui'],
      ['128:paldea-blaze-breed', 'Tauros-Paldea-Blaze'],
      ['645:therian', 'Landorus-Therian'],
      ['892:rapid-strike', 'Urshifu-Rapid-Strike'],
      ['1017:wellspring-mask', 'Ogerpon-Wellspring'],
      ['1017:hearthflame-mask', 'Ogerpon-Hearthflame'],
      ['1017:cornerstone-mask', 'Ogerpon-Cornerstone'],
      ['876:female', 'Indeedee-F'],
      ['678:female', 'Meowstic-F'],
      ['902:female', 'Basculegion-F'],
      ['916:female', 'Oinkologne-F'],
      ['800:dusk', 'Necrozma-Dusk-Mane'],
      ['898:shadow', 'Calyrex-Shadow'],
      ['901:bloodmoon', 'Ursaluna-Bloodmoon'],
    ]

    for (const [entryKey, expectedEn] of cases) {
      const entry = rosterMap.get(entryKey)
      assert.ok(entry, `battle-roster 中缺少 ${entryKey}`)
      assert.equal(resolveShowdownSpeciesName(entry, lookups), expectedEn)
    }

    // 导出完整多形态 6 宠队伍，检查标准 Showdown 纯文本格式
    const teamSlots: Array<ShowdownExportSlot | null> = [
      {
        entryKey: '6:mega-x',
        ability: '硬爪',
        item: '喷火龙进化石X',
        teraType: '火',
        moves: ['龙之舞', '闪焰冲锋', '龙爪', '羽栖'],
      },
      {
        entryKey: '38:alola',
        ability: '降雪',
        item: '光之黏土',
        teraType: '水',
        moves: ['极光幕', '暴风雪', '月亮之力', '冷冻干燥'],
      },
      {
        entryKey: '892:rapid-strike',
        ability: '无形拳',
        item: '讲究头带',
        teraType: '水',
        moves: ['水流连打', '近身战', '水流喷射', '急速折返'],
      },
      {
        entryKey: '1017:wellspring-mask',
        ability: '储水',
        item: '水井面具',
        moves: ['棘藤棒', '木槌', '看我嘛', '尖刺防守'],
      },
      {
        entryKey: '645:therian',
        ability: '威吓',
        item: '凸凸头盔',
        moves: ['地震', '急速折返', '隐形岩', '挑衅'],
      },
      {
        entryKey: '876:female',
        ability: '精神制造者',
        item: '精神种子',
        moves: ['看我嘛', '帮助', '戏法空间', '魔法闪耀'],
      },
    ]

    const exported = exportTeamToShowdown(teamSlots, lookups)
    const blocks = exported.split('\n\n')
    assert.equal(blocks.length, 6)
    assert.match(blocks[0], /^Charizard-Mega-X @ Charizardite X\nAbility: Tough Claws\nTera Type: Fire\n- Dragon Dance\n- Flare Blitz\n- Dragon Claw\n- Roost$/)
    assert.match(blocks[1], /^Ninetales-Alola @ Light Clay\nAbility: Snow Warning\nTera Type: Water\n- Aurora Veil\n- Blizzard\n- Moonblast\n- Freeze-Dry$/)
    assert.match(blocks[2], /^Urshifu-Rapid-Strike @ Choice Band\nAbility: Unseen Fist\nTera Type: Water\n- Surging Strikes\n- Close Combat\n- Aqua Jet\n- U-turn$/)
    assert.match(blocks[3], /^Ogerpon-Wellspring @ Wellspring Mask\nAbility: Water Absorb\n- Ivy Cudgel/)
    assert.match(blocks[4], /^Landorus-Therian @ Rocky Helmet\nAbility: Intimidate\n- Earthquake\n- U-turn\n- Stealth Rock\n- Taunt$/)
    assert.match(blocks[5], /^Indeedee-F @ Psychic Seed\nAbility: Psychic Surge\n- Follow Me\n- Helping Hand\n- Trick Room\n- Dazzling Gleam$/)

    // 再导回原样验证无损
    const reimported = parseShowdownTeam(exported, lookups)
    assert.equal(reimported.ok, true)
    assert.equal(reimported.parsedCount, 6)
    assert.equal(reimported.warnings.length, 0)
    for (let i = 0; i < 6; i += 1) {
      assert.equal(reimported.members[i]?.entryKey, teamSlots[i]?.entryKey)
      assert.equal(reimported.members[i]?.ability, teamSlots[i]?.ability)
      assert.equal(reimported.members[i]?.item, teamSlots[i]?.item)
      assert.deepEqual(reimported.members[i]?.moves, teamSlots[i]?.moves)
    }
  })

  it('内置 15 套冠军配队模板（共 90 只成员）全部通过 Showdown 导出 -> 导入 100% 无损往返', () => {
    for (const tpl of TEAM_TEMPLATES) {
      const slots: TeamMemberSlot[] = tpl.members.map((m) => ({
        entryKey: m.entryKey,
        ability: m.ability,
        item: m.item,
        moves: [...m.moves],
      }))
      const text = exportTeamToShowdown(slots, lookups)
      const parsed = parseShowdownTeam(text, lookups)
      assert.equal(parsed.ok, true, `模板 ${tpl.name} 解析失败：${parsed.error}`)
      assert.equal(parsed.parsedCount, 6, `模板 ${tpl.name} 解析数量不足 6`)
      assert.equal(
        parsed.warnings.length,
        0,
        `模板 ${tpl.name} 存在未预期警告：${parsed.warnings.join('; ')}`,
      )
      for (let i = 0; i < 6; i += 1) {
        assert.equal(parsed.members[i]?.entryKey, slots[i].entryKey)
        assert.equal(parsed.members[i]?.ability, slots[i].ability)
        assert.equal(parsed.members[i]?.item, slots[i].item)
        assert.deepEqual(parsed.members[i]?.moves, slots[i].moves)
      }
    }
  })

  it('解析带昵称、性别、EVs/IVs/Level/Shiny/Nature 装饰行的英文 Showdown，并温和容错未知招式与道具', () => {
    const showdownPaste = `
Fluffy (Garchomp) (M) @ Choice Scarf
Ability: Rough Skin
Level: 50
Shiny: Yes
Tera Type: Steel
EVs: 252 Atk / 4 SpD / 252 Spe
Jolly Nature
IVs: 0 SpA
- Earthquake
- Dragon Claw
- Iron Head
- Fake Super Beam

Urshifu-Rapid-Strike (M) @ Mystery Relic
Ability: Unseen Fist
EVs: 4 HP / 252 Atk / 252 Spe
Adamant Nature
- Surging Strikes
- Close Combat
- Aqua Jet
- Protect
- Detect
`
    assert.equal(looksLikeShowdownText(showdownPaste), true)
    const parsed = parseShowdownTeam(showdownPaste, lookups)
    assert.equal(parsed.ok, true)
    assert.equal(parsed.parsedCount, 2)

    // 第一只：带昵称 + 装饰行 + 1 个无效招式（不中断导入）
    const slot0 = parsed.members[0]!
    assert.equal(slot0.entryKey, '445:default')
    assert.equal(slot0.ability, '粗糙皮肤')
    assert.equal(slot0.item, '讲究围巾')
    assert.deepEqual(slot0.moves, ['地震', '龙爪', '铁头'])
    assert.equal(parsed.meta[0].nickname, 'Fluffy')
    assert.equal(parsed.meta[0].gender, 'M')
    assert.equal(parsed.meta[0].level, 50)
    assert.equal(parsed.meta[0].shiny, true)
    assert.equal(parsed.meta[0].teraType, '钢')
    assert.equal(parsed.meta[0].nature, 'Jolly')
    assert.equal(parsed.meta[0].evs, '252 Atk / 4 SpD / 252 Spe')
    assert.equal(parsed.meta[0].ivs, '0 SpA')

    // 第二只：未知道具留空并警告，第 5 招被忽略并警告
    const slot1 = parsed.members[1]!
    assert.equal(slot1.entryKey, '892:rapid-strike')
    assert.equal(slot1.item, null)
    assert.equal(slot1.ability, '无形拳')
    assert.deepEqual(slot1.moves, ['水流连打', '近身战', '水流喷射', '守住'])

    // 验证 3 条温和警告：未知招式、未知道具、超 4 招
    assert.equal(parsed.warnings.length, 3)
    assert.ok(parsed.warnings.some((w) => w.includes('Fake Super Beam')))
    assert.ok(parsed.warnings.some((w) => w.includes('Mystery Relic')))
    assert.ok(parsed.warnings.some((w) => w.includes('超过 4 个')))
  })

  it('兼容中文 Showdown 文本（含中文昵称、中文多形态与中文冒号）', () => {
    const zhShowdown = `
小鲨鱼 (烈咬陆鲨) (F) @ 讲究围巾
特性：粗糙皮肤
太晶属性：钢
努力值：252 Atk / 252 Spe
爽朗性格
- 地震
- 龙爪
- 岩崩
- 铁头

武道熊师（连击流） @ 讲究头带
特性: 无形拳
- 水流连打
- 近身战
- 急速折返
- 水流喷射

阿罗拉九尾 @ 光之黏土
特性：降雪
- 极光幕
- 暴风雪
- 月亮之力
- 冷冻干燥
`
    const parsed = parseShowdownTeam(zhShowdown, lookups)
    assert.equal(parsed.ok, true)
    assert.equal(parsed.parsedCount, 3)
    assert.equal(parsed.warnings.length, 0)

    assert.equal(parsed.members[0]?.entryKey, '445:default')
    assert.equal(parsed.members[0]?.item, '讲究围巾')
    assert.equal(parsed.members[0]?.ability, '粗糙皮肤')
    assert.equal(parsed.meta[0].nickname, '小鲨鱼')
    assert.equal(parsed.meta[0].gender, 'F')
    assert.equal(parsed.meta[0].teraType, '钢')
    assert.equal(parsed.meta[0].nature, '爽朗')

    assert.equal(parsed.members[1]?.entryKey, '892:rapid-strike')
    assert.equal(parsed.members[1]?.item, '讲究头带')
    assert.deepEqual(parsed.members[1]?.moves, ['水流连打', '近身战', '急速折返', '水流喷射'])

    assert.equal(parsed.members[2]?.entryKey, '38:alola')
    assert.equal(parsed.members[2]?.item, '光之黏土')
    assert.equal(parsed.members[2]?.ability, '降雪')
    assert.deepEqual(parsed.members[2]?.moves, ['极光幕', '暴风雪', '月亮之力', '冷冻干燥'])
  })

  it('空内容或全无效文本返回清晰失败结果', () => {
    const emptyRes = parseShowdownTeam('   ', lookups)
    assert.equal(emptyRes.ok, false)
    assert.ok(emptyRes.error)

    const garbageRes = parseShowdownTeam('TotallyFakeMon @ Nothing\n- NotAMove', lookups)
    assert.equal(garbageRes.ok, false)
    assert.ok(garbageRes.error)
    assert.ok(garbageRes.warnings.length >= 1)
  })
})
