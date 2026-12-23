import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Tv, Star } from 'lucide-react'
import { ContentState } from '@/shared/components/common/ContentState'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import { Surface } from '@/shared/components/common/Surface'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useLiveLibrary } from './library'
import { canManageLive, useLiveSettings } from './liveSettings'
import { LiveImport } from './LiveImport'
import { LivePlayer } from './LivePlayer'
import { schedule, type Programme } from './playlist'

const tabs = ['全部', '收藏', '最近观看'] as const

function Guide({ entries }: { entries?: Programme[] }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  const { current, upcoming } = schedule(entries ?? [], now)
  return (
    <Surface className="space-y-3 p-4">
      <h2 className="font-semibold">节目单</h2>
      <p className="text-sm">{current ? `正在播出 · ${current.title}` : '当前暂无节目信息'}</p>
      {upcoming.length > 0 && (
        <ul className="divide-y">
          {upcoming.map(item => (
            <li key={item.start + item.title} className="flex items-start gap-3 py-2 text-sm">
              <time className="text-muted-foreground shrink-0 tabular-nums">
                {new Date(item.start).toLocaleString('zh-CN', {
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </time>
              <span className="min-w-0 break-words">{item.title}</span>
            </li>
          ))}
        </ul>
      )}
      {!entries?.length && (
        <p className="text-muted-foreground text-xs">导入匹配此频道的 XMLTV 节目单后在这里显示。</p>
      )}
    </Surface>
  )
}

function LiveChannels() {
  const library = useLiveLibrary()
  const { channels, guide, favorites, recent, toggleFavorite, played } = library
  const [active, setActive] = useState('')
  const [group, setGroup] = useState('')
  const [keyword, setKeyword] = useState('')
  const [tab, setTab] = useState<(typeof tabs)[number]>('全部')
  const channel = channels.find(item => item.id === active)
  const groups = useMemo(() => Array.from(new Set(channels.map(item => item.group))), [channels])
  const query = keyword.trim().toLowerCase()
  const available = channels.filter(item => {
    if (group && group !== item.group) return false
    if (tab === '收藏' && !favorites.includes(item.id)) return false
    if (tab === '最近观看' && !recent.includes(item.id)) return false
    return item.name.toLowerCase().includes(query)
  })
  if (tab === '最近观看') available.sort((a, b) => recent.indexOf(a.id) - recent.indexOf(b.id))
  const favorite = channel && favorites.includes(channel.id)
  const importer = {
    channels,
    setGuide: library.setGuide,
    replace: (next: typeof channels) => {
      if (!library.replace(next)) return false
      setActive('')
      setGroup('')
      setKeyword('')
      setTab('全部')
      return true
    },
  }

  return (
    <div className="space-y-4 py-2">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-xl font-semibold">
          <Tv aria-hidden className="size-5" />
          直播
        </h1>
        {channels.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <LiveImport {...importer} kind="channels" />
            <LiveImport {...importer} kind="guide" />
          </div>
        )}
      </header>
      {!channels.length ? (
        <ContentState icon={Tv} title="还没有频道" description="导入 M3U 频道列表后，就可以分组浏览和切台。">
          <LiveImport {...importer} kind="channels" />
        </ContentState>
      ) : (
        <div className="grid items-start gap-2 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="min-w-0 space-y-2">
            {channel ? (
              <>
                <LivePlayer
                  key={channel.id}
                  channel={channel}
                  onPlayed={() => played(channel.id)}
                />
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="min-w-0 truncate font-medium" title={channel.name}>
                    {channel.name}
                  </h2>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      className="max-sm:min-h-11"
                      aria-pressed={Boolean(favorite)}
                      onClick={() => toggleFavorite(channel.id)}
                    >
                      <Star aria-hidden className={favorite ? 'fill-current' : ''} />
                      {favorite ? '取消收藏' : '收藏频道'}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="max-sm:min-h-11"
                      onClick={() => setActive('')}
                    >
                      停止
                    </Button>
                  </div>
                </div>
                <Guide key={`guide:${channel.id}`} entries={guide[channel.id]} />
              </>
            ) : (
              <Surface className="text-muted-foreground flex min-h-32 items-center justify-center p-4 text-sm lg:aspect-video">
                选择频道开始播放
              </Surface>
            )}
          </div>
          <Surface className="min-w-0 space-y-3 p-3">
            <div className="flex flex-wrap items-center gap-1">
              {tabs.map(label => (
                <Button
                  key={label}
                  variant={label === tab ? 'default' : 'ghost'}
                  aria-pressed={label === tab}
                  size="sm"
                  onClick={() => {
                    setTab(label)
                    setGroup('')
                    setKeyword('')
                  }}
                >
                  {label}
                </Button>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                className="max-sm:min-h-11 min-w-0 flex-1"
                aria-label="搜索频道"
                placeholder="搜索频道"
                value={keyword}
                onChange={e => setKeyword(e.target.value)}
              />
              <Select
                value={group ? 'g:' + group : 'all'}
                onValueChange={value => setGroup(value === 'all' ? '' : value.slice(2))}
              >
                <SelectTrigger
                  aria-label="频道分组"
                  className="max-w-[48%] max-sm:min-h-11 [&>span]:truncate"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部分组</SelectItem>
                  {groups.map(item => (
                    <SelectItem key={item} value={'g:' + item}>
                      {item}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="text-muted-foreground flex items-center justify-between text-xs">
              <span>{available.length} 个频道</span>
              {tab === '最近观看' && recent.length > 0 && (
                <Button size="sm" variant="ghost" onClick={library.clearRecent}>
                  清空最近观看
                </Button>
              )}
            </div>
            <ul aria-label="频道列表" className="max-h-[50vh] space-y-1 overflow-y-auto p-1">
              {available.map(item => (
                <li key={item.id}>
                  <Button
                    className="group h-auto min-h-10 w-full justify-start max-sm:min-h-11"
                    variant={active === item.id ? 'secondary' : 'ghost'}
                    aria-current={active === item.id ? 'true' : undefined}
                    onClick={() => setActive(item.id)}
                  >
                    <span className="min-w-0 flex-1 truncate text-left" title={item.name}>
                      {item.name}
                    </span>
                    {favorites.includes(item.id) && (
                      <Star aria-hidden className="size-3.5 fill-current" />
                    )}
                    {/* 选中/悬停行底色为 0.97 层级，muted 文字对比不足 4.5:1，改用实心 token */}
                    <span
                      className={`max-w-[40%] truncate text-xs ${
                        active === item.id
                          ? 'text-secondary-foreground'
                          : 'text-muted-foreground group-hover:text-secondary-foreground'
                      }`}
                    >
                      {item.group}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
            {!available.length && (
              <div className="space-y-2 py-5 text-center">
                <p role="status" className="text-muted-foreground text-sm">
                  {query || group ? '没有符合条件的频道' : tab === '收藏' ? '还没有收藏频道' : '暂无最近观看的频道'}
                </p>
                <Button size="sm" variant="outline" onClick={() => {
                  if (!query && !group) setTab('全部')
                  setGroup('')
                  setKeyword('')
                }}>
                  {query || group ? '清空筛选' : '查看全部频道'}
                </Button>
              </div>
            )}
          </Surface>
        </div>
      )}
    </div>
  )
}

export default function LiveView() {
  useDocumentTitle('直播')
  const enabled = useLiveSettings(state => state.enabled)
  if (!canManageLive())
    return (
      <ContentState icon={Tv} heading="h1" title="直播未开放" description="当前账号未开放直播。">
        <Button asChild variant="outline"><Link to="/">返回首页</Link></Button>
      </ContentState>
    )
  if (!enabled)
    return (
      <ContentState
        icon={Tv}
        heading="h1"
        title="直播尚未启用"
        description="在系统设置中启用直播后，即可导入自己的 M3U 频道和 XMLTV 节目单。"
      >
        <Button asChild variant="outline">
          <Link to="/settings/system">前往系统设置</Link>
        </Button>
      </ContentState>
    )
  return <LiveChannels />
}
