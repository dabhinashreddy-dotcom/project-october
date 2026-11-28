// ============================================================================
// Supabase Client Configuration
// ============================================================================
const SUPABASE_URL = 'https://zytmizxkqrwgkaaqauop.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_S2ah9q9hFNBae2VBT7heEQ_EmkeDZef';

// Initialize Supabase client (window.supabase is loaded from CDN script)
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
window.supabase = supabaseClient;

// Helper: Get current user
window.getCurrentUser = async () => {
  const { data: { user } } = await window.supabase.auth.getUser();
  return user;
};

// Helper: Check auth state
window.onAuthStateChange = (callback) => {
  return window.supabase.auth.onAuthStateChange(callback);
};

// Helper: Sign out
window.signOut = async () => {
  const { error } = await window.supabase.auth.signOut();
  if (error) throw error;
  return true;
};