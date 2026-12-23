import { useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { Button } from '@/shared/components/ui/button'
import { Label } from '@/shared/components/ui/label'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { useApiStore } from '@/shared/store/apiStore'
import { fetchRemoteJson } from '@/shared/lib/fetchSources'
import { isSourceUrl, previewSourceImport } from '@/shared/lib/sourceImport'
import { updateLocalData } from '@/shared/lib/localDataUpdate'

export type ImportRequest = { kind: 'url' | 'text' } | { kind: 'file'; data: unknown }

const titles = { url: '从 URL 导入视频源', text: '从文本导入视频源', file: '从文件导入视频源' }
const statuses = { valid: '可导入', duplicate: '重复', missing: '缺少字段', unsupported: '不支持' }

export function ImportSourceModal({
  request,
  onClose,
}: {
  request: ImportRequest
  onClose: () => void
}) {
  const { videoAPIs, importVideoAPIs } = useApiStore()
  const [value, setValue] = useState('')
  const [payload, setPayload] = useState<{ data: unknown } | null>(
    request.kind === 'file' ? request : null,
  )
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const preview = useMemo(
    () => payload && previewSourceImport(payload.data, videoAPIs),
    [payload, videoAPIs],
  )

  const read = async () => {
    const text = value.trim()
    if (request.kind === 'url' && !isSourceUrl(text)) {
      setError('请输入有效的 HTTP 或 HTTPS 地址')
      return
    }
    setLoading(true)
    setError('')
    try {
      const data = request.kind === 'url' ? await fetchRemoteJson(text) : JSON.parse(text)
      setPayload({ data })
    } catch {
      setError(
        request.kind === 'url'
          ? '无法读取配置，请检查地址、网络与 JSON 格式。'
          : '请检查 JSON 格式。',
      )
    } finally {
      setLoading(false)
    }
  }

  const confirm = () => {
    if (!preview?.sources.length) return
    try {
      updateLocalData(() => importVideoAPIs(preview.sources))
      toast.success(`成功导入 ${preview.sources.length} 个视频源`)
      onClose()
    } catch {
      toast.error('写入失败，请检查本机存储空间。')
    }
  }

  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{titles[request.kind]}</DialogTitle>
          <DialogDescription>
            {preview
              ? '只导入有效的点播源，跳过重复和无效条目。现有视频源保持不变。'
              : '支持单个视频源、JSON 数组、api_site 对象和 sites 列表。确认前可查看每个条目的处理结果。'}
          </DialogDescription>
        </DialogHeader>

        {preview ? (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" role="status">
              <strong>可导入 {preview.sources.length} 个</strong>
              <span className="text-muted-foreground">
                跳过 {preview.rows.length - preview.sources.length} 个
              </span>
            </div>
            <ul
              aria-label="导入预览"
              className="max-h-[45dvh] divide-y overflow-y-auto rounded-md border px-3"
            >
              {!preview.rows.length && (
                <li className="text-muted-foreground py-3 text-sm">配置中没有点播源</li>
              )}
              {preview.rows.map(({ name, source, status, note }, index) => (
                <li key={index} className="flex items-start justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0 space-y-1 break-words">
                    <p className="font-medium">{name}</p>
                    {source && (
                      <p className="text-muted-foreground text-xs">
                        {source.id && `${source.id} · `}
                        {new URL(source.url).host}
                        {!source.isEnabled && ' · 已停用'}
                      </p>
                    )}
                    {note && <p className="text-muted-foreground text-xs">{note}</p>}
                  </div>
                  <span className="bg-muted shrink-0 rounded-full px-2 py-1 text-xs">
                    {statuses[status]}
                  </span>
                </li>
              ))}
            </ul>
            <DialogFooter>
              {request.kind !== 'file' && (
                <Button variant="ghost" onClick={() => setPayload(null)}>
                  返回修改
                </Button>
              )}
              <Button variant="outline" onClick={onClose}>
                取消
              </Button>
              <Button disabled={!preview.sources.length} onClick={confirm}>
                确认导入
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="space-y-4"
            onSubmit={event => {
              event.preventDefault()
              void read()
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="source-import">
                {request.kind === 'url' ? 'URL 地址' : 'JSON 内容'}
              </Label>
              {request.kind === 'url' ? (
                <Input
                  id="source-import"
                  value={value}
                  disabled={loading}
                  onChange={e => setValue(e.target.value)}
                  placeholder="https://example.com/source.json"
                />
              ) : (
                <Textarea
                  id="source-import"
                  className="h-[36dvh] min-h-36 font-mono text-xs leading-5"
                  value={value}
                  onChange={e => setValue(e.target.value)}
                  placeholder='[{"name":"示例源","url":"https://example.com"}]'
                />
              )}
              {error && (
                <p role="alert" className="text-destructive text-sm">
                  {error}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                取消
              </Button>
              <Button type="submit" disabled={loading || !value.trim()}>
                {loading && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />}
                预览导入
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
