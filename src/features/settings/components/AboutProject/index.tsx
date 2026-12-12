import { OkiLogo } from '@/shared/components/icons'
import { ArrowUpRight, BookOpen, ChevronRight, Github, Globe, History } from 'lucide-react'
import { APP_VERSION, RELEASES, useUpdateStore } from '@/shared/store/updateStore'
import { SettingsPageShell, SettingsSection } from '../common'

export default function AboutProject() {
  const { setChangelogOpen } = useUpdateStore()
  const latestUpdate = RELEASES[0]
  const resourceClass =
    'hover:bg-card focus-visible:ring-ring flex min-h-[72px] w-full items-center gap-4 rounded-md px-3 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset'

  return (
    <SettingsPageShell title="关于" description="查看 Ouonnki TV 的版本记录、源代码和配置文档。">
      <section
        aria-label="项目信息"
        className="bg-card border-border flex flex-wrap items-center gap-x-6 gap-y-4 rounded-lg border px-5 py-6 sm:px-7 sm:py-8"
      >
        <OkiLogo size={64} className="shrink-0" />
        <div className="min-w-0 flex-1 basis-48 space-y-1.5">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="settings-display text-3xl leading-tight font-semibold sm:text-4xl">
              Ouonnki TV
            </h3>
            <span className="text-muted-foreground text-sm tabular-nums">v{APP_VERSION}</span>
          </div>
          <p className="text-muted-foreground text-sm leading-6">
            一个开源的流媒体聚合应用。连接多个内容来源，让搜索、收藏与连续观看更简单。
          </p>
        </div>
      </section>

      <SettingsSection title="版本与资源">
        <div className="divide-border divide-y">
          <button type="button" onClick={() => setChangelogOpen(true)} className={resourceClass}>
            <History aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-medium">更新日志</p>
              <p className="text-muted-foreground text-xs leading-5">
                {latestUpdate
                  ? `最近更新 ${latestUpdate.date} · ${latestUpdate.title}`
                  : '查看版本迭代记录'}
              </p>
            </div>
            <ChevronRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
          </button>
          <a
            href="https://watch.ouonnki.com"
            target="_blank"
            rel="noopener noreferrer"
            className={resourceClass}
          >
            <Globe aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-medium">
                项目主页<span className="sr-only">（在新标签页打开）</span>
              </p>
              <p className="text-muted-foreground text-xs leading-5">watch.ouonnki.com</p>
            </div>
            <ArrowUpRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
          </a>
          <a
            href="https://github.com/ouonnki/OuonnkiTV"
            target="_blank"
            rel="noopener noreferrer"
            className={resourceClass}
          >
            <Github aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-medium">
                GitHub 仓库<span className="sr-only">（在新标签页打开）</span>
              </p>
              <p className="text-muted-foreground text-xs leading-5">
                查看源码、反馈问题，或为项目贡献想法。
              </p>
            </div>
            <ArrowUpRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
          </a>
          <a
            href="https://github.com/Ouonnki/OuonnkiTV/blob/main/docs/configuration.md"
            target="_blank"
            rel="noopener noreferrer"
            className={resourceClass}
          >
            <BookOpen aria-hidden="true" className="text-muted-foreground size-5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-medium">
                配置文档<span className="sr-only">（在新标签页打开）</span>
              </p>
              <p className="text-muted-foreground text-xs leading-5">
                查看部署变量、初始化配置与默认项。
              </p>
            </div>
            <ArrowUpRight aria-hidden="true" className="text-muted-foreground size-4 shrink-0" />
          </a>
        </div>
      </SettingsSection>
      <footer className="text-muted-foreground border-border border-t pt-5 text-xs">
        © {new Date().getFullYear()} Ouonnki TV · 为更好的观影体验而构建
      </footer>
    </SettingsPageShell>
  )
}
