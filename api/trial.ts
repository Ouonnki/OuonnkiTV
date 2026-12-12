// 仅供 Preview 同源手测。样本只包含自制的计时画面，不访问外部源和数据库。
interface Request {
  url?: string
  method?: string
  headers: { host?: string; cookie?: string }
  query?: Record<string, string | string[]>
}
interface Response {
  setHeader(key: string, value: string): void
  status(code: number): Response
  end(body?: string): void
}

const catalog = [
  '测试剧 第一季', '倒序测试 第一季', '缺集测试 第一季', '诊断测试 第一季',
  '追更测试 第一季', '状态测试 第一季', '样片', '样片', '订阅剧 第一季',
]
const categories = [{ type_id: 1, type_name: '电视剧' }, { type_id: 2, type_name: '电影' }]
const xmlTime = (ms: number) => new Date(ms).toISOString().slice(0,19).replace(/\D/g,'') + ' +0000'

export default function trial(req: Request, res: Response) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0')
  res.setHeader('Vary', 'Cookie')
  const host = req.headers.host || ''
  if (process.env.VERCEL_ENV === 'production' || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return res.status(404).end()
  if (!['GET','HEAD'].includes(req.method || '')) return res.status(405).end()
  const base = (/^(?:localhost|127\.0\.0\.1):/.test(host) ? 'http://' : 'https://') + host
  const url = new URL(req.url || '/', base)
  const param = (key: string) => url.searchParams.get(key) || String(req.query?.[key] || '')
  const kind = param('fixture') || url.pathname.split('/')[2]
  const cookies = new URLSearchParams((req.headers.cookie || '').split(/;\s*/).filter(item=>item.startsWith('oki_')).join('&'))
  const data = (body: unknown, code = 200) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.status(code).end(JSON.stringify(body))
  }
  const address = (id: string) => base + '/try/' + id + '/api.php/provide/vod'
  if (kind === 'subscription.json') {
    const order = cookies.get('oki_order')
    return data([...(order === 'b' ? 'b' : order === 'ba' ? 'ba' : 'ab')].map(id => ({
      id: 'demo-feed-' + id, name: '订阅 ' + id.toUpperCase(), url: address('sub-' + id), retry: 0, timeout: 8000,
    })))
  }
  if (kind === 'import.json') return data({
    api_site: {
      'demo-extra': { name: '导入示例', api: address('extra') },
      'demo-a': { name: '重复标识', api: address('a') },
      'demo-incomplete': { name: '缺少接口地址' },
    },
    sites: [{ name: '非点播格式', key: 'demo-other', api: base + '/try/channels.m3u', type: 3 }],
  })
  if (kind === 'channels.m3u') {
    res.setHeader('Content-Type','text/plain; charset=utf-8')
    return res.end('#EXTM3U\n#EXTINF:-1 tvg-id="a" group-title="演示一",测试频道 A\n' + base + '/try/media/a1.mp4\n#EXTINF:-1 tvg-id="b" group-title="演示二",测试频道 B\n' + base + '/try/media/b2.mp4\n#EXTINF:-1 group-title="异常",失效频道\n' + base + '/try/missing.m3u8\n')
  }
  if (kind === 'guide.xml') {
    res.setHeader('Content-Type','application/xml; charset=utf-8')
    const now = Date.now()
    return res.end('<?xml version="1.0" encoding="UTF-8"?><tv>' + ['a','b'].map(id =>
      [-1,1].map(n => '<programme channel="'+id+'" start="'+xmlTime(now+3600000*n)+'" stop="'+xmlTime(now+3600000*(n+2))+'"><title>测试频道 '+id.toUpperCase()+(n<0?' 当前节目':' 下个节目')+'</title></programme>').join('')
    ).join('') + '</tv>')
  }
  const diag = cookies.get('oki_diag')
  if (kind === 'diag.mp4') {
    if (diag === 'media') return res.status(503).end()
    res.setHeader('Location', '/try/media/a1.mp4')
    return res.status(307).end()
  }
  if (kind === 'missing.m3u8') return res.status(404).end()
  if (!['a','b','c','d','extra','sub-a','sub-b'].includes(kind)) return res.status(404).end()
  const query = param('wd').trim()
  const ids = param('ids')
  const feed = kind.startsWith('sub-')
  const b = kind === 'b' || kind === 'sub-b'
  const key = b ? 'b' : 'a'
  const isStatus = query.includes('状态测试')
  if (isStatus && (kind === 'c' || kind === 'd') && cookies.get('oki_status') !== 'ok') {
    return data({error:'模拟请求异常'},kind === 'c' ? 503 : 504)
  }
  if (kind === 'a' && ((diag === 'search' && query.includes('诊断测试')) || (diag === 'detail' && ids === '104'))) {
    return data({error:'模拟诊断失败'},503)
  }
  const list = catalog.map((title,i) => {
    const number = i+1
    const movie = number === 7 || number === 8
    const id = String((b?200:100)+number)
    if (ids && ids !== id) return null
    if (!ids && feed !== (number === 9)) return null
    if ((kind === 'c' || kind === 'd') && (number !== 6 || (!ids && !isStatus))) return null
    if (number === 6 && b) return null
    if (query && !title.includes(query)) return null
    if (param('t') && param('t') !== (movie?'2':'1')) return null
    const order = movie ? [1] : number === 2 && b ? [3,2,1] :
      number === 5 && cookies.get('oki_count') !== '3' ? [1,2] : [1,2,3]
    const lines = order.map(n=>{
      let media = base + '/try/media/' + key + n + '.mp4'
      if (number === 3 && b && n === 2) media = 'invalid'
      if (kind === 'a' && number === 4 && n === 1) media = base + '/try/diag.mp4'
      return (movie ? '正片' : '第0' + n + '集') + '$' + media
    })
    return {
      vod_id:id, vod_name:title, vod_year:number===8?'2022':'2026',
      type_name:movie?'电影':'电视剧', vod_pic:base+'/try/poster-'+number+'.svg',
      vod_content:'Preview 本地合成样片，每集约 25 秒，无声。画面会标出来源和集数。',
      vod_remarks:movie?'正片':'更新至第'+order.length+'集',
      vod_play_from:'mp4', vod_play_url:lines.join('#'),
    }
  }).filter(Boolean)
  return data({code:1,class:categories,page:1,pagecount:1,limit:24,total:list.length,list})
}
