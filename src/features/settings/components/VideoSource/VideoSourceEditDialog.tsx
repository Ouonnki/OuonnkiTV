import { useState, useEffect } from 'react'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { Switch } from '@/shared/components/ui/switch'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { ConfirmModal } from '@/shared/components/common/ConfirmModal'
import { useApiStore } from '@/shared/store/apiStore'
import { toast } from 'sonner'
import { cn } from '@/shared/lib'
import { z } from 'zod'
import { useForm, Controller, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { v4 as uuidv4 } from 'uuid'
import { ChevronsUpDown } from 'lucide-react'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/shared/components/ui/collapsible'
import type { VideoApi } from '@/shared/types'

const apiPathSchema = z
  .string()
  .refine(value => value === '' || (value.startsWith('/') && !/\s/.test(value)), {
    message: '路径需以 / 开头，且不能包含空格',
  })
  .optional()

const formSchema = z.object({
  id: z.string().min(1, '视频源ID不能为空').default(uuidv4()),
  name: z.string().min(1, '视频源名称不能为空').default('视频源1'),
  url: z.string().regex(/^(http|https):\/\//, '请输入有效的URL'),
  detailUrl: z
    .string()
    .regex(/^(http|https):\/\//, '请输入有效的URL')
    .or(z.literal(''))
    .optional(),
  timeout: z.coerce.number().min(300, '超时时间需要大于等于300ms').optional(),
  retry: z.coerce.number().min(0, '重试次数需要大于等于0').optional(),
  searchPath: apiPathSchema,
  detailPath: apiPathSchema,
  updatedAt: z.coerce.date().default(() => new Date()),
  isEnabled: z.boolean().default(true),
})

type FormSchema = z.infer<typeof formSchema>

function getSourceFormValues(source: VideoApi | null) {
  if (!source) return undefined
  return {
    ...source,
    searchPath: source.apiConfig?.search?.path ?? '',
    detailPath: source.apiConfig?.detail?.path ?? '',
  }
}

interface VideoSourceEditDialogProps {
  source: VideoApi | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export default function VideoSourceEditDialog({
  source,
  open,
  onOpenChange,
}: VideoSourceEditDialogProps) {
  const { addAndUpdateVideoAPI, removeVideoAPI, videoAPIs } = useApiStore()
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [isRandomId, setIsRandomId] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  const isEditing = source !== null && source.url !== ''

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    control,
    formState: { errors },
  } = useForm<FormSchema>({
    resolver: zodResolver(formSchema) as Resolver<FormSchema>,
    defaultValues: getSourceFormValues(source),
  })

  // source 变化时重置表单
  useEffect(() => {
    if (source) {
      reset(getSourceFormValues(source))
      setIsRandomId(false)
      setAdvancedOpen(false)
    }
  }, [source, reset])

  const handleSave = (data: FormSchema) => {
    if (source && data.id !== source.id) {
      if (videoAPIs.some(api => api.id === data.id)) {
        toast.error('保存失败，视频源ID已存在')
        return
      }
      removeVideoAPI(source.id)
    }

    const { searchPath, detailPath, ...sourceData } = data
    const apiConfig: VideoApi['apiConfig'] = {
      ...(searchPath ? { search: { path: searchPath } } : {}),
      ...(detailPath ? { detail: { path: detailPath } } : {}),
    }
    addAndUpdateVideoAPI(
      apiConfig.search || apiConfig.detail
        ? {
            ...sourceData,
            apiConfig,
          }
        : sourceData,
    )
    toast.success('保存成功')
    onOpenChange(false)
  }

  const handleDelete = () => {
    if (!source) return
    removeVideoAPI(source.id)
    toast.success('删除成功')
    onOpenChange(false)
  }

  if (!source) return null

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex flex-col gap-3 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:max-w-md sm:p-5">
          <DialogHeader className="shrink-0">
            <DialogTitle>{isEditing ? '编辑视频源' : '添加视频源'}</DialogTitle>
            <DialogDescription>
              {isEditing ? '修改视频源的配置信息。' : '填写视频源基本信息后点击保存。'}
            </DialogDescription>
          </DialogHeader>

          <form
            id="video-source-form"
            onSubmit={handleSubmit(handleSave, () =>
              toast.error('保存失败，请检查表单填写是否正确'),
            )}
            className="min-h-0 overflow-y-auto overscroll-contain px-0.5"
          >
            <div className="grid gap-3">
              {/* 名称 */}
              <div className="grid gap-2">
                <Label htmlFor="name">视频源名称</Label>
                <Input
                  id="name"
                  {...register('name')}
                  placeholder="例如：视频源1"
                  className={cn(
                    errors.name &&
                      'border-destructive focus-visible:ring-destructive',
                  )}
                />
                {errors.name && <p className="text-destructive text-sm">{errors.name.message}</p>}
              </div>

              {/* URL */}
              <div className="grid gap-2">
                <Label htmlFor="url">视频源 URL</Label>
                <Input
                  id="url"
                  type="url"
                  {...register('url')}
                  placeholder="https://example.com/api"
                  className={cn(
                    errors.url &&
                      'border-destructive focus-visible:ring-destructive',
                  )}
                />
                {errors.url && <p className="text-destructive text-sm">{errors.url.message}</p>}
              </div>

              {/* 详情 URL */}
              <div className="grid gap-2">
                <Label htmlFor="detailUrl">
                  详情 URL{' '}
                  <span className="text-muted-foreground text-xs font-normal">
                    （可选，留空使用视频源 URL）
                  </span>
                </Label>
                <Input
                  id="detailUrl"
                  type="url"
                  {...register('detailUrl')}
                  placeholder="https://example.com/detail"
                />
              </div>

              {/* 超时 + 重试 并排 */}
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="timeout">超时时间 (ms)</Label>
                  <Input
                    id="timeout"
                    type="number"
                    {...register('timeout')}
                    placeholder="3000"
                    className={cn(
                      errors.timeout &&
                        'border-destructive focus-visible:ring-destructive',
                    )}
                  />
                  {errors.timeout && (
                    <p className="text-destructive text-xs">{errors.timeout.message}</p>
                  )}
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="retry">重试次数</Label>
                  <Input
                    id="retry"
                    type="number"
                    {...register('retry')}
                    placeholder="3"
                    className={cn(
                      errors.retry &&
                        'border-destructive focus-visible:ring-destructive',
                    )}
                  />
                  {errors.retry && (
                    <p className="text-destructive text-xs">{errors.retry.message}</p>
                  )}
                </div>
              </div>

              {/* 启用 */}
              <div className="flex items-center justify-between rounded-lg">
                <Label htmlFor="isEnabled">启用视频源</Label>
                <Controller
                  control={control}
                  name="isEnabled"
                  render={({ field }) => (
                    <Switch id="isEnabled" checked={field.value} onCheckedChange={field.onChange} />
                  )}
                />
              </div>

              {/* 高级：视频源 ID */}
              <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex min-h-6 w-full items-center gap-1 rounded text-xs transition-colors outline-none focus-visible:ring-2 motion-reduce:transition-none"
                  >
                    <ChevronsUpDown className="size-3.5" />
                    高级选项
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-3">
                  <div className="grid gap-2">
                    <Label htmlFor="id">视频源 ID</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="id"
                        {...register('id')}
                        placeholder="例如：source1"
                        disabled={isRandomId}
                        className={cn(
                          'flex-1',
                          errors.id &&
                            'border-destructive focus-visible:ring-destructive',
                        )}
                      />
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Checkbox
                          id="randomId"
                          checked={isRandomId}
                          onCheckedChange={(checked: boolean) => {
                            setIsRandomId(checked)
                            if (checked) setValue('id', uuidv4())
                          }}
                        />
                        <Label htmlFor="randomId" className="text-xs">
                          随机
                        </Label>
                      </div>
                    </div>
                    {errors.id && <p className="text-destructive text-sm">{errors.id.message}</p>}
                  </div>
                  <div className="mt-3 grid gap-2">
                    <Label htmlFor="searchPath">搜索路径</Label>
                    <Input
                      id="searchPath"
                      data-testid="video-source-search-path"
                      {...register('searchPath')}
                      placeholder="/api.php/provide/vod/?ac=videolist&wd="
                      className={cn(
                        errors.searchPath &&
                          'border-destructive focus-visible:ring-destructive',
                      )}
                    />
                    {errors.searchPath && (
                      <p className="text-destructive text-sm">{errors.searchPath.message}</p>
                    )}
                  </div>
                  <div className="mt-3 grid gap-2">
                    <Label htmlFor="detailPath">详情路径</Label>
                    <Input
                      id="detailPath"
                      data-testid="video-source-detail-path"
                      {...register('detailPath')}
                      placeholder="/api.php/provide/vod/?ac=detail&ids="
                      className={cn(
                        errors.detailPath &&
                          'border-destructive focus-visible:ring-destructive',
                      )}
                    />
                    {errors.detailPath && (
                      <p className="text-destructive text-sm">{errors.detailPath.message}</p>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>
          </form>

          <DialogFooter className="shrink-0 flex-row gap-2">
            {isEditing && (
              <Button
                variant="ghost"
                type="button"
                className="text-destructive mr-auto hover:opacity-80"
                onClick={() => setConfirmDeleteOpen(true)}
              >
                删除
              </Button>
            )}
            <DialogClose asChild>
              <Button variant="outline">取消</Button>
            </DialogClose>
            <Button type="submit" form="video-source-form">
              保存
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmModal
        isOpen={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        onConfirm={handleDelete}
        title="确定要删除本视频源吗？"
        description="永久删除本视频源，无法撤销。"
        confirmText="确定删除"
        isDestructive
      />
    </>
  )
}
