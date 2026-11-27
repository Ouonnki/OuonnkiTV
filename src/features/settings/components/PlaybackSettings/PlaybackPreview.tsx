import { useId, useState } from 'react'
import { Volume2, VolumeX } from 'lucide-react'
import { SettingsSection } from '../common'
import playbackPreview from '../../assets/playback-preview.jpg'

const duration = 30
const formatTime = (seconds: number) => `0:${String(seconds).padStart(2, '0')}`

export default function PlaybackPreview({ color, volume }: { color: string; volume: number }) {
  const progressId = useId()
  const [position, setPosition] = useState(12)
  const [muted, setMuted] = useState(false)
  const displayedVolume = muted ? 0 : Math.round(volume * 100)
  const VolumeIcon = displayedVolume === 0 ? VolumeX : Volume2

  return (
    <SettingsSection title="播放器预览" className="settings-playback-preview">
      <figure className="settings-film overflow-hidden rounded-lg">
        <div className="flex gap-2 px-4 py-3" aria-hidden="true">
          {Array.from({ length: 12 }, (_, index) => (
            <span key={index} className="settings-film-notch h-1.5 flex-1 rounded-sm" />
          ))}
        </div>
        <img
          src={playbackPreview}
          alt="山脚下的一座红顶小教堂"
          className="aspect-[25/12] w-full object-cover"
        />
        <figcaption className="space-y-1 px-4 pt-3 pb-2">
          <label htmlFor={progressId} className="sr-only">
            预览进度
          </label>
          <input
            id={progressId}
            type="range"
            min={0}
            max={duration}
            value={position}
            className="block h-7 w-full"
            style={{ accentColor: color }}
            onChange={event => setPosition(Number(event.target.value))}
          />
          <div className="flex items-center gap-2 text-xs sm:gap-3">
            <span className="settings-display text-base font-semibold whitespace-nowrap tabular-nums sm:text-lg">
              {formatTime(position)} / {formatTime(duration)}
            </span>
            <span className="ml-auto whitespace-nowrap text-[var(--settings-film-muted)]">
              静帧预览
            </span>
            <button
              type="button"
              aria-label="预览静音"
              aria-pressed={muted}
              className="flex min-h-11 items-center gap-1 rounded-md px-1.5 text-[var(--settings-film-muted)] hover:bg-[var(--settings-film-field)] sm:gap-2 sm:px-2"
              onClick={() => setMuted(previous => !previous)}
            >
              <VolumeIcon aria-hidden="true" className="size-4 shrink-0" />
              <span className="w-8 text-right tabular-nums">{displayedVolume}%</span>
            </button>
          </div>
        </figcaption>
      </figure>
      <p className="text-muted-foreground text-xs leading-5">
        拖动进度或调整主题色、默认音量，查看控件效果。
      </p>
    </SettingsSection>
  )
}
