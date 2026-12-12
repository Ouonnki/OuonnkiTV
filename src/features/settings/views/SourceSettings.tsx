import VideoSource from '../components/VideoSource'
import { isMember } from '@/shared/lib/household'
import { useApiStore } from '@/shared/store/apiStore'
import { SettingsPageShell, SettingsSection, SettingsItem, SettingsSwitch } from '../components/common'

function AssignedSources() {
  const { videoAPIs, setApiEnabled } = useApiStore()
  return (
    <SettingsPageShell title="视频源" description="管理员分配的源可以单独启用或停用。">
      <SettingsSection title="已授权的视频源">
        {videoAPIs.length === 0 && <p className="text-muted-foreground text-sm">尚未分配视频源，请联系管理员。</p>}
        {videoAPIs.map(source => (
          <SettingsItem
            key={source.id}
            title={source.name}
            control={<SettingsSwitch checked={source.isEnabled} onCheckedChange={v => setApiEnabled(source.id, v)} />}
          />
        ))}
      </SettingsSection>
    </SettingsPageShell>
  )
}

/**
 * SourceSettings - 视频源管理设置页
 */
export default function SourceSettings() {
  return isMember() ? <AssignedSources /> : <VideoSource />
}
