import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, MouseEvent, ReactNode } from 'react'
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, BookOpen, CalendarDays,
  ChevronDown, CircleHelp, Clock3, Cpu, Download, ExternalLink, FileText, Globe2,
  LayoutDashboard, ListFilter, Menu, Moon, Newspaper, Scale, Search, Settings, ShieldCheck,
  Star, Sun, TrendingUp, X, Zap
} from 'lucide-react'
import { Chart } from './Chart'
import { MarketBoard } from './MarketBoard'
import { DailyBrief, PeriodAnalysis } from './Research'
import { bp, calendarFile, dateInZone, day, eventsIn, exchangeDate, indexLinks, labels, nyseURL, phrase, releaseInstant, safeURL, session, shift, sign, treasuryURL } from './domain'
import type { Dataset, Entry, Event, Kind, Lang } from './domain'
import './style.css'

const navigation = [
  {id:'overview',zh:'市場總覽',en:'Overview',icon:LayoutDashboard},
  {id:'brief',zh:'每日市場簡報',en:'Daily brief',icon:FileText},
  {id:'timeline',zh:'事件時間軸',en:'Market timeline',icon:Activity},
  {id:'news',zh:'新聞情報',en:'News intelligence',icon:Newspaper},
  {id:'calendar',zh:'經濟日曆',en:'Economic calendar',icon:CalendarDays},
  {id:'fed',zh:'聯準會',en:'Federal Reserve',icon:Scale},
  {id:'inflation',zh:'通膨',en:'Inflation',icon:TrendingUp},
  {id:'rates',zh:'公債與利率',en:'Treasury & rates',icon:BarChart3},
  {id:'trade',zh:'關稅與貿易',en:'Tariffs & trade',icon:Globe2},
  {id:'earnings',zh:'企業財報',en:'Earnings',icon:FileText},
  {id:'tech',zh:'AI 與科技',en:'AI & technology',icon:Cpu},
  {id:'sectors',zh:'S&P 500 與熱力圖',en:'S&P 500 & heatmap',icon:BarChart3},
  {id:'watchlist',zh:'自選觀察清單',en:'Watchlist',icon:Star},
  {id:'academy',zh:'經濟知識',en:'Economics academy',icon:BookOpen},
  {id:'sources',zh:'來源與分析方法',en:'Sources & methodology',icon:ShieldCheck},
  {id:'status',zh:'系統狀態',en:'System status',icon:Activity},
  {id:'settings',zh:'設定',en:'Settings',icon:Settings}
] as const
type Page = typeof navigation[number]['id']
type Theme='dark'|'light'|'system'
type Zone='America/New_York'|'America/Chicago'|'Asia/Taipei'|'UTC'
type LanguageSetting={lang:Lang;theme:Theme;zone:Zone}
const initial:LanguageSetting={lang:'zh',theme:'dark',zone:'America/New_York'}
const zoneName:Record<Zone,string>={'America/New_York':'ET','America/Chicago':'CT','Asia/Taipei':'Taipei','UTC':'UTC'}
function readRoute(hash:string){
  const [path,query]=hash.slice(1).split('?',2)
  const page=navigation.find(item=>item.id===path)?.id??'overview'
  const search=page==='timeline'?(new URLSearchParams(query).get('q')??'').trim().slice(0,160):''
  return {page,search}
}
const storage={
  read(key:string):unknown {try {return JSON.parse(localStorage.getItem(key)??'null')}catch{return null}},
  save(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value))}catch{/* session state is still available */}}
}
function storedPrefs():LanguageSetting{
  const value=storage.read('ml-prefs')
  if(!value||typeof value!=='object')return initial
  const {lang,theme,zone}=value as Partial<LanguageSetting>
  return {
    lang:lang==='en'?'en':'zh',
    theme:theme==='light'||theme==='system'?theme:'dark',
    zone:typeof zone==='string'&&Object.hasOwn(zoneName,zone)?zone:initial.zone,
  }
}
function storedWatchlist():string[]{
  const value=storage.read('ml-watch')
  if(!Array.isArray(value))return ['NVDA']
  const terms=value.filter((term):term is string=>typeof term==='string'&&Boolean(term.trim())).map(term=>term.trim().slice(0,45))
  return [...new Map(terms.map(term=>[term.toLowerCase(),term])).values()].slice(0,30)
}
const localDayTime=(entry:Entry,zone:Zone,lang:Lang)=>{
  const date=releaseInstant(entry)
  const stamp=new Intl.DateTimeFormat(lang==='zh'?'zh-TW':'en-US',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date)
  return {stamp,date:dateInZone(date,zone)}
}
const en=(lang:Lang)=>lang==='en'
const L=(lang:Lang,pair:readonly [string,string])=>pair[en(lang)?1:0]
function External({url,children,className}:{url:string;children:ReactNode;className?:string}) {
  const href=safeURL(url)
  return href?<a className={className} href={href} target="_blank" rel="noreferrer">{children}<ExternalLink size={13} aria-hidden="true"/></a>:null
}
function PanelHeading({title,subtitle,children}:{title:string;subtitle?:string;children?:ReactNode}){
  return <div className="panel-head"><div>{subtitle&&<div className="eyebrow">{subtitle}</div>}<h2>{title}</h2></div>{children}</div>
}
function SessionBadge({lang,state}:{lang:Lang;state:string}){
  return <a className={'session '+state} href={nyseURL} target="_blank" rel="noreferrer"><i/>{state==='unknown'?phrase(lang,'交易狀態未知','Session unknown'):state==='open'?phrase(lang,'美股開盤','NYSE open'):phrase(lang,'美股休市','NYSE closed')}</a>
}
function RangeFilter({data,lang,page,search,today}:{data:Dataset;lang:Lang;page:Page;search:string;today:string}){
  const [range,setRange]=useState(search?'all':page==='earnings'?'90':'30')
  const [from,setFrom]=useState(shift(today,-29))
  const [to,setTo]=useState(today)
  const [kind,setKind]=useState<Kind|'all'>('all')
  const [view,setView]=useState<'timeline'|'table'>('timeline')
  const [order,setOrder]=useState<'latest'|'oldest'>('latest')
  const kindForPage=page in labels?page as Kind:null
  const selected=kindForPage??kind
  const options=[['today','今天','Today'],['yesterday','昨天','Yesterday'],['7','7天','7D'],['14','14天','14D'],['30','30天','30D'],['90','90天','90D'],['180','180天','180D'],['ytd','年初至今','YTD'],['365','1年','1Y'],['all','全部期間','All dates'],['custom','自訂','Custom']] as const
  const high=range==='custom'?to:range==='yesterday'?shift(today,-1):today
  const low=range==='custom'?from:range==='ytd'?today.slice(0,4)+'-01-01':range==='all'?'1900-01-01':range==='today'||range==='yesterday'?high:shift(today,-Number(range)+1)
  const valid=Boolean(low&&high&&low<=high)
  const filtered=valid?eventsIn(data.events,low,high,selected,search):[]
  const found=order==='oldest'?filtered.slice().reverse():filtered
  const firstEvent=data.events.reduce((first,event)=>!first||event.date<first?event.date:first,'')
  const lastEvent=data.events.reduce((last,event)=>event.date>last?event.date:last,'')
  const outside=!firstEvent||high<firstEvent||low>lastEvent
  const hasPeriod=page==='timeline'&&!search&&valid&&range!=='all'
  return <>
    <section className="panel event-panel">
      <PanelHeading title={search?phrase(lang,'搜尋結果','Search results'):phrase(lang,'已驗證的市場事件','Verified market events')}>
        <span className="small-label" aria-live="polite">{found.length} {phrase(lang,'則事件','events')}</span>
      </PanelHeading>
      <div className="filters"><div className="segmented" aria-label={phrase(lang,'日期區間','Date range')}>{options.map(([key,zh,english])=><button key={key} aria-pressed={range===key} onClick={()=>setRange(key)}>{phrase(lang,zh,english)}</button>)}</div>
        {!kindForPage&&<label className="filter-select"><ListFilter size={15}/><select aria-label={phrase(lang,'事件分類','Category')} value={kind} onChange={e=>setKind(e.target.value as Kind|'all')}><option value="all">{phrase(lang,'全部分類','All categories')}</option>{Object.entries(labels).map(([key,name])=><option value={key} key={key}>{L(lang,name)}</option>)}</select></label>}
        <label className="filter-select"><select aria-label={phrase(lang,'排序','Sort order')} value={order} onChange={e=>setOrder(e.target.value as 'latest'|'oldest')}><option value="latest">{phrase(lang,'最新優先','Latest first')}</option><option value="oldest">{phrase(lang,'最早優先','Oldest first')}</option></select></label>
        <div className="segmented" aria-label={phrase(lang,'事件呈現方式','Event display')}><button aria-pressed={view==='timeline'} onClick={()=>setView('timeline')}>{phrase(lang,'時間軸','Timeline')}</button><button aria-pressed={view==='table'} onClick={()=>setView('table')}>{phrase(lang,'表格','Table')}</button></div>
      </div>
      {range==='custom'&&<div className="filters custom-date"><label>{phrase(lang,'開始','From')}<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>{phrase(lang,'結束','To')}<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>{!valid&&<span role="alert">{phrase(lang,'確認開始與結束日期','Check the start and end dates')}</span>}</div>}
      <div className="event-list">
        {firstEvent&&<p className="small-note">{phrase(lang,'事件索引（已收錄日期，可能有間隔）','Event index (recorded dates, not continuous coverage)')} · {firstEvent} – {lastEvent}</p>}
        {valid&&!found.length?<p className="empty">{outside?phrase(lang,'這段期間超出目前收錄的事件日期。','The selected period is outside the recorded event dates.'):phrase(lang,'目前收錄的事件中沒有符合條件的結果。','No matching events in the current index.')}</p>:found.length>0&&view==='table'?
          <div className="event-table-wrap"><table className="event-table"><thead><tr><th>{phrase(lang,'日期','Date')}</th><th>{phrase(lang,'事件','Event')}</th><th>{phrase(lang,'來源','Source')}</th></tr></thead><tbody>{found.map(event=><tr key={event.id}><td>{event.date}</td><td>{event[lang]}</td><td><External url={event.url}>{event.source}</External></td></tr>)}</tbody></table></div>:
          found.map(event=><EventItem key={event.id} event={event} lang={lang}/>)}
      </div>
    </section>
    {hasPeriod&&<PeriodAnalysis data={data} lang={lang} from={low} to={high} events={found}/>}
  </>
}
function EventItem({event,lang}:{event:Event;lang:Lang}){
  const official=event.kind!=='earnings'
  return <details className="event">
    <summary><span className="event-date">{day(event.date,lang)}</span><span className="event-title"><span className={'tag '+event.kind}>{L(lang,labels[event.kind])}</span><strong>{event[lang]}</strong></span><ChevronDown size={17} aria-hidden="true"/></summary>
    <div className="event-body">
      <div className="event-meta"><span>{official?phrase(lang,'官方原始來源','Official primary source'):phrase(lang,'公司自行公布 · 單一來源','Issuer reported · single source')}</span>
        {event.stage&&<span className="tag trade">{event.stage==='proposed'?phrase(lang,'擬議','Proposed'):event.stage==='effective'?phrase(lang,'已生效','Effective'):phrase(lang,'請查閱公告確認生效狀態','Check the notice for effective status')}</span>}
      </div>
      {event.publishedAt&&<small className="muted">{event.publishedAt.replace('T',' ').replace('Z',' UTC')}</small>}
      <h3>{phrase(lang,'已確認事實','Confirmed facts')}</h3><p>{en(lang)?event.factEn:event.factZh}</p>
      <h3>{phrase(lang,'可能的經濟影響','Economic mechanism')}</h3><p>{en(lang)?event.logicEn:event.logicZh}</p>
      <External url={event.url}>{event.source} · {phrase(lang,'原始公告','Original release')}</External>
    </div>
  </details>
}
function Calendar({data,lang,zone,short=false,now}:{data:Dataset;lang:Lang;zone:Zone;short?:boolean;now:Date}){
  const blsCalendarFetched=data.health.some(feed=>feed.source==='BLS Calendar'&&feed.status==='ok')
  const future=data.calendar.filter(e=>releaseInstant(e)>=now).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time))
  const [daysAhead,setDaysAhead]=useState(0)
  const cutoff=daysAhead?now.getTime()+daysAhead*86400000:Number.POSITIVE_INFINITY
  const shown=future.filter(entry=>releaseInstant(entry).getTime()<=cutoff)
  const next=future[0]
  const until=next?Math.max(0,Math.floor((releaseInstant(next).getTime()-now.getTime())/60000)):null
  const nextEta=until==null?'':phrase(lang,`${Math.floor(until/1440)} 天 ${Math.floor(until%1440/60)} 小時 ${until%60} 分`,`${Math.floor(until/1440)}d ${Math.floor(until%1440/60)}h ${until%60}m`)
  return <section className="panel calendar-panel"><PanelHeading title={phrase(lang,'接下來關注','On the calendar')} subtitle={phrase(lang,'經濟日曆','ECONOMIC CALENDAR')}><span className="small-label">{zoneName[zone]}</span></PanelHeading>
    {!short&&<div className="filters"><div className="segmented" aria-label={phrase(lang,'日曆期間','Calendar period')}>{[0,7,14,30].map(days=><button key={days} aria-pressed={daysAhead===days} onClick={()=>setDaysAhead(days)}>{days?days+phrase(lang,'天','D'):phrase(lang,'全部','All')}</button>)}</div></div>}
    {!short&&next&&<p className="calendar-next muted">{phrase(lang,'下個已排定公告','Next scheduled release')} · {next[lang]} · {nextEta}</p>}
    <div className="calendar-list">{shown.slice(0,short?3:undefined).map(e=>{const when=localDayTime(e,zone,lang);const method=e.verification==='fred'?'FRED':e.verification==='feed'&&blsCalendarFetched?'':phrase(lang,'已核對快照','Verified snapshot');return <div className="calendar-row" key={e.id}>
      <div className="date-block"><strong>{when.date.slice(8)}</strong><span>{new Intl.DateTimeFormat(en(lang)?'en-US':'zh-TW',{month:'short',timeZone:'UTC'}).format(new Date(when.date+'T12:00:00Z'))}</span></div>
      <div><External url={e.url}>{e[lang]}</External><small>{when.stamp} {zoneName[zone]} <span>·</span> {e.source}{e.source==='BLS'&&method&&<> <span>·</span> {method}</>}</small></div>
      {!short&&<a className="icon-button" aria-label={phrase(lang,'下載行事曆','Download calendar file')+' '+e[lang]} href={import.meta.env.BASE_URL+calendarFile(e,lang)} download><Download size={16}/></a>}
    </div>})}{!shown.length&&<p className="empty">{phrase(lang,'此範圍無已核對的未來公告。','No verified upcoming releases in this range.')}</p>}
    {!short&&!blsCalendarFetched&&future.some(entry=>entry.source==='BLS')&&<p className="small-note">{phrase(lang,'BLS 自動日曆更新目前不可用。上列 BLS 日期來自已核對的時程快照，點開事件可查看官方最新安排。','The BLS calendar feed is currently unavailable. Listed BLS releases use a verified schedule snapshot. Open an event for the official schedule.')}</p>}</div>
    {short&&<a className="text-link calendar-link" href="#calendar">{phrase(lang,'查看完整日曆','View full calendar')} <ArrowRight size={15}/></a>}
  </section>
}
function MacroIndicators({data,lang}:{data:Dataset;lang:Lang}){
  const m=data.metrics
  const indicators=[
    {zh:'整體 CPI 月增率',en:'Headline CPI MoM',value:m.cpiMoM,date:m.month,source:'BLS',url:'https://www.bls.gov/cpi/'},
    {zh:'核心 CPI 月增率',en:'Core CPI MoM',value:m.coreCpiMoM,date:m.month,source:'BLS',url:'https://www.bls.gov/cpi/'},
    {zh:'整體 CPI 年增率',en:'Headline CPI YoY',value:m.cpiYoY,date:m.month,source:'BLS',url:'https://www.bls.gov/cpi/'},
    {zh:'PCE 物價指數月增率',en:'PCE price index MoM',value:m.pcePriceMoM,date:m.pceMonth,release:m.pceRelease,source:'BEA',url:m.pceUrl},
    {zh:'PCE 物價指數年增率',en:'PCE price index YoY',value:m.pcePriceYoY,date:m.pceMonth,release:m.pceRelease,source:'BEA',url:m.pceUrl},
    {zh:'核心 PCE 年增率',en:'Core PCE price index YoY',value:m.corePcePriceYoY,date:m.pceMonth,release:m.pceRelease,source:'BEA',url:m.pceUrl},
    {zh:'核心 PCE 月增率',en:'Core PCE price index MoM',value:m.corePcePriceMoM,date:m.pceMonth,release:m.pceRelease,source:'BEA',url:m.pceUrl},
    {zh:'實質 GDP 年化成長率',en:'Real GDP annualized growth',value:m.gdpAnnualized,date:m.gdpPeriod,release:m.gdpRelease,source:'BEA',url:m.gdpUrl},
    {zh:'失業率',en:'Unemployment rate',value:m.unemployment,date:m.unemploymentMonth,source:'BLS',url:'https://www.bls.gov/cps/'},
  ]
  return <section className="panel padded" aria-labelledby="macro-title">
    <h2 id="macro-title">{phrase(lang,'物價、成長與就業','Prices, growth and labor')}</h2>
    <div className="period-grid">{indicators.map(item=><div key={item.en}><span className="eyebrow">{item[lang]}</span>
      <strong>{item.value==null?'—':item.value.toFixed(1)+'%'}</strong>
      <small>{item.date??'—'}{item.release?' · '+item.release:''}</small>{item.url&&<External url={item.url}>{item.source}</External>}
    </div>)}</div>
    <p className="small-note muted">{phrase(lang,'數據以各自的參考期間為準。CPI 月增率已季調，年增率以未季調的同月比較。市場預期與意外幅度目前不可用。','Each figure uses its reference period. CPI monthly changes are seasonally adjusted and yearly changes compare unadjusted same-month indexes. Consensus and surprises are unavailable.')}</p>
  </section>
}

