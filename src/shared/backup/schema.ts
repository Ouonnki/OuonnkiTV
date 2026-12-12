import { z } from 'zod'
import { homeSectionSchema } from '@/shared/lib/homeSections'
import { FavoriteWatchStatus } from '@/features/favorites/types/favorites'

export const backupLabels = {
  settings: '设置',
  videoSources: '视频源',
  subscriptions: '订阅',
  favorites: '收藏',
  viewingHistory: '观看历史与进度',
  searchHistory: '搜索历史',
}
export type BackupScope = keyof typeof backupLabels
export const backupScopes = Object.keys(backupLabels) as BackupScope[]
export type ImportMode = 'merge' | 'replace'

const httpUrl = z
  .string()
  .url()
  .refine(value => /^https?:\/\//i.test(value), '需要 HTTP 或 HTTPS 地址')
const time = z.number().nonnegative()
const mediaType = z.enum(['movie', 'tv'])
const date = z.union([z.string(), z.date()])
const id = z.string().min(1)
const vodId = z.union([id, z.number().int().nonnegative()]).transform(value => String(value))
const endpoint = z.object({
  path: z.string(),
  headers: z.record(z.string(), z.string()).optional(),
})

const videoSourceSchema = z.object({
  id: id.refine(key => !key.startsWith('sub:'), '手动视频源不能使用订阅标识').optional(),
  name: z.string().trim().min(1),
  url: httpUrl,
  detailUrl: z.union([httpUrl, z.literal('')]).optional(),
  isEnabled: z.boolean().optional(),
  timeout: z.number().min(0).optional(),
  retry: z.number().min(0).optional(),
  apiConfig: z.object({ search: endpoint.optional(), detail: endpoint.optional() }).optional(),
  updatedAt: date.optional(),
})
const subscriptionSchema = z.object({
  id: id.optional(),
  name: z.string().optional(),
  url: httpUrl,
  refreshInterval: z.number().nonnegative().optional(),
  createdAt: date.optional(),
})

const favoriteFields = {
  id,
  addedAt: time,
  updatedAt: time,
  watchStatus: z.enum(FavoriteWatchStatus),
  notes: z.string().optional(),
  rating: z.number().optional(),
  tags: z.array(z.string()),
}
const favorite = z.discriminatedUnion('sourceType', [
  z.object({
    ...favoriteFields,
    sourceType: z.literal('cms'),
    media: z.object({
      vodId,
      vodName: z.string(),
      vodPic: z.string().optional(),
      typeName: z.string().optional(),
      vodYear: z.string().optional(),
      vodArea: z.string().optional(),
      sourceCode: id,
      sourceName: z.string(),
    }),
  }),
  z.object({
    ...favoriteFields,
    sourceType: z.literal('tmdb'),
    media: z.object({
      id: z.number().int().positive(),
      mediaType,
      title: z.string(),
      originalTitle: z.string(),
      posterPath: z.string().nullable(),
      backdropPath: z.string().nullable(),
      releaseDate: z.string(),
      voteAverage: z.number(),
    }),
  }),
])
const history = z
  .object({
    recordType: z.enum(['cms', 'tmdb']),
    title: z.string(),
    imageUrl: z.string(),
    episodeIndex: z.number().int().nonnegative(),
    episodeName: z.string().optional(),
    sourceCode: id,
    sourceName: z.string(),
    vodId,
    tmdbMediaType: mediaType.optional(),
    tmdbId: z.number().int().positive().optional(),
    tmdbSeasonNumber: z.number().int().nullable().optional(),
    timestamp: time,
    relinkedAt: time.optional(),
    playbackPosition: time,
    duration: time,
  })
  .refine(
    item => item.recordType === 'cms' || (!!item.tmdbId && !!item.tmdbMediaType),
    '缺少 TMDB 标识',
  )

const personalBackupSchema = z.object({
  settings: z
    .object({
      network: z
        .object({
          defaultTimeout: z.number().min(300).optional(),
          defaultRetry: z.number().min(0).max(10).optional(),
          concurrencyLimit: z.number().min(1).max(10).optional(),
          isProxyEnabled: z.boolean().optional(),
          proxyUrl: z.string().optional(),
        })
        .optional(),
      search: z
        .object({
          suggestionSourceId: z.string().optional(),
          isSearchHistoryEnabled: z.boolean().optional(),
          isSearchHistoryVisible: z.boolean().optional(),
          maxSearchHistoryCount: z.number().min(5).max(100).optional(),
        })
        .optional(),
      playback: z
        .object({
          isViewingHistoryEnabled: z.boolean().optional(),
          isViewingHistoryVisible: z.boolean().optional(),
          isAutoPlayEnabled: z.boolean().optional(),
          isAutoSourceSwitchEnabled: z.boolean().optional(),
          defaultEpisodeOrder: z.enum(['asc', 'desc']).optional(),
          defaultVolume: z.number().min(0).max(1).optional(),
          playerThemeColor: z.string().optional(),
          maxViewingHistoryCount: z.number().min(10).max(500).optional(),
          tmdbMatchCacheTTLHours: z.number().min(1).max(168).optional(),
          isLoopEnabled: z.boolean().optional(),
          isPipEnabled: z.boolean().optional(),
          isAutoMiniEnabled: z.boolean().optional(),
          isScreenshotEnabled: z.boolean().optional(),
          isMobileGestureEnabled: z.boolean().optional(),
          longPressPlaybackRate: z.number().min(1).max(5).optional(),
          isFullscreenProgressHidden: z.boolean().optional(),
          // 向后兼容：旧版配置可能在 playback 中包含 adFilteringEnabled
          adFilteringEnabled: z.boolean().optional(),
        })
        .optional(),
      system: z
        .object({
          homeSections: z.array(homeSectionSchema).optional(),
          tmdbEnabled: z.boolean().optional(),
          tmdbApiToken: z.string().optional(),
          isUpdateLogEnabled: z.boolean().optional(),
          isScrollChromeAnimationEnabled: z.boolean().optional(),
          tmdbApiBaseUrl: z.string().optional(),
          tmdbImageBaseUrl: z.string().optional(),
          tmdbLanguage: z.string().optional(),
          tmdbImageQuality: z.enum(['low', 'medium', 'high']).optional(),
        })
        .optional(),
    })
    .optional(),
  videoSources: z.array(videoSourceSchema).optional(),
  subscriptions: z.array(subscriptionSchema).optional(),
  adFilteringEnabled: z.boolean().optional(),
  favorites: z.array(favorite).optional(),
  viewingHistory: z.array(history).optional(),
  searchHistory: z
    .array(
      z.object({
        id,
        content: z.string().trim().min(1),
        createdAt: time,
        updatedAt: time,
      }),
    )
    .optional(),
  meta: z
    .object({
      version: z.string().regex(/^[1-4](?:\.0)?$/, '暂不支持此备份版本'),
      exportDate: z.string().optional(),
    })
    .optional(),
})

export type PersonalBackup = z.infer<typeof personalBackupSchema>

export function selectedScopes(backup: PersonalBackup): BackupScope[] {
  return backupScopes.filter(scope => backup[scope] !== undefined)
}

export function parseBackup(value: unknown): PersonalBackup {
  const result = personalBackupSchema.safeParse(value)
  if (!result.success) {
    const problem = result.error.issues[0]
    throw new Error(`备份格式错误（${problem.path.join('.') || '文件'}）${problem.message}`)
  }
  if (!selectedScopes(result.data).length) throw new Error('未找到可恢复的数据')
  return result.data
}
