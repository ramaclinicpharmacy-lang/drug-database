(function(root,factory){
    const api=factory();
    if(typeof module==='object'&&module.exports)module.exports=api;
    else root.InjectablePreparation=api;
})(typeof window==='undefined'?globalThis:window,function(){
    'use strict';
    const immediate='ใช้ทันที';
    const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const text=value=>typeof value==='string'?value.trim():'';
    const stability=value=>text(value)||immediate;
    function injectableRoute(admin){
        const route=text(admin.route_code||admin.routes?.route_code).toUpperCase();
        return ['IV','IV DRIP','IM','SC','ID','IO','IT','IP','EPI','IL','IVT','IC','I.PL.','IA'].includes(route)||/inject|infusion|intraven|intramusc|subcut|intraderm|ยาฉีด/i.test(admin.routes?.route_name||'');
    }
    function isInjectable(drug){return /inject|infus|ยาฉีด/i.test(drug.dosage_form||'')||(drug.drug_administrations||[]).some(injectableRoute)||(!text(drug.dosage_form)&&/\b(injection|injectable|infusion|inj|vial|ampoule|ampule)\b/i.test((drug.drug_name||'')+' '+(drug.trade_name||'')));}
    function injectableMethod(admin,drug){return injectableRoute(admin)||(!text(admin.route_code||admin.routes?.route_code)&&isInjectable(drug));}
    function normalizeOptions(rows){
        if(!Array.isArray(rows)||rows.length>50)throw Error('กรุณาระบุสูตรการละลายไม่เกิน 50 รายการ');
        return rows.map(row=>{
            const solution=text(row.solution);
            if(!solution)throw Error('กรุณาระบุสารละลายที่ใช้ในแต่ละสูตร');
            const number=value=>{
                if(value==null||String(value).trim()==='')return null;
                const n=Number(value);if(!Number.isFinite(n)||n<=0)throw Error('ปริมาตรต้องเป็นตัวเลขมากกว่า 0 หรือเว้นว่าง');return n;
            };
            return {solution,volume_ml:number(row.volume_ml),final_volume_ml:number(row.final_volume_ml),stability:text(row.stability)||null};
        });
    }
    function renderReconstitution(drug){
        if(!isInjectable(drug))return '';
        const volume=value=>typeof value==='number'&&Number.isFinite(value)&&value>0?value+' mL':null;
        const rows=Array.isArray(drug.reconstitution_options)?drug.reconstitution_options.filter(row=>row&&typeof row==='object'&&(text(row.solution)||text(row.stability)||volume(row.volume_ml)||volume(row.final_volume_ml))):[];
        if(!rows.length)return '';
        return '<div class="reconstitution-info" style="margin-top:12px;padding:12px;border:1px solid #a5b4fc;border-radius:8px;background:#eef2ff;"><b>🧪 การละลายยา (Reconstitution)</b>'+
            rows.map(row=>'<div style="margin-top:8px;white-space:pre-wrap;overflow-wrap:anywhere;">'+
                (text(row.solution)?'<b>สารละลาย:</b> '+escape(row.solution)+'<br>':'')+
                (volume(row.volume_ml)?'<b>ปริมาตรที่เติม:</b> '+escape(volume(row.volume_ml))+' · ':'')+
                (volume(row.final_volume_ml)?'<b>ปริมาตรสุดท้าย:</b> '+escape(volume(row.final_volume_ml))+'<br>':'')+
                (text(row.solution)==='สารละลายพร้อมใช้'?'':'<b>ความคงตัวหลังละลาย:</b> '+escape(stability(row.stability)))+'</div>').join('')+'</div>';
    }
    function renderFluids(fluids,showStability){
        const rows=Array.isArray(fluids)?fluids:[];
        if(!rows.length)return showStability?'<div class="dilution-stability" style="margin-top:6px;"><b>ความคงตัวหลังเจือจาง:</b> '+immediate+'</div>':'';
        return rows.map(row=>'<div class="dilution-fluid" style="margin-top:5px;white-space:pre-wrap;overflow-wrap:anywhere;"><span class="badge badge-fluid">'+escape(row.fluid_short_name)+'</span>'+
            (showStability?' <span class="dilution-stability"><b>ความคงตัวหลังเจือจาง:</b> '+escape(stability(row.stability_after_dilution))+'</span>':'')+'</div>').join('');
    }
    let editorBusy=false,editorEpoch=0;
    async function openEditor({client,drug,canEdit,open,close,refresh}){
        if(editorBusy||!canEdit()||!drug||!isInjectable(drug))return;
        const epoch=++editorEpoch,$=id=>document.getElementById(id),list=$('reconstitution-rows');
        $('reconstitution-drug-name').textContent=drug.drug_name;
        $('reconstitution-status').textContent='กำลังโหลดข้อมูลล่าสุด…';list.replaceChildren();
        const save=$('reconstitution-save'),add=$('reconstitution-add');save.disabled=true;add.disabled=true;open();
        if(!$('reconstitution-solution-suggestions')){
            const suggestions=document.createElement('datalist');suggestions.id='reconstitution-solution-suggestions';
            for(const value of ['SWFI (Sterile Water for Injection)','ตัวทำละลายที่ให้มาพร้อมยา','สารละลายพร้อมใช้']){
                const option=document.createElement('option');option.value=value;suggestions.append(option);
            }
            $('reconstitution-modal').append(suggestions);
        }
        function row(values={}){
            const box=document.createElement('div');box.className='reconstitution-row section-box';
            for(const [key,label,type] of [['solution','สารละลายที่ใช้','text'],['volume_ml','ปริมาตรที่เติม (mL)','number'],['final_volume_ml','ปริมาตรสุดท้าย (mL)','number'],['stability','ความคงตัวหลังละลาย','textarea']]){
                const field=document.createElement('label');field.textContent=label;field.style.display='block';
                const input=document.createElement(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;
                input.dataset.field=key;input.setAttribute('aria-label',label);input.value=values[key]??'';
                if(key==='solution'){input.setAttribute('list','reconstitution-solution-suggestions');input.placeholder='เลือกคำแนะนำ หรือพิมพ์สารละลายอื่น';}
                if(type==='number'){input.step='any';input.min='0';}
                if(key==='stability')input.placeholder='เว้นว่าง = ใช้ทันที · ระบุเวลา อุณหภูมิ และเงื่อนไขการเก็บ';
                field.append(input);box.append(field);
            }
            const remove=document.createElement('button');remove.type='button';remove.className='btn btn-outline';remove.textContent='ลบสูตรนี้';remove.onclick=()=>box.remove();box.append(remove);list.append(box);
        }
        try{
            const {data,error}=await client.from('drugs').select('drug_code,reconstitution_options').eq('drug_code',drug.drug_code).single();
            if(epoch!==editorEpoch)return;if(error)throw error;if(!data)throw Error('ไม่พบข้อมูลยา');
            if(!canEdit())throw Error('กรุณาเข้าสู่ระบบผู้ดูแลอีกครั้ง');
            const rows=Array.isArray(data.reconstitution_options)?data.reconstitution_options:[];
            rows.forEach(row);$('reconstitution-status').textContent='';save.disabled=false;add.disabled=false;
        }catch(error){if(epoch===editorEpoch)$('reconstitution-status').textContent='โหลดข้อมูลไม่สำเร็จ: '+error.message;return;}
        add.onclick=()=>{if(list.children.length<50)row();else $('reconstitution-status').textContent='เพิ่มได้ไม่เกิน 50 สูตร';};
        save.onclick=async()=>{
            if(editorBusy||!canEdit()||epoch!==editorEpoch)return;
            let controls=[],states=[];
            try{
                const options=normalizeOptions([...list.children].map(box=>Object.fromEntries([...box.querySelectorAll('[data-field]')].map(input=>[input.dataset.field,input.value]))));
                editorBusy=true;controls=[...$('reconstitution-modal').querySelectorAll('input,textarea,button')];states=controls.map(c=>c.disabled);controls.forEach(c=>c.disabled=true);
                $('reconstitution-status').textContent='กำลังบันทึก…';
                const {data:auth,error:authError}=await client.auth.getUser();
                if(authError||!auth?.user?.id||auth.user.is_anonymous||!canEdit())throw Error('กรุณาเข้าสู่ระบบผู้ดูแลอีกครั้ง');
                const {data,error}=await client.from('drugs').update({reconstitution_options:options}).eq('drug_code',drug.drug_code).select('drug_code').single();
                if(error)throw error;if(!data||data.drug_code!==drug.drug_code)throw Error('ยังไม่ได้รับการยืนยันการบันทึก');
                close();await refresh(drug.drug_code);
            }catch(error){$('reconstitution-status').textContent='บันทึกไม่สำเร็จ ข้อมูลที่กรอกยังอยู่: '+error.message;}
            finally{editorBusy=false;controls.forEach((control,i)=>control.disabled=states[i]);}
        };
    }
    return {isInjectable,injectableMethod,stability,normalizeOptions,renderReconstitution,renderFluids,openEditor};
});
