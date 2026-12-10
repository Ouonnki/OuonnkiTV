import { Download, FileJson, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/shared/components/ui/button'
import { ConfirmModal } from '@/shared/components/common/ConfirmModal'
import { usePersonalConfig } from '@/shared/hooks/usePersonalConfig'
import { SettingsItem, SettingsPageShell, SettingsSection } from '../common'
import { TextConfigModal, URLConfigModal } from '../AboutProject/ImportConfigModal'
import { DataSyncSection } from './DataSyncSection'

export default function PersonalConfig() {
  const { exportConfig, exportConfigToText, importConfig, restoreDefault } = usePersonalConfig()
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

  return (
    <SettingsPageShell title="个人配置" description="备份设置、视频源与订阅，或恢复为默认配置。">
      <div className="bg-card border-border flex items-center gap-4 rounded-lg border p-5 sm:px-6">
        <FileJson aria-hidden="true" className="text-muted-foreground size-8 shrink-0" />
        <div className="min-w-0 space-y-1">
          <p className="settings-display text-lg font-semibold">JSON 配置备份</p>
          <p className="text-muted-foreground text-sm leading-6">
            备份可能包含 Token 等敏感信息，请妥善保管。
          </p>
        </div>
      </div>
      <DataSyncSection />
      <SettingsSection title="备份与迁移">
        <SettingsItem
          title="导出配置"
          description="下载 JSON 文件，或复制备份文本。"
          control={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={exportConfig}>
                <Download aria-hidden="true" className="size-4" />
                下载文件
              </Button>
              <Button size="sm" variant="outline" onClick={exportConfigToText}>
                复制文本
              </Button>
            </div>
          }
        />
        <SettingsItem
          title="导入配置"
          description="从已有备份恢复。导入会更新配置中的对应设置，建议先备份当前配置。"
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
              className="border-destructive/35 text-destructive hover:bg-destructive/10 hover:text-destructive dark:border-destructive/35 dark:hover:bg-destructive/10"
              onClick={() => setConfirmRestoreOpen(true)}
            >
              恢复默认配置
            </Button>
          }
        />
      </SettingsSection>

      <URLConfigModal open={urlConfigModalOpen} onOpenChange={setUrlConfigModalOpen} />
      <TextConfigModal open={textConfigModalOpen} onOpenChange={setTextConfigModalOpen} />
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
