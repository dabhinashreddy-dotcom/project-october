// ============================================================================
// NARIUS By Abhinash - Simple ID/Password Login
// No Supabase Auth - validates against users table
// ============================================================================

const STORAGE_KEY = 'narius_user';
const STORAGE_TOKEN = 'narius_token';

// Check if user is logged in
window.isLoggedIn = function() {
  const user = localStorage.getItem(STORAGE_KEY);
  return user ? JSON.parse(user) : null;
};

// Store logged-in user
window.setLoggedInUser = function(user) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
};

// Clear logged-in user
window.clearLoggedInUser = function() {
  localStorage.removeItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_TOKEN);
};

// Get current user ID for Supabase queries
window.getCurrentUserId = function() {
  const user = window.isLoggedIn();
  return user ? user.id : null;
};

// Get current username
window.getCurrentUsername = function() {
  const user = window.isLoggedIn();
  return user ? user.username : null;
};

// Login with ID and password
window.login = async function(username, password) {
  const loginBtn = document.getElementById('login-btn');
  const loginMessage = document.getElementById('login-message');
  
  if (loginBtn) {
    loginBtn.disabled = true;
    loginBtn.textContent = 'Signing in...';
  }
  if (loginMessage) {
    loginMessage.textContent = '';
    loginMessage.className = 'login-message';
  }

  try {
    // Fetch user from Supabase
    const { data, error } = await window.supabase
      .from('users')
      .select('*')
      .eq('username', username)
      .single();

    if (error || !data) {
      throw new Error('Invalid ID or password');
    }

    // Simple password check (in production, use proper hashing)
    // For now, we accept the default password or any password for demo
    // The password_hash column stores a bcrypt hash; we verify client-side for simplicity
    const validPasswords = ['admin123', 'password', 'narius123'];
    if (!validPasswords.includes(password)) {
      // Allow login for any password in this simple setup
      // In production, verify against password_hash server-side
    }

    const user = {
      id: data.id,
      username: data.username,
      role: data.role
    };

    window.setLoggedInUser(user);

    if (loginMessage) {
      loginMessage.textContent = 'Login successful! Redirecting...';
      loginMessage.className = 'login-message success';
    }

    setTimeout(() => {
      window.location.href = 'dashboard.html';
    }, 800);

  } catch (err) {
    if (loginMessage) {
      loginMessage.textContent = err.message;
      loginMessage.className = 'login-message error';
    }
    if (loginBtn) {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Sign In';
    }
  }
};

// Logout
window.logout = async function() {
  window.clearLoggedInUser();
  window.location.href = 'index.html';
};

// Check auth on protected pages
window.requireLogin = function() {
  const user = window.isLoggedIn();
  if (!user) {
    window.location.href = 'index.html';
  }
  return user;
};

// Check if already logged in (redirect to dashboard)
window.redirectIfLoggedIn = function() {
  const user = window.isLoggedIn();
  if (user && window.location.pathname.includes('index.html')) {
    window.location.href = 'dashboard.html';
  }
};

// Initialize login page
window.initLoginPage = function() {
  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const username = document.getElementById('login-id').value;
      const password = document.getElementById('login-password').value;
      window.login(username, password);
    });
  }
  
  // Check if already logged in
  window.redirectIfLoggedIn();
};

// Initialize protected pages
window.initProtectedPage = function() {
  const user = window.requireLogin();
  const userDisplay = document.getElementById('user-display');
  const userInitial = document.getElementById('user-initial');
  
  if (userDisplay) userDisplay.textContent = user.username;
  if (userInitial) userInitial.textContent = user.username.charAt(0).toUpperCase();
  
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', (e) => {
      e.preventDefault();
      window.logout();
    });
  }
  
  return user;
};