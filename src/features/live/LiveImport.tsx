import { useEffect, useRef, useState } from 'react'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@/shared/components/ui/dialog'
import { buildProxyRequestUrl } from '@/shared/config/api.config'
import { useSettingStore } from '@/shared/store/settingStore'
import { canManageLive } from './liveSettings'
import { parseChannels, parseGuide, webUrl, type Channel, type Guide } from './playlist'

interface Props {
  channels: Channel[]
  kind: 'channels' | 'guide'
  replace: (channels: Channel[]) => boolean
  setGuide: (guide: Guide) => boolean
}

const MAX_BYTES = 12 * 1024 * 1024
const tooLarge = '文件过大，请缩小列表或节目单的日期范围'
const formats = ['文本', '文件', '网址'] as const

async function fetchDocument(url: string, signal: AbortSignal) {
  const { isProxyEnabled, proxyUrl } = useSettingStore.getState().network
  const response = await fetch(isProxyEnabled ? buildProxyRequestUrl(url, proxyUrl) : url, {
    signal,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  })
  if (!response.ok) throw new Error(`获取失败（HTTP ${response.status}），请检查网址或改用文件导入`)
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error(tooLarge)
  const reader = response.body?.getReader()
  if (!reader) throw new Error('未收到文本内容')
  const decoder = new TextDecoder()
  let total = 0
  let text = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.length
      if (total > MAX_BYTES) throw new Error(tooLarge)
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
  return text + decoder.decode()
}

function ImportForm({ channels, kind, replace, setGuide, close }: Props & { close: () => void }) {
  const [format, setFormat] = useState<(typeof formats)[number]>('文本')
  const [content, setContent] = useState('')
  const [file, setFile] = useState<File>()
  const [pending, setPending] = useState(false)
  const [preview, setPreview] = useState<{ summary: string; apply: () => boolean }>()
  const [error, setError] = useState('')
  const active = useRef<AbortController | null>(null)
  const playlist = kind === 'channels'
  const name = playlist ? 'M3U' : 'XMLTV'

  useEffect(() => () => active.current?.abort(), [])

  function reset() {
    setPreview(undefined)
    setError('')
  }

  async function read() {
    if (!canManageLive() || pending) return
    reset()
    setPending(true)
    const controller = new AbortController()
    active.current = controller
    const timer = setTimeout(() => controller.abort(), 15000)
    try {
      let base: string | undefined
      let text = content
      if (format === '文件') {
        if (!file) throw new Error('请选择文件')
        if (file.size > MAX_BYTES) throw new Error(tooLarge)
        text = await file.text()
      } else if (format === '网址') {
        base = webUrl(content.trim())
        if (!base) throw new Error('请输入有效的 HTTP(S) 网址')
        text = await fetchDocument(base, controller.signal)
      }
      if (controller.signal.aborted || !canManageLive()) return
      if (text.length > MAX_BYTES) throw new Error(tooLarge)
      if (playlist) {
        const parsed = parseChannels(text, base)
        const groups = new Set(parsed.channels.map(channel => channel.group))
        setPreview({
          summary: `${parsed.channels.length} 个频道，${groups.size} 个分组，跳过 ${parsed.skipped} 条。${channels.length ? '将替换原列表，仅保留仍匹配的收藏、节目单和最近观看。' : ''}`,
          apply: () => replace(parsed.channels),
        })
      } else {
        const guide = parseGuide(text, channels)
        setPreview({
          summary: `匹配 ${Object.keys(guide).length} 个频道，将替换本机节目单。`,
          apply: () => setGuide(guide),
        })
      }
    } catch (reason) {
      setError(
        controller.signal.aborted
          ? '请求超时，请稍后重试'
          : reason instanceof Error && !(reason instanceof TypeError)
            ? reason.message
            : '读取失败，请检查跨域设置或改用文件导入',
      )
    } finally {
      controller.abort()
      clearTimeout(timer)
      setPending(false)
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        {formats.map(type => (
          <Button
            key={type}
            variant={format === type ? 'default' : 'outline'}
            size="sm"
            className="max-sm:min-h-11"
            disabled={pending}
            aria-pressed={format === type}
            onClick={() => {
              reset()
              setContent('')
              setFile(undefined)
              setFormat(type)
            }}
          >
            {type}
          </Button>
        ))}
      </div>
      {format === '文本' ? (
        <textarea
          aria-label={`${name} 文本`}
          value={content}
          disabled={pending}
          placeholder={`粘贴 ${name} 内容`}
          className="border-input bg-background min-h-36 w-full resize-y rounded-md border p-3 text-sm"
          onChange={event => {
            reset()
            setContent(event.target.value)
          }}
        />
      ) : format === '文件' ? (
        <Input
          key={format}
          type="file"
          aria-label={`${name} 文件`}
          className="max-sm:min-h-11"
          disabled={pending}
          accept={playlist ? '.m3u,.m3u8,.txt' : '.xml,.xmltv'}
          onChange={event => {
            reset()
            setFile(event.target.files?.[0])
          }}
        />
      ) : (
        <Input
          key={format}
          type="url"
          aria-label={`${name} 网址`}
          className="max-sm:min-h-11"
          value={content}
          disabled={pending}
          placeholder="https://"
          onChange={event => {
            reset()
            setContent(event.target.value)
          }}
        />
      )}
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      {preview && (
        <p className="text-sm" role="status">
          {preview.summary}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="outline" className="max-sm:min-h-11" onClick={close}>
          取消
        </Button>
        {preview ? (
          <Button
            className="max-sm:min-h-11"
            onClick={() => {
              if (canManageLive() && preview.apply()) close()
            }}
          >
            确认导入
          </Button>
        ) : (
          <Button
            className="max-sm:min-h-11"
            disabled={pending || !(file || content.trim())}
            onClick={read}
          >
            {pending ? '读取中' : '预览导入'}
          </Button>
        )}
      </div>
    </>
  )
}

export function LiveImport(props: Props) {
  const [open, setOpen] = useState(false)
  const playlist = props.kind === 'channels'
  const title = playlist ? '导入频道' : '导入节目单'
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant={playlist ? 'default' : 'outline'}
          size="sm"
          className="max-sm:min-h-11"
          disabled={!playlist && !props.channels.length}
        >
          {title}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {playlist
              ? '使用含 EXTINF 频道信息的 M3U 列表，频道地址将保存在本机。'
              : '使用 XMLTV 文本，按频道 ID 或名称匹配。'}
            网址导入沿用网络代理设置，请勿填写私密凭据。
          </DialogDescription>
        </DialogHeader>
        {open && <ImportForm {...props} close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}
