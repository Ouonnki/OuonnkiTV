import { useState } from 'react'
import { CloudUpload, Loader2, LogOut, RefreshCw } from 'lucide-react'

import { Button } from '@/shared/components/ui/button'
import { Badge } from '@/shared/components/ui/badge'
import { Input } from '@/shared/components/ui/input'
import { useAuthStore } from '@/shared/store/authStore'
import { retrySyncNow } from '@/shared/sync/syncClient'
import { useSyncStore } from '@/shared/sync/syncStore'
import { SettingsItem, SettingsSection } from '../common'

/** 相对时间：与历史页一致的可读格式 */
function formatRelativeTime(timestamp: number | null): string {
  if (!timestamp) return '尚未同步'
  const diffSeconds = Math.floor((Date.now() - timestamp) / 1000)
  if (diffSeconds < 60) return '刚刚'
  if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)} 分钟前`
  if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)} 小时前`
  return `${Math.floor(diffSeconds / 86400)} 天前`
}

const STATUS_LABEL: Record<string, string> = {
  idle: '已同步',
  pending: '待同步',
  syncing: '同步中',
  error: '同步出错',
  conflict: '多设备冲突',
  paused: '登录已过期',
}

/** 数据同步区块：本地模式 / 服务端未登录 / 服务端已登录 三态（设计稿 ouonnkitv-data-sync-section） */
export function DataSyncSection() {
  const { configured, enabled, status, lastSyncAt, pendingCount, lastError, user } = useSyncStore()
  const syncLogin = useAuthStore(state => state.syncLogin)
  const syncLogout = useAuthStore(state => state.syncLogout)
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [isLoggingIn, setIsLoggingIn] = useState(false)
  const [loginError, setLoginError] = useState<string | null>(null)

  const handleLogin = async () => {
    if (!password.trim()) {
      setLoginError('请输入密码')
      return
    }
    setIsLoggingIn(true)
    setLoginError(null)
    const success = await syncLogin(password, username)
    setIsLoggingIn(false)
    if (success) {
      setPassword('')
    } else {
      setLoginError('登录失败：密码错误或服务不可用，请重试')
    }
  }

  // 状态一：未配置持久化 —— 本地模式，纯展示
  if (!configured) {
    return (
      <SettingsSection title="数据同步" icon={<CloudUpload />}>
        <SettingsItem
          title="本地模式"
          description="数据仅保存在当前浏览器。自托管部署可配置服务端持久化实现跨设备同步。"
        />
      </SettingsSection>
    )
  }

  // 状态三：已登录 —— 状态信息 + 退出/重试
  if (enabled) {
    const isError = status === 'error'
    const isConflict = status === 'conflict'
    return (
      <SettingsSection
        title="数据同步"
        icon={<CloudUpload />}
        action={
          <Badge variant="secondary">
            <span aria-hidden="true">●</span> 已连接
          </Badge>
        }
      >
        <SettingsItem
          title="当前账号"
          description={user?.role === 'member' ? user.username : '管理员'}
        />
        <SettingsItem
          title="最后同步时间"
          description="收藏、观看历史、搜索历史、设置、视频源与订阅的最近一次成功上传。"
        >
          <span className="text-muted-foreground text-sm">{formatRelativeTime(lastSyncAt)}</span>
        </SettingsItem>
        <SettingsItem title="待同步" description="本地已修改、尚未上传到服务端的变更数。">
          <span className="text-muted-foreground text-sm">{pendingCount} 条</span>
        </SettingsItem>
        <SettingsItem title="同步状态" description="同步出错或冲突时可点击重试。">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground text-sm">{STATUS_LABEL[status] ?? status}</span>
            {(isError || isConflict) && (
              <Button size="sm" variant="outline" onClick={retrySyncNow}>
                <RefreshCw aria-hidden="true" className="size-4" />
                重试同步
              </Button>
            )}
          </div>
        </SettingsItem>
        {(lastError || isConflict) && (
          <SettingsItem
            title="最近错误"
            description={lastError ?? '检测到多设备修改冲突，请重试同步以合并最新数据。'}
          >
            {isConflict && (
              <Button size="sm" onClick={retrySyncNow}>
                <RefreshCw aria-hidden="true" className="size-4" />
                重试同步
              </Button>
            )}
          </SettingsItem>
        )}
        <SettingsItem
          title="退出登录"
          description="退出后进入本机访客空间。重新登录原账号可继续同步尚未上传的记录。"
        >
          <Button
            size="sm"
            variant="outline"
            className="text-destructive"
            onClick={() => void syncLogout()}
          >
            <LogOut aria-hidden="true" className="size-4" />
            退出登录
          </Button>
        </SettingsItem>
      </SettingsSection>
    )
  }

  // 状态二：已配置未登录 —— 登录表单
  return (
    <SettingsSection
      title="数据同步"
      icon={<CloudUpload />}
      action={
        <Badge variant="secondary">
          <span aria-hidden="true">●</span> 服务可用
        </Badge>
      }
    >
      <SettingsItem
        title="登录以同步数据"
        description="管理员留空账号即可登录。家庭成员使用管理员分配的账号和密码，个人记录独立保存。"
        control={
          <div className="flex w-full max-w-sm flex-wrap items-center justify-end gap-2">
            <Input
              aria-label="家庭成员账号"
              placeholder="账号（默认管理员）"
              autoComplete="username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              className="h-9 min-w-28 flex-1"
            />
            <Input
              type="password"
              autoComplete="current-password"
              placeholder={username.trim() ? '请输入账号密码' : '请输入管理员密码'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  void handleLogin()
                }
              }}
              className="h-9 flex-1 basis-full sm:basis-auto"
              aria-label={username.trim() ? '账号密码' : '管理员密码'}
            />
            <Button
              size="sm"
              onClick={() => void handleLogin()}
              disabled={isLoggingIn}
              className="shrink-0"
            >
              {isLoggingIn ? (
                <Loader2
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              ) : null}
              登录
            </Button>
          </div>
        }
      />
      {loginError && (
        <SettingsItem title="登录失败" description={loginError}>
          <span className="text-destructive text-xs">请检查密码后重试</span>
        </SettingsItem>
      )}
    </SettingsSection>
  )
}
