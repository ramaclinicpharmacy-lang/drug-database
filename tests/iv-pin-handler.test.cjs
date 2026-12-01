const { test } = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');

async function setup() {
    const { createPinHandler } = await import('../supabase/functions/iv-access-pin/handler.mjs');
    const state = { config: { enabled:false, version:'initial', hint:'เบอร์โทรศัพย์ติดต่อเภสัชกรคลินิก' }, user:null, calls:[], rate:true, now:Date.now() };
    const handler=createPinHandler({supabaseUrl:'https://pin.test',serviceKey:'synthetic-unit-test-service-secret',cryptoImpl:webcrypto,now:()=>state.now,
        fetchImpl:async (url,options)=>{
            const body=options.body?JSON.parse(options.body):null;state.calls.push({url,body});
            if(state.fail) throw Error('internal secret details');
            if(url.endsWith('/auth/v1/user')) return Response.json(state.user||{}, {status:state.user?200:401});
            if(url.includes('/iv_access_pin_settings?')) return Response.json([state.config]);
            if(url.endsWith('/rpc/iv_pin_attempt')) return Response.json({allowed:state.rate,retry_after:42});
            if(url.endsWith('/rpc/iv_pin_update')) {
                state.config={...state.config,enabled:body.p_enabled,pin_hash:body.p_hash,pin_salt:body.p_salt,version:webcrypto.randomUUID()};
                return Response.json({enabled:body.p_enabled});
            }
            if(url.endsWith('/rpc/iv_pin_hint_update')) { state.config.hint=body.p_hint; return Response.json({hint:body.p_hint}); }
            throw Error('Unexpected fetch');
        }});
    const call=async (payload,authorization='')=>{
        const response=await handler(new Request('https://pin.test/functions/v1/iv-access-pin',{method:'POST',headers:{authorization,'Content-Type':'application/json'},body:JSON.stringify(payload)}));
        return {status:response.status,headers:response.headers,data:await response.json()};
    };
    return {state,handler,call};
}

test('PIN settings require a verified non-anonymous account and status exposes no secret',async()=>{
    const {state,call}=await setup();
    assert.equal((await call({action:'set',pin:'1234'})).status,401);
    assert.equal((await call({action:'set',pin:'1234'},'Bearer forged')).status,401);
    state.user={id:'user-1',is_anonymous:true};
    assert.equal((await call({action:'disable'},'Bearer anonymous')).status,401);
    assert.deepEqual((await call({action:'status'})).data,{enabled:false,hint:state.config.hint});
    assert.equal(state.calls.filter(c=>c.url.endsWith('/rpc/iv_pin_update')).length,0);
});

test('PIN set hashes with a fresh salt and records only the verified actor',async()=>{
    const {state,call}=await setup();state.user={id:'verified-editor',is_anonymous:false};
    for (const pin of ['123', '12345', '12345678', 'abcd', '１２３４', 1234]) {
        assert.equal((await call({action:'set',pin},'Bearer valid')).status,400);
        assert.equal((await call({action:'verify',pin})).status,403); // PIN is still disabled.
    }
    const first=await call({action:'set',pin:'1234',p_actor:'forged-actor'},'Bearer valid');
    assert.deepEqual(first.data,{enabled:true});
    const config={...state.config};
    assert.match(config.pin_hash,/^[0-9a-f]{64}$/);assert.match(config.pin_salt,/^[0-9a-f]{32}$/);
    assert.ok(!JSON.stringify(config).includes('1234'));
    assert.equal(state.calls.find(c=>c.url.endsWith('/rpc/iv_pin_update')).body.p_actor,'verified-editor');
    await call({action:'set',pin:'1234'},'Bearer valid');
    assert.notEqual(state.config.pin_hash,config.pin_hash);assert.notEqual(state.config.pin_salt,config.pin_salt);
});

