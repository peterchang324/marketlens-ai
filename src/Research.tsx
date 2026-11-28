import { ArrowRight, Download, Zap } from 'lucide-react'
import { Chart } from './Chart'
import { bp, day, eventsIn, indexLinks, labels, phrase, releaseInstant, shift, sign, treasuryPeriod, treasuryURL } from './domain'
import type { Dataset, Event, Lang } from './domain'

const dash='—'
const rate=(value:number|null|undefined)=>value==null?dash:value.toFixed(2)+'%'
const basis=(value:number|null|undefined)=>value==null?dash:sign(value)+' bp'
const equityLinks=indexLinks.filter(([name])=>name==='S&P 500'||name==='Nasdaq Composite')

function EquitySources({lang}:{lang:Lang}) {
  return <div className="equity-sources">
    <span>{phrase(lang,'美股表現 · 站內無報價','Equity performance · quotes at source')}</span>
    {equityLinks.map(([name,,url])=><a key={name} href={url} target="_blank" rel="noreferrer">{name} ↗</a>)}
  </div>
}

export function PeriodAnalysis({data,lang,from,to,events}:{data:Dataset;lang:Lang;from:string;to:string;events:Event[]}) {
  const period=treasuryPeriod(data.treasury,from,to)
  const coverage=[data.treasury[0]?.[0],data.treasury.at(-1)?.[0]]
  const values=[
    [phrase(lang,'起點 · 10 年期','First · 10-year'),rate(period.first?.[2]),period.first?.[0]],
    [phrase(lang,'終點 · 10 年期','Last · 10-year'),rate(period.last?.[2]),period.last?.[0]],
    [phrase(lang,'區間殖利率變動','Period yield change'),basis(period.change),null],
    [phrase(lang,'高點至後續低點','Peak-to-trough yield move'),basis(period.fall),period.trough],
    [phrase(lang,'低點至後續高點','Trough-to-peak yield move'),basis(period.rebound),period.reboundDate],
    [phrase(lang,'最大單次上升／下降','Largest observation rise / fall'),basis(period.biggestRise)+' / '+basis(period.biggestFall),null],
  ]
  const firstEvent=data.events.reduce((first,event)=>!first||event.date<first?event.date:first,'')
  const latestEvent=data.events.reduce((latest,event)=>event.date>latest?event.date:latest,'')
  return <>
    <section className="panel padded period-summary" aria-labelledby="period-title">
      <h2 id="period-title">{phrase(lang,'區間分析','Period analysis')}</h2>
      <p className="muted">{from} – {to} · {period.observations.length} {phrase(lang,'筆 10 年期公債觀察值','10-year Treasury observations')}</p>
      <div className="period-grid">{values.map(([name,value,date])=><div key={name}>
        <span className="eyebrow">{name}</span><strong>{value}</strong>{date&&<small>{date}</small>}
      </div>)}</div>
      <div className="coverage-note">
        <p>{phrase(lang,'公債資料範圍','Treasury data range')} {coverage[0]??dash} – {coverage[1]??dash} · {phrase(lang,'事件收錄日期','Recorded event dates')} {firstEvent||dash} – {latestEvent||dash}</p>
        <p>{phrase(lang,'指標使用所選日期內實際觀察。殖利率變動以基點計，股指報酬與回落目前無可計算的站內行情。','Figures use observations within the selected dates. Yield changes are in basis points. Index returns and drawdowns require an in-site price series.')}</p>
      </div>
      <EquitySources lang={lang}/>
    </section>
    <Chart rows={data.treasury} lang={lang} bounds={{from,to}} events={events}/>
  </>
}

