import { ArrowUpRight, X } from 'lucide-react'
import { useUpdateCheck } from '@/shared/hooks/useUpdateCheck'
import { useUpdateStore } from '@/shared/store/updateStore'

/** 上游新版本横幅：数据来自 OKI_UPDATE_MANIFEST_URL 检测，可关闭且按版本记忆 */
export function UpdateBanner() {
  const upstream = useUpdateCheck()
  const { dismissedUpstream, dismissUpstream } = useUpdateStore()

  if (!upstream || dismissedUpstream === upstream.version) return null

  return (
    <div
      role="status"
      aria-label="上游更新提示"
      className="border-border bg-sidebar flex shrink-0 items-center justify-center gap-2 rounded-lg border px-3 py-1.5 text-xs shadow-sm"
    >
      <p className="text-muted-foreground min-w-0 truncate">
        上游有新版本 <span className="text-foreground font-medium">v{upstream.version}</span>
        {upstream.title ? ` · ${upstream.title}` : ''}
      </p>
      <a
        href={upstream.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-primary hover:text-primary/80 inline-flex shrink-0 items-center gap-0.5 font-medium"
      >
        查看发布说明
        <ArrowUpRight aria-hidden="true" className="size-3" />
      </a>
      <button
        type="button"
        onClick={() => dismissUpstream(upstream.version)}
        aria-label="关闭更新提示"
        className="text-muted-foreground hover:text-foreground shrink-0 rounded p-0.5 outline-none focus-visible:ring-2"
      >
        <X aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  )
}
