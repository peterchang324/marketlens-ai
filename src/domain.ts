export type Lang = 'zh' | 'en'
export type YieldRow = [date: string, y2: number|null, y10: number|null, y30: number|null]
export type Kind = 'macro'|'fed'|'rates'|'trade'|'inflation'|'earnings'|'tech'
export type Event = { id:string; date:string; kind:Kind; en:string; zh:string; factEn:string; factZh:string;
  logicEn:string; logicZh:string; source:string; url:string; stage:string|null; tickers:string[] }
export type Entry = { id:string; date:string; time:string; kind:Kind; en:string; zh:string; source:string; url:string }
export type Dataset = {schema:1; asOf:string; snapshot:boolean; treasury:YieldRow[]; events:Event[]; calendar:Entry[];
  metrics:{cpiMoM:number|null; coreCpiMoM:number|null; unemployment:number|null; fedLow:number|null; fedHigh:number|null;
    month:string; unemploymentMonth?:string; cpiYoY:number|null; coreCpiYoY?:number|null; fedSource?:string};
  health:{source:string; status:string; date:string}[]}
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
    return e.date>=from&&e.date<=to&&(kind==='all'||kind===e.kind||(kind==='tech'&&e.tickers.includes('NVDA')))&&words.every(word=>queryable.includes(word))
  }).sort((a,b)=>b.date.localeCompare(a.date))
}
export function safeURL(url:string) { try { return new URL(url).protocol==='https:'?url:undefined } catch { return undefined } }
export function exchangeDate(now:Date) { return new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(now) }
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
export function ics(entry:Entry) {
  const escaped=(s:string)=>s.replaceAll('\\','\\\\').replaceAll(',','\\,').replaceAll(';','\\;').replaceAll('\n','\\n')
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//MarketLens AI//Calendar//EN','BEGIN:VEVENT',
    'UID:'+entry.id+'-'+entry.date+'@marketlens.local','DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+/,''),
    'DTSTART;TZID=America/New_York:'+entry.date.replaceAll('-','')+'T'+entry.time.replace(':','')+'00',
    'SUMMARY:'+escaped(entry.en),'URL:'+entry.url,'END:VEVENT','END:VCALENDAR','']
  return lines.join('\r\n')
}
