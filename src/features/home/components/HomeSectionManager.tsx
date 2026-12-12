import { useState } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, SlidersHorizontal, X } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/shared/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import { COUNTRY_CHINESE_NAMES } from '@/shared/constants/countries'
import { presets, sectionKey, sectionTitle, type HomeSection } from '@/shared/lib/homeSections'

interface Props {
  sections: HomeSection[]
  enabled: boolean
  save: (sections: HomeSection[]) => void
}

export function HomeSectionManager({ sections, enabled, save }: Props) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<HomeSection[]>([])

  function move(index: number, delta: number) {
    const next = [...draft]
    const [entry] = next.splice(index, 1)
    next.splice(index + delta, 0, entry)
    setDraft(next)
  }

  function replace(index: number, entry: HomeSection) {
    setDraft(draft.map((row, i) => (i === index ? entry : row)))
  }

  function togglePreset(preset: HomeSection) {
    const index = draft.findIndex(row => row.kind === preset.kind)
    if (index < 0) setDraft([...draft, preset])
    else replace(index, { ...draft[index], hidden: !draft[index].hidden })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (next) setDraft(sections)
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <SlidersHorizontal aria-hidden />
          管理首页栏目
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>管理首页栏目</DialogTitle>
          <DialogDescription>
            可在
            <Link to="/browse" className="underline">
              源浏览器
            </Link>
            中固定分类
            {enabled && (
              <>
                ，或在
                <Link to="/search?mode=tmdb" className="underline">
                  智能检索
                </Link>
                中固定筛选
              </>
            )}
            。 重置仅清除自定义栏目，保存后生效。
          </DialogDescription>
        </DialogHeader>
        {enabled ? (
          <div className="flex flex-wrap gap-2">
            {presets.map(preset => {
              const shown = draft.some(row => row.kind === preset.kind && !row.hidden)
              return (
                <Button
                  key={preset.kind}
                  size="sm"
                  aria-pressed={shown}
                  variant={shown ? 'default' : 'outline'}
                  onClick={() => togglePreset(preset)}
                >
                  {sectionTitle(preset)}
                </Button>
              )
            })}
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">
            启用 TMDB 后可添加地区片单、综艺榜单和每周新番。
          </p>
        )}
        {draft.length > 0 && (
          <ol className="min-w-0 divide-y">
            {draft.map((entry, index) => {
              const title = sectionTitle(entry)
              const Visibility = entry.hidden ? EyeOff : Eye
              const verb = entry.hidden ? '显示' : '隐藏'
              return (
                <li key={sectionKey(entry)} className="flex min-w-0 items-center gap-1 py-2">
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium" title={title}>
                      {title}
                    </span>
                    {!enabled && entry.kind !== 'cms' && (
                      <span className="text-muted-foreground text-xs">TMDB 已关闭</span>
                    )}
                    {entry.kind === 'region' && (
                      <Select
                        value={entry.country}
                        onValueChange={country => replace(index, { ...entry, country })}
                      >
                        <SelectTrigger
                          size="sm"
                          aria-label="片单地区"
                          className="mt-1 max-w-full text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {Object.entries(COUNTRY_CHINESE_NAMES).map(([id, name]) => (
                            <SelectItem key={id} value={id}>
                              {name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`上移${title}`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`下移${title}`}
                    disabled={index === draft.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    title={verb}
                    aria-label={verb + title}
                    onClick={() => replace(index, { ...entry, hidden: !entry.hidden })}
                  >
                    <Visibility />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`移除${title}`}
                    onClick={() => setDraft(draft.filter(row => row !== entry))}
                  >
                    <X />
                  </Button>
                </li>
              )
            })}
          </ol>
        )}
        <DialogFooter>
          <Button variant="ghost" disabled={draft.length === 0} onClick={() => setDraft([])}>
            重置栏目
          </Button>
          <Button
            onClick={() => {
              save(draft)
              setOpen(false)
            }}
          >
            保存栏目
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
