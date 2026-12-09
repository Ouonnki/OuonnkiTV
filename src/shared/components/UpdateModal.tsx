import { APP_VERSION, RELEASES, useUpdateStore } from '@/shared/store/updateStore'
import { ChangelogDialog } from './changelog'

/** 发布说明弹窗：开关在 updateStore 的 changelogOpen，关闭时记录已看版本 */
export default function UpdateModal() {
  const { changelogOpen, markSeen, setChangelogOpen } = useUpdateStore()

  // 关闭（含点击遮罩/ESC）时标记当前运行版本已看
  const handleClose = () => {
    markSeen(APP_VERSION)
    setChangelogOpen(false)
  }

  if (RELEASES.length === 0) return null

  return <ChangelogDialog isOpen={changelogOpen} onClose={handleClose} versions={RELEASES} />
}
