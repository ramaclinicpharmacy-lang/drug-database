(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else {root.IvNetworkGraph=api;document.addEventListener('DOMContentLoaded',()=>{
        if(!root.supabase||!root.d3){document.getElementById('status').textContent='โหลดส่วนประกอบไม่สำเร็จ กรุณาโหลดหน้าใหม่';return;}
        api.start(root.supabase.createClient('https://ykszirezwwiedhvmbssi.supabase.co','sb_publishable_k_m3LIwgWpaboP148KYATQ_s1sh-64Z'));
    });}
})(typeof window==='undefined'?globalThis:window,function(){
    'use strict';
    const colors={C:'#14875b',I:'#d83d50',U:'#b47d08',N:'#8993a5'};
    const titles={C:'Compatible',I:'Incompatible',U:'Uncertain',N:'No data'};
    const modeKey=mode=>mode==='admixture_result'?mode:'y_site_result';
    function classify(pair,mode){const value=String(pair.compatibility?.[modeKey(mode)]||'').trim().toUpperCase();return ['C','I','U'].includes(value)?value:'N';}
    function edgeWidth(count,max){return max<=1?2.2:1.5+5*Math.sqrt(Math.max(0,count-1)/(max-1));}
    // Keep a visible minimum; square-root radii make circle area follow search frequency.
    function nodeRadius(count,max,scale=1){
        const factor=Number.isFinite(Number(scale))?Math.min(2,Math.max(.25,Number(scale))):1;
        return Math.max(4,24*Math.sqrt(Math.max(0,count)/Math.max(1,max)))*factor;
    }
    function layoutTargets(nodes,kind,width,height,spacing=1){
        const factor=Number.isFinite(Number(spacing))?Math.min(2.5,Math.max(.5,Number(spacing))):1;
        const ordered=[...nodes].sort((a,b)=>b.searches-a.searches||a.id.localeCompare(b.id,'th'));
        const targets=new Map(),cx=width/2,cy=height/2,n=ordered.length;
        const columns=Math.max(1,Math.ceil(Math.sqrt(n*width/Math.max(1,height)))),rows=Math.ceil(n/columns);
        ordered.forEach((node,i)=>{
            let x=cx,y=cy;
            if(kind==='grid'){
                const row=Math.floor(i/columns),items=Math.min(columns,n-row*columns);
                x+=(i%columns-(items-1)/2)*120*factor;y+=(row-(rows-1)/2)*120*factor;
            }else if(kind==='circle'&&n>1){
                const angle=2*Math.PI*i/n-Math.PI/2,r=Math.max(110,n*60/(2*Math.PI))*factor;
                x+=Math.cos(angle)*r;y+=Math.sin(angle)*r;
            }else if(kind==='radial'&&i>0){
                const ring=Math.ceil(i/8),items=Math.min(8,n-1-(ring-1)*8);
                const angle=2*Math.PI*((i-1)%8)/items-Math.PI/2,r=ring*140*factor;
                x+=Math.cos(angle)*r;y+=Math.sin(angle)*r;
            }
            targets.set(node.id,{x,y});
        });
        return targets;
    }
    function buildGraph(summary,options={}){
        const query=String(options.query||'').trim().toLocaleLowerCase();
        const categories=new Set(options.categories||['C','I','U','N']);
        const minimum=Math.max(1,Number(options.minimum)||1);
        const eligible=summary.pairs.filter(p=>p.count>=minimum&&categories.has(classify(p,options.mode))&&(!query||p.a.toLocaleLowerCase().includes(query)||p.b.toLocaleLowerCase().includes(query)));
        const limit=options.limit==='all'?eligible.length:Math.max(1,Number(options.limit)||200);
        const links=eligible.slice(0,limit).map(p=>({source:p.a,target:p.b,count:p.count,type:classify(p,options.mode)}));
        const counts=new Map(summary.drugs.map(p=>[p.name,p.count])),names=new Set(links.flatMap(p=>[p.source,p.target]));
        return {nodes:[...names].map(name=>({id:name,searches:counts.get(name)||0})),links,totalPairs:summary.pairs.length,matchingPairs:eligible.length,maxCount:summary.pairs.reduce((max,p)=>Math.max(max,p.count),1),maxNodeCount:summary.drugs.reduce((max,p)=>Math.max(max,p.count),1)};
    }
    function start(client){
        const $=id=>document.getElementById(id),d3=window.d3,reports=window.IvSearchReports;
        let epoch=0,summary=null,graph=null,simulation=null,zoom=null,layer=null,selected=null,loadedRange=null,autoFit=true;
        const svg=d3.select('#network');
        function status(message,error=false){$('status').textContent=message;$('status').classList.toggle('error',error);}
        function clear(){simulation?.stop();svg.selectAll('*').remove();summary=null;graph=null;loadedRange=null;detail();for(const id of ['total-searches','node-count','edge-count'])$(id).textContent='0';$('period-text').textContent='';$('empty').hidden=true;}
        function compatibilityLabel(type,showCode=false){
            const code=Object.prototype.hasOwnProperty.call(colors,type)?type:'N';
            const span=document.createElement('span');
            span.className='compat-status';span.dataset.type=code;
            span.textContent=titles[code]+(showCode?' ('+code+')':'');
            span.style.color=colors[code];span.style.fontWeight='600';
            return span;
        }
        function detail(title='รายละเอียด',text='เลือกจุดยา หรือเส้นเชื่อมเพื่อดูรายละเอียด',items=[]){
            $('detail-title').textContent=title;
            if(typeof text==='string')$('detail-text').textContent=text;
            else $('detail-text').replaceChildren(document.createTextNode(text.prefix),compatibilityLabel(text.type,true),document.createTextNode(text.suffix));
            $('detail-list').replaceChildren(...items.map(item=>{
                const li=document.createElement('li');
                li.append(document.createTextNode(`${item.name} · ${item.count} ครั้ง · `),compatibilityLabel(item.type));
                return li;
            }));
        }
        function dimensions(){return {width:Math.max(240,$('network').clientWidth),height:$('network').clientHeight||620};}
        function fit(){if(!layer||!graph?.nodes.length)return;const {width,height}=dimensions(),bounds=layer.node().getBBox();const scale=Math.min(1.5,Math.max(.08,.85/Math.max(bounds.width/width,bounds.height/height)));svg.call(zoom.transform,d3.zoomIdentity.translate(width/2,height/2).scale(scale).translate(-bounds.x-bounds.width/2,-bounds.y-bounds.height/2));}
        function radius(node){return nodeRadius(node.searches,graph.maxNodeCount,Number($('node-scale').value)/100);}
        function spacing(){return Number($('node-spacing').value)/100;}
        function collisionRadius(node){return radius(node)+12*spacing();}
        function configureLayout(resetView=false,randomize=false){
            const kind=$('layout').value;
            $('relayout').textContent=kind==='force'?'สุ่มการกระจายใหม่':'จัดเรียงใหม่';
            $('relayout').title=kind==='force'?'สุ่มตำแหน่งเริ่มต้นแล้วจัดการกระจายอิสระใหม่':'จัดเรียงตามรูปแบบที่เลือก';
            $('node-spacing-value').textContent=$('node-spacing').value+'%';
            if(!graph?.nodes.length||!simulation)return;
            autoFit=resetView;
            const {width,height}=dimensions(),factor=spacing();
            if(randomize&&kind==='force'){
                const spread=Math.max(100,Math.min(width,height)*.4)*factor;
                graph.nodes.forEach(node=>{
                    const angle=Math.random()*2*Math.PI,r=Math.sqrt(Math.random())*spread;
                    node.x=width/2+Math.cos(angle)*r;node.y=height/2+Math.sin(angle)*r;
                    node.vx=0;node.vy=0;node.fx=null;node.fy=null;
                });
            }
            for(const name of ['link','charge','center','x','y'])simulation.force(name,null);
            simulation.force('collide',d3.forceCollide(collisionRadius));
            if(kind==='force'){
                simulation.force('link',d3.forceLink(graph.links).id(d=>d.id).distance(105*factor))
                    .force('charge',d3.forceManyBody().strength(-210*factor*factor))
                    .force('center',d3.forceCenter(width/2,height/2))
                    .force('x',d3.forceX(width/2).strength(.025)).force('y',d3.forceY(height/2).strength(.025));
            }else{
                const targets=layoutTargets(graph.nodes,kind,width,height,factor);
                simulation.force('x',d3.forceX(d=>targets.get(d.id).x).strength(.8))
                    .force('y',d3.forceY(d=>targets.get(d.id).y).strength(.8));
            }
            simulation.alpha(1).restart();simulation.tick(80);simulation.on('tick')();
            if(resetView)fit();
        }
        function resizeNodes(){
            $('node-scale-value').textContent=$('node-scale').value+'%';
            if(!graph?.nodes.length)return;
            autoFit=false;
            svg.selectAll('.node circle').attr('r',radius);
            svg.selectAll('.node text').attr('x',d=>radius(d)+5);
            simulation?.force('collide',d3.forceCollide(collisionRadius)).alpha(.25).restart();
        }
        function render(){
            if(!summary)return;
            simulation?.stop();svg.selectAll('*').remove();selected=null;detail();
            graph=buildGraph(summary,{mode:$('mode').value,query:$('query').value,minimum:$('minimum').value,limit:$('limit').value,categories:[...document.querySelectorAll('[name=category]:checked')].map(el=>el.value)});
            $('node-count').textContent=graph.nodes.length.toLocaleString('th-TH');$('edge-count').textContent=graph.links.length.toLocaleString('th-TH');$('empty').hidden=graph.links.length>0;
            $('total-searches').textContent=summary.history.length.toLocaleString('th-TH');
            $('period-text').textContent=`${loadedRange.start===null?'ตั้งแต่เริ่มเก็บข้อมูล':reports.thaiTime(loadedRange.start)} ถึง ${reports.thaiTime(loadedRange.end)} (ไม่รวมเวลาสิ้นสุด) · แสดง ${graph.links.length} จาก ${graph.matchingPairs} คู่ที่ผ่านตัวกรอง / ทั้งหมด ${graph.totalPairs} คู่ · คู่ที่มีความถี่สูงสุดแสดงก่อน`;
            autoFit=true;const {width,height}=dimensions();svg.attr('viewBox',`0 0 ${width} ${height}`);
            layer=svg.append('g');zoom=d3.zoom().scaleExtent([.08,8]).on('zoom',event=>{if(event.sourceEvent)autoFit=false;layer.attr('transform',event.transform);});svg.call(zoom).on('dblclick.zoom',null);
            if(!graph.links.length)return;
            const links=layer.append('g').selectAll('line').data(graph.links).join('line').attr('class','link').attr('stroke',d=>colors[d.type]).attr('stroke-width',d=>edgeWidth(d.count,graph.maxCount)).attr('stroke-dasharray',d=>d.type==='N'?'6 4':d.type==='U'?'2 3':null).attr('tabindex',0).attr('role','button').attr('aria-label',d=>`${d.source} + ${d.target}: ${titles[d.type]}, ${d.count} ครั้ง`);
            links.append('title').text(d=>`${d.source} ↔ ${d.target}\n${titles[d.type]} · ${d.count} ครั้ง`);
            const nodes=layer.append('g').selectAll('g').data(graph.nodes).join('g').attr('class','node').attr('tabindex',0).attr('role','button').attr('aria-label',d=>`${d.id}, ถูกเลือกค้นหา ${d.searches} ครั้ง`);
            nodes.append('circle').attr('r',radius);nodes.append('text').attr('x',d=>radius(d)+5).attr('y',4).text(d=>d.id.length>32?d.id.slice(0,31)+'…':d.id).attr('display',$('labels').checked?null:'none');nodes.append('title').text(d=>`${d.id}\nถูกเลือกค้นหา ${d.searches} ครั้ง`);
            const name=value=>typeof value==='string'?value:value.id;
            function highlight(id){const neighbors=new Set([id]);graph.links.forEach(l=>{if(name(l.source)===id)neighbors.add(name(l.target));if(name(l.target)===id)neighbors.add(name(l.source));});nodes.attr('opacity',d=>!id||neighbors.has(d.id)?1:.16);links.attr('stroke-opacity',d=>!id||name(d.source)===id||name(d.target)===id ? .9 : .08);}
            function chooseNode(event,node){event.stopPropagation();selected=node.id;highlight(selected);const connected=graph.links.filter(l=>name(l.source)===selected||name(l.target)===selected);detail(node.id,`ถูกเลือกค้นหา ${node.searches} ครั้งในช่วงเวลา · เชื่อมโยง ${connected.length} คู่ในกราฟนี้`,connected.slice(0,15).map(l=>({name:name(l.source)===selected?name(l.target):name(l.source),count:l.count,type:l.type})));}
            function chooseLink(event,link){event.stopPropagation();selected=null;highlight(null);detail(`${name(link.source)} ↔ ${name(link.target)}`,{prefix:$('mode').selectedOptions[0].textContent+' · ',type:link.type,suffix:` · ค้นหาคู่นี้ ${link.count} ครั้ง`});}
            const keyboard=fn=>(event,d)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();fn(event,d);}};
            nodes.on('click',chooseNode).on('keydown',keyboard(chooseNode));links.on('click',chooseLink).on('keydown',keyboard(chooseLink));svg.on('click',event=>{if(event.target===svg.node()){highlight(null);detail();}});
            const byId=new Map(graph.nodes.map(node=>[node.id,node]));
            graph.links.forEach(link=>{link.source=byId.get(link.source);link.target=byId.get(link.target);});
            simulation=d3.forceSimulation(graph.nodes).on('tick',()=>{links.attr('x1',d=>d.source.x).attr('y1',d=>d.source.y).attr('x2',d=>d.target.x).attr('y2',d=>d.target.y);nodes.attr('transform',d=>`translate(${d.x},${d.y})`);}).on('end',()=>{if(autoFit)fit();});
            nodes.call(d3.drag().on('start',(event,d)=>{autoFit=false;if(!event.active)simulation.alphaTarget(.2).restart();d.fx=d.x;d.fy=d.y;}).on('drag',(event,d)=>{d.fx=event.x;d.fy=event.y;}).on('end',(event,d)=>{if(!event.active)simulation.alphaTarget(0);d.fx=null;d.fy=null;}));
            configureLayout(true);
        }
        async function verify(){
            let timer;try {const result=await Promise.race([client.auth.getUser(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('ตรวจสอบสิทธิ์ไม่สำเร็จ กรุณาลองใหม่')),10000);})]);if(result.error)throw result.error;return !!(result.data?.user?.id&&!result.data.user.is_anonymous);} finally{clearTimeout(timer);}
        }
        async function load(){
            const request=++epoch;clear();$('app').hidden=true;$('refresh').disabled=true;status('กำลังตรวจสอบสิทธิ์และโหลดข้อมูล…');
            try{
                const allowed=await verify();if(request!==epoch)return;$('login').hidden=allowed;
                if(!allowed){status('กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลเพื่อดูสถิติ');return;}
                $('app').hidden=false;const range=reports.period($('days').value,$('start').value,$('end').value);
                const [logs,pairs]=await Promise.all([reports.loadRows(client,'iv_search_logs','id,search_drugs,created_at',range),reports.loadRows(client,'iv_compatibility','id,drug_a,drug_b,y_site_result,admixture_result')]);
                if(request!==epoch)return;summary=reports.summarize(logs,pairs,range);loadedRange=range;render();status(`โหลดข้อมูลแล้ว${summary.ignored?` · ข้าม ${summary.ignored} แถวที่ไม่มีรายการยา`:''}`);
                const params=new URLSearchParams({days:$('days').value});if($('days').value==='custom'){params.set('start',$('start').value);params.set('end',$('end').value);}history.replaceState(null,'','?'+params);
            }catch(error){if(request===epoch){clear();if($('app').hidden)$('login').hidden=false;status(error.message||'โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่',true);}}
            finally{if(request===epoch)$('refresh').disabled=false;}
        }
        const params=new URLSearchParams(location.search),days=params.get('days');if([...$('days').options].some(o=>o.value===days))$('days').value=days;
        $('start').value=params.get('start')||reports.thaiTime(Date.now()-6*86400000).slice(0,10);$('end').value=params.get('end')||reports.thaiTime(Date.now()).slice(0,10);
        function dates(){$('custom-dates').hidden=$('days').value!=='custom';}
        dates();$('days').addEventListener('change',()=>{dates();load();});for(const id of ['start','end'])$(id).addEventListener('change',load);
        $('period-form').addEventListener('submit',event=>{event.preventDefault();load();});for(const id of ['mode','minimum','limit'])$(id).addEventListener('change',render);$('query').addEventListener('input',render);document.querySelectorAll('[name=category]').forEach(el=>el.addEventListener('change',render));$('labels').addEventListener('change',()=>svg.selectAll('.node text').attr('display',$('labels').checked?null:'none'));$('fit').addEventListener('click',fit);$('node-scale').addEventListener('input',resizeNodes);$('layout').addEventListener('change',()=>configureLayout(true));$('node-spacing').addEventListener('input',()=>configureLayout(false));$('relayout').addEventListener('click',()=>configureLayout(true,true));
        $('login').addEventListener('submit',async event=>{event.preventDefault();const button=$('login').querySelector('button');button.disabled=true;try{const {error}=await client.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error)throw error;await load();}catch(error){status(error.message||'เข้าสู่ระบบไม่สำเร็จ',true);}finally{$('password').value='';button.disabled=false;}});
        client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){epoch++;clear();$('app').hidden=true;$('login').hidden=false;$('refresh').disabled=false;status('กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลเพื่อดูสถิติ');}else if(event==='SIGNED_IN'||event==='USER_UPDATED'){setTimeout(load,0);}});
        let lastWidth=0;new ResizeObserver(()=>{const width=$('network').clientWidth;if(width&&width!==lastWidth){lastWidth=width;if(summary)render();}}).observe($('network'));
        window.addEventListener('pagehide',()=>simulation?.stop());load();
    }
    return {classify,edgeWidth,nodeRadius,layoutTargets,buildGraph,start,colors};
});
