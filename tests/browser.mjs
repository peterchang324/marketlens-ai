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
  await page.goto(base)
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
  await page.getByRole('button',{name:'14D',exact:true}).click()
  assert.equal(await page.getByRole('button',{name:'14D',exact:true}).getAttribute('aria-pressed'),'true')
  await page.getByRole('button',{name:'30Y',exact:true}).click()
  assert.equal(await page.getByRole('button',{name:'30Y',exact:true}).getAttribute('aria-pressed'),'true')
  const search=page.getByRole('textbox',{name:'Search market events'})
  await search.fill('NVDA')
  await search.press('Enter')
  await page.getByRole('heading',{name:'Search results'}).waitFor()
  await page.getByRole('button',{name:'90D',exact:true}).click()
  const nvda=page.locator('summary').filter({hasText:'NVIDIA'})
  if(await nvda.count()){
    await nvda.click()
    await page.getByRole('link',{name:'NVIDIA · Original release'}).waitFor()
  }
  await page.getByRole('button',{name:'Custom',exact:true}).click()
  await page.getByLabel('From',{exact:true}).fill('2026-11-01')
  await page.getByLabel('To',{exact:true}).fill('2026-11-30')
  await page.locator('.sidebar a[href="#watchlist"]').click()
  await page.getByRole('textbox',{name:'Ticker or topic'}).fill('CPI')
  await page.getByRole('button',{name:'Add',exact:true}).click()
  await page.getByRole('button',{name:'Remove CPI'}).waitFor()
  await page.reload()
  await page.getByRole('button',{name:'Remove CPI'}).click()
  assert.equal(await page.getByRole('button',{name:'Remove CPI'}).count(),0)
  await page.locator('.sidebar nav a[href="#overview"]').click()
  await page.getByRole('button',{name:'Toggle light or dark mode'}).click()
  await page.getByRole('button',{name:'Switch to Traditional Chinese'}).click()
  for(const width of [1920,1024,768,430,390,320]){
    await page.setViewportSize({width,height:844})
    await noOverflow()
    if(width===390)await page.screenshot({path:join(dir,'mobile-dark.png'),animations:'disabled'})
  }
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
