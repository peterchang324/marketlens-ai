import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { bp, eventsIn, ics, safeURL, session, shift } from '../src/domain.ts'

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
test('calendar event retains Eastern time and original reference',()=>{
  const event={ id:'jobs', date:'2026-12-04', time:'08:30',en:'Employment report',url:'https://www.bls.gov/schedule/' }
  assert.match(ics(event),/DTSTART;TZID=America\/New_York:20261204T083000\r\n/)
  assert.match(ics(event),/URL:https:\/\/www.bls.gov\/schedule\//)
  assert.equal(safeURL('javascript:alert(1)'),undefined)
})
