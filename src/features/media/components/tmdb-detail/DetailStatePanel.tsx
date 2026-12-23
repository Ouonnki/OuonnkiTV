import { Link, useNavigate } from 'react-router'
import { CircleAlert, VideoOff } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { ContentState } from '@/shared/components/common/ContentState'

interface DetailStateAction {
  label: string
  to?: string
  onClick?: () => void
  variant?: 'default' | 'secondary' | 'outline' | 'ghost'
}

interface DetailStatePanelProps {
  mode: 'error' | 'empty'
  title: string
  description: string
  primaryAction: DetailStateAction
  secondaryAction?: DetailStateAction
  compact?: boolean
}

export function DetailStatePanel({
  mode, title, description, primaryAction, secondaryAction, compact,
}: DetailStatePanelProps) {
  const renderAction = (action: DetailStateAction, variant: 'outline' | 'ghost') => (
    <Button variant={action.variant ?? variant} asChild={Boolean(action.to)} onClick={action.onClick}>
      {action.to ? <Link to={action.to}>{action.label}</Link> : action.label}
    </Button>
  )
  return (
    <ContentState
      icon={mode === 'error' ? CircleAlert : VideoOff}
      error={mode === 'error'}
      title={title}
      description={description}
      compact={compact}
    >
      {renderAction(primaryAction, 'outline')}
      {secondaryAction && renderAction(secondaryAction, 'ghost')}
    </ContentState>
  )
}

const DETAIL_ERROR_FALLBACK = '该条目可能已下线，或当前服务暂不可用。'

const isConfigError = (normalized: string) =>
    normalized.includes('401') ||
    normalized.includes('403') ||
    normalized.includes('unauthorized') ||
    normalized.includes('forbidden') ||
    normalized.includes('invalid api key') ||
    normalized.includes('authentication') ||
    normalized.includes('token 未配置')

const describeDetailError = (message: string) => {
  const normalized = message.toLowerCase()
  if (normalized.includes('404') || normalized.includes('not found')) {
    return '未找到该影视详情，条目可能已下线。'
  }
  if (normalized.includes('timeout') || normalized.includes('timed out')) {
    return '请求超时，请检查网络后重试。'
  }
  if (normalized.includes('abort')) {
    return '请求已取消，请稍后重试。'
  }
  if (
    normalized.includes('network') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('connection refused') ||
    normalized.includes('econnrefused') ||
    normalized.includes('load failed')
  ) {
    return '网络连接异常，请检查网络后重试。'
  }
  if (isConfigError(normalized)) {
    return 'TMDB API 配置无效或已过期，请在设置中检查 API Token。'
  }
  if (normalized.includes('429') || normalized.includes('rate limit')) {
    return '请求过于频繁，请稍后重试。'
  }
  return DETAIL_ERROR_FALLBACK
}

export function TmdbDetailFailure({ error, retry }: { error: string; retry: () => void }) {
  const normalized = error.toLowerCase()
  const missing = normalized.includes('404') || normalized.includes('not found')
  const navigate = useNavigate()
  const canGoBack = (window.history.state?.idx ?? 0) > 0
  const config = isConfigError(normalized)
  const search = { label: '返回搜索页', to: '/search?mode=tmdb' }
  return (
    <DetailStatePanel
      mode="error"
      title={missing ? '找不到影视详情' : config ? '请检查 TMDB 设置' : '影视详情加载失败'}
      description={describeDetailError(error)}
      primaryAction={missing ? search : config
        ? { label: '前往系统设置', to: '/settings/system' }
        : { label: '重试', onClick: retry }}
      secondaryAction={canGoBack
        ? { label: '回到上一页', onClick: () => navigate(-1) }
        : missing ? undefined : search}
    />
  )
}
