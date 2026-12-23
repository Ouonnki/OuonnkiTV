import { Download, FileJson, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/shared/components/ui/button'
import { ConfirmModal } from '@/shared/components/common/ConfirmModal'
import { usePersonalConfig } from '@/shared/hooks/usePersonalConfig'
import type { BackupScope } from '@/shared/backup/schema'
import { SettingsItem, SettingsPageShell, SettingsSection, SettingsSwitch } from '../common'
import { TextConfigModal, URLConfigModal } from '../AboutProject/ImportConfigModal'
import { DataSyncSection } from './DataSyncSection'
import { MemberSettings } from './MemberSettings'
import { useSyncStore } from '@/shared/sync/syncStore'
import { isMember } from '@/shared/lib/household'
import { ImportPreview, ScopePicker } from './BackupControls'

export default function PersonalConfig() {
  const admin = useSyncStore(s => s.enabled && s.user?.role === 'admin' && s.status !== 'paused')
  const {
    exportConfig,
    exportConfigToText,
    importConfig,
    importConfigFromURL,
    importConfigFromText,
    preview,
    dismissPreview,
    cancelPendingImport,
    restoreDefault,
  } = usePersonalConfig()
  const [scopes, setScopes] = useState<BackupScope[]>(['settings', 'videoSources', 'subscriptions'])
  const [includeCredentials, setIncludeCredentials] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [urlConfigModalOpen, setUrlConfigModalOpen] = useState(false)
  const [textConfigModalOpen, setTextConfigModalOpen] = useState(false)
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false)

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    void importConfig(file)
    event.target.value = ''
  }

  if (isMember()) {
    return (
      <SettingsPageShell
        title="个人配置"
        description="当前使用家庭成员账号，授权来源由管理员维护。"
      >
        <DataSyncSection />
      </SettingsPageShell>
    )
  }
  return (
    <SettingsPageShell title="个人配置" description="选择要备份的数据，或从已有备份恢复。">
      <div className="bg-card border-border flex items-center gap-4 rounded-lg border p-5 sm:px-6">
        <FileJson aria-hidden="true" className="text-muted-foreground size-8 shrink-0" />
        <div className="min-w-0 space-y-1">
          <p className="settings-display text-lg font-semibold">JSON 配置备份</p>
          <p className="text-muted-foreground text-sm leading-6">
            {includeCredentials
              ? '备份将包含明文凭据，请妥善保管。'
              : '默认排除 TMDB 令牌、含凭据的地址及带自定义请求头的视频源。'}
          </p>
        </div>
      </div>
      <DataSyncSection />
      {admin && <MemberSettings />}
      <SettingsSection title="备份与迁移">
        <SettingsItem title="备份范围">
          <ScopePicker selection={scopes} onChange={setScopes} />
        </SettingsItem>
        <SettingsItem
          title="包含令牌和私密地址"
          description="仅在可信设备间迁移时开启，切勿公开分享备份。"
          control={
            <SettingsSwitch checked={includeCredentials} onCheckedChange={setIncludeCredentials} />
          }
        />
        <SettingsItem
          title="导出配置"
          description="下载 JSON 文件，或复制备份文本。"
          control={
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={!scopes.length}
                onClick={() => exportConfig(scopes, includeCredentials)}
              >
                <Download aria-hidden="true" className="size-4" />
                下载文件
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={!scopes.length}
                onClick={() => exportConfigToText(scopes, includeCredentials)}
              >
                复制文本
              </Button>
            </div>
          }
        />
        <SettingsItem
          title="导入配置"
          description="支持旧版配置。确认前可预览冲突，选择合并或覆盖。"
          control={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
                <Upload aria-hidden="true" className="size-4" />
                选择文件
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setUrlConfigModalOpen(true)}>
                URL
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setTextConfigModalOpen(true)}>
                文本
              </Button>
            </div>
          }
        />
        <input
          aria-label="导入配置文件"
          type="file"
          ref={fileInputRef}
          className="hidden"
          accept=".json,application/json"
          onChange={handleFileChange}
        />
      </SettingsSection>

      <SettingsSection title="恢复默认">
        <SettingsItem
          title="重置应用配置"
          description="重置偏好、视频源与订阅，并重新载入部署提供的默认源和订阅。此操作无法撤销。"
          control={
            <Button
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive border-[var(--settings-destructive-border)] hover:bg-[var(--settings-destructive-soft)]"
              onClick={() => setConfirmRestoreOpen(true)}
            >
              恢复默认配置
            </Button>
          }
        />
      </SettingsSection>

      <URLConfigModal
        open={urlConfigModalOpen}
        onImport={importConfigFromURL}
        onOpenChange={open => {
          if (!open) cancelPendingImport()
          setUrlConfigModalOpen(open)
        }}
      />
      <TextConfigModal
        open={textConfigModalOpen}
        onImport={importConfigFromText}
        onOpenChange={setTextConfigModalOpen}
      />
      {preview && <ImportPreview backup={preview} onDismiss={dismissPreview} />}
      <ConfirmModal
        isOpen={confirmRestoreOpen}
        onClose={() => setConfirmRestoreOpen(false)}
        onConfirm={restoreDefault}
        title="确认恢复默认配置？"
        description="偏好、视频源与订阅将重置为部署默认内容。此操作无法撤销，建议先导出备份。"
        confirmText="确认恢复"
        isDestructive
      />
    </SettingsPageShell>
  )
}
