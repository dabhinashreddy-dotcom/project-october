// ============================================================================
// Supabase Client Configuration
// ============================================================================
const SUPABASE_URL = 'https://zytmizxkqrwgkaaqauop.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_S2ah9q9hFNBae2VBT7heEQ_EmkeDZef';

// Initialize Supabase client
const supabase = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// Export for use in other modules
window.supabase = supabase;

// Helper: Get current user
window.getCurrentUser = async () => {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
};

// Helper: Check auth state
window.onAuthStateChange = (callback) => {
  return supabase.auth.onAuthStateChange(callback);
};

// Helper: Sign out
window.signOut = async () => {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  return true;
};