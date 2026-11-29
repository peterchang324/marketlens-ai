export type Lang = 'zh' | 'en'
export type YieldRow = [date: string, y2: number|null, y10: number|null, y30: number|null]
export type Kind = 'macro'|'fed'|'rates'|'trade'|'inflation'|'earnings'|'tech'
export type Event = { id:string; date:string; kind:Kind; en:string; zh:string; factEn:string; factZh:string;
  logicEn:string; logicZh:string; source:string; url:string; stage:string|null; tickers:string[]; publishedAt?:string; financials?:{periodEnd:string; revenueUsd:number; dilutedEpsUsd:number} }
export type Entry = { id:string; date:string; time:string; kind:Kind; en:string; zh:string; source:string; url:string; verification?:'feed'|'fred' }
export type FeedHealth = {source:string; status:'ok'|'snapshot'|'stale'|'unavailable'|'rate_limited'; date:string; checkedAt?:string; lastSuccessfulAt?:string}
export type Dataset = {schema:1; asOf:string; snapshot:boolean; checkedAt?:string; lastSuccessfulAt?:string; treasury:YieldRow[]; events:Event[]; calendar:Entry[];
  metrics:{cpiMoM:number|null; coreCpiMoM:number|null; unemployment:number|null; fedLow:number|null; fedHigh:number|null;
    month:string; unemploymentMonth?:string; cpiYoY:number|null; coreCpiYoY?:number|null; fedSource?:string;
    gdpAnnualized?:number|null; gdpPeriod?:string; gdpRelease?:string; gdpUrl?:string;
    pcePriceMoM?:number|null; pcePriceYoY?:number|null; corePcePriceMoM?:number|null; corePcePriceYoY?:number|null;
    pceMonth?:string; pceRelease?:string; pceUrl?:string};
  health:FeedHealth[]}
