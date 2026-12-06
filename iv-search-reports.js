(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.IvSearchReports=api;
})(typeof window==='undefined'?globalThis:window,function(){
    'use strict';
    const DAY=86400000;
    const compareNames=(a,b)=>a.localeCompare(b,'th')||(a<b?-1:a>b?1:0);
    const pairKey=(a,b)=>JSON.stringify([a,b].sort(compareNames));
    function thaiTime(value){
        const time=new Date(value).getTime();
        return Number.isFinite(time)?new Date(time+7*3600000).toISOString().slice(0,19).replace('T',' '):'';
    }
    function dateStart(value){
        if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))throw Error('กรุณาเลือกวันเริ่มต้นและวันสิ้นสุด');
        const time=Date.parse(value+'T00:00:00+07:00');
        if(!Number.isFinite(time)||thaiTime(time).slice(0,10)!==value)throw Error('วันที่ไม่ถูกต้อง');
        return time;
    }
    function period(kind,start,end,now=Date.now()){
        let from=null,to=now+1;
        if(kind==='custom'){
            from=dateStart(start);to=dateStart(end)+DAY;
            if(to<=from)throw Error('วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น');
        }else if(kind!=='all'){
            if(!['1','7','30','90','365'].includes(String(kind)))throw Error('ช่วงเวลาไม่ถูกต้อง');
            from=now-Number(kind)*DAY;
        }
        return {start:from,end:to,tag:kind==='custom'?start+'_to_'+end:kind+'days_to_'+thaiTime(now).replace(/[ :]/g,'-')};
    }
    function within(log,range){
        const time=Date.parse(log.created_at);
        return Number.isFinite(time)&&(range.start===null||time>=range.start)&&time<range.end;
    }
    function drugsFor(log){
        return Array.isArray(log.search_drugs)?[...new Set(log.search_drugs.filter(name=>typeof name==='string'&&name.trim()))]:[];
    }
    function summarize(logs,compatibility,range,missingOnly=false){
        const pairs=new Map(),drugs=new Map(),known=new Map(),history=[];
        let pairSearches=0,ignored=0;
        for(const item of compatibility||[]){
            if(typeof item.drug_a!=='string'||typeof item.drug_b!=='string')continue;
            const key=pairKey(item.drug_a,item.drug_b);if(!known.has(key))known.set(key,item);
        }
        for(const log of logs||[]){
            if(!within(log,range))continue;
            const selected=drugsFor(log);
            if(!selected.length){ignored++;continue;}
            history.push({id:log.id,created_at:log.created_at,drugs:selected});
            for(const name of selected)drugs.set(name,(drugs.get(name)||0)+1);
            if(selected.length<2)continue;
            pairSearches++;
            for(let i=0;i<selected.length;i++)for(let j=i+1;j<selected.length;j++){
                const key=pairKey(selected[i],selected[j]);
                if(!pairs.has(key)){const [a,b]=JSON.parse(key);pairs.set(key,{a,b,count:0,compatibility:known.get(key)||null});}
                pairs.get(key).count++;
            }
        }
        return {
            pairSearches,ignored,
            pairs:[...pairs.values()].filter(pair=>!missingOnly||!pair.compatibility).sort((a,b)=>b.count-a.count||compareNames(a.a,b.a)||compareNames(a.b,b.b)),
            drugs:[...drugs.entries()].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count||compareNames(a.name,b.name)),
            history:history.sort((a,b)=>{
                const time=Date.parse(b.created_at)-Date.parse(a.created_at);if(time)return time;
                const x=String(a.id??''),y=String(b.id??'');
                return /^\d+$/.test(x)&&/^\d+$/.test(y)?(BigInt(x)>BigInt(y)?-1:BigInt(x)<BigInt(y)?1:0):compareNames(y,x);
            })
        };
    }
    // Calendar buckets in Bangkok time; weekly/monthly windows expand to calendar boundaries.
    function usageSeries(logs,days='7',group='day',now=Date.now()){
        if(!['day','week','month'].includes(group))throw Error('รูปแบบการสรุปไม่ถูกต้อง');
        if(!['7','30','90','365','all'].includes(String(days)))throw Error('ช่วงเวลาไม่ถูกต้อง');
        const thaiDay=time=>Math.floor((time+7*3600000)/DAY);
        const valid=(logs||[]).map(log=>Date.parse(log.created_at)).filter(time=>Number.isFinite(time)&&time<=now);
        const last=thaiDay(now);
        let first=days==='all'?valid.reduce((min,time)=>Math.min(min,thaiDay(time)),last):last-Number(days)+1;
        if(days==='all'&&!valid.length)return {buckets:[],total:0};
        const iso=day=>new Date(day*DAY).toISOString().slice(0,10);
        const dateLabel=day=>new Date(day*DAY).toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
        const bounds=day=>{
            const date=new Date(day*DAY);
            if(group==='week'){const start=day-(date.getUTCDay()+6)%7;return [start,start+7];}
            if(group==='month')return [Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1)/DAY,Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1)/DAY];
            return [day,day+1];
        };
        if(group!=='day')first=bounds(first)[0];
        const buckets=[],byKey=new Map();
        for(let day=first;day<=last;){
            const [start,end]=bounds(day),from=Math.max(first,start),to=Math.min(last+1,end);
            const label=group==='month'?new Date(start*DAY).toLocaleDateString('th-TH',{month:'short',year:'numeric',timeZone:'UTC'}):group==='week'?dateLabel(start)+' – '+dateLabel(end-1):dateLabel(start);
            const bucket={key:iso(start),label,range:dateLabel(from)+(to-from>1?' – '+dateLabel(to-1):''),partial:from!==start||to!==end||(group!=='day'&&end>last),count:0};
            buckets.push(bucket);byKey.set(bucket.key,bucket);day=to;
        }
        for(const time of valid){const day=thaiDay(time);if(day<first)continue;const bucket=byKey.get(iso(bounds(day)[0]));if(bucket)bucket.count++;}
        return {buckets,total:buckets.reduce((total,bucket)=>total+bucket.count,0)};
    }
    function csv(rows){
        const cell=value=>{
            let text=value==null?'':String(value);
            // Quote CSV delimiters/newlines and neutralize spreadsheet formulas in text cells.
            if(typeof value==='string'&&/^[\s\u0000-\u001f]*[=+\-@]/.test(text))text="'"+text;
            return '"'+text.replace(/"/g,'""')+'"';
        };
        return '\uFEFF'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
    }
    function report(kind,summary,range){
        const bounds=[range.start===null?'':thaiTime(range.start),thaiTime(range.end)];
        const periodHeaders=['เริ่มช่วงเวลา (UTC+7)','สิ้นสุดช่วงเวลา ไม่รวม (UTC+7)'];
        let headers,rows;
        if(kind==='pairs'){
            headers=['อันดับ','ยา A','ยา B','จำนวนครั้งที่ค้นหาคู่นี้','มีข้อมูลคู่ยา','Y-Site','Admixture',...periodHeaders];
            rows=summary.pairs.map((pair,i)=>[i+1,pair.a,pair.b,pair.count,pair.compatibility?'มี':'ไม่มี',pair.compatibility?.y_site_result||'',pair.compatibility?.admixture_result||'',...bounds]);
        }else if(kind==='drugs'){
            headers=['อันดับ','ชื่อยา','จำนวนครั้งที่ถูกเลือกค้นหา',...periodHeaders];
            rows=summary.drugs.map((drug,i)=>[i+1,drug.name,drug.count,...bounds]);
        }else if(kind==='history'){
            const max=summary.history.reduce((n,log)=>Math.max(n,log.drugs.length),0);
            headers=['รหัสครั้งค้นหา','เวลาค้นหา (UTC+7)','จำนวนยาที่เลือก',...Array.from({length:max},(_,i)=>'ยา '+(i+1)),...periodHeaders];
            rows=summary.history.map(log=>[String(log.id??''),thaiTime(log.created_at),log.drugs.length,...log.drugs,...Array(max-log.drugs.length).fill(''),...bounds]);
        }else throw Error('ประเภทรายงานไม่ถูกต้อง');
        return {csv:csv([headers,...rows]),count:rows.length};
    }
    function idText(value){
        if(typeof value==='number'&&!Number.isSafeInteger(value))throw Error('รหัสข้อมูลมีขนาดเกินกว่าจะอ่านได้อย่างแม่นยำ');
        const text=String(value);if(!/^\d+$/.test(text))throw Error('ไม่ได้รับรหัสข้อมูลที่ถูกต้อง');return text;
    }
    async function loadRows(client,table,columns,range){
        const restrict=query=>{
            if(table==='iv_search_logs'&&range){
                if(range.start!==null)query=query.gte('created_at',new Date(range.start).toISOString());
                query=query.lt('created_at',new Date(range.end).toISOString());
            }
            return query;
        };
        const upper=await restrict(client.from(table).select('id').order('id',{ascending:false}).limit(1));
        if(upper.error)throw upper.error;
        if(!Array.isArray(upper.data))throw Error('โหลดข้อมูลรายงานไม่สำเร็จ');
        if(!upper.data.length)return [];
        const ceiling=idText(upper.data[0].id),rows=[];let cursor=null;
        while(true){
            let query=restrict(client.from(table).select(columns).order('id',{ascending:true}).lte('id',ceiling).range(0,499));
            if(cursor!==null)query=query.gt('id',cursor);
            const {data,error}=await query;
            if(error)throw error;
            if(!Array.isArray(data))throw Error('โหลดข้อมูลรายงานไม่สำเร็จ');
            if(!data.length)break;
            for(const row of data){
                const id=idText(row.id);
                if(BigInt(id)>BigInt(ceiling)||(cursor!==null&&BigInt(id)<=BigInt(cursor)))throw Error('ลำดับข้อมูลรายงานไม่ถูกต้อง กรุณาลองใหม่');
                cursor=id;rows.push(row);
            }
        }
        return rows;
    }
    return {period,within,drugsFor,summarize,csv,report,thaiTime,loadRows,usageSeries};
});
