import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { calendarFile, ics } from './src/domain.ts'
import type { Dataset } from './src/domain.ts'

function calendarAssets() {
  const data:Dataset=JSON.parse(readFileSync(new URL('./public/data/market.json',import.meta.url),'utf8'))
  const stamp=new Date(data.lastSuccessfulAt??data.asOf+'T00:00:00Z')
  return new Map(data.calendar.flatMap(entry=> (['zh','en'] as const).map(lang=>[calendarFile(entry,lang),ics(entry,lang,stamp)] as const)))
}

export default defineConfig({
  base:'./',
  plugins:[{
    name:'marketlens-calendar',
    configureServer(server){
      server.middlewares.use((request,response,next)=>{
        const path=(request.url??'').split('?')[0]?.slice(1)
        if(!path?.startsWith('calendar/')||!path.endsWith('.ics'))return next()
        const source=calendarAssets().get(path)
        if(!source)return next()
        response.setHeader('Content-Type','text/calendar; charset=utf-8')
        response.end(source)
      })
    },
    generateBundle(){
      for(const [fileName,source] of calendarAssets())this.emitFile({type:'asset',fileName,source})
    }
  }]
})
