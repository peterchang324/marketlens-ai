import { ArrowUpRight } from 'lucide-react'
import { phrase } from './domain'
import type { Lang } from './domain'

export const spxUrl='https://www.tradingview.com/symbols/SPX/'
const heatmapUrl='https://www.tradingview.com/heatmap/stock/'

export function MarketBoard({lang,theme}:{lang:Lang;theme:'dark'|'light'}){
  const locale=lang==='zh'?'zh_TW':'en'
  const shared={width:'100%',height:'100%',colorTheme:theme,locale}
  const source=(widget:string,options:object)=>'https://www.tradingview-widget.com/embed-widget/'+widget+
    '/?locale='+locale+'#'+encodeURIComponent(JSON.stringify({...shared,...options}))
  const quote=source('symbol-overview',{symbols:[['SPY · ETF','AMEX:SPY|1D']],autosize:true,chartType:'area',showVolume:false})
  const heatmap=source('stock-heatmap',{
    dataSource:'SPX500',grouping:'sector',blockSize:'market_cap_basic',blockColor:'change',
    hasTopBar:true,isDataSetEnabled:false,isZoomEnabled:true,hasSymbolTooltip:true,
  })
  const permissions='allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox'
  return <>
    <section className="panel market-board" aria-labelledby="spx-quote">
      <div className="panel-head">
        <div><h2 id="spx-quote">{phrase(lang,'SPY 行情 · S&P 500 指數追蹤 ETF','SPY quote · S&P 500 tracking ETF')}</h2>
          <p className="small-note market-detail">{phrase(lang,'SPY 以美元計價。SPX 指數點數請開啟原始行情。TradingView 免費嵌入報價可能延遲。','SPY is quoted in USD. Open the source quote for SPX index points. Free TradingView quotes may be delayed.')}</p></div>
        <a className="text-link market-source" href={spxUrl} target="_blank" rel="noreferrer">{phrase(lang,'開啟 SPX 原始行情','Open source quote')} <ArrowUpRight size={15}/></a>
      </div>
      <iframe className="market-frame quote-frame" title={phrase(lang,'SPY ETF 報價與走勢','SPY ETF quote and chart')} src={quote} sandbox={permissions}/>
    </section>
    <section className="panel market-board" aria-labelledby="spx-heatmap">
      <div className="panel-head">
        <div><h2 id="spx-heatmap">{phrase(lang,'S&P 500 成分股熱力圖','S&P 500 stock heatmap')}</h2>
          <p className="small-note market-detail">{phrase(lang,'依產業分組。方塊大小代表市值，顏色代表單日漲跌。','Grouped by sector. Tile size shows market cap. Color shows the one-day change.')}</p></div>
        <a className="text-link market-source" href={heatmapUrl} target="_blank" rel="noreferrer">{phrase(lang,'開啟完整熱力圖','Open full heatmap')} <ArrowUpRight size={15}/></a>
      </div>
      <iframe className="market-frame heatmap-frame" title={phrase(lang,'S&P 500 成分股熱力圖','S&P 500 heatmap')} src={heatmap} sandbox={permissions}/>
      <p className="small-note market-attribution">TradingView</p>
    </section>
  </>
}
