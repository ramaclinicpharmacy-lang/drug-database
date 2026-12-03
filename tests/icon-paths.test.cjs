const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const origins=['https://drug-database-rho.vercel.app/','https://ramaclinicpharmacy-lang.github.io/drug-database/'];
for(const base of origins){
 test(`icons and app launch paths stay within the deployment directory: ${base}`,()=>{
  for(const file of fs.readdirSync(root).filter(p=>p.endsWith('.html'))){
   const html=fs.readFileSync(path.join(root,file),'utf8');
   const links=[...html.matchAll(/<link\b[^>]*rel="(icon|apple-touch-icon|manifest)"[^>]*href="([^"]+)"[^>]*>/g)];
   assert.ok(links.length>=3,file+' must declare icons');
   for(const [,rel,href]of links){
    const url=new URL(href,new URL(file,base));
    assert.ok(url.href.startsWith(base),`${file}: ${href} must resolve inside deployment`);
    assert.ok(url.searchParams.has('v'),'icon metadata must carry the current asset version');
    const localPath=path.join(root,url.pathname.slice(new URL(base).pathname.length));
    assert.ok(fs.existsSync(localPath),`${file}: missing asset ${localPath}`);
    if(rel==='manifest'){
     const manifest=JSON.parse(fs.readFileSync(localPath,'utf8'));
     const start=new URL(manifest.start_url,url),scope=new URL(manifest.scope,url);
     assert.ok(start.href.startsWith(base));assert.equal(scope.href,base);
     assert.ok(fs.existsSync(path.join(root,start.pathname.slice(new URL(base).pathname.length))));
     assert.ok(start.href.endsWith(file==='iv_compat.html'?'iv_compat.html':'index.html'));
     for(const icon of manifest.icons){
      const asset=new URL(icon.src,url);assert.ok(asset.href.startsWith(base));
      assert.ok(fs.existsSync(path.join(root,asset.pathname.slice(new URL(base).pathname.length))));
     }
    }
   }
   const png=links.find(([,rel,href])=>rel==='icon'&&href.includes('.png'));
   assert.ok(png?.[2].includes(['iv_compat.html','iv_network.html'].includes(file)?'rama-clinic-32.png':'rama-db-32.png'),'main/IV favicons must remain distinct');
  }
 });
}