function StatusPanel({data,lang,zone}:{data:Dataset;lang:Lang;zone:Zone}){
  const stamp=(time:string|undefined)=>time?new Intl.DateTimeFormat(lang==='zh'?'zh-TW':'en-US',{timeZone:zone,dateStyle:'medium',timeStyle:'short'}).format(new Date(time))+' '+zoneName[zone]:'—'
  const descriptions={ok:['抓取成功','Fetched'],snapshot:['來源快照','Snapshot'],stale:['資料過期或沿用','Stale or last good'],rate_limited:['來源限流','Rate limited'],unavailable:['不可用','Unavailable']} as const
  const coverage=[data.treasury[0]?.[0]??'—',data.treasury.at(-1)?.[0]??'—']
  const eventDates=data.events.map(event=>event.date).sort()
  return <section className="panel padded" aria-labelledby="source-health-title">
    <h2 id="source-health-title">{phrase(lang,'資料來源狀態','Data source status')}</h2>
    <div className="period-grid">
      <div><span className="eyebrow">{phrase(lang,'最近抓取嘗試','Last fetch attempt')}</span><strong>{stamp(data.checkedAt)}</strong></div>
      <div><span className="eyebrow">{phrase(lang,'最近成功抓取','Last successful fetch')}</span><strong>{stamp(data.lastSuccessfulAt)}</strong></div>
      <div><span className="eyebrow">{phrase(lang,'分析方式','Analysis method')}</span><strong>{phrase(lang,'規則式','Rule-based')}</strong></div>
    </div>
    <p className="muted">{phrase(lang,'公債涵蓋','Treasury coverage')} {coverage.join(' – ')} · {data.treasury.length} {phrase(lang,'筆觀察','observations')}<br/>
    {phrase(lang,'事件收錄','Recorded events')} {eventDates[0]??'—'} – {eventDates.at(-1)??'—'} · {data.events.length} {phrase(lang,'則','events')}</p>
    <div className="status-list">{data.health.map(feed=><div key={feed.source}><div><strong>{feed.source}</strong>
      <div className="small-note">{phrase(lang,'最近嘗試','Last attempt')} {stamp(feed.checkedAt)} · {phrase(lang,'最近成功','Last success')} {stamp(feed.lastSuccessfulAt)}</div></div>
      <span className="small-label">{L(lang,descriptions[feed.status])}</span><time>{feed.date}</time>
    </div>)}</div>
    <p><External url="https://github.com/peterchang324/marketlens-ai/actions">{phrase(lang,'GitHub 更新與發布紀錄','GitHub update and deployment logs')}</External></p>
  </section>
}

