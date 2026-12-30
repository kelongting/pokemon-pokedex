export type RegionId =
  | 'kanto'
  | 'sevii'
  | 'johto'
  | 'hoenn'
  | 'sinnoh'
  | 'unova'
  | 'kalos'
  | 'alola'
  | 'galar'
  | 'hisui'
  | 'paldea'
  | 'kitakami'
  | 'blueberry'
  | 'lumiose-za'

export type LocationCategory =
  | 'town'
  | 'route'
  | 'water'
  | 'dungeon'
  | 'facility'
  | 'wild_area'
  | 'other'

export type CoordinateType =
  | 'exact_polygon'
  | 'exact_point'
  | 'parent_inherited'
  | 'region_only'

export type MapShape =
  | { type: 'rect'; coords: [number, number, number, number] }
  | { type: 'circle'; coords: [number, number, number] }
  | { type: 'poly'; coords: number[] }

export interface RegionCanvasMeta {
  id: string
  regionId: RegionId
  labelZh: string
  file: string
  sourceFile: string
  coordWidth: number
  coordHeight: number
  pixelWidth: number
  pixelHeight: number
  renderMode: 'pixelated' | 'smooth'
  bytes?: number
  parentCanvasId?: string
}

export interface RegionMeta {
  id: RegionId
  nameZh: string
  genLabel: string
  defaultCanvasId: string
  canvasIds: string[]
  locationCount: number
}

export type HisuiZoneId =
  | 'obsidian-fieldlands'
  | 'crimson-mirelands'
  | 'cobalt-coastlands'
  | 'coronet-highlands'
  | 'alabaster-icelands'

export type HisuiLayerKey =
  | 'ground'
  | 'water'
  | 'air'
  | 'alpha'
  | 'distortion'
  | 'outbreak'
  | 'tree_ore'
  | 'special'

export interface HisuiSpawnRecord {
  pokemonId: number
  formKey?: string
  formLabel?: string
  nameZh: string
  rawType: string
  time: string
  weather: string
  level?: string
  rate?: string
  alphaLevel?: string
  alphaRate?: string
}

export interface HisuiMapSpot {
  spotId: string
  x: number
  y: number
  radius: number
  layer: HisuiLayerKey
  rawType: string
  isIconMarker?: boolean
  spawns: HisuiSpawnRecord[]
}

export interface HisuiPokemonSummary {
  pokemonId: number
  formKey?: string
  formLabel?: string
  nameZh: string
  pinyinInitials: string
  spotIds: string[]
  hasAlpha: boolean
  layers: HisuiLayerKey[]
}

export interface HisuiZoneMapDataset {
  version: number
  zoneId: HisuiZoneId
  locationId: string
  nameZh: string
  archiveDate: string
  imageFile: string
  coordWidth: number
  coordHeight: number
  layerCounts: Record<HisuiLayerKey, number>
  spots: HisuiMapSpot[]
  spawnsBySpot?: Record<string, HisuiSpawnRecord[]>
  pokemonList: HisuiPokemonSummary[]
}

export interface LocationSubRef {
  id: string
  nameZh: string
  category: LocationCategory
  wildCount: number
  itemCount: number
}

export interface LocationIndexItem {
  id: string
  nameZh: string
  fullNameZh: string
  wikiTitle: string
  regionId: RegionId
  category: LocationCategory
  generations: number[]
  summary?: string
  pinyinInitials: string
  aliases?: string[]
  coordinateType: CoordinateType
  mapCanvasId: string
  shapes?: MapShape[]
  center?: [number, number]
  parentLocationId?: string
  parentNameZh?: string
  coordinateNote?: string
  hisuiZoneId?: HisuiZoneId
  wildCount: number
  itemCount: number
  tmCount: number
  connectionCount: number
  hasOriginalMap?: boolean
  originalMapAnimated?: boolean
  originalMapSourceFile?: string
  hasSceneImage?: boolean
  sceneSourceFile?: string
}

export interface LocationsIndexDataset {
  version: number
  source: string
  archiveDate: string
  locationCount: number
  regions: RegionMeta[]
  canvases: Record<string, RegionCanvasMeta>
  locations: LocationIndexItem[]
  subPageToParent?: Record<string, string>
}

export type LocationConnectionDir =
  | 'north'
  | 'south'
  | 'east'
  | 'west'
  | 'up'
  | 'down'
  | 'sub'
  | 'other'

export interface LocationConnection {
  dir: LocationConnectionDir
  dirLabel: string
  label: string
  locationId?: string
  versionNote?: string
}

export interface LocationWildEncounter {
  pokemonId: number
  formKey?: string
  nameZh: string
  gen: number
  versions: string
  method: string
  level?: string
  rate?: string
  condition?: string
  sourceSubPage?: string
}

export type LocationItemBucket = 'pickup' | 'shop' | 'tm' | 'npc' | 'other'

export interface LocationItemEntry {
  itemId?: string
  tmId?: string
  tmCode?: string
  moveNameZh?: string
  nameZh: string
  bucket: LocationItemBucket
  gen: number
  versions: string
  condition?: string
  price?: string
  sourceSubPage?: string
}

export interface LocationVerificationMeta {
  source: string
  archiveDate: string
  wikiTitle: string
  coordinateType: CoordinateType
  hasOwnWildTable: boolean
  hasOwnItemTable: boolean
}

export interface LocationDetail extends LocationIndexItem {
  mapDesc?: string
  connections: LocationConnection[]
  wildEncounters: LocationWildEncounter[]
  items: LocationItemEntry[]
  facilities?: string[]
  specialNotes?: string[]
  linkedSubPages?: string[]
  subLocations?: LocationSubRef[]
  relatedBossIds?: string[]
  verification: LocationVerificationMeta
}

export interface RegionLocationsDetailDataset {
  version: number
  regionId: RegionId
  archiveDate: string
  locations: Record<string, LocationDetail>
}

/** 文本片段或核准地点超链接二元组：[展示文本, locationId] */
export type LocationSpan = string | [string, string]

/** 池化紧凑编码片段：纯文本或 [展示文本, locPool下标] */
export type PooledLocationSpan = string | [string, number]

export interface LocationSourceContext {
  kind: 'pokemon' | 'item' | 'tm'
  id: string | number
  nameZh: string
  versionId?: string
  versions?: string
  gen?: number
  detailText?: string
}
