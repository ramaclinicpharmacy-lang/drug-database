const encoder = new TextEncoder();
const ITERATIONS = 600000;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const hex = bytes => [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2,'0')).join('');
const unhex = text => Uint8Array.from(text.match(/../g) || [], s => parseInt(s,16));
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const unb64 = text => Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')), c => c.charCodeAt(0));
const equal = (a,b) => { if (typeof a!=='string'||typeof b!=='string'||a.length!==b.length) return false; let result=0; for(let i=0;i<a.length;i++) result|=a.charCodeAt(i)^b.charCodeAt(i); return result===0; };

export function createPinHandler({supabaseUrl, serviceKey, fetchImpl=fetch, cryptoImpl=crypto, now=Date.now}) {
    const headers = { 'Access-Control-Allow-Origin':'*', 'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info',
        'Access-Control-Allow-Methods':'POST, OPTIONS', 'Content-Type':'application/json', 'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff' };
    const reply = (body,status=200,extra={}) => new Response(JSON.stringify(body),{status,headers:{...headers,...extra}});
    const rest = async (path,body) => {
        const response=await fetchImpl(supabaseUrl+'/rest/v1/'+path,{method:body===undefined?'GET':'POST',
            headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
            ...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(8000)});
        if(!response.ok) throw new Error('Database unavailable');
        return response.json();
    };
    const settings = async()=> (await rest('iv_access_pin_settings?id=eq.true&select=enabled,pin_hash,pin_salt,version,hint'))[0] || {enabled:false};
    const hmacKey = ()=>cryptoImpl.subtle.importKey('raw',encoder.encode('iv-pin-session-v1:'+serviceKey),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
    const sign = async message => new Uint8Array(await cryptoImpl.subtle.sign('HMAC',await hmacKey(),encoder.encode(message)));
    const derive = async (pin,salt) => {
        const key=await cryptoImpl.subtle.importKey('raw',encoder.encode(pin),'PBKDF2',false,['deriveBits']);
        return hex(await cryptoImpl.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:unhex(salt),iterations:ITERATIONS},key,256));
    };
    const verifiedEditor = async req => {
        const authorization=req.headers.get('authorization') || '';
        if(!/^Bearer\s+\S+$/i.test(authorization)) return null;
        const response=await fetchImpl(supabaseUrl+'/auth/v1/user',{headers:{apikey:serviceKey,Authorization:authorization},signal:AbortSignal.timeout(8000)});
        if(!response.ok) return null;
        const user=await response.json();
        return user?.id && !user.is_anonymous ? user : null;
    };
    return async req => {
        if(req.method==='OPTIONS') return new Response(null,{status:204,headers});
        if(req.method!=='POST') return reply({error:'Method not allowed'},405);
        try {
            if(!supabaseUrl || !serviceKey) throw new Error('Missing configuration');
            if(Number(req.headers.get('content-length')||0)>2048) return reply({error:'ข้อมูลยาวเกินกำหนด'},413);
            const text=await req.text();
            if(text.length>2048) return reply({error:'ข้อมูลยาวเกินกำหนด'},413);
            let data; try { data=JSON.parse(text); } catch { return reply({error:'ข้อมูลไม่ถูกต้อง'},400); }
            if(!data || typeof data!=='object') return reply({error:'ข้อมูลไม่ถูกต้อง'},400);
            if(data.action==='set' || data.action==='disable' || data.action==='save_hint') {
                const user=await verifiedEditor(req);
                if(!user) return reply({error:'กรุณาเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์แก้ไข'},401);
                if(data.action==='save_hint') {
                    if(typeof data.hint!=='string' || data.hint.length>200) return reply({error:'คำใบ้ต้องยาวไม่เกิน 200 ตัวอักษร'},400);
                    return reply(await rest('rpc/iv_pin_hint_update',{p_hint:data.hint.trim(),p_actor:user.id}));
                }
                if(data.action==='disable') return reply(await rest('rpc/iv_pin_update',{p_enabled:false,p_hash:null,p_salt:null,p_actor:user.id}));
                if(typeof data.pin!=='string'||!/^\d{4}$/.test(data.pin)) return reply({error:'PIN ต้องเป็นตัวเลข 4 หลัก'},400);
                const salt=hex(cryptoImpl.getRandomValues(new Uint8Array(16)));
                const pinHash=await derive(data.pin,salt);
                return reply(await rest('rpc/iv_pin_update',{p_enabled:true,p_hash:pinHash,p_salt:salt,p_actor:user.id}));
            }
            if(!['status','verify','check'].includes(data.action)) return reply({error:'คำสั่งไม่ถูกต้อง'},400);
            const config=await settings();
            if(data.action==='status') return reply({enabled:config.enabled===true,hint:typeof config.hint==='string'?config.hint:''});
            if(!config.enabled) return reply({allowed:false,error:'ยังไม่ได้เปิดใช้ PIN กรุณาติดต่อผู้ดูแลหรือเข้าสู่ระบบ'},403);
            if(data.action==='check') {
                if(typeof data.token!=='string'||data.token.length>1024) return reply({allowed:false},401);
                try {
                    const parts=data.token.split('.');
                    if(parts.length!==2 || parts.some(p=>!/^[A-Za-z0-9_-]+$/.test(p))) return reply({allowed:false},401);
                    if(!await cryptoImpl.subtle.verify('HMAC',await hmacKey(),unb64(parts[1]),encoder.encode(parts[0]))) return reply({allowed:false},401);
                    const claims=JSON.parse(new TextDecoder().decode(unb64(parts[0])));
                    const allowed=claims.v===config.version && Number.isSafeInteger(claims.exp) && claims.exp>now() && claims.exp<=now()+SESSION_MS;
                    return reply({allowed},allowed?200:401);
                } catch { return reply({allowed:false},401); }
            }
            if(typeof data.pin!=='string'||!/^\d{4}$/.test(data.pin)) return reply({allowed:false,error:'กรุณากรอก PIN ตัวเลข 4 หลัก'},400);
            // Client buckets are a throttle hint; the atomic global limit also applies
            // regardless of spoofed headers, clients, or rotating addresses.
            const source=(req.headers.get('x-forwarded-for')||'unknown').slice(0,256);
            const rate=await rest('rpc/iv_pin_attempt',{p_client_key:hex(await sign('rate:'+source))});
            if(rate.allowed!==true) return reply({allowed:false,error:'ลอง PIN ถี่เกินไป กรุณารอสักครู่',retry_after:rate.retry_after},429,{'Retry-After':String(rate.retry_after || 60)});
            if(!equal(await derive(data.pin,config.pin_salt),config.pin_hash)) return reply({allowed:false,error:'PIN ไม่ถูกต้อง'},401);
            // Recheck the version to avoid issuing access during a concurrent PIN change.
            const current=await settings();
            if(!current.enabled || current.version!==config.version) return reply({allowed:false,error:'PIN มีการเปลี่ยนแปลง กรุณาลองใหม่'},409);
            const claims={v:config.version,exp:now()+SESSION_MS,n:cryptoImpl.randomUUID()};
            const encoded=b64(encoder.encode(JSON.stringify(claims)));
            return reply({allowed:true,token:encoded+'.'+b64(await sign(encoded)),expires_at:claims.exp});
        } catch {
            return reply({allowed:false,error:'ระบบ PIN ไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่หรือเข้าสู่ระบบ'},503);
        }
    };
}
