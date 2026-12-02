(function (root) {
    'use strict';
    let dialog, options, catalog = [], source, epoch = 0, loading = false, saving = false, completed = false;
    const byId = id => document.getElementById('nutrition-copy-' + id);
    const hasRow = value => Array.isArray(value) ? value.length > 0 : !!value?.drug_code;
    const label = drug => `${drug.drug_code} — ${drug.drug_name || ''}${drug.is_active === false ? ' (หยุดใช้)' : drug.statuscode && drug.statuscode.toLowerCase() !== 'online' ? ' (' + drug.statuscode + ')' : ''}`;
    function ensureDialog() {
        if (dialog) return;
        dialog = document.createElement('dialog');
        dialog.id = 'nutrition-copy-modal';
        dialog.setAttribute('aria-labelledby', 'nutrition-copy-title');
        dialog.style.cssText = 'width:560px;max-width:94vw;max-height:90vh;overflow:auto;box-sizing:border-box;border:0;border-radius:14px;padding:24px;color:#1e293b;font-family:inherit;';
        // Static UI only. All product names, codes and messages use textContent/value.
        root.setHTML(dialog, `<form id="nutrition-copy-form">
            <h3 id="nutrition-copy-title" style="margin-top:0;">📋 คัดลอกข้อมูลอาหารไปรหัสอื่น</h3>
            <p>ต้นทาง: <strong id="nutrition-copy-source"></strong></p>
            <p style="font-size:.88rem;color:#64748b;">คัดลอกข้อมูลที่บันทึกแล้ว ค่าที่ยังแก้ไขค้างอยู่ในฟอร์มจะไม่ถูกนำไปคัดลอก</p>
            <label for="nutrition-copy-search">ค้นหารหัสปลายทางหรือชื่ออาหาร</label>
            <input id="nutrition-copy-search" type="search" class="form-control" placeholder="พิมพ์ code หรือชื่อ" style="width:100%;box-sizing:border-box;margin:8px 0;padding:10px;min-height:44px;font:inherit;border:1px solid #cbd5e1;border-radius:8px;">
            <select id="nutrition-copy-target" size="6" required aria-label="รหัสปลายทาง" class="form-control" style="width:100%;box-sizing:border-box;height:160px;padding:8px;font:inherit;border:1px solid #cbd5e1;border-radius:8px;"></select>
            <p id="nutrition-copy-target-info" style="font-size:.9rem;"></p>
            <fieldset style="border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin:14px 0;">
                <legend>เลือกข้อมูลที่คัดลอก</legend>
                <label style="display:block;margin-bottom:10px;"><input id="nutrition-copy-preparation" type="checkbox"> ข้อมูลการชงและคำแนะนำการเตรียม</label>
                <label style="display:block;"><input id="nutrition-copy-nutrients" type="checkbox"> สารอาหารละเอียดทุกกลุ่ม รวมฐาน kcal ตามฉลาก</label>
                <p id="nutrition-copy-available" style="font-size:.85rem;color:#64748b;margin-bottom:0;"></p>
            </fieldset>
            <label style="display:block;margin-bottom:12px;"><input id="nutrition-copy-overwrite" type="checkbox"> ยืนยันแทนที่ข้อมูลเดิมของส่วนที่เลือก</label>
            <p id="nutrition-copy-status" role="status" aria-live="polite" style="white-space:pre-wrap;overflow-wrap:anywhere;"></p>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <button id="nutrition-copy-submit" type="submit" class="btn btn-success">คัดลอกและบันทึก</button>
                <button id="nutrition-copy-close" type="button" class="btn btn-outline">ปิด</button>
            </div>
        </form>`);
        document.body.appendChild(dialog);
        byId('form').addEventListener('submit', event => { event.preventDefault(); copy(); });
        byId('close').addEventListener('click', () => { if (!saving) dialog.close(); });
        dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
        dialog.addEventListener('close', () => { ++epoch; });
        byId('search').addEventListener('input', renderTargets);
        for (const id of ['target', 'preparation', 'nutrients']) byId(id).addEventListener('change', () => { byId('overwrite').checked = false; renderTargetInfo(); });
    }
    function controls() {
        for (const element of dialog.querySelectorAll('input,select,button')) element.disabled = loading || saving || completed;
        byId('close').disabled = saving;
        byId('submit').disabled ||= !source || (!hasRow(source.nutrition_configs) && !hasRow(source.enteral_nutrients));
        if (source) {
            byId('preparation').disabled ||= !hasRow(source.nutrition_configs);
            byId('nutrients').disabled ||= !hasRow(source.enteral_nutrients);
        }
    }
    function target() { return catalog.find(drug => drug.drug_code === byId('target').value); }
    function existingSelection(drug) {
        return drug && ((byId('preparation').checked && hasRow(drug.nutrition_configs)) || (byId('nutrients').checked && hasRow(drug.enteral_nutrients)));
    }
    function renderTargetInfo() {
        const drug = target();
        const parts = drug ? [hasRow(drug.nutrition_configs) ? 'การชง' : '', hasRow(drug.enteral_nutrients) ? 'สารอาหารละเอียด' : ''].filter(Boolean) : [];
        byId('target-info').textContent = drug ? `ปลายทาง: ${label(drug)}\nข้อมูลเดิม: ${parts.join(' และ ') || 'ยังไม่มีข้อมูลอาหาร'}` : 'เลือกรหัสปลายทางก่อนบันทึก';
        byId('target-info').style.whiteSpace = 'pre-wrap';
        byId('overwrite').disabled = loading || saving || completed || !existingSelection(drug);
    }
    function renderTargets() {
        const previous = byId('target').value;
        const query = byId('search').value.trim().toLowerCase();
        const select = byId('target'); select.replaceChildren();
        const empty = document.createElement('option'); empty.value = ''; empty.textContent = '— เลือกรหัสปลายทาง —'; select.appendChild(empty);
        for (const drug of catalog.filter(drug => drug.drug_code !== source?.drug_code && `${drug.drug_code} ${drug.drug_name || ''}`.toLowerCase().includes(query))) {
            const option = document.createElement('option'); option.value = drug.drug_code; option.textContent = label(drug); select.appendChild(option);
        }
        select.value = [...select.options].some(option => option.value === previous) ? previous : '';
        if (select.value !== previous) byId('overwrite').checked = false;
        renderTargetInfo();
    }
    async function verifyAccount(client) {
        const {data, error} = await client.auth.getUser();
        if (error || !data?.user?.id || data.user.is_anonymous) throw new Error('กรุณาเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์แก้ไข');
    }
    async function open(config) {
        if (saving) return;
        ensureDialog(); const current = ++epoch; options = config; catalog = []; source = null;
        loading = true; completed = false; byId('form').reset(); byId('target').replaceChildren();
        byId('source').textContent = `${config.sourceCode} — ${config.sourceName || ''}`;
        byId('target-info').textContent = ''; byId('available').textContent = '';
        byId('status').textContent = 'กำลังโหลดข้อมูล…'; controls(); if (!dialog.open) dialog.showModal();
        try {
            await verifyAccount(config.client);
            const fetched = []; let from = 0;
            while (true) {
                const {data, error} = await config.client.from('drugs')
                    .select('drug_code,drug_name,drug_type,statuscode,is_active,nutrition_configs(drug_code),enteral_nutrients(drug_code)')
                    .order('drug_code', {ascending:true}).range(from, from + 499);
                if (current !== epoch) return;
                if (error) throw error;
                if (!Array.isArray(data)) throw new Error('โหลดรายการปลายทางไม่สำเร็จ');
                if (!data.length) break;
                fetched.push(...data); from += data.length;
            }
            catalog = fetched.filter(drug => String(drug.drug_type || '').toLowerCase().includes('enteral') || hasRow(drug.nutrition_configs) || hasRow(drug.enteral_nutrients))
                .sort((a,b) => (a.drug_name || '').localeCompare(b.drug_name || '') || a.drug_code.localeCompare(b.drug_code));
            source = catalog.find(drug => drug.drug_code === config.sourceCode);
            if (!source) throw new Error('ไม่พบรหัสอาหารต้นทาง');
            byId('source').textContent = label(source);
            byId('preparation').checked = hasRow(source.nutrition_configs); byId('nutrients').checked = hasRow(source.enteral_nutrients);
            byId('available').textContent = 'ต้นทางมี: ' + [hasRow(source.nutrition_configs) ? 'การชง' : '', hasRow(source.enteral_nutrients) ? 'สารอาหารละเอียด' : ''].filter(Boolean).join(' และ ');
            renderTargets(); byId('status').textContent = byId('preparation').checked || byId('nutrients').checked ? '' : 'ต้นทางยังไม่มีข้อมูลอาหารที่บันทึกไว้';
        } catch (error) { if (current === epoch) byId('status').textContent = error.message || 'โหลดข้อมูลไม่สำเร็จ'; }
        finally { if (current === epoch) { loading = false; controls(); renderTargetInfo(); } }
    }
    async function copy() {
        if (loading || saving || completed || !source) return;
        const drug = target(), preparation = byId('preparation').checked, nutrients = byId('nutrients').checked;
        if (!drug || drug.drug_code === source.drug_code) { byId('status').textContent = 'กรุณาเลือกรหัสปลายทางที่ต่างจากต้นทาง'; return; }
        if (!preparation && !nutrients) { byId('status').textContent = 'กรุณาเลือกข้อมูลที่ต้องการคัดลอก'; return; }
        if (existingSelection(drug) && !byId('overwrite').checked) { byId('status').textContent = 'ปลายทางมีข้อมูลแล้ว กรุณายืนยันการแทนที่ข้อมูลเดิม'; return; }
        const current = epoch, config = options;
        saving = true; controls(); byId('status').textContent = 'กำลังคัดลอกและบันทึก…';
        try {
            await verifyAccount(config.client);
            const {data, error} = await config.client.rpc('copy_nutrition_between_codes', {
                p_source_code:source.drug_code, p_target_code:drug.drug_code,
                p_copy_preparation:preparation, p_copy_nutrients:nutrients, p_overwrite:byId('overwrite').checked
            });
            if (error) throw error;
            if ((preparation && data?.preparation?.drug_code !== drug.drug_code) || (nutrients && data?.nutrients?.drug_code !== drug.drug_code)) throw new Error('ผลยืนยันข้อมูลปลายทางไม่ครบ กรุณาตรวจสอบข้อมูลล่าสุด');
            if (!data || data.source_code !== source.drug_code || data.target_code !== drug.drug_code || data.copied_preparation !== preparation || data.copied_nutrients !== nutrients) throw new Error('ยังไม่ได้รับผลยืนยันการคัดลอก กรุณาตรวจสอบปลายทาง');
            if (current !== epoch) return;
            completed = true; byId('status').textContent = `✅ คัดลอกไป ${label(drug)} แล้ว`;
            try { if (config.onCopied) await config.onCopied(data); }
            catch (_) { byId('status').textContent += '\nบันทึกสำเร็จแล้ว แต่โหลดข้อมูลล่าสุดไม่สำเร็จ กรุณารีเฟรชหน้าเว็บ'; }
        } catch (error) { if (current === epoch) byId('status').textContent = (error.message || 'คัดลอกไม่สำเร็จ') + '\nกรุณาตรวจสอบข้อมูลปลายทางก่อนลองอีกครั้ง'; }
        finally { saving = false; controls(); renderTargetInfo(); }
    }
    root.NutritionCopy = {open};
})(window);
