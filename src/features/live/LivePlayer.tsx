import { useEffect, useRef, useState } from 'react'
import type Hls from 'hls.js'
import { Button } from '@/shared/components/ui/button'
import { canManageLive } from './liveSettings'
import type { Channel } from './playlist'

export function LivePlayer({ channel, onPlayed }: { channel: Channel; onPlayed: () => void }) {
  const player = useRef<HTMLVideoElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [manual, setManual] = useState(false)

  useEffect(() => {
    const video = player.current
    if (!video || !canManageLive()) return
    let disposed = false
    let hls: Hls | undefined
    setError('')
    setManual(false)

    function fail(message: string) {
      if (disposed) return
      setError(message)
      hls?.destroy()
      hls = undefined
    }

    function play() {
      if (disposed || !video) return
      video.play().catch(reason => {
        if (disposed || reason.name === 'AbortError') return
        if (reason.name === 'NotAllowedError') setManual(true)
        else fail('无法播放此频道，请检查地址或媒体格式')
      })
    }

    async function connect() {
      if (!video) return
      const file = /\.(?:mp4|webm|ogg|mov|m4v)$/i.test(new URL(channel.url).pathname)
      if (file || video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = channel.url
        play()
        return
      }

      const Engine = (await import('hls.js/dist/hls.light.mjs')).default as typeof Hls
      if (disposed) return
      if (!Engine.isSupported()) {
        fail('此浏览器无法播放 HLS 直播，请更新浏览器或切换频道')
        return
      }
      hls = new Engine()
      hls.on(Engine.Events.ERROR, (_, data) => {
        if (data.fatal)
          fail(
            data.type === Engine.ErrorTypes.NETWORK_ERROR
              ? '频道加载失败，请检查网络、跨域设置或频道地址'
              : '频道解码失败，请更换浏览器或切换频道',
          )
      })
      hls.on(Engine.Events.MANIFEST_PARSED, play)
      hls.loadSource(channel.url)
      hls.attachMedia(video)
    }

    function onError() {
      fail('媒体加载失败，请检查网络、格式或切换频道')
    }
    video.addEventListener('error', onError)
    connect().catch(() => fail('直播播放器初始化失败，请重试'))
    return () => {
      disposed = true
      video.removeEventListener('error', onError)
      hls?.destroy()
      video.pause()
      video.removeAttribute('src')
      video.load()
    }
  }, [channel.url, attempt])

  return (
    <div className="space-y-2">
      <video
        ref={player}
        controls
        playsInline
        aria-label={`直播 · ${channel.name}`}
        className="aspect-video w-full rounded-lg bg-black"
        onPlaying={() => {
          setManual(false)
          setError('')
          onPlayed()
        }}
      />
      {manual && !error && (
        <p role="status" className="text-muted-foreground text-sm">
          请点击播放器中的播放按钮开始观看。
        </p>
      )}
      {error && (
        <div className="flex flex-wrap items-center justify-between gap-2" role="alert">
          <span className="text-muted-foreground text-sm">{error}</span>
          <Button size="sm" variant="outline" onClick={() => setAttempt(value => value + 1)}>
            重试直播
          </Button>
        </div>
      )}
    </div>
  )
}
