import { useRef, useState } from 'react'
import { useApiStore } from '@/shared/store/apiStore'
import { useSettingStore } from '@/shared/store/settingStore'
import { useSubscriptionStore } from '@/shared/store/subscriptionStore'
import { exportBackup } from '@/shared/backup/export'
import { parseBackup, type BackupScope, type PersonalBackup } from '@/shared/backup/schema'
import { toast } from 'sonner'
import dayjs from 'dayjs'

export const usePersonalConfig = () => {
  const [preview, setPreview] = useState<PersonalBackup | null>(null)
  const generation = useRef(0)

  const exportConfig = (scopes: BackupScope[], includeCredentials: boolean) => {
    try {
      const config = exportBackup(scopes, includeCredentials)
      const data = JSON.stringify(config, null, 2)
      const blob = new Blob([data], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `ouonnki-tv-config-${dayjs().format('YYYY-MM-DD-HH-mm')}.json`
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(url)
      toast.success('配置导出成功')
    } catch {
      toast.error('配置导出失败，请检查备份范围和数据格式')
    }
  }

  const exportConfigToText = async (scopes: BackupScope[], includeCredentials: boolean) => {
    try {
      const config = exportBackup(scopes, includeCredentials)
      await navigator.clipboard.writeText(JSON.stringify(config, null, 2))
      toast.success('配置已复制到剪贴板')
    } catch {
      toast.error('复制失败，请检查剪贴板权限或下载文件')
    }
  }

  const prepareImport = async (load: () => Promise<unknown>) => {
    const request = ++generation.current
    try {
      const incoming = parseBackup(await load())
      if (generation.current !== request) return false
      setPreview(incoming)
      return true
    } catch (error) {
      if (generation.current === request) {
        toast.error(
          error instanceof Error && error.message.startsWith('备份格式')
            ? error.message
            : '无法读取备份，请检查文件格式或网络连接',
        )
      }
      return false
    }
  }

  const importConfig = (file: File) => prepareImport(async () => JSON.parse(await file.text()))
  const importConfigFromText = (text: string) => prepareImport(async () => JSON.parse(text))
  const importConfigFromURL = (url: string) =>
    prepareImport(async () => {
      const response = await fetch(url, { credentials: 'omit' })
      if (!response.ok) throw new Error('读取失败')
      return response.json()
    })

  const dismissPreview = () => {
    generation.current++
    setPreview(null)
  }

  const restoreDefault = async () => {
    try {
      useSettingStore.getState().resetSettings()
      await useApiStore.getState().resetVideoSources()
      const subscriptionStore = useSubscriptionStore.getState()
      subscriptionStore.clearSubscriptions()
      await subscriptionStore.initializeEnvSubscriptions()
      toast.success('已恢复默认配置')
    } catch {
      toast.error('恢复默认配置失败')
    }
  }

  return {
    preview,
    dismissPreview,
    cancelPendingImport: () => {
      generation.current++
    },
    exportConfig,
    exportConfigToText,
    importConfig,
    importConfigFromText,
    importConfigFromURL,
    restoreDefault,
  }
}
