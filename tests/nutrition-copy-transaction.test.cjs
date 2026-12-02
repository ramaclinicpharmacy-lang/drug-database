const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const dir=path.join(__dirname,'../supabase');
function sql(){const pending=path.join(dir,'nutrition_copy.pending.sql');return fs.readFileSync(fs.existsSync(pending)?pending:path.join(dir,'migrations',fs.readdirSync(path.join(dir,'migrations')).find(n=>n.endsWith('_nutrition_copy.sql'))),'utf8');}
const fields=['grams_per_scoop','kcal_per_gram','standard_water_ml','preparation_note','protein_per_100kcal','carb_per_100kcal','fat_per_100kcal','product_type','bottle_volume_ml','bottle_kcal','scoops_per_serving','serving_volume_ml','serving_kcal','protein_per_serving','carb_per_serving','fat_per_serving'];
async function fixture(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create schema auth;
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
 grant usage on schema auth to anon,authenticated;
 create table drugs(drug_code text primary key,drug_name text,drug_type text);
 create table nutrition_configs(drug_code text primary key references drugs,${fields.map(f=>f+' '+(['preparation_note','product_type'].includes(f)?'text':'numeric')).join(',')},updated_at timestamptz default now());
 create table enteral_nutrients(drug_code text primary key references drugs,macros jsonb,vitamins jsonb,minerals jsonb,specials jsonb,base_kcal numeric not null default 100 check(base_kcal>0),updated_at timestamptz default now());
 create table copy_audit(table_name text,drug_code text);
 create function audit_copy() returns trigger language plpgsql as $$begin insert into copy_audit values(TG_TABLE_NAME,NEW.drug_code);return NEW;end$$;
 insert into drugs values('SRC','ต้นทาง','enteral nutrition'),('DST','ปลายทาง','enteral nutrition'),('BLOCK','RLS','enteral nutrition'),('EMPTY','ไม่มีข้อมูล','enteral nutrition'),('DRUG','ยา','drug');
 insert into nutrition_configs(drug_code,${fields.join(',')},updated_at) values('SRC',${fields.map((f,i)=>f==='product_type'?"'liquid'":f==='preparation_note'?"'คำแนะนำ <test>'":String(i+1)).join(',')},'2020-01-01');
 insert into enteral_nutrients values('SRC','{"Protein":"10.00","Trace":"<0.01 mg","zero":"0"}',null,'{"Sodium":"1,000 mg"}','{"ไทย":"หน่วย"}',263,'2020-01-01');
 create trigger config_audit after insert or update on nutrition_configs for each row execute function audit_copy();
 create trigger nutrient_audit after insert or update on enteral_nutrients for each row execute function audit_copy();
 alter table drugs enable row level security;alter table nutrition_configs enable row level security;alter table enteral_nutrients enable row level security;
 grant select on drugs,nutrition_configs,enteral_nutrients to anon,authenticated;
 grant update on drugs to authenticated;grant insert,update on nutrition_configs,enteral_nutrients to authenticated;
 grant insert on copy_audit to authenticated;
 create policy drug_access on drugs for all to authenticated using(true) with check(true);
 create policy config_read on nutrition_configs for select to authenticated using(true);
 create policy config_write on nutrition_configs for all to authenticated using(true) with check(true);
 create policy nutrient_read on enteral_nutrients for select to authenticated using(true);
 create policy nutrient_insert on enteral_nutrients for insert to authenticated with check(drug_code<>'BLOCK');
 create policy nutrient_update on enteral_nutrients for update to authenticated using(drug_code<>'BLOCK') with check(drug_code<>'BLOCK');
 `);
 await db.exec(sql());
 await db.exec(`set request.jwt.claims='{"sub":"00000000-0000-0000-0000-000000000001","is_anonymous":false}';set role authenticated;`);
 return db;
}
const copy=(db,source='SRC',target='DST',prep=true,nutrients=true,overwrite=false)=>db.query('select public.copy_nutrition_between_codes($1,$2,$3,$4,$5) as result',[source,target,prep,nutrients,overwrite]);
const withoutIdentity=row=>{const {drug_code,updated_at,...values}=row;return values;};
test('nutrition copy preserves every preparation field and exact nutrient values/base without changing source',async()=>{
 const db=await fixture();try{
  const before=(await db.query("select * from nutrition_configs where drug_code='SRC'")).rows[0];
  const source=(await db.query("select * from enteral_nutrients where drug_code='SRC'")).rows[0];
  const result=(await copy(db)).rows[0].result;
  assert.equal(result.target_code,'DST');assert.equal(result.copied_preparation,true);assert.equal(result.copied_nutrients,true);
  const config=(await db.query("select * from nutrition_configs where drug_code='DST'")).rows[0];
  const nutrients=(await db.query("select * from enteral_nutrients where drug_code='DST'")).rows[0];
  assert.deepEqual(withoutIdentity(config),withoutIdentity(before));assert.deepEqual(withoutIdentity(nutrients),withoutIdentity(source));
  assert.notEqual(config.updated_at.toISOString(),before.updated_at.toISOString());
  assert.deepEqual((await db.query("select * from nutrition_configs where drug_code='SRC'")).rows[0],before);
  await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from copy_audit')).rows[0].n,2);
 }finally{await db.close();}
});
test('nutrition copy requires explicit overwrite and rolls back both tables/audits if the second part conflicts or fails RLS',async()=>{
 const db=await fixture();try{
  await copy(db,'SRC','DST',false,true);
  await db.exec('reset role');const audits=(await db.query('select count(*)::int n from copy_audit')).rows[0].n;await db.exec('set role authenticated');
  await assert.rejects(copy(db),/ปลายทางมีข้อมูลแล้ว/);
  assert.equal((await db.query("select count(*)::int n from nutrition_configs where drug_code='DST'")).rows[0].n,0);
  await assert.rejects(copy(db,'SRC','BLOCK'),/row-level security/i);
  assert.equal((await db.query("select count(*)::int n from nutrition_configs where drug_code='BLOCK'")).rows[0].n,0);
  await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from copy_audit')).rows[0].n,audits);await db.exec('set role authenticated');
  await copy(db,'SRC','DST',true,true,true);
  const saved=(await db.query("select * from enteral_nutrients where drug_code='DST'")).rows[0];
  await copy(db,'SRC','DST',true,false,true);
  assert.deepEqual((await db.query("select * from enteral_nutrients where drug_code='DST'")).rows[0],saved);
 }finally{await db.close();}
});
test('nutrition copy rejects guests, anonymous accounts, invalid codes/choices and missing source parts',async()=>{
 const db=await fixture();try{
  for(const args of [['SRC','SRC',true,true],['SRC','MISSING',true,true],['SRC','DST',false,false],['EMPTY','DST',true,true],['SRC','DRUG',true,true]]) await assert.rejects(copy(db,...args));
  await db.exec('reset role;set role anon');await assert.rejects(copy(db),/permission denied/);
  await db.exec(`reset role;set request.jwt.claims='{"sub":"00000000-0000-0000-0000-000000000001","is_anonymous":true}';set role authenticated`);
  await assert.rejects(copy(db),/กรุณาเข้าสู่ระบบ/);
  await db.exec(`reset role;set request.jwt.claims='{}';set role authenticated`);await assert.rejects(copy(db),/กรุณาเข้าสู่ระบบ/);
  await db.exec('reset role');assert.equal((await db.query("select count(*)::int n from nutrition_configs where drug_code='DST'")).rows[0].n,0);
  assert.equal((await db.query("select prosecdef from pg_proc where proname='copy_nutrition_between_codes'")).rows[0].prosecdef,false);
 }finally{await db.close();}
});
