const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
function migration() {
    const folder = path.join(__dirname, '..', 'supabase');
    const pending = path.join(folder, 'nutrient_display_category.pending.sql');
    if (fs.existsSync(pending)) return fs.readFileSync(pending, 'utf8');
    const file = fs.readdirSync(path.join(folder, 'migrations')).find(name => name.endsWith('_nutrient_display_category.sql'));
    return fs.readFileSync(path.join(folder, 'migrations', file), 'utf8');
}
test('nutrient display group migration preserves source values, ranks and editor access; rejects invalid groups atomically', async () => {
    const db = new PGlite();
    try {
        await db.exec(`create role anon; create role authenticated;
            create table public.nutrient_ranking(nutrient_key text primary key,rank_order integer default 99);
            create table public.enteral_nutrients(drug_code text primary key,base_kcal numeric,minerals jsonb);
            insert into public.nutrient_ranking values ('Taurine (mg)',15),('Protein (g)',1);
            insert into public.enteral_nutrients values ('D1',250,'{"Taurine (mg)":50}');
            alter table public.nutrient_ranking enable row level security;
            grant select on public.nutrient_ranking to anon;
            grant select,insert,update,delete on public.nutrient_ranking to authenticated;
            create policy public_read on public.nutrient_ranking for select using(true);
            create policy editors on public.nutrient_ranking for all to authenticated using(true) with check(true);`);
        const before = (await db.query('select * from public.enteral_nutrients')).rows;
        await db.exec(migration());
        assert.deepEqual((await db.query('select * from public.enteral_nutrients')).rows, before);
        assert.deepEqual((await db.query('select rank_order,category_key from public.nutrient_ranking order by rank_order')).rows,
            [{rank_order:1, category_key:null},{rank_order:15,category_key:null}]);
        await db.exec('set role anon');
        assert.equal((await db.query('select * from public.nutrient_ranking')).rows.length,2);
        await assert.rejects(db.exec("update public.nutrient_ranking set category_key='specials'"));
        await db.exec('reset role; set role authenticated');
        await db.exec("insert into public.nutrient_ranking values ('Taurine (mg)',1,'specials'),('New',1,'vitamins') on conflict(nutrient_key) do update set rank_order=excluded.rank_order,category_key=excluded.category_key");
        await assert.rejects(db.exec("insert into public.nutrient_ranking values ('Taurine (mg)',5,'macros'),('Bad',1,'invalid') on conflict(nutrient_key) do update set rank_order=excluded.rank_order,category_key=excluded.category_key"));
        assert.deepEqual((await db.query("select rank_order,category_key from public.nutrient_ranking where nutrient_key='Taurine (mg)' ")).rows,[{rank_order:1,category_key:'specials'}]);
        await db.exec("update public.nutrient_ranking set category_key=null where nutrient_key='Taurine (mg)'");
    } finally { await db.close(); }
});
