import { useId, useState } from 'react'
import { ChevronDown, ExternalLink, TrendingDown, TrendingUp } from 'lucide-react'
import { bp,chartPointIndex,day,phrase,shift,sign,treasuryURL } from './domain'
import type { Event,Lang,YieldRow } from './domain'

const series = [{ id:2 as const, label:'10Y', color:'var(--accent)' }, { id:1 as const, label:'2Y', color:'var(--chart-blue)' }, { id:3 as const, label:'30Y', color:'var(--chart-orange)' }]
const width=760, height=240, left=45, right=23, top=16, bottom=28
export function Chart({rows,lang,bounds,events=[]}:{rows:YieldRow[];lang:Lang;bounds?:{from:string;to:string};events?:Event[]}) {
  const [range,setRange]=useState(30)
  const [active,setActive]=useState<number[]>([2,1])
  const [cursor,setCursor]=useState<number|null>(null)
  const [pickedDate,setPickedDate]=useState<string|null>(null)
  const gradient=useId()
  const end=bounds?.to??rows.at(-1)?.[0]
  const start=bounds?.from??(end?shift(end,-range+1):'')
  const points=end?rows.filter(row=>row[0]>=start&&row[0]<=end):[]
  const dayIndex=new Map(points.map((row,index)=>[row[0],index]))
  const markedDates=[...new Set(events.map(event=>event.date))].filter(date=>dayIndex.has(date))
  const markedEvents=events.filter(event=>event.date===pickedDate)
  const numeric=points.flatMap(row=>active.flatMap(i=>typeof row[i]==='number'?[row[i] as number]:[]))
  const low=numeric.length?Math.floor((Math.min(...numeric)-.06)*5)/5:0
  const high=numeric.length?Math.ceil((Math.max(...numeric)+.06)*5)/5:1
  const x=(i:number)=>left+i*(width-left-right)/Math.max(1,points.length-1)
  const y=(v:number)=>top+(high-v)*(height-top-bottom)/(high-low)
  const pathFor=(i:number)=>{
    let start=true
    return points.map((row,k)=>{
      const val=row[i]
      if(typeof val!=='number'){start=true;return ''}
      const segment=(start?'M':'L')+x(k).toFixed(1)+' '+y(val).toFixed(1)
      start=false
      return segment
    }).join(' ')
  }
  const highlighted=cursor==null?undefined:points[cursor]
  const labels=[...new Set([0,Math.floor((points.length-1)/4),Math.floor((points.length-1)/2),Math.floor((points.length-1)*3/4),points.length-1])]
  const last=points.at(-1)
  const delta=bp(last?.[2],points.at(-2)?.[2])
  const fill=points.length>1&&points.every(r=>r[2]!=null)?pathFor(2)+' L '+x(points.length-1)+' '+(height-bottom)+' L '+left+' '+(height-bottom)+' Z':''
  return <section className="panel chart-panel" aria-labelledby="yield-chart-title">
    <div className="panel-head chart-head">
      <div><div className="eyebrow">{phrase(lang,'歷史走勢','HISTORICAL PERFORMANCE')}</div><h2 id="yield-chart-title">{phrase(lang,'美國公債殖利率','U.S. Treasury yields')}</h2></div>
      {!bounds&&<div className="segmented" aria-label={phrase(lang,'圖表區間','Chart range')}>{[7,14,30,60,90,365].map(n=><button key={n} aria-pressed={n===range} onClick={()=>{setCursor(null);setRange(n)}}>{n}{phrase(lang,'天','D')}</button>)}</div>}
    </div>
    <div className="chart-topline"><span className="big-value">{last?.[2]?.toFixed(2)??'—'}<small>%</small></span><span className="muted">{phrase(lang,'10 年期','10-year')}</span>{delta!=null&&<span className={'change '+(delta<0?'down':'up')}>{delta<0?<TrendingDown size={15}/>:<TrendingUp size={15}/>} {sign(delta)} bp</span>}</div>
    <div className="plot" onPointerLeave={()=>setCursor(null)}>
      {points.length>0&&numeric.length>0?<svg viewBox={`0 0 ${width} ${height}`} role={markedDates.length?'group':'img'} aria-label={phrase(lang,'所選年期每日殖利率走勢，數值可在下方檢視','Daily yields by maturity. A data table is below the chart.')} onPointerMove={e=>{
        const transform=e.currentTarget.getScreenCTM()
        if(!transform)return
        const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(transform.inverse())
        setCursor(chartPointIndex(point.x,left,width-right,points.length))
      }}>
        <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="var(--accent)" stopOpacity=".2"/><stop offset="1" stopColor="var(--accent)" stopOpacity="0"/></linearGradient></defs>
        {Array.from({length:5},(_,i)=>low+(high-low)*i/4).map(v=><g key={v}><line className="chart-gridline" x1={left} x2={width-right} y1={y(v)} y2={y(v)}/><text className="plot-label" x="2" y={y(v)+4}>{v.toFixed(2)}%</text></g>)}
        {active.includes(2)&&fill&&<path d={fill} fill={`url(#${gradient})`}/>}
        {series.filter(s=>active.includes(s.id)).map(s=><path key={s.id} d={pathFor(s.id)} fill="none" stroke={s.color} strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round"/>)}
        {labels.map((i,idx)=>points[i]&&<text className="plot-label" key={i} x={x(i)} y={height-6} textAnchor={idx===0?'start':idx===labels.length-1?'end':'middle'}>{day(points[i]![0],lang)}</text>)}
        {markedDates.map(date=>{
          const mark=x(dayIndex.get(date)!)
          const name=day(date,lang)+' '+phrase(lang,'查看公告','View releases')
          return <g key={date} role="button" tabIndex={0} aria-label={name} data-release-date={date} aria-pressed={pickedDate===date}
            onClick={()=>setPickedDate(date)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();setPickedDate(date)}}}>
            <line className="release-guide" x1={mark} x2={mark} y1={top+7} y2={height-bottom}/>
            <circle cx={mark} cy={top+7} r="6" className="release-dot"/>
          </g>
        })}
        {cursor!=null&&highlighted&&<g><line className="chart-guide" x1={x(cursor)} x2={x(cursor)} y1={top} y2={height-bottom}/>{series.filter(s=>active.includes(s.id)).map(s=>highlighted[s.id]!=null?<circle key={s.id} cx={x(cursor)} cy={y(highlighted[s.id]!)} r="4" fill={s.color}/>:null)}</g>}
      </svg>:<p className="empty">{phrase(lang,'此期間沒有公債資料。','No Treasury data in this period.')}</p>}
      {highlighted&&<div className="chart-tooltip"><time dateTime={highlighted[0]}>{day(highlighted[0],lang,true)}</time>{series.filter(s=>active.includes(s.id)).map(s=><span key={s.id}>{s.label} · {highlighted[s.id]?.toFixed(2)??'—'}%</span>)}</div>}
    </div>
    {markedDates.length>0&&<p className="chart-annotation muted">{phrase(lang,'標記代表公告日與觀察日重合。日資料無法確認盤中先後或因果。','Markers align release dates to observation dates. Daily yields cannot establish intraday order or causation.')}</p>}
    {markedEvents.length>0&&<ul className="chart-annotation marker-list" aria-live="polite">{markedEvents.map(event=><li key={event.id}><a href={event.url} target="_blank" rel="noreferrer">{event.date} · {event[lang]} ↗</a></li>)}</ul>}
    <div className="chart-footer"><div className="legend">{series.map(s=><button key={s.id} aria-pressed={active.includes(s.id)} onClick={()=>setActive(previous=>previous.includes(s.id)?previous.length===1?previous:previous.filter(n=>n!==s.id):[...previous,s.id])}><i style={{background:s.color}}/>{s.label}</button>)}</div><a href={treasuryURL} target="_blank" rel="noreferrer">U.S. Treasury <ExternalLink size={12}/></a></div>
    <details className="chart-table"><summary>{phrase(lang,'查看數值','View data table')} <ChevronDown size={14}/></summary><table><thead><tr><th>{phrase(lang,'觀察日','Date')}</th><th>2Y</th><th>10Y</th><th>30Y</th></tr></thead><tbody>{points.slice().reverse().map(row=><tr key={row[0]}><th scope="row">{row[0]}</th>{row.slice(1).map((n,i)=><td key={i}>{typeof n==='number'?n.toFixed(2)+'%':'—'}</td>)}</tr>)}</tbody></table></details>
  </section>
}