export function DailyBrief({data,lang,full=false,now}:{data:Dataset;lang:Lang;full?:boolean;now:Date}) {
  const last=data.treasury.at(-1),prev=data.treasury.at(-2)
  const change=bp(last?.[2],prev?.[2])
  const recent=eventsIn(data.events,shift(data.asOf,-6),data.asOf,'all','').slice(0,5)
  const upcoming=data.calendar.filter(entry=>releaseInstant(entry)>=now).slice().sort((a,b)=>releaseInstant(a).getTime()-releaseInstant(b).getTime()).slice(0,3)
  const title=change==null?phrase(lang,'等待可比較的公債資料','Waiting for comparable Treasury observations'):phrase(lang,'美債 10 年期 '+basis(change),'10-year Treasury '+basis(change))
  const observation=last&&change!=null?phrase(lang,
    `${day(last[0],lang,true)} 最新官方觀察為 ${rate(last[2])}，較 ${day(prev![0],lang)} 變動 ${basis(change)}。`,
    `The latest official observation on ${day(last[0],lang,true)} was ${rate(last[2])}, ${basis(change)} versus ${day(prev![0],lang)}.`):''
  const limit=phrase(lang,'目前缺少可公開轉載的股指序列與經核對的市場歸因。以下公告提供背景，仍需用公布時間、價格反應與獨立報導交叉驗證。','An authorized index series and corroborated market attribution are unavailable. These releases provide context. Match their publication times with observed prices and independent reporting before assigning causes.')
  const download=()=>{
    const lines=['# '+phrase(lang,'MarketLens 每日市場簡報','MarketLens daily market brief'),'',
      data.asOf,'','## '+title,observation,limit,'',
      ...recent.flatMap(e=>['### '+e[lang]+' · '+e.date,lang==='zh'?e.factZh:e.factEn,lang==='zh'?e.logicZh:e.logicEn,e.url,'']),
      ...upcoming.map(e=>e.date+' '+e.time+' ET · '+e[lang]+' · '+e.url),'',treasuryURL]
    const url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/markdown;charset=utf-8'}))
    const link=document.createElement('a')
    link.href=url
    link.download='marketlens-'+data.asOf+'-'+lang+'.md'
    link.click()
    window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section className="panel brief-panel"><div className="brief-inner">
    <div className="brief-header"><span className="icon-tile"><Zap size={19}/></span><div><div className="eyebrow">{phrase(lang,'每日市場簡報','DAILY MARKET BRIEF')}</div><span className="brief-date">{day(data.asOf,lang,true)}</span></div><span className="small-label brief-badge">{phrase(lang,'規則式摘要','RULE-BASED')}</span></div>
    <h2>{title}</h2>
    {observation&&<p className="brief-copy">{observation} <a href={treasuryURL} target="_blank" rel="noreferrer">{phrase(lang,'財政部數據','Treasury data')} ↗</a></p>}
    <EquitySources lang={lang}/>
    <h3 className="brief-section-title">{phrase(lang,'近期官方公告','Recent official releases')}</h3>
    {recent.length?<div className="brief-evidence">{recent.slice(0,full?5:3).map(e=>
      <div className="brief-source" key={e.id}><a href={e.url} target="_blank" rel="noreferrer"><i className={e.kind}/><span>{e[lang]}</span><span aria-hidden="true">↗</span></a>
        {full&&<div className="driver-detail"><small>{e.date} · {e.source} · {labels[e.kind][lang==='zh'?0:1]}</small><p><strong>{phrase(lang,'事實','Fact')}</strong> {lang==='zh'?e.factZh:e.factEn}</p><p><strong>{phrase(lang,'可能影響','Possible mechanism')}</strong> {lang==='zh'?e.logicZh:e.logicEn}</p></div>}
      </div>)}</div>:<p className="muted">{phrase(lang,'最近七天沒有已收錄公告。','No releases collected in the last seven days.')}</p>}
    {full&&<>
      <div className="brief-logic"><h3>{phrase(lang,'市場歸因與不確定性','Attribution and uncertainty')}</h3><p>{limit}</p></div>
      <h3 className="brief-section-title">{phrase(lang,'接下來關注','What to watch next')}</h3>
      <ul className="brief-upcoming">{upcoming.map(e=><li key={e.id}><a href={e.url} target="_blank" rel="noreferrer">{e.date} {e.time} ET · {e[lang]} ↗</a></li>)}</ul>
      {!upcoming.length&&<p className="muted">{phrase(lang,'沒有已核對的未來時間。','No verified upcoming times.')}</p>}
      <button className="button export-brief" onClick={download}><Download size={15}/>{phrase(lang,'下載簡報 Markdown','Download brief as Markdown')}</button>
    </>}
    {!full&&<a href="#brief" className="text-link">{phrase(lang,'閱讀完整簡報','Read the full brief')} <ArrowRight size={15}/></a>}
  </div></section>
}
