// ============================================================================
// Authentication Logic
// ============================================================================

const authForm = document.getElementById('signin-form');
const signupForm = document.getElementById('signup-form');
const authMessage = document.getElementById('auth-message');
const showSignupLink = document.getElementById('show-signup');
const toggleAuthText = document.getElementById('toggle-auth');
const signinBtn = document.getElementById('signin-btn');
const signupBtn = document.getElementById('signup-btn');

let isSignupMode = false;

// Show sign up form
if (showSignupLink) {
  showSignupLink.addEventListener('click', (e) => {
    e.preventDefault();
    isSignupMode = !isSignupMode;
    if (isSignupMode) {
      authForm.style.display = 'none';
      signupForm.style.display = 'block';
      toggleAuthText.innerHTML = 'Already have an account? <a href="#" id="show-signin">Sign in</a>';
      document.getElementById('show-signin').addEventListener('click', (e2) => {
        e2.preventDefault();
        isSignupMode = false;
        authForm.style.display = 'block';
        signupForm.style.display = 'none';
        toggleAuthText.innerHTML = "Don't have an account? <a href='#' id='show-signup'>Sign up</a>";
        showSignupLink.addEventListener('click', arguments.callee.caller); // re-attach
      });
    } else {
      authForm.style.display = 'block';
      signupForm.style.display = 'none';
      toggleAuthText.innerHTML = "Don't have an account? <a href='#' id='show-signup'>Sign up</a>";
    }
    authMessage.textContent = '';
    authMessage.className = 'auth-message';
  });
}

// Sign In
if (authForm) {
  authForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('email').value;
    const password = document.getElementById('password').value;
    signinBtn.disabled = true;
    signinBtn.textContent = 'Signing in...';

    try {
      const { error } = await window.supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      window.location.href = 'dashboard.html';
    } catch (err) {
      authMessage.textContent = err.message;
      authMessage.className = 'auth-message error';
      signinBtn.disabled = false;
      signinBtn.textContent = 'Sign In';
    }
  });
}

// Sign Up
if (signupForm) {
  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('signup-email').value;
    const password = document.getElementById('signup-password').value;
    const fullName = document.getElementById('signup-fullname').value;
    signupBtn.disabled = true;
    signupBtn.textContent = 'Creating account...';

    try {
      const { data, error } = await window.supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } }
      });
      if (error) throw error;
      authMessage.textContent = 'Account created! Please check your email to confirm, then sign in.';
      authMessage.className = 'auth-message success';
      // Switch to sign in form
      authForm.style.display = 'block';
      signupForm.style.display = 'none';
      toggleAuthText.innerHTML = "Don't have an account? <a href='#' id='show-signup'>Sign up</a>";
    } catch (err) {
      authMessage.textContent = err.message;
      authMessage.className = 'auth-message error';
      signupBtn.disabled = false;
      signupBtn.textContent = 'Create Account';
    }
  });
}

// Logout button
document.addEventListener('DOMContentLoaded', () => {
  const logoutBtn = document.getElementById('logout-btn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      try {
        await signOut();
        window.location.href = 'index.html';
      } catch (err) {
        alert('Logout failed: ' + err.message);
      }
    });
  }

  // Initialize auth state listener
  window.supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') {
      if (window.location.pathname.includes('index.html') === false && !window.location.pathname.endsWith('/')) {
        // Only redirect if not already on login page
      }
    }
    updateUI(session);
  });

  // Update user profile display
  const userProfile = document.getElementById('user-profile');
  const userInitial = document.getElementById('user-initial');
  if (userProfile && userInitial) {
    window.supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user) {
        const email = session.user.email;
        userInitial.textContent = email ? email.charAt(0).toUpperCase() : 'U';
      }
    });
  }
});

function updateUI(session) {
  const isAuthenticated = !!session;
  const publicPages = ['index.html'];
  const currentPage = window.location.pathname.split('/').pop();
  
  if (!isAuthenticated && !publicPages.includes(currentPage) && currentPage !== '') {
    window.location.href = 'index.html';
  }
  if (isAuthenticated && currentPage === 'index.html') {
    window.location.href = 'dashboard.html';
  }
}

// Check auth on page load for protected pages
document.addEventListener('DOMContentLoaded', async () => {
  const currentPage = window.location.pathname.split('/').pop();
  const publicPages = ['index.html', ''];
  
  if (!publicPages.includes(currentPage)) {
    const { data: { session } } = await window.supabase.auth.getSession();
    if (!session) {
      window.location.href = 'index.html';
    } else {
      updateUserInitial(session.user);
    }
  }
});

function updateUserInitial(user) {
  const userInitial = document.getElementById('user-initial');
  if (userInitial && user) {
    const email = user.email;
    userInitial.textContent = email ? email.charAt(0).toUpperCase() : 'U';
  }
}