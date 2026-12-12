import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import {
  backupLabels,
  backupScopes,
  selectedScopes,
  type BackupScope,
  type ImportMode,
  type PersonalBackup,
} from '@/shared/backup/schema'
import { planRestore } from '@/shared/backup/restore'

interface ScopeProps {
  selection: BackupScope[]
  onChange: (scopes: BackupScope[]) => void
  available?: BackupScope[]
}

export function ScopePicker({ selection, onChange, available = backupScopes }: ScopeProps) {
  return (
    <div className="grid w-full grid-cols-2 gap-x-3 sm:grid-cols-3">
      {available.map(scope => (
        <label key={scope} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
          <Checkbox
            checked={selection.includes(scope)}
            onCheckedChange={checked =>
              onChange(checked ? [...selection, scope] : selection.filter(item => item !== scope))
            }
          />
          {backupLabels[scope]}
        </label>
      ))}
    </div>
  )
}

export function ImportPreview({
  backup,
  onDismiss,
}: {
  backup: PersonalBackup
  onDismiss: () => void
}) {
  const available = selectedScopes(backup)
  const [selection, setSelection] = useState(available)
  const [mode, setMode] = useState<ImportMode>('merge')
  const [error, setError] = useState('')
  const plan = planRestore(backup, selection, mode)
  const confirm = () => {
    try {
      plan.apply()
      onDismiss()
      toast.success('配置导入成功')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法写入备份，请检查本地可用空间')
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) onDismiss()
      }}
    >
      <DialogContent className="max-h-[85dvh] sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>预览导入</DialogTitle>
          <DialogDescription>
            仅更新勾选的范围。已启用数据同步时，更改也会同步至其他设备。
          </DialogDescription>
        </DialogHeader>
        <ScopePicker selection={selection} onChange={setSelection} available={available} />
        <fieldset className="flex gap-5 text-sm">
          <legend className="sr-only">导入方式</legend>
          {(['merge', 'replace'] as const).map(option => (
            <label key={option} className="flex min-h-9 cursor-pointer items-center gap-2">
              <input
                type="radio"
                name="import-mode"
                className="accent-primary"
                checked={mode === option}
                onChange={() => setMode(option)}
              />
              {option === 'merge' ? '合并' : '覆盖'}
            </label>
          ))}
        </fieldset>
        <p className="text-muted-foreground text-xs leading-5">
          {mode === 'merge'
            ? '保留本地其他记录。收藏和历史冲突时保留较新的记录，设置和源使用备份中的值。'
            : '用备份替换所选列表，空列表会清空对应记录。设置仅更新备份中提供的字段。'}
          本地已有令牌和含凭据的地址会保留。
          {selection.includes('subscriptions') && '确认后会拉取新订阅。'}
        </p>
        <div className="divide-border divide-y border-y text-sm">
          {plan.rows.map(row => (
            <div key={row.scope} className="flex flex-wrap justify-between gap-1 py-2">
              <span className="font-medium">{backupLabels[row.scope]}</span>
              {row.scope === 'settings' ? (
                <span className="text-muted-foreground">更新已有偏好</span>
              ) : (
                <div className="text-muted-foreground flex flex-wrap gap-3 tabular-nums">
                  <span>新增 {row.added}</span>
                  <span>重合 {row.conflicts}</span>
                  <span className={row.removed ? 'text-destructive' : ''}>移除 {row.removed}</span>
                  {row.protectedCount > 0 && <span>受保护 {row.protectedCount}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
        {error && (
          <p role="alert" className="text-destructive text-sm">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onDismiss}>
            取消
          </Button>
          <Button
            variant={mode === 'replace' ? 'destructive' : 'default'}
            disabled={!selection.length}
            onClick={confirm}
          >
            {mode === 'merge' ? '确认合并' : '确认覆盖'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