export const labels:Record<Kind, [string,string]> = {
  macro:['總體經濟','Economy'], fed:['聯準會','Federal Reserve'], rates:['公債與利率','Treasury & rates'],
  trade:['關稅與貿易','Trade policy'], inflation:['通膨','Inflation'], earnings:['企業財報','Earnings'], tech:['AI 與科技','AI & technology']
}
export const treasuryURL='https://home.treasury.gov/resource-center/data-chart-center/interest-rates/TextView?type=daily_treasury_yield_curve'
export const blsURL='https://www.bls.gov/cpi/'
export const nyseURL='https://www.nyse.com/trade/hours-calendars'
export const indexLinks=[
 ['S&P 500','US large cap','https://www.spglobal.com/spdji/en/indices/equity/sp-500/'],
 ['Nasdaq Composite','US equities','https://indexes.nasdaqomx.com/Index/Overview/COMP'],
 ['Dow Jones','US blue chips','https://www.spglobal.com/spdji/en/indices/equity/dow-jones-industrial-average/'],
 ['VIX','Volatility','https://www.cboe.com/tradable_products/vix/'],
 ['Nasdaq 100','US large cap','https://indexes.nasdaqomx.com/Index/Overview/NDX'],
 ['Russell 2000','US small cap','https://www.lseg.com/en/ftse-russell/indices/russell-us'],
 ['USD / TWD','Foreign exchange','https://www.federalreserve.gov/releases/h10/current/'],
 ['WTI / Brent','Energy','https://www.eia.gov/dnav/pet/pet_pri_spt_s1_d.htm'],
 ['DXY','Dollar index','https://www.ice.com/products/194/US-Dollar-Index-Futures'],
 ['Gold','Precious metal','https://www.lbma.org.uk/prices-and-data/precious-metal-prices'],
 ['Bitcoin','Crypto','https://www.coinbase.com/price/bitcoin'],
 ['Ethereum','Crypto','https://www.coinbase.com/price/ethereum']
] as const
export function phrase(lang:Lang, zh:string, en:string) { return lang==='zh'?zh:en }
export function day(date:string, lang:Lang, full=false) {
  return new Intl.DateTimeFormat(lang==='zh'?'zh-TW':'en-US',{month:'short',day:'numeric',year:full?'numeric':undefined,timeZone:'UTC'}).format(new Date(date.slice(0,10)+'T12:00:00Z'))
}
export function shift(date:string, days:number) {
  const point=new Date(date+'T12:00:00Z')
  point.setUTCDate(point.getUTCDate()+days)
  return point.toISOString().slice(0,10)
}
export function bp(current:number|null|undefined, prior:number|null|undefined) {
  return current==null||prior==null?null:Math.round((current-prior)*100)
}
export function sign(n:number) { return (n>0?'+':n<0?'−':'')+Math.abs(n) }
export function eventsIn(events:Event[],from:string,to:string,kind:Kind|'all',q:string) {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return events.filter(e => {
    const queryable=[e.en,e.zh,e.factEn,e.factZh,e.source,e.tickers.join(' '),...labels[e.kind]].join(' ').toLowerCase()
    return e.date>=from&&e.date<=to&&(kind==='all'||kind===e.kind||(kind==='tech'&&e.tickers.some(ticker=>['NVDA','MSFT','AAPL','GOOGL'].includes(ticker))))&&words.every(word=>queryable.includes(word))
  }).sort((a,b)=>b.date.localeCompare(a.date))
}
export function safeURL(url:string) { try { return new URL(url).protocol==='https:'?url:undefined } catch { return undefined } }
export function dateInZone(now:Date,timeZone:string) {
  const parts = new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)
  return ['year','month','day'].map(type=>parts.find(part=>part.type===type)?.value).join('-')
}
export function exchangeDate(now:Date) { return dateInZone(now,'America/New_York') }
const closed = new Set('2026-01-01 2026-01-19 2026-02-16 2026-04-03 2026-05-25 2026-06-19 2026-07-03 2026-09-07 2026-11-26 2026-12-25 2027-01-01 2027-01-18 2027-02-15 2027-03-26 2027-05-31 2027-06-18 2027-07-05 2027-09-06 2027-11-25 2027-12-24'.split(' '))
const early = new Set(['2026-11-27','2026-12-24','2027-11-26'])
export function session(now:Date) {
  const date=exchangeDate(now)
  if (date<'2026-01-01'||date>'2027-12-31') return 'unknown'
  const dateTime=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now)
  const part=(type:string)=>dateTime.find(x=>x.type===type)?.value??''
  const minutes=Number(part('hour'))*60+Number(part('minute'))
  return closed.has(date)||['Sat','Sun'].includes(part('weekday'))||minutes<570||minutes>=(early.has(date)?780:960)?'closed':'open'
}
export function chartPointIndex(x:number, left:number, right:number, count:number) {
  if(count<=1)return 0
  return Math.max(0,Math.min(count-1,Math.round((x-left)/(right-left)*(count-1))))
}
const easternOffset=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',timeZoneName:'longOffset'})
export function releaseInstant(entry:Pick<Entry,'date'|'time'>) {
  const wall=new Date(entry.date+'T'+entry.time+':00Z')
  const offset=(instant:Date)=>{
    const label=easternOffset.formatToParts(instant).find(part=>part.type==='timeZoneName')?.value
    const match=label?.match(/GMT([+-])(\d{2}):(\d{2})/)
    return match?(match[1]==='-'?-1:1)*(Number(match[2])*60+Number(match[3])):0
  }
  const first=new Date(wall.getTime()-offset(wall)*60000)
  return new Date(wall.getTime()-offset(first)*60000)
}
export function calendarFile(entry:Entry,lang:Lang) {
  const name=entry.id.endsWith(entry.date)?entry.id:entry.id+'-'+entry.date
  return 'calendar/'+lang+'/'+name+'.ics'
}
export function ics(entry:Entry,lang:Lang='en',generated=new Date()) {
  const escaped=(s:string)=>s.replaceAll('\\','\\\\').replaceAll(',','\\,').replaceAll(';','\\;').replace(/\r\n|\r|\n/g,'\\n')
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//MarketLens AI//Calendar//EN','BEGIN:VEVENT',
    'UID:'+entry.id+'-'+entry.date+'@marketlens.local','DTSTAMP:'+generated.toISOString().replace(/[-:]/g,'').replace(/\.\d+/,''),
    'DTSTART:'+releaseInstant(entry).toISOString().replace(/[-:]/g,'').replace(/\.\d+/,''),
    'SUMMARY:'+escaped(entry[lang]),'URL:'+entry.url,'END:VEVENT','END:VCALENDAR','']
  const encoder=new TextEncoder()
  return lines.map(line=>{
    let folded='', width=0
    for(const letter of line){
      const bytes=encoder.encode(letter).length
      if(width+bytes>75){folded+='\r\n ';width=1}
      folded+=letter
      width+=bytes
    }
    return folded
  }).join('\r\n')
}

export function treasuryPeriod(rows:YieldRow[],from:string,to:string) {
  const selected=rows.filter(row=>row[0]>=from&&row[0]<=to)
  const observations=selected.filter(row=>row[2]!=null)
  const first=observations[0],last=observations.at(-1)
  let peak=Number.NEGATIVE_INFINITY, low=Number.POSITIVE_INFINITY
  let fall=0,rebound=0
  let biggestRise:number|null=null,biggestFall:number|null=null
  let trough:string|null=null,reboundDate:string|null=null
  let prior:number|null=null
  for(const [date,,yield10] of selected){
    if(yield10==null){prior=null;continue}
    peak=Math.max(peak,yield10)
    low=Math.min(low,yield10)
    const down=bp(yield10,peak)!,up=bp(yield10,low)!
    if(down<fall){fall=down;trough=date}
    if(up>rebound){rebound=up;reboundDate=date}
    if(prior!=null){
      const delta=bp(yield10,prior)!
      if(delta>0)biggestRise=Math.max(biggestRise??delta,delta)
      if(delta<0)biggestFall=Math.min(biggestFall??delta,delta)
    }
    prior=yield10
  }
  return {observations,first,last,change:observations.length>=2?bp(last?.[2],first?.[2]):null,
    fall:observations.length>=2?fall:null,trough,rebound:observations.length>=2?rebound:null,reboundDate,
    biggestRise,biggestFall}
}
