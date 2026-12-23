import { useEffect, useState, type FormEvent } from 'react'
import { Plus, RefreshCw, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { ConfirmModal } from '@/shared/components/common/ConfirmModal'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { Textarea } from '@/shared/components/ui/textarea'
import { switchingAccount, type MemberUser } from '@/shared/lib/household'
import { isLegacySourceCode } from '@/shared/lib/subscriptionSources'
import { useSyncStore } from '@/shared/sync/syncStore'
import { SettingsItem, SettingsSection } from '../common'

interface Directory {
  revision: number
  members: MemberUser[]
  sources: { id: string; name: string }[]
}

interface Change {
  action: 'create' | 'update' | 'delete'
  id?: string
  username?: string
  password?: string
  sourceIds?: string[]
  blockedKeywords?: string[]
}

async function directory(change?: Change, revision?: number): Promise<Directory> {
  const response = await fetch('/api/auth/members', {
    method: change ? 'POST' : 'GET',
    headers: {
      'X-Oki-User': 'admin',
      ...(change ? { 'Content-Type': 'application/json', 'If-Match': String(revision) } : {}),
    },
    body: change ? JSON.stringify(change) : undefined,
    cache: 'no-store',
  })
  const data = await response.json()
  if (
    !response.ok ||
    !Number.isSafeInteger(data?.revision) ||
    !Array.isArray(data?.members) ||
    !Array.isArray(data?.sources)
  ) {
    throw new Error(data?.message || '成员列表暂不可用，请稍后刷新')
  }
  return { ...data, sources: data.sources.filter((s: { id: string }) => !isLegacySourceCode(s.id)) }
}

function MemberEditor({
  account,
  sources,
  onSave,
  onDismiss,
}: {
  account?: MemberUser
  sources: Directory['sources']
  onSave: (change: Change) => Promise<void>
  onDismiss: () => void
}) {
  const [username, setUsername] = useState(account?.username ?? '')
  const [password, setPassword] = useState('')
  const [selected, setSelected] = useState(() =>
    sources.filter(s => account?.sourceIds.includes(s.id)).map(s => s.id),
  )
  const [keywords, setKeywords] = useState(account?.blockedKeywords.join('，') ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await onSave({
        action: account ? 'update' : 'create',
        id: account?.id,
        username: username.trim(),
        ...(password ? { password } : {}),
        sourceIds: selected,
        blockedKeywords: [
          ...new Set(
            keywords
              .split(/[，,\n]/)
              .map(word => word.trim())
              .filter(Boolean),
          ),
        ],
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '无法保存，请稍后重试')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open && !busy) onDismiss()
      }}
    >
      <DialogContent className="max-h-[85dvh] sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{account ? '编辑成员' : '添加成员'}</DialogTitle>
          <DialogDescription>
            {account ? '保存后该成员需要重新登录。' : '成员拥有独立收藏、观看进度和搜索历史。'}
          </DialogDescription>
        </DialogHeader>
        <form className="min-w-0 space-y-4" onSubmit={save}>
          <div className="grid gap-2">
            <Label htmlFor="member-name">成员账号</Label>
            <Input
              id="member-name"
              required
              maxLength={32}
              autoComplete="off"
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="中文、字母、数字、短横线或下划线"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="member-password">{account ? '新密码' : '成员密码'}</Label>
            <Input
              id="member-password"
              type="password"
              autoComplete="new-password"
              required={!account}
              minLength={8}
              maxLength={256}
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder={account ? '留空保留原密码' : '至少 8 个字符'}
            />
          </div>
          <fieldset className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">允许使用的视频源</legend>
            <p className="text-muted-foreground text-xs leading-5">
              仅列出已启用且已同步的视频源。旧版订阅源需先刷新订阅，确认同步成功后再刷新成员列表。未勾选时成员无法使用点播源。
            </p>
            {sources.length ? (
              <div className="grid max-h-40 grid-cols-2 gap-x-3 overflow-y-auto">
                {sources.map(source => (
                  <label
                    key={source.id}
                    className="flex min-h-10 min-w-0 cursor-pointer items-center gap-2 text-sm"
                  >
                    <Checkbox
                      checked={selected.includes(source.id)}
                      onCheckedChange={checked =>
                        setSelected(prev =>
                          checked ? [...prev, source.id] : prev.filter(id => id !== source.id),
                        )
                      }
                    />
                    <span className="truncate" title={source.name}>
                      {source.name}
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-sm">请先启用视频源，等待同步后刷新列表。</p>
            )}
          </fieldset>
          <div className="grid gap-2">
            <Label htmlFor="member-keywords">内容屏蔽词</Label>
            <Textarea
              id="member-keywords"
              className="min-h-16"
              value={keywords}
              onChange={e => setKeywords(e.target.value)}
              placeholder="用逗号或换行分隔，留空表示不限制"
            />
          </div>
          {error && (
            <p className="text-destructive text-sm" role="alert">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>
                取消
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy || !username.trim()}>
              {busy ? '保存中…' : '保存成员'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function MemberSettings() {
  const [data, setData] = useState<Directory>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<MemberUser | 'new'>()
  const [deleting, setDeleting] = useState<MemberUser>()
  const [refresh, setRefresh] = useState(0)
  const synced = useSyncStore(state => state.lastSyncAt)
  useEffect(() => {
    if (editing || deleting || saving) return
    let cancelled = false
    setLoading(true)
    setError('')
    void directory()
      .then(result => {
        if (!cancelled && !switchingAccount()) setData(result)
      })
      .catch(() => {
        if (!cancelled) setError('无法读取家庭成员，请检查连接后刷新。')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [synced, refresh, editing, deleting, saving])

  const save = async (change: Change) => {
    setSaving(true)
    try {
      const next = await directory(change, data?.revision)
      if (switchingAccount()) return
      setData(next)
      setEditing(undefined)
      setDeleting(undefined)
      toast.success(change.action === 'delete' ? '成员已删除' : '成员已保存')
    } finally {
      setSaving(false)
    }
  }
  return (
    <SettingsSection
      title="家庭成员"
      icon={<Users />}
      description="为每位成员分配视频源和内容屏蔽词。仅管理员可以更改。"
      action={
        <>
          <Button
            variant="ghost"
            size="sm"
            aria-label="刷新成员列表"
            disabled={loading || saving}
            onClick={() => setRefresh(n => n + 1)}
          >
            <RefreshCw
              className={loading ? 'size-4 animate-spin motion-reduce:animate-none' : 'size-4'}
              aria-hidden="true"
            />
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || saving || !data || !!error}
            onClick={() => setEditing('new')}
          >
            <Plus className="size-4" aria-hidden="true" />
            添加成员
          </Button>
        </>
      }
    >
      {error ? (
        <p className="text-destructive py-4 text-sm" role="alert">
          {error}
        </p>
      ) : data?.members.length ? (
        data.members.map(member => (
          <SettingsItem
            key={member.id}
            title={member.username}
            description={`${data.sources.filter(s => member.sourceIds.includes(s.id)).length} 个可用源 · ${member.blockedKeywords.length} 个屏蔽词`}
            control={
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={loading || saving}
                  aria-label={`编辑成员 ${member.username}`}
                  onClick={() => setEditing(member)}
                >
                  编辑
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  disabled={loading || saving}
                  aria-label={`删除成员 ${member.username}`}
                  onClick={() => setDeleting(member)}
                >
                  删除
                </Button>
              </div>
            }
          />
        ))
      ) : (
        <p className="text-muted-foreground py-4 text-sm">
          {loading ? '正在读取成员…' : '尚未添加成员'}
        </p>
      )}
      {editing && data && (
        <MemberEditor
          account={editing === 'new' ? undefined : editing}
          sources={data.sources}
          onSave={save}
          onDismiss={() => setEditing(undefined)}
        />
      )}
      <ConfirmModal
        isOpen={!!deleting}
        onClose={() => setDeleting(undefined)}
        title={`删除成员「${deleting?.username ?? ''}」？`}
        description="该成员将无法继续登录，服务端保存的个人数据也会删除。此操作无法撤销。"
        confirmText="确认删除成员"
        isDestructive
        onConfirm={() => {
          if (deleting)
            void save({ action: 'delete', id: deleting.id }).catch(cause =>
              toast.error(cause instanceof Error ? cause.message : '删除失败'),
            )
        }}
      />
    </SettingsSection>
  )
}
