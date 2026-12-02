BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE FUNCTION public.copy_nutrition_between_codes(
    p_source_code text, p_target_code text,
    p_copy_preparation boolean, p_copy_nutrients boolean, p_overwrite boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
DECLARE
    source_config public.nutrition_configs%ROWTYPE;
    source_nutrients public.enteral_nutrients%ROWTYPE;
    copied_config public.nutrition_configs%ROWTYPE;
    copied_nutrients public.enteral_nutrients%ROWTYPE;
    matched integer;
BEGIN
    IF auth.uid() IS NULL OR coalesce((auth.jwt()->>'is_anonymous')::boolean,false) THEN
        RAISE EXCEPTION 'กรุณาเข้าสู่ระบบด้วยบัญชีที่มีสิทธิ์แก้ไข' USING ERRCODE='42501';
    END IF;
    IF p_source_code IS NULL OR p_target_code IS NULL OR btrim(p_source_code)='' OR btrim(p_target_code)='' OR p_source_code=p_target_code THEN
        RAISE EXCEPTION 'กรุณาเลือกรหัสต้นทางและปลายทางที่ต่างกัน' USING ERRCODE='22023';
    END IF;
    IF p_copy_preparation IS NULL OR p_copy_nutrients IS NULL OR p_overwrite IS NULL OR NOT (p_copy_preparation OR p_copy_nutrients) THEN
        RAISE EXCEPTION 'กรุณาเลือกข้อมูลที่ต้องการคัดลอก' USING ERRCODE='22023';
    END IF;
    -- Stable lock order serializes concurrent copies without changing drug rows.
    PERFORM drug_code FROM public.drugs WHERE drug_code IN (p_source_code,p_target_code) ORDER BY drug_code FOR UPDATE;
    GET DIAGNOSTICS matched=ROW_COUNT;
    IF matched<>2 THEN RAISE EXCEPTION 'ไม่พบรหัสต้นทางหรือปลายทาง' USING ERRCODE='P0002'; END IF;
    IF EXISTS (
        SELECT 1 FROM public.drugs d WHERE d.drug_code IN (p_source_code,p_target_code)
        AND coalesce(d.drug_type,'') NOT ILIKE '%enteral%'
        AND NOT EXISTS (SELECT 1 FROM public.nutrition_configs c WHERE c.drug_code=d.drug_code)
        AND NOT EXISTS (SELECT 1 FROM public.enteral_nutrients n WHERE n.drug_code=d.drug_code)
    ) THEN RAISE EXCEPTION 'เลือกได้เฉพาะรหัสอาหารทางการแพทย์' USING ERRCODE='22023'; END IF;
    PERFORM drug_code FROM public.nutrition_configs WHERE drug_code IN (p_source_code,p_target_code) ORDER BY drug_code FOR UPDATE;
    PERFORM drug_code FROM public.enteral_nutrients WHERE drug_code IN (p_source_code,p_target_code) ORDER BY drug_code FOR UPDATE;
    -- Read saved source values, including legacy preparation fields and label strings.
    IF p_copy_preparation THEN
        SELECT * INTO source_config FROM public.nutrition_configs WHERE drug_code=p_source_code;
        IF NOT FOUND THEN RAISE EXCEPTION 'ต้นทางไม่มีข้อมูลการชง' USING ERRCODE='P0002'; END IF;
    END IF;
    IF p_copy_nutrients THEN
        SELECT * INTO source_nutrients FROM public.enteral_nutrients WHERE drug_code=p_source_code;
        IF NOT FOUND THEN RAISE EXCEPTION 'ต้นทางไม่มีสารอาหารละเอียด' USING ERRCODE='P0002'; END IF;
    END IF;
    IF p_copy_preparation THEN
        INSERT INTO public.nutrition_configs (drug_code,grams_per_scoop,kcal_per_gram,standard_water_ml,preparation_note,protein_per_100kcal,carb_per_100kcal,fat_per_100kcal,product_type,bottle_volume_ml,bottle_kcal,scoops_per_serving,serving_volume_ml,serving_kcal,protein_per_serving,carb_per_serving,fat_per_serving,updated_at)
        VALUES (p_target_code,source_config.grams_per_scoop,source_config.kcal_per_gram,source_config.standard_water_ml,source_config.preparation_note,source_config.protein_per_100kcal,source_config.carb_per_100kcal,source_config.fat_per_100kcal,source_config.product_type,source_config.bottle_volume_ml,source_config.bottle_kcal,source_config.scoops_per_serving,source_config.serving_volume_ml,source_config.serving_kcal,source_config.protein_per_serving,source_config.carb_per_serving,source_config.fat_per_serving,clock_timestamp())
        ON CONFLICT (drug_code) DO UPDATE SET
            grams_per_scoop=EXCLUDED.grams_per_scoop, kcal_per_gram=EXCLUDED.kcal_per_gram, standard_water_ml=EXCLUDED.standard_water_ml, preparation_note=EXCLUDED.preparation_note, protein_per_100kcal=EXCLUDED.protein_per_100kcal, carb_per_100kcal=EXCLUDED.carb_per_100kcal, fat_per_100kcal=EXCLUDED.fat_per_100kcal, product_type=EXCLUDED.product_type, bottle_volume_ml=EXCLUDED.bottle_volume_ml, bottle_kcal=EXCLUDED.bottle_kcal, scoops_per_serving=EXCLUDED.scoops_per_serving, serving_volume_ml=EXCLUDED.serving_volume_ml, serving_kcal=EXCLUDED.serving_kcal, protein_per_serving=EXCLUDED.protein_per_serving, carb_per_serving=EXCLUDED.carb_per_serving, fat_per_serving=EXCLUDED.fat_per_serving, updated_at=EXCLUDED.updated_at
        WHERE p_overwrite
        RETURNING * INTO copied_config;
        IF NOT FOUND THEN RAISE EXCEPTION 'ปลายทางมีข้อมูลแล้ว กรุณายืนยันการทับข้อมูลเดิม' USING ERRCODE='23505'; END IF;
    END IF;
    IF p_copy_nutrients THEN
        INSERT INTO public.enteral_nutrients (drug_code,macros,vitamins,minerals,specials,base_kcal,updated_at)
        VALUES (p_target_code,source_nutrients.macros,source_nutrients.vitamins,source_nutrients.minerals,source_nutrients.specials,source_nutrients.base_kcal,clock_timestamp())
        ON CONFLICT (drug_code) DO UPDATE SET
            macros=EXCLUDED.macros, vitamins=EXCLUDED.vitamins, minerals=EXCLUDED.minerals, specials=EXCLUDED.specials, base_kcal=EXCLUDED.base_kcal, updated_at=EXCLUDED.updated_at
        WHERE p_overwrite
        RETURNING * INTO copied_nutrients;
        IF NOT FOUND THEN RAISE EXCEPTION 'ปลายทางมีข้อมูลแล้ว กรุณายืนยันการทับข้อมูลเดิม' USING ERRCODE='23505'; END IF;
    END IF;
    RETURN jsonb_build_object('source_code',p_source_code,'target_code',p_target_code,
        'copied_preparation',p_copy_preparation,'copied_nutrients',p_copy_nutrients,
        'preparation',CASE WHEN p_copy_preparation THEN to_jsonb(copied_config) ELSE NULL END,
        'nutrients',CASE WHEN p_copy_nutrients THEN to_jsonb(copied_nutrients) ELSE NULL END);
END; $$;
REVOKE ALL ON FUNCTION public.copy_nutrition_between_codes(text,text,boolean,boolean,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.copy_nutrition_between_codes(text,text,boolean,boolean,boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
