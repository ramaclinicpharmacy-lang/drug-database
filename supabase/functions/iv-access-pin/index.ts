import { createPinHandler } from './handler.mjs';
Deno.serve(createPinHandler({
    supabaseUrl: Deno.env.get('SUPABASE_URL') || '',
    serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
}));
