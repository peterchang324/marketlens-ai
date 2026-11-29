import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, join, resolve } from 'node:path'
import { chromium } from 'playwright'

const deployed = process.env.MARKETLENS_TEST_URL
const base = deployed || 'https://marketlens-preview.test/'
let browser
try {
  browser=await chromium.launch({executablePath:process.env.MARKETLENS_CHROME||undefined})
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  if(!deployed) {
    const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'}
    const output=resolve('dist')
    await page.route(base+'**', async route=>{
      const pathname=new URL(route.request().url()).pathname
      const file=resolve(output,'.'+(pathname==='/'?'/index.html':pathname))
      if (!file.startsWith(output+'/')) { await route.abort(); return }
      try { await route.fulfill({contentType:types[extname(file)]||'application/octet-stream',body:await readFile(file)}) }
      catch { await route.fulfill({status:404,body:'File unavailable'}) }
    })
  }
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  const dataResponse=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/data/market.json')&&response.ok())
  await page.goto(base)
  const data=await (await dataResponse).json()
  await page.getByRole('heading',{name:'美國市場總覽'}).waitFor()
  await page.getByRole('heading',{name:'美國公債殖利率'}).waitFor()
  const noOverflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  await noOverflow()
  const dir=process.env.MARKETLENS_SCREENSHOTS||await mkdtemp(join(tmpdir(),'marketlens-'))
  await mkdir(dir,{recursive:true})
  await page.screenshot({path:join(dir,'desktop-dark.png'),animations:'disabled'})
  await page.getByRole('button',{name:'切換深淺模式'}).click()
  await page.waitForFunction(()=>document.documentElement.dataset.theme==='light')
  await page.screenshot({path:join(dir,'desktop-light.png'),animations:'disabled'})
  await page.getByRole('button',{name:'切換英文'}).click()
  await page.getByRole('heading',{name:'U.S. market overview'}).waitFor()
  await page.getByRole('button',{name:'60D',exact:true}).click()
  await page.getByText('View data table',{exact:true}).click()
  const chartDates=await page.locator('.chart-table tbody th').allTextContents()
  assert.ok(chartDates.length>1)
  const edges=await page.locator('.chart-gridline').nth(2).evaluate(line=>{
    const matrix=line.getScreenCTM()
    return [line.x1.baseVal.value,line.x2.baseVal.value].map(x=>{
      const point=new DOMPoint(x,line.y1.baseVal.value).matrixTransform(matrix)
      return {x:point.x,y:point.y}
    })
  })
  for(const [edge,date] of [[edges[0],chartDates.at(-1)],[edges[1],chartDates[0]]]){
    await page.mouse.move(edge.x,edge.y)
    await page.locator('.chart-tooltip time[datetime="'+date+'"]').waitFor()
  }
  await page.getByRole('button',{name:'14D',exact:true}).click()
  assert.equal(await page.getByRole('button',{name:'14D',exact:true}).getAttribute('aria-pressed'),'true')
  await page.getByRole('button',{name:'30Y',exact:true}).click()
  assert.equal(await page.getByRole('button',{name:'30Y',exact:true}).getAttribute('aria-pressed'),'true')
  const search=page.getByRole('textbox',{name:'Search market events'})
  await search.fill('NVDA')
  await search.press('Enter')
  await page.getByRole('heading',{name:'Search results'}).waitFor()
  assert.equal(new URL(page.url()).hash,'#timeline?q=NVDA')
  await page.reload()
  await page.getByRole('heading',{name:'Search results'}).waitFor()
  assert.equal(await search.inputValue(),'NVDA')
  await page.getByRole('button',{name:'90D',exact:true}).click()
  const nvda=page.locator('summary').filter({hasText:'NVIDIA'})
  if(await nvda.count()){
    await nvda.first().click()
    await page.getByRole('link',{name:/^(NVIDIA|SEC EDGAR) · Original release$/}).first().waitFor()
  }
  await page.locator('.sidebar nav a[href="#timeline"]').click()
  const treasuryDates=new Set(data.treasury.map(row=>row[0]))
  const matchedEvent=data.events.find(event=>treasuryDates.has(event.date))
  const lastDay=matchedEvent?.date??data.treasury.at(-1)[0]
  const firstDay=new Date(Date.parse(lastDay)-50*86400000).toISOString().slice(0,10)
  const within=record=>record.date>=firstDay&&record.date<=lastDay
  const expectedEvents=data.events.filter(within)
  const observations=data.treasury.filter(row=>within({date:row[0]})&&typeof row[2]==='number')
  await page.getByRole('button',{name:'Custom',exact:true}).click()
  await page.getByLabel('From',{exact:true}).fill(firstDay)
  await page.getByLabel('To',{exact:true}).fill(lastDay)
  await page.getByText(firstDay+' – '+lastDay+' · '+observations.length+' 10-year Treasury observations',{exact:true}).waitFor()
  await page.getByRole('button',{name:'Table',exact:true}).click()
  assert.equal(await page.locator('.event-table tbody tr').count(),expectedEvents.length)
  if(matchedEvent) {
    const marker=page.locator(`[role="button"][data-release-date="${lastDay}"]`)
    assert.equal(await marker.count(),1)
    await marker.focus()
    await marker.press('Enter')
    assert.equal(await marker.getAttribute('aria-pressed'),'true')
    await page.locator('.marker-list').getByRole('link',{name:new RegExp(lastDay)}).first().waitFor()
  }
  await page.getByLabel('From',{exact:true}).fill(new Date(Date.parse(lastDay)+86400000).toISOString().slice(0,10))
  await page.getByRole('alert').getByText('Check the start and end dates').waitFor()
  await page.locator('.sidebar nav a[href="#brief"]').click()
  const [brief]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download brief as Markdown'}).click()])
  assert.match(brief.suggestedFilename(),/^marketlens-.*-en\.md$/)
  assert.match(await readFile(await brief.path(),'utf8'),/Treasury/)
  await page.locator('.sidebar a[href="#watchlist"]').click()
  await page.getByRole('textbox',{name:'Ticker or topic'}).fill('CPI')
  await page.getByRole('button',{name:'Add',exact:true}).click()
  await page.getByRole('button',{name:'Remove CPI'}).waitFor()
  await page.reload()
  await page.getByRole('button',{name:'Remove CPI'}).click()
  assert.equal(await page.getByRole('button',{name:'Remove CPI'}).count(),0)
  await page.evaluate(()=>localStorage.setItem('ml-watch','null'))
  await page.reload()
  await page.getByRole('button',{name:'Remove NVDA'}).waitFor()
  await page.locator('.sidebar nav a[href="#overview"]').click()
  await page.getByRole('button',{name:'Toggle light or dark mode'}).click()
  await page.getByRole('button',{name:'Switch to Traditional Chinese'}).click()
  for(const width of [1920,1024,768,430,390,320]){
    await page.setViewportSize({width,height:844})
    await noOverflow()
    if(width===390)await page.screenshot({path:join(dir,'mobile-dark.png'),animations:'disabled'})
  }
  await page.getByRole('button',{name:'開啟選單'}).click()
  const closeDrawer=page.getByRole('button',{name:'關閉選單'})
  await closeDrawer.waitFor()
  assert.equal(await closeDrawer.evaluate(element=>element===document.activeElement),true)
  await page.keyboard.press('Escape')
  await closeDrawer.waitFor({state:'detached'})
  assert.equal(await page.getByRole('button',{name:'開啟選單'}).evaluate(element=>element===document.activeElement),true)
  await page.getByRole('button',{name:'開啟選單'}).click()
  await page.locator('.sidebar a[href="#settings"]').click()
  await page.getByRole('heading',{name:'顯示偏好'}).waitFor()
  await page.getByLabel('日曆時區').selectOption('Asia/Taipei')
  await page.locator('.mobile-nav a[href="#calendar"]').click()
  await page.getByText('Taipei',{exact:true}).waitFor()
  assert.deepEqual(errors,[])
  console.log('Browser workflows passed at 1920, 1440, 1024, 768, 430, 390 and 320 px. Screenshots: '+dir)
} finally {
  await browser?.close()
}
