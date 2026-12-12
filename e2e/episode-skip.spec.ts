import { expect, test, type Page } from '@playwright/test'
import {
  cmsVod,
  expectNoDocumentOverflow,
  mockCmsApi,
  seedLocalStorage,
  SOURCE_BASE,
} from './helpers'

// 8 kHz 单声道静音 WAV，使用浏览器真实的时间、定位和结束事件，无需外部媒体。
function silentMedia(seconds: number) {
  const rate = 8000
  const bytes = rate * seconds
  const wav = Buffer.alloc(44 + bytes, 128)
  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + bytes, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate, 28)
  wav.writeUInt16LE(1, 32)
  wav.writeUInt16LE(8, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(bytes, 40)
  return wav
}

async function prepareSkip(page: Page, autoNext = false) {
  await page.addInitScript(enabled => {
    Object.assign(globalThis, {
      __OKI_RUNTIME_CONFIG__: {
        OKI_TMDB_API_TOKEN: '',
        OKI_INITIAL_VIDEO_SOURCES: '',
        OKI_UPDATE_MANIFEST_URL: '',
        OKI_DISABLE_ANALYTICS: 'true',
        OKI_INITIAL_CONFIG: JSON.stringify({
          settings: {
            network: { isProxyEnabled: false },
            playback: { isAutoPlayEnabled: enabled, isViewingHistoryEnabled: false },
          },
        }),
      },
    })
  }, autoNext)
  await seedLocalStorage(page, 'ouonnki-tv-api-store', {
    version: 6,
    state: { videoAPIs: [{ id: 'test', name: '测试源', isEnabled: true, url: SOURCE_BASE }] },
  })
  await mockCmsApi(page, () => [
    cmsVod({
      vod_id: '17',
      vod_name: '测试剧集',
      type_name: '电视剧',
      vod_play_url: [1, 2, 3].map(n => `第${n}集$https://media.example/${n}.wav`).join('#'),
    }),
  ])
  await page.route('https://media.example/*.wav', route => {
    const data = silentMedia(route.request().url().endsWith('/3.wav') ? 90 : 60)
    const range = /^bytes=(\d+)-(\d*)/.exec(route.request().headers().range ?? '')
    const start = Number(range?.[1] || 0)
    const end = Number(range?.[2] || data.length - 1)
    return route.fulfill({
      status: range ? 206 : 200,
      contentType: 'audio/wav',
      headers: {
        'access-control-allow-origin': '*',
        'accept-ranges': 'bytes',
        ...(range ? { 'content-range': `bytes ${start}-${end}/${data.length}` } : {}),
      },
      body: data.subarray(start, end + 1),
    })
  })
  await page.goto('/play/cms/test/17')
  await expect(page.getByRole('button', { name: '片头片尾', exact: true })).toBeEnabled({
    timeout: 15_000,
  })
  await expect.poll(() => page.evaluate(() => document.querySelector('video')?.duration)).toBe(60)
}

async function position(page: Page, time: number, play = false) {
  await page.evaluate(
    async ({ time, play }) => {
      const video = document.querySelector('video')!
      video.pause()
      video.muted = true
      video.currentTime = time
      if (play) await video.play()
    },
    { time, play },
  )
}

const currentTime = (page: Page) =>
  page.evaluate(() => document.querySelector('video')?.currentTime)

async function openSkip(page: Page) {
  await page.getByRole('button', { name: '片头片尾', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '跳过片头片尾' })
  await expect(dialog).toBeVisible()
  return dialog
}

async function mark(page: Page, time: number, name: string, value: string) {
  await position(page, time)
  await expect.poll(() => currentTime(page)).toBe(time)
  const dialog = await openSkip(page)
  await expect(dialog.getByRole('button', { name })).toBeEnabled()
  await dialog.getByRole('button', { name }).click()
  await expect(dialog.getByText(value, { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: '完成' }).click()
  await expect(dialog).toBeHidden()
}

test('片头片尾：标记后跨集生效，临时停用只影响本集，关闭连播时留在当前集', async ({ page }) => {
  await prepareSkip(page)
  await mark(page, 8, '标记片头', '0:08')
  await mark(page, 50, '标记片尾', '0:10')
  const dialog = await openSkip(page)
  await dialog.getByRole('switch', { name: '本集暂不跳过' }).click()
  await expectNoDocumentOverflow(page)
  await dialog.getByRole('button', { name: '完成' }).click()
  await position(page, 1, true)
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1.3)
  expect(await currentTime(page)).toBeLessThan(8)

  await page.getByRole('button', { name: '切换到第2集' }).click()
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')?.currentSrc))
    .toContain('/2.wav')
  await expect.poll(() => page.evaluate(() => document.querySelector('video')?.duration)).toBe(60)
  await position(page, 1, true)
  await expect.poll(() => currentTime(page)).toBeGreaterThanOrEqual(8)
  await position(page, 51, true)
  await expect.poll(() => currentTime(page)).toBe(60)
  await expect(page.getByRole('button', { name: '切换到第2集' })).toHaveAttribute(
    'aria-current',
    'true',
  )
  await expect(page).toHaveURL(/[?&]ep=1(?:&|$)/)
})

test('片头片尾：时长不符时暂停套用，清除后刷新不再显示旧规则', async ({ page }) => {
  await prepareSkip(page)
  await mark(page, 8, '标记片头', '0:08')
  await page.getByRole('button', { name: '切换到第3集' }).click()
  await expect.poll(() => page.evaluate(() => document.querySelector('video')?.duration)).toBe(90)
  await position(page, 1, true)
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1.3)
  expect(await currentTime(page)).toBeLessThan(8)
  const dialog = await openSkip(page)
  await expect(dialog).toContainText('已暂停跳过')
  await dialog.getByRole('button', { name: '清除规则' }).click()
  await expect(dialog.getByText('未标记')).toHaveCount(2)
  await page.reload()
  await openSkip(page)
  await expect(dialog.getByRole('button', { name: '清除规则' })).toBeDisabled()
})

test('片头片尾：允许自动连播时跳过片尾后通过播放器进入下一集', async ({ page }) => {
  await prepareSkip(page, true)
  await mark(page, 50, '标记片尾', '0:10')
  await position(page, 51, true)
  await expect(page).toHaveURL(/[?&]ep=1(?:&|$)/)
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')?.currentSrc))
    .toContain('/2.wav')
})