test('PIN verification issues read access only, and tokens reject tampering, expiry and changed settings',async()=>{
    const {state,call}=await setup();state.user={id:'editor',is_anonymous:false};
    await call({action:'set',pin:'8765'},'Bearer valid');
    const wrong=await call({action:'verify',pin:'1234'});assert.equal(wrong.status,401);assert.equal(wrong.data.token,undefined);
    const correct=await call({action:'verify',pin:'8765'});assert.equal(correct.data.allowed,true);
    assert.equal(correct.data.expires_at,state.now+30*24*60*60*1000);
    assert.equal(correct.data.access_token,undefined);assert.equal(correct.data.role,undefined);
    assert.deepEqual((await call({action:'check',token:correct.data.token})).data,{allowed:true});
    assert.equal((await call({action:'check',token:correct.data.token+'tampered'})).data.allowed,false);
    state.now+=29*24*60*60*1000;
    assert.equal((await call({action:'check',token:correct.data.token})).data.allowed,true);
    state.now+=24*60*60*1000+1;
    assert.equal((await call({action:'check',token:correct.data.token})).data.allowed,false);
    state.now-=30*24*60*60*1000+1; state.config.version='new-version';
    assert.equal((await call({action:'check',token:correct.data.token})).data.allowed,false);
    await call({action:'disable'},'Bearer valid');
    assert.equal((await call({action:'verify',pin:'8765'})).data.allowed,false);
    assert.equal((await call({action:'check',token:correct.data.token})).data.allowed,false);
});

test('PIN rate limits and backend errors fail closed without exposing server details',async()=>{
    const {state,call,handler}=await setup();state.config={enabled:true,pin_hash:'a'.repeat(64),pin_salt:'b'.repeat(32),version:'v'};state.rate=false;
    const limited=await call({action:'verify',pin:'1234'});assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'42');
    assert.match(limited.headers.get('cache-control'),/no-store/);assert.equal(limited.data.token,undefined);
    state.fail=true;const failed=await call({action:'status'});assert.equal(failed.status,503);assert.ok(!JSON.stringify(failed).includes('internal secret'));
    const invalid=await handler(new Request('https://pin.test',{method:'POST',body:'{'}));assert.equal(invalid.status,400);
    assert.equal((await handler(new Request('https://pin.test'))).status,405);
    assert.equal((await handler(new Request('https://pin.test',{method:'OPTIONS'}))).status,204);
});


test('four-digit PIN preserves leading zeros and rejects other lengths', async () => {
    const {state,call}=await setup(); state.user={id:'editor',is_anonymous:false};
    assert.equal((await call({action:'set',pin:'0042'},'Bearer valid')).status,200);
    assert.equal((await call({action:'verify',pin:'0042'})).data.allowed,true);
    for (const pin of ['042','00042','12345678','abcd',42]) {
        assert.equal((await call({action:'verify',pin})).status,400);
    }
});


test('PIN hint is public text but only verified editors can save it, without changing PIN grants', async () => {
    const {state,call}=await setup();
    assert.deepEqual((await call({action:'status'})).data,{enabled:false,hint:'เบอร์โทรศัพย์ติดต่อเภสัชกรคลินิก'});
    assert.equal((await call({action:'save_hint',hint:'new'})).status,401);
    assert.equal((await call({action:'save_hint',hint:'new'},'Bearer forged')).status,401);
    state.user={id:'anon',is_anonymous:true};
    assert.equal((await call({action:'save_hint',hint:'new'},'Bearer anonymous')).status,401);
    state.user={id:'verified-editor',is_anonymous:false};
    await call({action:'set',pin:'8765'},'Bearer valid');
    const token=(await call({action:'verify',pin:'8765'})).data.token;
    const {version,pin_hash,pin_salt}=state.config;
    for(const hint of [null,42,'x'.repeat(201)]) assert.equal((await call({action:'save_hint',hint},'Bearer valid')).status,400);
    const hint='<img src=x onerror=alert(1)> ติดต่อทีม';
    assert.deepEqual((await call({action:'save_hint',hint:'  '+hint+'  ',p_actor:'forged'},'Bearer valid')).data,{hint});
    assert.deepEqual((await call({action:'status'})).data,{enabled:true,hint});
    assert.equal(state.calls.find(c=>c.url.endsWith('/rpc/iv_pin_hint_update')).body.p_actor,'verified-editor');
    assert.deepEqual({version:state.config.version,pin_hash:state.config.pin_hash,pin_salt:state.config.pin_salt},{version,pin_hash,pin_salt});
    assert.equal((await call({action:'check',token})).data.allowed,true);
    assert.deepEqual((await call({action:'save_hint',hint:''},'Bearer valid')).data,{hint:''});
});
