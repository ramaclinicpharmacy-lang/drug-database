const {test}=require('node:test');
const assert=require('node:assert/strict');
const reports=require('../iv-search-reports.js');
const now=Date.parse('2026-12-03T05:00:00Z');
const range=reports.period('custom','2026-12-01','2026-12-02',now);
function log(id,drugs,time='2026-12-01T00:00:00Z'){return {id,search_drugs:drugs,created_at:time};}
test('IV report periods use complete Thai dates and exact rolling cutoffs',()=>{
 assert.equal(new Date(range.start).toISOString(),'2026-11-30T17:00:00.000Z');
 assert.equal(new Date(range.end).toISOString(),'2026-12-02T17:00:00.000Z');
 assert.equal(reports.within(log(1,['A'],new Date(range.start).toISOString()),range),true);
 assert.equal(reports.within(log(1,['A'],new Date(range.start-1).toISOString()),range),false);
 assert.equal(reports.within(log(1,['A'],new Date(range.end).toISOString()),range),false);
 assert.equal(reports.within(log(1,['A'],new Date(range.end-1).toISOString()),range),true);
 assert.equal(reports.period('1','','',now).start,now-86400000);
 assert.equal(reports.period('all','','',now).start,null);
 for(const dates of [['2026-02-30','2026-03-01'],['2026-12-03','2026-12-01'],['','2026-12-01']])assert.throws(()=>reports.period('custom',...dates,now));
});
test('IV reports count unique pairs/drugs per analysis and retain full selections',()=>{
 const logs=[log(1,['B','A','A','C']),log(2,['A','B']),log(3,['C']),log(4,[]),log(5,['OUT'],'2026-12-02T17:00:00Z')];
 const compatibility=[{drug_a:'B',drug_b:'A',y_site_result:'C',admixture_result:'U'}];
 const summary=reports.summarize(logs,compatibility,range);
 assert.equal(summary.pairSearches,2);assert.equal(summary.ignored,1);
 assert.deepEqual(summary.pairs.map(p=>[p.a,p.b,p.count]),[['A','B',2],['A','C',1],['B','C',1]]);
 assert.deepEqual(summary.drugs,[{name:'A',count:2},{name:'B',count:2},{name:'C',count:2}]);
 assert.deepEqual(summary.history.map(l=>l.id),[3,2,1]);
 assert.deepEqual(summary.history[2].drugs,['B','A','C']);
 const missing=reports.summarize(logs,compatibility,range,true);
 assert.deepEqual(missing.pairs.map(p=>[p.a,p.b]),[['A','C'],['B','C']]);assert.deepEqual(missing.drugs,summary.drugs);
 assert.equal(reports.summarize([log(1,['a|b','c']),log(2,['a','b|c'])],[],range).pairs.length,2);
});
test('CSV exports all ranks, escapes text and spreadsheet formulas, and includes Thai-readable BOM',()=>{
 const summary=reports.summarize(Array.from({length:70},(_,i)=>log(i,['A','ยา '+i])),[],range);
 const output=reports.report('pairs',summary,range);
 assert.equal(output.count,70);assert.equal(output.csv.charCodeAt(0),0xFEFF);
 assert.match(output.csv,/ยา 69/);
 const text=reports.csv([['ยา','ค่า'],['A,"B"\nC','=HYPERLINK("x")'],['ไทย','\t+CMD']]);
 assert.ok(text.includes('"A,""B""\nC"'));assert.ok(text.includes('"\'=HYPERLINK(""x"")"'));assert.ok(text.includes('"\'\t+CMD"'));
 assert.ok(text.endsWith('\r\n'));
 const history=reports.report('history',reports.summarize([log(1,['A','B','C']),log(2,['D'])],[],range),range);
 assert.equal(history.count,2);assert.match(history.csv,/ยา 3/);assert.match(history.csv,/UTC\+7/);
});
function clientFixture(rows,{cap=2,failPage=0,repeat=false}={}){
 const calls=[];let pages=0;
 return {calls,from(table){
  const state={table};const q={
   select(columns){state.columns=columns;return q;},order(column,options){state.desc=options.ascending===false;return q;},limit(){state.limit=true;return q;},
   gte(column,value){state.start=Date.parse(value);return q;},lt(column,value){state.end=Date.parse(value);return q;},
   lte(column,value){state.ceiling=BigInt(value);return q;},gt(column,value){state.cursor=BigInt(value);return q;},range(){return q;},
   then(yes,no){calls.push({...state});let data=rows.filter(row=>(state.start==null||Date.parse(row.created_at)>=state.start)&&(state.end==null||Date.parse(row.created_at)<state.end));
    data=data.sort((a,b)=>Number(BigInt(a.id)-BigInt(b.id))*(state.desc?-1:1));
    if(state.limit)data=data.slice(0,1);else{
     pages++;if(failPage===pages)return Promise.resolve({data:null,error:Error('late page failed')}).then(yes,no);
     data=data.filter(row=>(state.ceiling==null||BigInt(row.id)<=state.ceiling)&&(repeat||state.cursor==null||BigInt(row.id)>state.cursor)).slice(0,cap);
    }
    return Promise.resolve({data,error:null}).then(yes,no);
   }
  };return q;
 }};
}
test('report loader paginates beyond API caps, applies time bounds and fails rather than returning partial data',async()=>{
 const rows=Array.from({length:1205},(_,i)=>log(i+1,['A','B']));
 const client=clientFixture(rows,{cap:137});
 const loaded=await reports.loadRows(client,'iv_search_logs','id,search_drugs,created_at',range);
 assert.equal(loaded.length,1205);assert.equal(loaded.at(-1).id,1205);
 assert.ok(client.calls.every(q=>q.start===range.start&&q.end===range.end));
 await assert.rejects(reports.loadRows(clientFixture(rows,{failPage:2}),'iv_search_logs','*',range),/late page/);
 await assert.rejects(reports.loadRows(clientFixture(rows,{repeat:true}),'iv_search_logs','*',range),/ลำดับข้อมูล/);
 assert.deepEqual(await reports.loadRows(clientFixture([]),'iv_search_logs','*',range),[]);
});
test('IV usage chart expands Thai week/month boundaries while daily totals retain the exact lookback',()=>{
 const now=Date.parse('2026-12-06T10:00:00Z');
 const logs=['2026-11-29T16:59:59Z','2026-11-29T17:00:00Z','2026-11-30T16:59:59Z','2026-11-30T17:00:00Z','2026-12-06T09:00:00Z','invalid','2026-12-06T11:00:00Z'].map(created_at=>({created_at}));
 const day=reports.usageSeries(logs,'7','day',now),week=reports.usageSeries(logs,'7','week',now),month=reports.usageSeries(logs,'7','month',now);
 assert.equal(day.buckets.length,7);assert.deepEqual(day.buckets.map(b=>b.count),[2,1,0,0,0,0,1]);
 assert.equal(day.total,4);assert.equal(week.total,4);assert.equal(month.total,5);assert.equal(week.buckets.at(-1).partial,true);
 assert.deepEqual(week.buckets.map(b=>[b.key,b.count]),[['2026-11-30',4]]);
 assert.deepEqual(month.buckets.map(b=>[b.key,b.count,b.partial]),[['2026-11-01',3,false],['2026-12-01',2,true]]);
 const all=reports.usageSeries(logs,'all','week',now);assert.deepEqual(all.buckets.map(b=>[b.key,b.count]),[['2026-11-23',1],['2026-11-30',4]]);
 assert.equal(all.buckets[0].partial,false);
 assert.deepEqual(reports.usageSeries([],'all','month',now),{buckets:[],total:0});
 assert.equal(reports.usageSeries([],'30','day',now).buckets.length,30);
});
test('IV usage chart handles leap days, year transitions and zero buckets',()=>{
 const logs=[{created_at:'2024-02-28T17:00:00Z'},{created_at:'2024-03-01T00:00:00Z'}];
 const leap=reports.usageSeries(logs,'7','month',Date.parse('2024-03-02T00:00:00Z'));
 assert.deepEqual(leap.buckets.map(b=>[b.key,b.count]),[['2024-02-01',1],['2024-03-01',1]]);
 const yearly=reports.usageSeries([{created_at:'2025-12-28T17:00:00Z'},{created_at:'2026-01-01T00:00:00Z'}],'all','week',Date.parse('2026-01-12T00:00:00Z'));
 assert.deepEqual(yearly.buckets.map(b=>b.count),[2,0,0]);assert.equal(yearly.buckets[0].key,'2025-12-29');
 assert.throws(()=>reports.usageSeries([],'7','bad'),/รูปแบบ/);
});

test('IV usage chart includes full first week/month but excludes prior periods and future events',()=>{
 const now=Date.parse('2026-12-09T05:00:00Z'); // Wednesday, Bangkok
 const dates=['2026-11-29T16:59:59Z','2026-11-29T17:00:00Z','2026-12-01T16:59:59Z','2026-12-06T17:00:00Z','2026-12-09T06:00:00Z'];
 const logs=dates.map(created_at=>({created_at}));
 const daily=reports.usageSeries(logs,'7','day',now),weekly=reports.usageSeries(logs,'7','week',now),monthly=reports.usageSeries(logs,'7','month',now);
 assert.equal(daily.total,1);
 assert.deepEqual(weekly.buckets.map(b=>[b.key,b.count,b.partial]),[['2026-11-30',2,false],['2026-12-07',1,true]]);
 assert.deepEqual(monthly.buckets.map(b=>[b.key,b.count,b.partial]),[['2026-12-01',2,true]]);
 assert.ok(weekly.buckets[0].range.includes('30'));assert.ok(weekly.buckets[0].range.includes('6'));
});
