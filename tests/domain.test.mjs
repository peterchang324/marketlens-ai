import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { bp, chartPointIndex, dateInZone, eventsIn, ics, releaseInstant, safeURL, session, shift, treasuryPeriod } from '../src/domain.ts'

const data = JSON.parse(readFileSync(new URL('../public/data/market.json',import.meta.url)))
test('Treasury basis points, spread and zero',()=>{
  assert.equal(bp(4.85,4.91),-6)
  assert.equal(bp(4.85,4.61),24)
  assert.equal(bp(4.61,4.61),0)
  assert.equal(bp(null,4.61),null)
})
test('bilingual event search and inclusive date boundaries',()=>{
  const evt=data.events.find(event=>event.id==='nvda-2027q3') ?? { id:'test',date:'2026-11-17',kind:'earnings',en:'NVIDIA',zh:'NVIDIA 季度營收',factEn:'',factZh:'',source:'NVIDIA',tickers:['NVDA'] }
  assert.equal(eventsIn([evt],'2026-11-17','2026-11-17','tech','NVDA').length,1)
  assert.equal(eventsIn([evt],'2026-11-18','2026-11-25','all','NVDA').length,0)
  assert.equal(eventsIn([evt],'2026-11-17','2026-11-17','all','營收').length,1)
})
test('day ranges and NYSE early closing',()=>{
  assert.equal(shift('2026-11-27',-29),'2026-10-29')
  assert.equal(session(new Date('2026-11-27T17:59:00Z')),'open')
  assert.equal(session(new Date('2026-11-27T18:00:00Z')),'closed')
  assert.equal(session(new Date('2026-11-26T17:00:00Z')),'closed')
  assert.equal(session(new Date('2029-11-27T17:00:00Z')),'unknown')
})
test('calendar exports UTC, respecting Eastern standard time and daylight time',()=>{
  const event={ id:'jobs', date:'2026-12-04', time:'08:30',en:'Employment report',url:'https://www.bls.gov/schedule/' }
  assert.match(ics(event),/DTSTART:20261204T133000Z\r\n/)
  assert.equal(releaseInstant({date:'2026-07-13',time:'08:30'}).toISOString(),'2026-07-13T12:30:00.000Z')
  assert.match(ics(event),/URL:https:\/\/www.bls.gov\/schedule\//)
  assert.equal(safeURL('javascript:alert(1)'),undefined)
})

test('calendar keeps local dates stable and folds multilingual content by bytes',()=>{
  const instant=new Date('2026-12-04T22:00:00Z')
  assert.equal(dateInZone(instant,'Asia/Taipei'),'2026-12-05')
  assert.equal(dateInZone(instant,'America/New_York'),'2026-12-04')
  const title='就業資料'.repeat(12)
  const body=ics({id:'jobs',date:'2026-12-04',time:'08:30',zh:title,url:'https://www.bls.gov/schedule/'},'zh')
  assert.ok(body.split('\r\n').every(line=>Buffer.byteLength(line)<=75))
  assert.ok(body.replaceAll('\r\n ','').includes('SUMMARY:'+title))
})

test('chart index uses SVG plot space and clamps beyond the grid',()=>{
  assert.equal(chartPointIndex(45,45,737,41),0)
  assert.equal(chartPointIndex(391,45,737,41),20)
  assert.equal(chartPointIndex(737,45,737,41),40)
  assert.equal(chartPointIndex(760,45,737,41),40)
})

test('Treasury interval distinguishes yield changes, chronological fall and rebound',()=>{
  const rows=[['2026-11-23',4,4.8,5],['2026-11-24',4,4.5,5],['2026-11-25',4,null,5],['2026-11-26',4,4.7,5],['2026-11-27',4,4.9,5]]
  const p=treasuryPeriod(rows,'2026-11-23','2026-11-27')
  assert.equal(p.observations.length,4)
  assert.equal(p.change,10)
  assert.equal(p.fall,-30)
  assert.equal(p.rebound,40)
  assert.equal(p.biggestRise,20)
  assert.equal(p.biggestFall,-30)
  assert.equal(treasuryPeriod(rows,'2026-11-24','2026-11-24').change,null)
  assert.equal(treasuryPeriod(rows,'2026-11-25','2026-11-26').biggestRise,null)
})
