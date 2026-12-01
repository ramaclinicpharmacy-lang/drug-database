const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const { PGlite }=require('@electric-sql/pglite');
function migration(){const dir=path.join(__dirname,'../supabase');const pending=path.join(dir,'iv_access_pin.pending.sql');if(fs.existsSync(pending))return fs.readFileSync(pending,'utf8');const name=fs.readdirSync(path.join(dir,'migrations')).find(n=>n.endsWith('_iv_access_pin.sql'));return fs.readFileSync(path.join(dir,'migrations',name),'utf8');}
test('PIN migration restricts sensitive tables/RPCs, rotates settings atomically and enforces client/global limits',async()=>{
    const db=new PGlite();
    try{
        await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); insert into auth.users values ('00000000-0000-0000-0000-000000000001');`);
        await db.exec(migration());
        for(const role of ['anon','authenticated']){
            await db.exec('set role '+role);
            await assert.rejects(db.query('select * from public.iv_access_pin_settings'));
            await assert.rejects(db.query('select * from public.iv_pin_audit'));
            await assert.rejects(db.query("select public.iv_pin_attempt(repeat('a',64))"));
            await assert.rejects(db.query("select public.iv_pin_update(false,null,null,'00000000-0000-0000-0000-000000000001')"));
            await db.exec('reset role');
        }
        await db.exec('set role service_role');
        assert.equal((await db.query('select enabled from public.iv_access_pin_settings')).rows[0].enabled,false);
        await db.query("select public.iv_pin_update(true,repeat('a',64),repeat('b',32),'00000000-0000-0000-0000-000000000001')");
        const version=(await db.query('select version from public.iv_access_pin_settings')).rows[0].version;
        await assert.rejects(db.query("select public.iv_pin_update(true,'bad','bad','00000000-0000-0000-0000-000000000001')"));
        assert.equal((await db.query('select count(*)::int n from public.iv_pin_audit')).rows[0].n,1);
        await db.query("select public.iv_pin_update(false,null,null,'00000000-0000-0000-0000-000000000001')");
        const config=(await db.query('select * from public.iv_access_pin_settings')).rows[0];
        assert.notEqual(config.version,version);assert.equal(config.pin_hash,null);assert.equal(config.enabled,false);
        const checks=await Promise.all(Array.from({length:6},()=>db.query("select public.iv_pin_attempt(repeat('a',64)) result")));
        assert.equal(checks.filter(r=>r.rows[0].result.allowed).length,5);
        await db.exec('truncate public.iv_pin_attempts');
        const global=await Promise.all(Array.from({length:31},(_,i)=>db.query('select public.iv_pin_attempt(md5($1)||md5($1)) result',[String(i)])));
        assert.equal(global.filter(r=>r.rows[0].result.allowed).length,30);
        assert.ok(global[30].rows[0].result.retry_after>0);
        await db.exec("update public.iv_pin_attempts set window_start=now()-interval '2 minutes'");
        assert.equal((await db.query("select public.iv_pin_attempt(repeat('a',64)) result")).rows[0].result.allowed,true);
    }finally{await db.close();}
});
