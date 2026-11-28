// ============================================================================
// NARIUS By Abhinash - Supabase Client Configuration
// Database operations only (no Supabase Auth)
// ============================================================================
const SUPABASE_URL = 'https://zytmizxkqrwgkaaqauop.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_S2ah9q9hFNBae2VBT7heEQ_EmkeDZef';

// Initialize Supabase client
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window.supabase = supabaseClient;

// Helper: Get current user ID (from simple login system)
window.getCurrentUserId = function() {
  const user = window.isLoggedIn();
  return user ? user.id : null;
};