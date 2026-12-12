globalThis.__OKI_RUNTIME_CONFIG__ = globalThis.__OKI_RUNTIME_CONFIG__ || {}

// 只在这个预览版本的测试台明确开启后提供演示源，使用真实 CMS / 媒体请求。
;(function () {
  try {
    if (localStorage.getItem('oki-preview-enabled') !== '1') return
  } catch (_) { return }
  var config = globalThis.__OKI_RUNTIME_CONFIG__
  var base = location.origin + '/try/'
  config.OKI_DISABLE_ANALYTICS = 'true'
  config.OKI_INITIAL_VIDEO_SOURCES = JSON.stringify(['a','b','c','d'].map(function (id) {
    return { id: 'demo-' + id, name: '测试源 ' + id.toUpperCase(), isEnabled: true,
      url: base + id + '/api.php/provide/vod', timeout: 10000, retry: 0 }
  }))
  config.OKI_INITIAL_CONFIG = JSON.stringify({
    settings: { network: { isProxyEnabled: false }, system: { tmdbEnabled: false } }
  })
  window.addEventListener('storage', function (event) {
    if (event.key !== 'oki-preview-interrupt' || !location.pathname.startsWith('/play/')) return
    var video = document.querySelector('#player video')
    if (!video || !video.currentSrc.startsWith(base + 'media/') || video.currentTime <= 0) return
    var url = video.currentSrc
    function fail(target) {
      target.dispatchEvent(new CustomEvent('hls-fatal-error', { detail: { type: 'networkError' } }))
    }
    fail(video)
    // 第二次事件仅送到同一路径、同一演示文件的重试实例。
    var stopAt = Date.now() + 5500
    var poll = setInterval(function () {
      var next = document.querySelector('#player video')
      if (Date.now() > stopAt) { clearInterval(poll); return }
      if (next && next !== video && next.currentSrc === url && next.readyState >= 1) {
        clearInterval(poll)
        fail(next)
      }
    }, 100)
  })
})()
