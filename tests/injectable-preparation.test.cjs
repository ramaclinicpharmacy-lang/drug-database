const {test}=require('node:test'),assert=require('node:assert/strict');
const prep=require('../injectable-preparation.js');
test('injectable detection covers forms/routes and excludes oral products',()=>{
 assert.equal(prep.isInjectable({dosage_form:'Powder for injection'}),true);
 assert.equal(prep.isInjectable({drug_name:'Cefazolin 1 g 1 vial'}),true);
 assert.equal(prep.isInjectable({drug_name:'Livial 2.5 mg'}),false);
 assert.equal(prep.isInjectable({drug_administrations:[{route_code:'IV Drip'}]}),true);
 assert.equal(prep.injectableMethod({route_code:'PO'},{dosage_form:'Solution for injection'}),false);
 assert.equal(prep.renderReconstitution({dosage_form:'Tablet'}),'');
});
test('reconstitution options retain distinct volumes and validate before saving',()=>{
 assert.deepEqual(prep.normalizeOptions([{solution:' SWFI ',volume_ml:'9.6',final_volume_ml:10,stability:' 24 h at 2–8°C '}]),[{solution:'SWFI',volume_ml:9.6,final_volume_ml:10,stability:'24 h at 2–8°C'}]);
 assert.equal(prep.normalizeOptions([{solution:'NSS',volume_ml:'',final_volume_ml:null}])[0].stability,null);
 for(const value of [-1,0,'bad',Infinity])assert.throws(()=>prep.normalizeOptions([{solution:'SWFI',volume_ml:value}]),/ปริมาตร/);
 assert.throws(()=>prep.normalizeOptions([{solution:' '}]),/สารละลาย/);
});
test('empty reconstitution panels are hidden while recorded recipes retain immediate stability defaults',()=>{
 for(const value of [undefined,null,[],[{},null,{solution:' '}]])assert.equal(prep.renderReconstitution({dosage_form:'Powder for injection',reconstitution_options:value}),'');
 const html=prep.renderReconstitution({dosage_form:'Powder for injection',reconstitution_options:[{solution:'SWFI'}]});
 assert.ok(html.includes('ใช้ทันที'));assert.ok(!html.includes('mL'));
 for(const value of [null,'24 h']){
  const ready=prep.renderReconstitution({dosage_form:'Solution for injection',reconstitution_options:[{solution:' สารละลายพร้อมใช้ ',final_volume_ml:10,stability:value}]});
  assert.ok(ready.includes('สารละลายพร้อมใช้'));assert.ok(ready.includes('10 mL'));assert.ok(!ready.includes('ความคงตัวหลังละลาย'));assert.ok(!ready.includes('ใช้ทันที'));assert.ok(!ready.includes('24 h'));
 }
 assert.ok(prep.renderFluids([{fluid_short_name:'NSS'}],true).includes('ใช้ทันที'));
 assert.ok(prep.renderFluids([],true).includes('ใช้ทันที'));
 assert.ok(!prep.renderFluids([{fluid_short_name:'Water'}],false).includes('ใช้ทันที'));
});
test('preparation output escapes hostile labels and preserves per-fluid stability',()=>{
 const attack='<img src=x onerror=alert(1)>';
 const html=prep.renderReconstitution({dosage_form:'Powder for injection',reconstitution_options:[{solution:attack,volume_ml:9.6,final_volume_ml:10,stability:attack}]});
 assert.ok(!html.includes('<img'));assert.ok(html.includes('9.6 mL'));assert.ok(html.includes('10 mL'));
 const fluids=prep.renderFluids([{fluid_short_name:attack,stability_after_dilution:'24 h at 2–8°C'},{fluid_short_name:'D5W',stability_after_dilution:' '}],true);
 assert.ok(!fluids.includes('<img'));assert.ok(fluids.includes('24 h at 2–8°C'));assert.ok(fluids.includes('ใช้ทันที'));
});
