(() => {
  'use strict'
  const one = selector => document.querySelector(selector)
  const all = selector => Array.from(document.querySelectorAll(selector))
  const checks = all('[data-item]')
  const key = 'oki-preview-checks-v1'
  let view = 'all'
  let pending = false
  let timer
  const tell = text => {
    const toast = one('#toast')
    toast.textContent = text
    toast.classList.add('show')
    clearTimeout(timer)
    timer = setTimeout(() => toast.classList.remove('show'), 3000)
  }
  function showEnabled() {
    try {
      if (localStorage.getItem('oki-preview-enabled') === '1') {
        one('#enabled').textContent = '已启用 · 此浏览器'
        one('#activate').innerHTML = '打开测试剧 <span>↗</span>'
      }
    } catch {}
  }
  one('#activate').addEventListener('click', event => {
    try {
      localStorage.setItem('oki-preview-enabled', '1')
      showEnabled()
    } catch {
      event.preventDefault()
      tell('请允许此站点使用浏览器本地存储')
    }
  })
  showEnabled()
  const fast = ['05', '06', '01', '09', '12', '14']
  const sections = all('[data-stage]')
  function update() {
    const done = checks.filter(input => input.checked).length
    one('#count').textContent = done + ' / 22 通过'
    one('progress').value = done
    one('#pending').setAttribute('aria-pressed', String(pending))
    all('[data-filter]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.filter === view)))
    let visible = 0
    const ordered = sections.slice()
    if (view === 'fast') ordered.unshift(ordered.splice(1, 1)[0])
    ordered.forEach((section, i) => {
      section.style.order = i
      const enabled = ['all', 'fast', section.dataset.stage].includes(view)
      const items = Array.from(section.querySelectorAll('[data-item]'))
        .filter(input => view !== 'fast' || fast.includes(input.dataset.item))
      section.querySelector('h2 small').textContent = items.filter(input => input.checked).length + ' / ' + items.length
      section.querySelectorAll('[data-item]').forEach(input => {
        const row = input.closest('.case')
        row.classList.toggle('done', input.checked)
        row.hidden = !enabled || !items.includes(input) || (pending && input.checked)
      })
      section.hidden = !section.querySelector('.case:not([hidden])')
      if (!section.hidden) visible++
    })
    one('#empty').hidden = visible > 0
    one('#reset').disabled = done === 0
  }
  function save() {
    try { localStorage.setItem(key, JSON.stringify(checks.filter(c => c.checked).map(c => c.dataset.item))) }
    catch { tell('勾选仅在本页生效，浏览器未允许保存') }
    update()
  }
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(saved)) checks.forEach(input => input.checked = saved.includes(input.dataset.item))
  } catch {}
  checks.forEach(input => input.addEventListener('change', save))
  one('#pending').onclick = () => {
    pending = !pending
    update()
  }
  all('[data-filter]').forEach(button => button.onclick = () => {
    view = button.dataset.filter
    update()
    const first = one('.group:not([hidden]) .case:not([hidden]) details')
    if (first && !one('.group:not([hidden]) .case:not([hidden]) details[open]')) first.open = true
  })
  one('#reset').onclick = () => {
    if (!confirm('仅清除本浏览器的测试勾选记录，保留应用数据和测试条件。继续吗？')) return
    checks.forEach(input => input.checked = false)
    save()
  }
  update()

  const extras = {
    feed: '[data-control="order"], [data-resource="feed"]',
    status: '[data-control="status"]',
    diag: '[data-control="diag"]',
    count: '[data-control="count"]',
    interrupt: '[data-interrupt]',
    import: '[data-resource="import"]',
    live: '[data-resource="live"]',
  }
  all('[data-tools]').forEach(box => {
    all('aside ' + extras[box.dataset.tools].replace(', ', ', aside ')).forEach(item => box.appendChild(item.cloneNode(true)))
  })
  const read = key => {
    try {
      const pair = document.cookie.split(/;\s*/).find(item => item.startsWith(key + '='))
      return pair && pair.slice(key.length + 1)
    } catch { return null }
  }
  function showCookies() {
    all('[data-control]').forEach(group => {
      const buttons = Array.from(group.querySelectorAll('[data-cookie]'))
      const stored = read(buttons[0].dataset.cookie)
      buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(stored ? stored === button.dataset.value : index === 0)))
    })
  }
  all('[data-cookie]').forEach(button => button.onclick = () => {
    const { cookie, value } = button.dataset
    try { document.cookie = cookie + '=' + value + '; Path=/; SameSite=Lax' } catch {}
    showCookies()
    if (read(cookie) !== value) tell('切换失败，请允许本站使用 Cookie')
    else tell(button.textContent + (cookie === 'oki_order' ? ' · 请回应用刷新订阅' : ' · 请回应用重试'))
  })
  showCookies()
  window.addEventListener('focus', showCookies)
  all('[data-interrupt]').forEach(button => button.onclick = () => {
    try {
      localStorage.setItem('oki-preview-interrupt', String(Date.now()))
      tell('已发送模拟断流信号，请查看另一标签页的播放器')
    } catch { tell('请允许本站使用本地存储') }
  })
  all('[data-copy]').forEach(button => button.onclick = async () => {
    const url = location.origin + button.dataset.copy
    try {
      await navigator.clipboard.writeText(url)
      tell('已复制 ' + button.dataset.copy)
    } catch {
      const field = one('#address')
      field.value = url
      one('#fallback').showModal()
      field.select()
    }
  })
  one('#close').onclick = () => one('#fallback').close()
  if (/^#case-\d\d$/.test(location.hash)) {
    const detail = one(location.hash + ' details')
    if (detail) {
      detail.open = true
      detail.closest('article').scrollIntoView()
    }
  }
})()
