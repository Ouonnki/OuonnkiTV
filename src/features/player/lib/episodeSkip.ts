import { accountKey } from '@/shared/lib/household'
export interface EpisodeSkipRule {
  duration: number
  intro: number
  outro: number
}

const prefix = accountKey('ouonnki-tv-episode-skip:v1:')

function validRule(rule: EpisodeSkipRule) {
  const { duration, intro, outro } = rule
  return (
    [duration, intro, outro].every(Number.isFinite) &&
    intro >= 0 &&
    outro >= 0 &&
    intro + outro > 0 &&
    intro + outro < duration
  )
}

export function loadSkipRule(key: string): EpisodeSkipRule | null {
  try {
    const stored = localStorage.getItem(prefix + key)
    if (!stored) return null
    const value = JSON.parse(stored)
    return value && validRule(value) ? value : null
  } catch {
    return null
  }
}

export function saveSkipRule(key: string, rule: EpisodeSkipRule | null) {
  try {
    if (rule) {
      if (!validRule(rule)) return false
      localStorage.setItem(prefix + key, JSON.stringify(rule))
    } else {
      localStorage.removeItem(prefix + key)
    }
    return true
  } catch {
    return false
  }
}

/** 最多允许 10% 的时长差，长剧集的容差上限为两分钟。 */
export function fitsDuration(rule: EpisodeSkipRule, duration: number) {
  return (
    Number.isFinite(duration) &&
    Math.abs(rule.duration - duration) <= Math.min(rule.duration * 0.1, 120) &&
    rule.intro + rule.outro < duration
  )
}

export function markSkipPoint(
  rule: EpisodeSkipRule | null,
  point: 'intro' | 'outro',
  time: number,
  duration: number,
): EpisodeSkipRule | null {
  if (rule && !fitsDuration(rule, duration)) return null
  const seconds = Math.round(point === 'intro' ? time : duration - time)
  if (seconds <= 0 || seconds >= duration) return null
  const next = { intro: 0, outro: 0, ...rule, duration, [point]: seconds }
  return validRule(next) ? next : null
}

export function listenForSkips(
  video: HTMLVideoElement,
  rule: EpisodeSkipRule,
  autoNext: boolean,
  notify: (message: string) => void,
) {
  let checkedIntro = false
  let skippedOutro = false
  const check = () => {
    const { currentTime, duration } = video
    if (video.paused || video.seeking || video.ended || !fitsDuration(rule, duration)) return
    // 仅在本集开始播放时检查一次。用户随后主动回看开头时不再跳过。
    if (!checkedIntro) {
      checkedIntro = true
      if (currentTime < rule.intro) {
        video.currentTime = rule.intro
        notify('已跳过片头')
        return
      }
    }
    if (
      !skippedOutro &&
      rule.outro > 0 &&
      currentTime >= duration - rule.outro &&
      currentTime < duration
    ) {
      skippedOutro = true
      // 只定位到本集结尾。自动下一集由播放器现有的 ended 处理器决定。
      if (!autoNext) video.pause()
      video.currentTime = duration
      notify('已跳过片尾')
    }
  }
  video.addEventListener('playing', check)
  video.addEventListener('timeupdate', check)
  return () => {
    video.removeEventListener('playing', check)
    video.removeEventListener('timeupdate', check)
  }
}
