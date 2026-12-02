import test from 'node:test'
import assert from 'node:assert/strict'
import {indexArchive} from '../dist/analysis.js'
import {summarizePeriod, differences, rankBins} from '../dist/periods.js'

// Two artists tie in month two. A third has two genre paths with a shared parent.
const d={
  artists:[['Artist A',[0]],['Artist B',[1]],['Artist C',[0,2]],['Artist U',[]]],
  tags:[['x','A','a','a'],['y','B','b','b'],['z','A','c','c']],
  tracks:[[0,0],[1,1],[2,2],[3,3]],
  records:[[0,0,60000,2],[0,1,30000,1],[0,3,60000,1],[1,0,60000,1],[1,1,60000,1],[3,2,60000,1]],
}
const idx=indexArchive(d)
test('compare shares of all listening, retaining unknown; drill-down reconciles',()=>{
 const s={by:'2',metric:'minutes',seconds:30,focus:'a',detail:'artist'}
 const a=summarizePeriod(d,idx,0,0,s),b=summarizePeriod(d,idx,1,3,s)
 assert.equal(a.total,3.5); assert.equal(b.total,3)
 const row=differences(a,b,'categories',true).find(r=>r.key==='a')
 assert.equal(row.after,50)
 assert.ok(Math.abs(differences(a,b,'contributors',true).reduce((n,r)=>n+r.delta,0)-row.delta)<1e-10)
 assert.ok(Math.abs(differences(a,b,'categories',false).find(r=>r.key==='a').delta+1.5)<1e-10)
 assert.equal(summarizePeriod(d,idx,0,0,{...s,metric:'streams'}).total,3)
})
test('rank among eligible genres only; include competition ties and silent periods',()=>{
 const s={first:0,last:3,by:'1',metric:'minutes',width:1,mode:'bins',top:1}
 const bins=rankBins(d,idx,s)
 assert.deepEqual(bins.map(b=>[...b.ranks]),[[['A',1]],[['A',1],['B',1]],[],[['A',1]]])
 assert.deepEqual(rankBins(d,idx,{...s,width:3}).map(b=>[b.lo,b.hi]),[[0,2],[3,3]])
 assert.deepEqual(rankBins(d,idx,{...s,width:3,mode:'rolling'}).map(b=>[b.lo,b.hi]),[[0,0],[0,1],[0,2],[1,3]])
})
