import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import {
  Activity, ArrowDownRight, ArrowRight, ArrowUpRight, BarChart3, BookOpen, CalendarDays,
  Check, ChevronDown, CircleHelp, Clock3, Cpu, Download, ExternalLink, FileText, Globe2,
  LayoutDashboard, ListFilter, Menu, Moon, Newspaper, Scale, Search, Settings, ShieldCheck,
  Star, Sun, TrendingUp, X, Zap
} from 'lucide-react'
import { Chart } from './Chart'
import { bp, day, eventsIn, exchangeDate, ics, indexLinks, labels, nyseURL, phrase, safeURL, session, shift, sign, treasuryURL } from './domain'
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
  {id:'sectors',zh:'產業表現',en:'Sectors',icon:BarChart3},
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
const pageFromHash=()=>navigation.find(x=>x.id===location.hash.slice(1))?.id??'overview'
const storage={
  read<T,>(key:string, fallback:T):T {try {const value=localStorage.getItem(key);return value===null?fallback:JSON.parse(value)}catch{return fallback}},
  save(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value))}catch{/* session state is still available */}}
}
const localDayTime=(entry:Entry,zone:Zone,lang:Lang)=>{
  const [h,m]=entry.time.split(':').map(Number)
  const hour=h??0, minute=m??0
  const base=new Date(entry.date+'T12:00:00Z')
  const dstOffset=Number(new Intl.DateTimeFormat('en',{timeZone:'America/New_York',timeZoneName:'longOffset'}).formatToParts(base).find(x=>x.type==='timeZoneName')?.value.match(/GMT([+-]\d\d)/)?.[1]??-5)
  const date=new Date(Date.parse(entry.date+'T00:00:00Z')+((hour-dstOffset)*60+minute)*60000)
  const stamp=new Intl.DateTimeFormat(lang==='zh'?'zh-TW':'en-US',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(date)
  return {stamp,date:new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(date)}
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
function RangeFilter({data,lang,page,search}:{data:Dataset;lang:Lang;page:Page;search:string}){
  const [range,setRange]=useState('30')
  const [from,setFrom]=useState(shift(data.asOf,-29))
  const [to,setTo]=useState(data.asOf)
  const [kind,setKind]=useState<Kind|'all'>('all')
  const kindForPage=page in labels?page as Kind:null
  const selected=kindForPage??kind
  const low=range==='custom'?from:shift(data.asOf,-Number(range)+1),high=range==='custom'?to:data.asOf
  const found=low&&high&&low<=high?eventsIn(data.events,low,high,selected,search):[]
  return <section className="panel event-panel">
    <PanelHeading title={search?phrase(lang,'搜尋結果','Search results'):phrase(lang,'已驗證的市場事件','Verified market events')}>
      <span className="small-label">{found.length} {phrase(lang,'則事件','events')}</span>
    </PanelHeading>
    <div className="filters"><div className="segmented" aria-label={phrase(lang,'日期區間','Date range')}>{['7','14','30','90','custom'].map(n=><button key={n} aria-pressed={range===n} onClick={()=>setRange(n)}>{n==='custom'?phrase(lang,'自訂','Custom'):n+phrase(lang,'天','D')}</button>)}</div>
      {!kindForPage&&<label className="filter-select"><ListFilter size={15}/><select aria-label={phrase(lang,'事件分類','Category')} value={kind} onChange={e=>setKind(e.target.value as Kind|'all')}><option value="all">{phrase(lang,'全部分類','All categories')}</option>{Object.entries(labels).map(([key,name])=><option value={key} key={key}>{L(lang,name)}</option>)}</select></label>}
    </div>
    {range==='custom'&&<div className="filters custom-date"><label>{phrase(lang,'開始','From')}<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>{phrase(lang,'結束','To')}<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>{low>high&&<span role="alert">{phrase(lang,'確認開始與結束日期','Check the start and end dates')}</span>}</div>}
    <div className="event-list">{found.length?found.map(event=><EventItem key={event.id} event={event} lang={lang}/>):<p className="empty">{phrase(lang,'這個區間沒有符合條件的事件。試試延長日期區間。','No matches for this period. Try a wider range.')}</p>}</div>
  </section>
}
function EventItem({event,lang}:{event:Event;lang:Lang}){
  const official=event.source!=='NVIDIA'
  return <details className="event">
    <summary><span className="event-date">{day(event.date,lang)}</span><span className="event-title"><span className={'tag '+event.kind}>{L(lang,labels[event.kind])}</span><strong>{event[lang]}</strong></span><ChevronDown size={17} aria-hidden="true"/></summary>
    <div className="event-body">
      <div className="event-meta"><span>{official?phrase(lang,'官方原始來源','Official primary source'):phrase(lang,'公司自行公布 · 單一來源','Issuer reported · single source')}</span>
        {event.stage&&<span className="tag trade">{event.stage==='proposed'?phrase(lang,'擬議','Proposed'):event.stage==='effective'?phrase(lang,'已生效','Effective'):phrase(lang,'請查閱公告確認生效狀態','Check the notice for effective status')}</span>}
      </div>
      <h3>{phrase(lang,'已確認事實','Confirmed facts')}</h3><p>{en(lang)?event.factEn:event.factZh}</p>
      <h3>{phrase(lang,'可能的經濟影響','Economic mechanism')}</h3><p>{en(lang)?event.logicEn:event.logicZh}</p>
      <External url={event.url}>{event.source} · {phrase(lang,'原始公告','Original release')}</External>
    </div>
  </details>
}
function Calendar({data,lang,zone,short=false,today}:{data:Dataset;lang:Lang;zone:Zone;short?:boolean;today:string}){
  const blsCalendarFetched=data.health.some(feed=>feed.source==='BLS Calendar'&&feed.status==='ok')
  const future=data.calendar.filter(e=>e.date>=today).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time))
  const download=(entry:Entry)=>{
    const url=URL.createObjectURL(new Blob([ics(entry)],{type:'text/calendar;charset=utf-8'}))
    const anchor=document.createElement('a');anchor.href=url;anchor.download=entry.id+'-'+entry.date+'.ics';anchor.click()
    window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section className="panel calendar-panel"><PanelHeading title={phrase(lang,'接下來關注','On the calendar')} subtitle={phrase(lang,'經濟日曆','ECONOMIC CALENDAR')}><span className="small-label">{zoneName[zone]}</span></PanelHeading>
    <div className="calendar-list">{future.slice(0,short?3:undefined).map(e=>{const when=localDayTime(e,zone,lang);return <div className="calendar-row" key={e.id}>
      <div className="date-block"><strong>{when.date.slice(8)}</strong><span>{new Intl.DateTimeFormat(en(lang)?'en-US':'zh-TW',{month:'short',timeZone:'UTC'}).format(new Date(when.date+'T12:00:00Z'))}</span></div>
      <div><External url={e.url}>{e[lang]}</External><small>{when.stamp} {zoneName[zone]} <span>·</span> {e.source}{e.source==='BLS'&&!blsCalendarFetched&&<> <span>·</span> {phrase(lang,'已核對快照','Verified snapshot')}</>}</small></div>
      {!short&&<button className="icon-button" aria-label={phrase(lang,'下載行事曆','Download calendar file')+' '+e[lang]} onClick={()=>download(e)}><Download size={16}/></button>}
    </div>})}{!future.length&&<p className="empty">{phrase(lang,'目前沒有已驗證的未來公告時間。','No verified upcoming release dates are available.')}</p>}
    {!short&&!blsCalendarFetched&&future.some(entry=>entry.source==='BLS')&&<p className="small-note">{phrase(lang,'BLS 自動日曆更新目前不可用。上列 BLS 日期來自已核對的時程快照，點開事件可查看官方最新安排。','The BLS calendar feed is currently unavailable. Listed BLS releases use a verified schedule snapshot. Open an event for the official schedule.')}</p>}</div>
    {short&&<a className="text-link calendar-link" href="#calendar">{phrase(lang,'查看完整日曆','View full calendar')} <ArrowRight size={15}/></a>}
  </section>
}
function Brief({lang,data,full=false}:{lang:Lang;data:Dataset;full?:boolean}){
  const last=data.treasury.at(-1),prev=data.treasury.at(-2)
  const change=bp(last?.[2],prev?.[2])
  const recent=eventsIn(data.events,shift(data.asOf,-6),data.asOf,'all','').slice(0,full?8:3)
  const title=change==null?phrase(lang,'等待下一筆可比較的公債資料','Waiting for comparable Treasury observations'):change===0?phrase(lang,'10 年期公債殖利率持平','10-year Treasury yield was unchanged'):phrase(lang,change<0?'10 年期公債殖利率回落':'10 年期公債殖利率上升',change<0?'10-year Treasury yield moved lower':'10-year Treasury yield moved higher')
  return <section className="panel brief-panel"><div className="brief-inner">
    <div className="brief-header"><span className="icon-tile"><Zap size={19}/></span><div><div className="eyebrow">{phrase(lang,'每日市場簡報','DAILY MARKET BRIEF')}</div><span className="brief-date">{day(data.asOf,lang,true)}</span></div><span className="small-label brief-badge">{phrase(lang,'規則式摘要','RULE-BASED')}</span></div>
    <h2>{title}</h2>
    {last&&change!=null&&<p className="brief-copy">{phrase(lang,`截至 ${day(last[0],lang)}，10 年期公債殖利率為 ${last[2]?.toFixed(2)}%，較前一筆官方觀察 ${sign(change)} 個基點。同期公告可補充背景，股指漲跌歸因仍需要行情與報導交叉驗證。`,`The 10-year Treasury yield was ${last[2]?.toFixed(2)}% on ${day(last[0],lang)}, ${sign(change)} basis points from the previous official observation. Releases offer context. Equity attribution needs price data and corroborating reporting.`)}</p>}
    <div className="brief-evidence">{recent.map(e=><External key={e.id} url={e.url}><i className={e.kind}/><span>{e[lang]}</span></External>)}</div>
    {full&&<div className="brief-logic"><h3>{phrase(lang,'為什麼值得關注','Why it matters')}</h3><p>{phrase(lang,'在現金流和風險溢酬維持相同時，較低的折現率會提高未來現金流的現值。殖利率也可能因成長預期、避險需求或公債供給而變動。','Holding cash flows and risk premiums constant, a lower discount rate raises present values. Growth expectations, safety demand and bond supply can also move yields.')}</p><External url={treasuryURL}>{phrase(lang,'核對公債原始數據','Check the Treasury observations')}</External></div>}
    {!full&&<a href="#brief" className="text-link">{phrase(lang,'閱讀完整簡報','Read the full brief')} <ArrowRight size={15}/></a>}
  </div></section>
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
  const [items,setItems]=useState(()=>storage.read('ml-watch',['NVDA']))
  const [entry,setEntry]=useState('')
  function save(next:string[]){setItems(next);storage.save('ml-watch',next)}
  const add=(e:FormEvent)=>{e.preventDefault();const value=entry.trim();if(value&&!items.some(item=>item.toLowerCase()===value.toLowerCase())&&items.length<30){save([...items,value]);setEntry('')}}
  return <section className="panel padded"><h2>{phrase(lang,'自選主題與股票','Tracked topics and tickers')}</h2><form className="watch-form" onSubmit={add}><input aria-label={phrase(lang,'股票代碼或主題','Ticker or topic')} placeholder={phrase(lang,'例如 NVDA 或關稅','e.g. NVDA or tariffs')} maxLength={45} required value={entry} onChange={e=>setEntry(e.target.value)}/><button className="button primary">{phrase(lang,'加入','Add')}</button></form>
    {items.map((term,i)=><div className="watch-entry" key={term}><strong>{term}</strong><button className="icon-button" type="button" disabled={i===0} aria-label={phrase(lang,'往上移動','Move up')+' '+term} onClick={()=>{const next=[...items];[next[i-1],next[i]]=[next[i]!,next[i-1]!];save(next)}}>↑</button><button className="icon-button" type="button" aria-label={phrase(lang,'移除','Remove')+' '+term} onClick={()=>save(items.filter(x=>x!==term))}><X size={16}/></button><div className="watch-results">{eventsIn(data.events,'1900-01-01',data.asOf,'all',term).slice(0,3).map(e=><External url={e.url} key={e.id}>{e[lang]}</External>)}{!eventsIn(data.events,'1900-01-01',data.asOf,'all',term).length&&<small>{phrase(lang,'目前資料沒有相符事件。','No matching events in the current dataset.')}</small>}</div></div>)}
  </section>
}
function App(){
  const [data,setData]=useState<Dataset|null>(null)
  const [error,setError]=useState(false)
  const [page,setPage]=useState<Page>(pageFromHash)
  const [prefs,setPrefs]=useState<LanguageSetting>(()=>({...initial,...storage.read('ml-prefs',initial)}))
  const [search,setSearch]=useState('')
  const [draft,setDraft]=useState('')
  const [drawer,setDrawer]=useState(false)
  const [now,setNow]=useState(()=>new Date())
  const searchRef=useRef<HTMLInputElement>(null)
  const {lang,theme,zone}=prefs
  const translate=(zh:string,english:string)=>phrase(lang,zh,english)
  const locationKey=page
  const today=exchangeDate(now)
  const focusSetting=<div className="settings-fields">
    <label>{translate('顯示語言','Language')}<select value={lang} onChange={e=>update({lang:e.target.value as Lang})}><option value="zh">繁體中文</option><option value="en">English</option></select></label>
    <label>{translate('佈景主題','Appearance')}<select value={theme} onChange={e=>update({theme:e.target.value as Theme})}><option value="dark">{translate('深色','Dark')}</option><option value="light">{translate('淺色','Light')}</option><option value="system">{translate('跟隨系統','System')}</option></select></label>
    <label>{translate('日曆時區','Calendar time zone')}<select value={zone} onChange={e=>update({zone:e.target.value as Zone})}>{Object.entries(zoneName).map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>
  </div>
  function update(partial:Partial<LanguageSetting>){setPrefs(old=>({...old,...partial}))}
  useEffect(()=>{
    let active=true
    fetch(import.meta.env.BASE_URL+'data/market.json').then(response=>{if(!response.ok)throw new Error('HTTP '+response.status);return response.json()}).then((value:Dataset)=>{if(value.schema!==1||!Array.isArray(value.events)||!Array.isArray(value.treasury))throw new Error('Data schema');if(active)setData(value)}).catch(()=>{if(active)setError(true)})
    const timer=window.setInterval(()=>setNow(new Date()),60_000)
    const onHash=()=>{setPage(pageFromHash());setDrawer(false);window.scrollTo(0,0)}
    const onKey=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();searchRef.current?.focus()}if(e.key==='Escape')setDrawer(false)}
    window.addEventListener('hashchange',onHash)
    window.addEventListener('keydown',onKey)
    return ()=>{active=false;clearInterval(timer);window.removeEventListener('hashchange',onHash);window.removeEventListener('keydown',onKey)}
  },[])
  useEffect(()=>{
    const media=window.matchMedia('(prefers-color-scheme: light)')
    const change=()=>{document.documentElement.dataset.theme=theme==='system'?media.matches?'light':'dark':theme}
    change();media.addEventListener('change',change)
    document.documentElement.lang=lang==='zh'?'zh-Hant':'en'
    storage.save('ml-prefs',prefs)
    return ()=>media.removeEventListener('change',change)
  },[prefs,theme,lang])
  const goSearch=(e:FormEvent)=>{e.preventDefault();setSearch(draft.trim());location.hash='timeline'}
  const clearSearch=()=>{setSearch('');setDraft('')}
  const current=navigation.find(item=>item.id===page)!
  const navLink=(item:typeof navigation[number],mobile=false)=><a key={item.id} href={'#'+item.id} aria-current={page===item.id?'page':undefined} onClick={()=>{clearSearch();if(mobile)setDrawer(false)}}><item.icon size={mobile?19:17}/><span>{item[lang]}</span></a>
  const heading=page==='overview'?translate('美國市場總覽','U.S. market overview'):current[lang]
  const supporting=page==='overview'?translate('追蹤美國市場、經濟數據與重要政策。','Track U.S. markets, economic releases and policy.'):page==='timeline'?translate('用日期、類別和關鍵字查找事件。','Explore events by date, category and keyword.'):null
  return <div className="shell">
    <a className="skip" href="#main-content">{translate('跳至主要內容','Skip to content')}</a>
    {drawer&&<button className="backdrop" aria-label={translate('關閉選單','Close menu')} onClick={()=>setDrawer(false)}/>}
    <aside className={'sidebar'+(drawer?' visible':'')}>
      <a className="brand" href="#overview" onClick={clearSearch}><img src={import.meta.env.BASE_URL+'mark.svg'} width="34" height="34" alt=""/><span>MarketLens <b>AI</b><small>{translate('美國市場情報','U.S. MARKET INTELLIGENCE')}</small></span></a>
      <nav aria-label={translate('主選單','Main menu')}>
        <div className="nav-group"><div>{translate('市場動態','MARKET DESK')}</div>{navigation.slice(0,5).map(item=>navLink(item))}</div>
        <div className="nav-group"><div>{translate('研究專區','RESEARCH')}</div>{navigation.slice(5,12).map(item=>navLink(item))}</div>
        <div className="nav-group"><div>{translate('工具與設定','WORKSPACE')}</div>{navigation.slice(12).map(item=>navLink(item))}</div>
      </nav>
      <a className="sidebar-foot" href="#status"><ShieldCheck size={17}/><span>{translate('資料與系統狀態','Data & system status')}</span><ArrowUpRight size={13}/></a>
    </aside>
    <div className="content-shell">
      <header className="topbar"><button className="icon-button mobile-menu" aria-label={translate('開啟選單','Open menu')} onClick={()=>setDrawer(true)}><Menu size={22}/></button>
        <form className="search" role="search" onSubmit={goSearch}><Search size={17}/><input ref={searchRef} aria-label={translate('搜尋市場事件','Search market events')} value={draft} onChange={e=>setDraft(e.target.value)} placeholder={translate('搜尋新聞、事件、股票代碼…','Search news, events or tickers…')}/>{draft?<button type="button" aria-label={translate('清除搜尋','Clear search')} onClick={clearSearch}><X size={15}/></button>:<kbd>⌘ K</kbd>}</form>
        <div className="top-controls"><SessionBadge lang={lang} state={session(now)}/><button className="language" type="button" aria-label={translate('切換英文','Switch to Traditional Chinese')} onClick={()=>update({lang:en(lang)?'zh':'en'})}><Globe2 size={16}/><span>{en(lang)?'繁中':'EN'}</span></button><button className="icon-button" aria-label={translate('切換深淺模式','Toggle light or dark mode')} onClick={()=>update({theme:document.documentElement.dataset.theme==='light'?'dark':'light'})}>{theme==='light'?<Moon size={19}/>:<Sun size={19}/>}</button><a className="icon-button top-settings" href="#settings" aria-label={translate('設定','Settings')}><Settings size={19}/></a></div>
      </header>
      <main id="main-content" tabIndex={-1}>
        <div className="page-heading"><div><h1>{heading}</h1>{supporting&&<p>{supporting}</p>}</div>{data&&<a className="updated" href="#status"><Clock3 size={15}/><span>{data.snapshot?translate('已驗證快照','Verified snapshot'):translate('最近成功抓取日（美東）','Last successful data fetch (ET)')} <strong>{day(data.asOf,lang,true)}</strong></span></a>}</div>
        {error&&<section className="panel padded" role="alert"><h2>{translate('資料暫時無法載入','Data is temporarily unavailable')}</h2><button className="button" onClick={()=>location.reload()}>{translate('重新載入','Reload')}</button></section>}
        {!data&&!error&&<p role="status" className="empty">{translate('載入市場資料中…','Loading market data…')}</p>}
        {data&&<div className="page-content" key={locationKey}>
          {page==='overview'&&<><MetricCards data={data} lang={lang}/><div className="split"><Brief data={data} lang={lang}/><Calendar data={data} lang={lang} zone={zone} short today={today}/></div><Chart rows={data.treasury} lang={lang}/><div className="split lower"><section className="panel event-panel"><PanelHeading title={translate('最近市場事件','Recent market events')}><a className="text-link" href="#timeline">{translate('時間軸','Timeline')} <ArrowRight size={15}/></a></PanelHeading><div className="event-list">{eventsIn(data.events,'1900-01-01',data.asOf,'all','').slice(0,4).map(event=><EventItem key={event.id} event={event} lang={lang}/>)}</div></section><IndexLinks lang={lang}/></div></>}
          {page==='brief'&&<><Brief data={data} lang={lang} full/><Chart rows={data.treasury} lang={lang}/></>}
          {['timeline','news','fed','inflation','trade','earnings','tech'].includes(page)&&<>{page==='fed'&&<section className="panel padded"><span className="eyebrow">{translate('聯邦基金利率目標區間','FED FUNDS TARGET RANGE')}</span><div className="big-value">{data.metrics.fedLow==null?'—':data.metrics.fedLow.toFixed(2)+'%'} – {data.metrics.fedHigh==null?'—':data.metrics.fedHigh.toFixed(2)+'%'}</div><External url={data.metrics.fedSource??'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'}>{translate('聯準會原始公告','Federal Reserve releases')}</External></section>}
          {page==='inflation'&&<section className="panel padded macro-panel"><div><span className="eyebrow">{translate('整體 CPI 月增率','HEADLINE CPI MoM')}</span><div className="big-value">{data.metrics.cpiMoM?.toFixed(1)??'—'}%</div></div><div><span className="eyebrow">{translate('核心 CPI 月增率','CORE CPI MoM')}</span><div className="big-value">{data.metrics.coreCpiMoM?.toFixed(1)??'—'}%</div></div><div><span className="eyebrow">{translate('整體 CPI 年增率','HEADLINE CPI YoY')}</span><div className="big-value">{data.metrics.cpiYoY==null?'—':data.metrics.cpiYoY.toFixed(1)+'%'}</div></div><p className="muted">{data.metrics.month} · {translate('BLS 官方資料','BLS official observations')}</p></section>}
          <RangeFilter data={data} lang={lang} page={page} search={page==='timeline'?search:''}/></>}
          {page==='rates'&&<><MetricCards data={data} lang={lang}/><Chart rows={data.treasury} lang={lang}/></>}
          {page==='calendar'&&<Calendar data={data} lang={lang} zone={zone} today={today}/>}
          {page==='watchlist'&&<Watchlist data={data} lang={lang}/>}
          {page==='academy'&&<div className="academy">{academy.map(a=><section className="panel padded" key={a[0]}><div className="icon-tile"><BookOpen size={18}/></div><h2>{en(lang)?a[1]:a[0]}</h2><p>{en(lang)?a[3]:a[2]}</p></section>)}</div>}
          {page==='sectors'&&<section className="panel padded"><h2>{translate('產業即時報價','Sector quotes')}</h2><p className="muted">{translate('本站目前沒有可公開轉載的產業行情。','Publicly redistributable sector pricing is unavailable in this dataset.')}</p><External url="https://www.spglobal.com/spdji/en/index-family/equity/us-equity/sp-sectors/">{translate('前往 S&P 產業指數','Open the S&P sector indexes')}</External></section>}
          {page==='sources'&&<><section className="panel padded"><h2>{translate('分析方法','Methodology')}</h2><p>{translate('公債利差以同一觀察日的 10 年期減 2 年期，1 個百分點等於 100 個基點。每日變動以相鄰兩筆官方觀察比較。事件以原始公告日期排列。','The Treasury curve spread subtracts the 2-year yield from the 10-year yield on the same observation date. One percentage point equals 100 basis points. Daily changes use consecutive official observations. Events use original publication dates.')}</p><p>{translate('公告與公司財報可用來確認具體事件。經濟傳導是條件式推論，市場漲跌的因果需要獨立證據。','Original releases and filings establish events. Economic mechanisms are conditional interpretations. Market causality requires separate evidence.')}</p><External url={treasuryURL}>U.S. Treasury</External> <External url="https://www.bls.gov/bls/api_features.htm">BLS</External> <External url="https://www.federalreserve.gov/feeds/feeds.htm">Federal Reserve</External> <External url="https://www.bea.gov/news/schedule">BEA</External> <External url="https://ustr.gov/">USTR</External></section><IndexLinks lang={lang} full/></>}
          {page==='status'&&<section className="panel padded"><h2>{translate('資料來源狀態','Data source status')}</h2><p className="muted">{data.snapshot?translate('本站正顯示已驗證快照，最近一次成功排程尚未建立。','The site is serving a verified snapshot. No successful scheduled run is recorded.'):translate('各來源分別顯示抓取狀態和最後資料日期。','Each source shows its fetch status and last data date.')}</p><div className="status-list">{data.health.map(h=><div key={h.source}><span>{h.source}</span><span className="small-label">{h.status==='snapshot'?translate('來源快照','Snapshot'):h.status==='ok'?translate('抓取成功','Fetched'):h.status==='stale'?translate('沿用最後資料','Last good data'):translate('目前無法取得','Unavailable')}</span><time>{h.date}</time></div>)}</div></section>}
          {page==='settings'&&<section className="panel padded"><h2>{translate('顯示偏好','Display preferences')}</h2>{focusSetting}</section>}
        </div>}
        <footer className="footer"><span>MarketLens AI</span><span>{translate('獨立市場研究工具 · 官方來源與方法','Independent market research · Official sources and methodology')}</span><a href="#sources" aria-label={translate('分析方法','Methodology')}><CircleHelp size={17}/></a></footer>
      </main>
    </div>
    <nav className="mobile-nav" aria-label={translate('行動版導覽','Mobile navigation')}>{[navigation[0],navigation[2],navigation[3],navigation[4]].map(item=>navLink(item,true))}<button onClick={()=>setDrawer(true)}><Menu size={19}/><span>{translate('更多','More')}</span></button></nav>
  </div>
}
createRoot(document.getElementById('root')!).render(<App/>)