function MetricCards({data,lang}:{data:Dataset;lang:Lang}){
  const last=data.treasury.at(-1),previous=data.treasury.at(-2)
  const spread=bp(last?.[2],last?.[1]),oldSpread=bp(previous?.[2],previous?.[1])
  const entries=[
    {code:'US10Y',name:phrase(lang,'美國 10 年期公債','US 10Y Treasury'),val:last?.[2]?.toFixed(2),unit:'%',diff:bp(last?.[2],previous?.[2]),date:last?.[0],url:treasuryURL},
    {code:'US02Y',name:phrase(lang,'美國 2 年期公債','US 2Y Treasury'),val:last?.[1]?.toFixed(2),unit:'%',diff:bp(last?.[1],previous?.[1]),date:last?.[0],url:treasuryURL},
    {code:'10Y−2Y',name:phrase(lang,'公債殖利率利差','Treasury yield spread'),val:spread==null?null:sign(spread),unit:'bp',diff:spread==null||oldSpread==null?null:spread-oldSpread,date:last?.[0],url:treasuryURL},
    {code:'CPI',name:phrase(lang,'美國 CPI 月增率','US CPI MoM'),val:data.metrics.cpiMoM?.toFixed(1),unit:'%',diff:null,date:data.metrics.month,url:'https://www.bls.gov/cpi/'}
  ]
  return <div className="metrics">{entries.map(e=><a key={e.code} className="panel metric" href={e.url} target="_blank" rel="noreferrer">
    <div className="metric-top"><span className="metric-symbol">{e.code}</span><ArrowUpRight size={15}/></div>
    <div className="metric-name">{e.name}</div><div className="metric-value">{e.val??'—'} <small>{e.unit}</small></div>
    <div className="metric-foot">{e.diff==null?<span>{phrase(lang,'官方發佈','Official release')}</span>:<span className={'change '+(e.diff<0?'down':e.diff>0?'up':'')} aria-label={phrase(lang,'較前一筆','Versus prior observation')}>{e.diff<0?<ArrowDownRight size={13}/>:e.diff>0?<ArrowUpRight size={13}/>:null}{sign(e.diff)} bp</span>}<span>{e.date?.length===10?day(e.date,lang):e.date??'—'}</span></div>
  </a>)}</div>
}
function IndexLinks({lang,full=false}:{lang:Lang;full?:boolean}){
  return <section className="panel index-panel"><PanelHeading title={phrase(lang,'股指與其他資產','Indexes & other assets')} subtitle={phrase(lang,'市場報價來源','MARKET QUOTE SOURCES')}/><div className="index-list">{indexLinks.slice(0,full?undefined:4).map(([name,,url])=><External key={name} url={url}>{name}</External>)}</div>{!full&&<a className="text-link" href="#sources">{phrase(lang,'查看所有資料來源','All quote sources')} <ArrowRight size={15}/></a>}<p className="small-note">{phrase(lang,'各來源自行標示報價延遲與時間。本站不轉載價格。','Providers label quote delays and timestamps. Prices are available at the source.')}</p></section>
}
const academy=[
  ['利率如何影響股市？','How do rates affect stocks?','Discount Rate（折現率）提高時，其他條件不變，未來現金流的現值會下降。現金流越偏向未來，通常對利率越敏感。','A higher discount rate reduces the present value of future cash flows, all else equal. Cash flows farther in the future are usually more rate sensitive.'],
  ['CPI 與 PCE 有什麼不同？','How do CPI and PCE differ?','CPI（消費者物價指數）和 PCE Price Index（個人消費支出物價指數）追蹤物價，所涵蓋的支出、權重與計算方法有所不同。','The Consumer Price Index and PCE price index both track prices. Coverage, spending weights and methods differ.'],
  ['什麼是殖利率曲線倒掛？','What is a yield curve inversion?','某個長天期殖利率低於短天期殖利率時，兩者利差成為負值。短期政策預期和長天期期限溢酬都會影響利差。','A selected longer yield falls below a shorter yield. The spread reflects policy expectations and the term premium.'],
  ['關稅如何影響企業毛利？','How can tariffs affect margins?','Tariff Pass-through（關稅轉嫁）取決於供應商、進口商和消費者誰能吸收成本。企業也可能更換供應商或調整產品組合。','Tariff pass-through depends on which businesses or consumers absorb the cost. Companies may also change their suppliers or product mix.'],
  ['什麼是空頭回補？','What is short covering?','Short Covering（空頭回補）是空頭投資人買回資產以平倉。若要判斷回補是否推動價格，需要部位、借券或成交等證據。','Short sellers buy an asset to close positions. Identifying it as a market driver requires evidence such as positioning, borrowing or trade flows.']
]
function Watchlist({data,lang}:{data:Dataset;lang:Lang}){
  const [items,setItems]=useState(storedWatchlist)
  const [entry,setEntry]=useState('')
  function save(next:string[]){setItems(next);storage.save('ml-watch',next)}
  const add=(e:FormEvent)=>{e.preventDefault();const value=entry.trim();if(value&&!items.some(item=>item.toLowerCase()===value.toLowerCase())&&items.length<30){save([...items,value]);setEntry('')}}
  return <section className="panel padded"><h2>{phrase(lang,'自選主題與股票','Tracked topics and tickers')}</h2><form className="watch-form" onSubmit={add}><input aria-label={phrase(lang,'股票代碼或主題','Ticker or topic')} placeholder={phrase(lang,'例如 NVDA 或關稅','e.g. NVDA or tariffs')} maxLength={45} required value={entry} onChange={e=>setEntry(e.target.value)}/><button className="button primary">{phrase(lang,'加入','Add')}</button></form>
    {items.map((term,i)=>{
      const matches=eventsIn(data.events,'1900-01-01',data.asOf,'all',term).slice(0,3)
      return <div className="watch-entry" key={term}><strong>{term}</strong><button className="icon-button" type="button" disabled={i===0} aria-label={phrase(lang,'往上移動','Move up')+' '+term} onClick={()=>{const next=[...items];[next[i-1],next[i]]=[next[i]!,next[i-1]!];save(next)}}>↑</button><button className="icon-button" type="button" aria-label={phrase(lang,'移除','Remove')+' '+term} onClick={()=>save(items.filter(x=>x!==term))}><X size={16}/></button><div className="watch-results">{matches.map(e=><External url={e.url} key={e.id}>{e[lang]}</External>)}{!matches.length&&<small>{phrase(lang,'目前資料沒有相符事件。','No matching events in the current dataset.')}</small>}</div></div>
    })}
  </section>
}
function App(){
  const [data,setData]=useState<Dataset|null>(null)
  const [error,setError]=useState(false)
  const [{page,search},setRoute]=useState(()=>readRoute(location.hash))
  const [prefs,setPrefs]=useState(storedPrefs)
  const [draft,setDraft]=useState(search)
  const [drawer,setDrawer]=useState(false)
  const [now,setNow]=useState(()=>new Date())
  const searchRef=useRef<HTMLInputElement>(null)
  const menuButton=useRef<HTMLButtonElement>(null)
  const menuTrigger=useRef<HTMLButtonElement|null>(null)
  const restoreFocus=useRef(false)
  const {lang,theme,zone}=prefs
  const translate=(zh:string,english:string)=>phrase(lang,zh,english)
  const locationKey=page
  const lastSync=data?.lastSuccessfulAt ? new Date(data.lastSuccessfulAt) : null
  const syncedToday=lastSync!==null && exchangeDate(lastSync)===exchangeDate(now)
  const syncTime=lastSync ? new Intl.DateTimeFormat(lang==='zh'?'zh-TW':'en-US',{
    timeZone:'America/New_York',dateStyle:'medium',timeStyle:'short',
  }).format(lastSync) : data ? day(data.asOf,lang,true) : ''
  const syncLabel=data?.snapshot ? translate('已驗證快照','Verified snapshot') : syncedToday
    ? translate('今日已同步（美東）','Synced today (ET)')
    : translate('尚待今日同步（美東）','Awaiting today’s sync (ET)')
  const focusSetting=<div className="settings-fields">
    <label>{translate('顯示語言','Language')}<select value={lang} onChange={e=>update({lang:e.target.value as Lang})}><option value="zh">繁體中文</option><option value="en">English</option></select></label>
    <label>{translate('佈景主題','Appearance')}<select value={theme} onChange={e=>update({theme:e.target.value as Theme})}><option value="dark">{translate('深色','Dark')}</option><option value="light">{translate('淺色','Light')}</option><option value="system">{translate('跟隨系統','System')}</option></select></label>
    <label>{translate('日曆時區','Calendar time zone')}<select value={zone} onChange={e=>update({zone:e.target.value as Zone})}>{Object.entries(zoneName).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
  </div>
  function update(partial:Partial<LanguageSetting>){setPrefs(old=>({...old,...partial}))}
  function openMenu(event:MouseEvent<HTMLButtonElement>){menuTrigger.current=event.currentTarget;setDrawer(true)}
  function closeMenu(){restoreFocus.current=true;setDrawer(false)}
  useEffect(()=>{
    let inFlight:AbortController|null=null
    const load=async()=>{
      if(inFlight)return
      const request=new AbortController()
      inFlight=request
      try{
        const response=await fetch(import.meta.env.BASE_URL+'data/market.json',{cache:'no-cache',signal:request.signal})
        if(!response.ok)throw new Error('HTTP '+response.status)
        const value:Dataset=await response.json()
        if(value.schema!==1||!Array.isArray(value.events)||!Array.isArray(value.treasury)||!Array.isArray(value.calendar)||!Array.isArray(value.health)||!value.metrics)throw new Error('Data schema')
        if(!request.signal.aborted){setData(value);setError(false)}
      }catch{
        if(!request.signal.aborted)setError(true)
      }finally{
        inFlight=null
      }
    }
    const refreshVisible=()=>{
      if(!document.hidden){setNow(new Date());void load()}
    }
    void load()
    const refreshTimer=window.setInterval(refreshVisible,5*60_000)
    const timer=window.setInterval(()=>setNow(new Date()),60_000)
    const onHash=()=>{const route=readRoute(location.hash);setRoute(route);setDraft(route.search);setDrawer(false);window.scrollTo(0,0)}
    const onKey=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();searchRef.current?.focus()}}
    window.addEventListener('hashchange',onHash)
    window.addEventListener('keydown',onKey)
    window.addEventListener('focus',refreshVisible)
    document.addEventListener('visibilitychange',refreshVisible)
    return ()=>{
      inFlight?.abort();clearInterval(timer);clearInterval(refreshTimer)
      window.removeEventListener('hashchange',onHash);window.removeEventListener('keydown',onKey)
      window.removeEventListener('focus',refreshVisible);document.removeEventListener('visibilitychange',refreshVisible)
    }
  },[])
  useEffect(()=>{
    if(!drawer){
      if(restoreFocus.current){menuTrigger.current?.focus();restoreFocus.current=false}
      return
    }
    menuButton.current?.focus()
    const mobile=window.matchMedia('(max-width: 860px)')
    const onResize=()=>{if(!mobile.matches)setDrawer(false)}
    const onEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();closeMenu()}}
    mobile.addEventListener('change',onResize)
    window.addEventListener('keydown',onEscape)
    return ()=>{mobile.removeEventListener('change',onResize);window.removeEventListener('keydown',onEscape)}
  },[drawer])
  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: light)')
    const change=()=>{document.documentElement.dataset.theme=theme==='system'?media.matches?'light':'dark':theme}
    change();media.addEventListener('change',change)
    document.documentElement.lang=lang==='zh'?'zh-Hant':'en'
    storage.save('ml-prefs',prefs)
    return ()=>media.removeEventListener('change',change)
  },[prefs,theme,lang])
  const goSearch=(e:FormEvent)=>{e.preventDefault();const term=draft.trim();setDraft(term);location.hash=term?'timeline?'+new URLSearchParams({q:term}):'timeline'}
  const clearSearch=()=>{setDraft('');if(search)location.hash='timeline'}
  const current=navigation.find(item=>item.id===page)!
  const navLink=(item:typeof navigation[number],mobile=false)=><a key={item.id} href={'#'+item.id} aria-current={page===item.id?'page':undefined} onClick={()=>{setDraft('');setDrawer(false)}}><item.icon size={mobile?19:17}/><span>{item[lang]}</span></a>
  const heading=page==='overview'?translate('美國市場總覽','U.S. market overview'):current[lang]
  const supporting=page==='overview'?translate('追蹤美國市場、經濟數據與重要政策。','Track U.S. markets, economic releases and policy.'):page==='timeline'?translate('用日期、類別和關鍵字查找事件。','Explore events by date, category and keyword.'):null
  return <div className="shell">
    <a className="skip" inert={drawer} href="#main-content" onClick={event=>{event.preventDefault();document.getElementById('main-content')?.focus()}}>{translate('跳至主要內容','Skip to content')}</a>
    {drawer&&<div className="backdrop" aria-hidden="true" onClick={closeMenu}/>}
    <aside id="site-sidebar" className={'sidebar'+(drawer?' visible':'')} role={drawer?'dialog':undefined} aria-modal={drawer||undefined} aria-label={drawer?translate('主選單','Main menu'):undefined}>
      {drawer&&<button ref={menuButton} className="icon-button drawer-close" aria-label={translate('關閉選單','Close menu')} onClick={closeMenu}><X size={21}/></button>}
      <a className="brand" href="#overview" onClick={()=>setDrawer(false)}><img src={import.meta.env.BASE_URL+'mark.svg'} width="34" height="34" alt=""/><span>MarketLens <b>AI</b><small>{translate('美國市場情報','U.S. MARKET INTELLIGENCE')}</small></span></a>
      <nav aria-label={translate('主選單','Main menu')}>
        <div className="nav-group"><div>{translate('市場動態','MARKET DESK')}</div>{navigation.slice(0,5).map(item=>navLink(item))}</div>
        <div className="nav-group"><div>{translate('研究專區','RESEARCH')}</div>{navigation.slice(5,12).map(item=>navLink(item))}</div>
        <div className="nav-group"><div>{translate('工具與設定','WORKSPACE')}</div>{navigation.slice(12).map(item=>navLink(item))}</div>
      </nav>
      <a className="sidebar-foot" href="#status"><ShieldCheck size={17}/><span>{translate('資料與系統狀態','Data & system status')}</span><ArrowUpRight size={13}/></a>
    </aside>
    <div className="content-shell" inert={drawer}>
      <header className="topbar"><button className="icon-button mobile-menu" aria-label={translate('開啟選單','Open menu')} aria-controls="site-sidebar" aria-expanded={drawer} onClick={openMenu}><Menu size={22}/></button>
        <form className="search" role="search" onSubmit={goSearch}><Search size={17}/><input ref={searchRef} aria-label={translate('搜尋市場事件','Search market events')} value={draft} maxLength={160} onChange={e=>setDraft(e.target.value)} placeholder={translate('搜尋新聞、事件、股票代碼…','Search news, events or tickers…')}/>{draft||search?<button type="button" aria-label={translate('清除搜尋','Clear search')} onClick={clearSearch}><X size={15}/></button>:<kbd>⌘ K</kbd>}</form>
        <div className="top-controls"><SessionBadge lang={lang} state={session(now)}/><button className="language" type="button" aria-label={translate('切換英文','Switch to Traditional Chinese')} onClick={()=>update({lang:en(lang)?'zh':'en'})}><Globe2 size={16}/><span>{en(lang)?'繁中':'EN'}</span></button><button className="icon-button" aria-label={translate('切換深淺模式','Toggle light or dark mode')} onClick={()=>update({theme:document.documentElement.dataset.theme==='light'?'dark':'light'})}>{theme==='light'?<Moon size={19}/>:<Sun size={19}/>}</button><a className="icon-button top-settings" href="#settings" aria-label={translate('設定','Settings')}><Settings size={19}/></a></div>
      </header>
      <main id="main-content" tabIndex={-1}>
        <div className="page-heading"><div><h1>{heading}</h1>{supporting&&<p>{supporting}</p>}</div>{data&&<a className="updated" href="#status"><Clock3 size={15}/><span>{syncLabel} <strong><time dateTime={data.lastSuccessfulAt??data.asOf}>{syncTime}</time></strong></span></a>}</div>
        {error&&<section className="panel padded" role="alert"><h2>{translate('資料暫時無法載入','Data is temporarily unavailable')}</h2><button className="button" onClick={()=>location.reload()}>{translate('重新載入','Reload')}</button></section>}
        {!data&&!error&&<p role="status" className="empty">{translate('載入市場資料中…','Loading market data…')}</p>}
        {data&&<div className="page-content" key={locationKey}>
          {page==='overview'&&<><MetricCards data={data} lang={lang}/><div className="split"><DailyBrief data={data} lang={lang} now={now}/><Calendar data={data} lang={lang} zone={zone} short now={now}/></div><Chart rows={data.treasury} lang={lang}/><div className="split lower"><section className="panel event-panel"><PanelHeading title={translate('最近市場事件','Recent market events')}><a className="text-link" href="#timeline">{translate('時間軸','Timeline')} <ArrowRight size={15}/></a></PanelHeading><div className="event-list">{eventsIn(data.events,'1900-01-01',data.asOf,'all','').slice(0,4).map(event=><EventItem key={event.id} event={event} lang={lang}/>)}</div></section><IndexLinks lang={lang}/></div></>}
          {page==='brief'&&<><DailyBrief data={data} lang={lang} now={now} full/><Chart rows={data.treasury} lang={lang}/></>}
          {['timeline','news','fed','inflation','trade','earnings','tech'].includes(page)&&<>{page==='fed'&&<section className="panel padded"><span className="eyebrow">{translate('聯邦基金利率目標區間','FED FUNDS TARGET RANGE')}</span><div className="big-value">{data.metrics.fedLow==null?'—':data.metrics.fedLow.toFixed(2)+'%'} – {data.metrics.fedHigh==null?'—':data.metrics.fedHigh.toFixed(2)+'%'}</div><External url={data.metrics.fedSource??'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'}>{translate('聯準會原始公告','Federal Reserve releases')}</External></section>}
          {page==='inflation'&&<MacroIndicators data={data} lang={lang}/>}
          <RangeFilter key={page==='timeline'?search:undefined} data={data} lang={lang} page={page} search={page==='timeline'?search:''} today={exchangeDate(now)}/></>}
          {page==='rates'&&<><MetricCards data={data} lang={lang}/><Chart rows={data.treasury} lang={lang}/></>}
          {page==='calendar'&&<Calendar data={data} lang={lang} zone={zone} now={now}/>}
          {page==='watchlist'&&<Watchlist data={data} lang={lang}/>}
          {page==='academy'&&<div className="academy">{academy.map(a=><section className="panel padded" key={a[0]}><div className="icon-tile"><BookOpen size={18}/></div><h2>{en(lang)?a[1]:a[0]}</h2><p>{en(lang)?a[3]:a[2]}</p></section>)}</div>}
          {page==='sectors'&&<MarketBoard lang={lang} theme={theme==='system'?(window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):theme}/>}
          {page==='sources'&&<><section className="panel padded"><h2>{translate('分析方法','Methodology')}</h2><p>{translate('公債利差以同一觀察日的 10 年期減 2 年期，1 個百分點等於 100 個基點。每日變動以相鄰兩筆官方觀察比較。事件以原始公告日期排列。','The Treasury curve spread subtracts the 2-year yield from the 10-year yield on the same observation date. One percentage point equals 100 basis points. Daily changes use consecutive official observations. Events use original publication dates.')}</p><p>{translate('公告與公司財報可用來確認具體事件。經濟傳導是條件式推論，市場漲跌的因果需要獨立證據。','Original releases and filings establish events. Economic mechanisms are conditional interpretations. Market causality requires separate evidence.')}</p><External url={treasuryURL}>U.S. Treasury</External> <External url="https://www.bls.gov/bls/api_features.htm">BLS</External> <External url="https://www.federalreserve.gov/feeds/feeds.htm">Federal Reserve</External> <External url="https://www.bea.gov/news/schedule">BEA</External> <External url="https://ustr.gov/">USTR</External></section><IndexLinks lang={lang} full/></>}
          {page==='status'&&<StatusPanel data={data} lang={lang} zone={zone}/>}
          {page==='settings'&&<section className="panel padded"><h2>{translate('顯示偏好','Display preferences')}</h2>{focusSetting}</section>}
        </div>}
        <footer className="footer"><span>MarketLens AI</span><span>{translate('獨立市場研究工具 · 官方來源與方法','Independent market research · Official sources and methodology')}</span><a href="#sources" aria-label={translate('分析方法','Methodology')}><CircleHelp size={17}/></a></footer>
      </main>
    </div>
    <nav className="mobile-nav" inert={drawer} aria-label={translate('行動版導覽','Mobile navigation')}>{[navigation[0],navigation[2],navigation[3],navigation[4]].map(item=>navLink(item,true))}<button aria-controls="site-sidebar" aria-expanded={drawer} onClick={openMenu}><Menu size={19}/><span>{translate('更多','More')}</span></button></nav>
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
