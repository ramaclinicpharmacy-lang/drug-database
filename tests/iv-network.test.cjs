const {test}=require('node:test');
const assert=require('node:assert/strict');
const network=require('../iv-network-graph.js');
const reports=require('../iv-search-reports.js');
const summary=reports.summarize([
 {id:1,created_at:'2026-12-02T00:00:00Z',search_drugs:['A','B','C','A']},
 {id:2,created_at:'2026-12-02T01:00:00Z',search_drugs:['B','A']},
 {id:3,created_at:'2026-12-02T02:00:00Z',search_drugs:['D','A']},
 {id:4,created_at:'2026-12-02T03:00:00Z',search_drugs:['E','A']},
 {id:5,created_at:'2026-12-02T04:00:00Z',search_drugs:['Z']}
],[
 {drug_a:'A',drug_b:'B',y_site_result:'C',admixture_result:'I'},
 {drug_a:'A',drug_b:'C',y_site_result:'I',admixture_result:'U'},
 {drug_a:'A',drug_b:'D',y_site_result:'U',admixture_result:'N'},
],reports.period('all',null,null,Date.parse('2026-12-03')));
test('IV network counts symmetric pairs once per search and separates C/I/U/N',()=>{
 const before=JSON.stringify(summary),graph=network.buildGraph(summary);
 assert.equal(graph.links.length,5);assert.equal(graph.nodes.length,5);
 assert.equal(graph.links[0].count,2);assert.equal(graph.links[0].type,'C');
 assert.deepEqual(new Set(graph.links.map(l=>l.type)),new Set(['C','I','U','N']));
 assert.equal(graph.nodes.find(n=>n.id==='A').searches,4);
 graph.nodes[0].x=100;graph.links[0].source={id:'A'};
 assert.equal(JSON.stringify(summary),before,'D3 mutation must not change summary');
});
test('IV network uses selected result and treats absent/unknown status as no data',()=>{
 const graph=network.buildGraph(summary,{mode:'admixture_result'});
 assert.equal(graph.links[0].type,'I');
 assert.equal(network.classify({compatibility:{y_site_result:' c '}},'invalid'),'C');
 assert.equal(network.classify({compatibility:{y_site_result:'unknown'}}),'N');
 assert.equal(network.classify({compatibility:null}),'N');
});
test('IV network filters before limiting and reports complete eligible totals',()=>{
 assert.equal(network.buildGraph(summary,{minimum:2}).links.length,1);
 const graph=network.buildGraph(summary,{query:' a ',limit:2});
 assert.equal(graph.links.length,2);assert.equal(graph.matchingPairs,4);assert.equal(graph.totalPairs,5);
 assert.equal(network.buildGraph(summary,{categories:[]}).nodes.length,0);
 assert.equal(network.buildGraph(summary,{categories:['N']}).links.length,2);
 assert.equal(network.buildGraph(summary,{limit:'all'}).links.length,5);
 assert.equal(network.buildGraph(summary,{query:'does not exist'}).links.length,0);
});
test('IV network edge width increases with frequency on a stable dataset scale',()=>{
 assert.ok(network.edgeWidth(1,100)<network.edgeWidth(2,100));
 assert.ok(network.edgeWidth(2,100)<network.edgeWidth(100,100));
 assert.equal(network.edgeWidth(1,1),2.2);
 assert.equal(network.edgeWidth(100,100),6.5);
});

test('IV network node size follows drug frequency with bounded adjustable scale',()=>{
 assert.ok(network.nodeRadius(4,16)>network.nodeRadius(1,16));
 assert.equal(network.nodeRadius(16,16),24);
 assert.equal(network.nodeRadius(4,16,.5),network.nodeRadius(4,16)/2);
 assert.equal(network.nodeRadius(4,16,2),network.nodeRadius(4,16)*2);
 assert.equal(network.nodeRadius(4,16,100),network.nodeRadius(4,16,2));
 assert.equal(network.nodeRadius(4,16,0),network.nodeRadius(4,16,.25));
 assert.ok(Number.isFinite(network.nodeRadius(0,0)));
 const all=network.buildGraph(summary),filtered=network.buildGraph(summary,{query:'D'});
 assert.equal(all.maxNodeCount,4);assert.equal(filtered.maxNodeCount,all.maxNodeCount);
 assert.equal(filtered.nodes.find(n=>n.id==='A').searches,4);
});
test('IV network layout targets are deterministic, spaced, and frequency ordered without mutations',()=>{
 const nodes=[{id:'C',searches:1},{id:'A',searches:10},{id:'B',searches:4},{id:'D',searches:1}],before=JSON.stringify(nodes);
 for(const kind of ['circle','grid','radial']){
  const normal=network.layoutTargets(nodes,kind,800,600),wide=network.layoutTargets(nodes,kind,800,600,2);
  assert.deepEqual(normal,network.layoutTargets([...nodes].reverse(),kind,800,600));
  assert.equal(new Set([...normal.values()].map(p=>JSON.stringify(p))).size,nodes.length);
  for(const [id,p] of normal){assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y));assert.ok(Math.abs((wide.get(id).x-400)-2*(p.x-400))<1e-8);assert.ok(Math.abs((wide.get(id).y-300)-2*(p.y-300))<1e-8);}
  assert.deepEqual([...network.layoutTargets([{id:'A',searches:1}],kind,800,600).values()],[{x:400,y:300}]);
  assert.equal(network.layoutTargets([],kind,800,600).size,0);
 }
 assert.deepEqual(network.layoutTargets(nodes,'radial',800,600).get('A'),{x:400,y:300});
 const many=Array.from({length:20},(_,i)=>({id:'N'+i,searches:20-i}));
 const rings=network.layoutTargets(many,'radial',800,600);
 const distance=id=>Math.hypot(rings.get(id).x-400,rings.get(id).y-300);
 assert.ok(distance('N1')<distance('N9'));assert.ok(distance('N9')<distance('N17'));
 assert.equal(JSON.stringify(nodes),before);
});
