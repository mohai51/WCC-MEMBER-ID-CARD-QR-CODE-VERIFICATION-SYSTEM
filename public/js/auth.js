(function () {
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDate(value, emptyText = 'No Expiry') {
    if (!value) return emptyText;
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return emptyText;
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }

  function toInputDate(value) {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  }

  function getInitials(name) {
    if (!name) return 'WCC';
    const parts = String(name).trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function getStatusBadgeHtml(member) {
    if (member.status === 'inactive') {
      return '<span class="badge badge-inactive">Inactive</span>';
    }
    if (member.isExpired) {
      return '<span class="badge badge-expired">Expired</span>';
    }
    return '<span class="badge badge-active">Active</span>';
  }

  function renderAvatarHtml(member) {
    if (member.profilePhoto) {
      return `<img class="table-avatar" src="${escapeHtml(member.profilePhoto)}" alt="${escapeHtml(member.fullName)}" loading="lazy" decoding="async" />`;
    }
    return `<span class="table-avatar">${escapeHtml(getInitials(member.fullName))}</span>`;
  }

  function showAlert(el, message, type = 'error') {
    if (!el) return;
    el.textContent = message;
    el.className = `alert alert-${type}`;
    el.classList.remove('hidden');
  }

  function hideAlert(el) {
    if (!el) return;
    el.classList.add('hidden');
    el.textContent = '';
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...options,
    });

    if (res.status === 401 && !window.location.pathname.endsWith('/admin-login.html')) {
      window.location.href = '/admin-login.html';
      throw new Error('Session expired. Redirecting to login...');
    }

    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : null;

    if (!res.ok) {
      const errorMsg = (data && (data.error || data.message)) || `Request failed (${res.status})`;
      const err = new Error(errorMsg);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  }

  async function initAdminShell() {
    const emailDisplay = document.getElementById('adminEmailDisplay');
    const logoutBtn = document.getElementById('logoutBtn');
    const mobileMenuBtn = document.getElementById('mobileMenuBtn');
    const sidebar = document.getElementById('sidebar');
    const sidebarOverlay = document.getElementById('sidebarOverlay');

    if (mobileMenuBtn && sidebar && sidebarOverlay) {
      const toggleSidebar = () => {
        sidebar.classList.toggle('open');
        sidebarOverlay.classList.toggle('open');
      };
      mobileMenuBtn.addEventListener('click', toggleSidebar);
      sidebarOverlay.addEventListener('click', toggleSidebar);
    }

    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        try {
          await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' });
        } finally {
          window.location.href = '/admin-login.html';
        }
      });
    }

    try {
      const data = await apiFetch('/api/admin/me');
      if (emailDisplay && data && data.admin) {
        emailDisplay.textContent = data.admin.email;
      }
      return data.admin;
    } catch (_err) {
      window.location.href = '/admin-login.html';
      return null;
    }
  }

  // Login page handler
  function initLoginPage() {
    const form = document.getElementById('adminLoginForm');
    if (!form) return;

    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const toggleBtn = document.getElementById('togglePasswordBtn');
    const submitBtn = document.getElementById('loginSubmitBtn');
    const alertEl = document.getElementById('loginAlert');

    // Redirect straight to dashboard if already authenticated
    fetch('/api/admin/me', { credentials: 'same-origin' })
      .then((r) => {
        if (r.ok) window.location.href = '/dashboard.html';
      })
      .catch(() => {});

    if (toggleBtn && passwordInput) {
      toggleBtn.addEventListener('click', () => {
        const isPwd = passwordInput.type === 'password';
        passwordInput.type = isPwd ? 'text' : 'password';
        toggleBtn.textContent = isPwd ? 'Hide' : 'Show';
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(alertEl);

      const email = emailInput.value.trim();
      const password = passwordInput.value;

      if (!email || !password) {
        showAlert(alertEl, 'Please enter both email and password.', 'error');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Signing in...';

      try {
        await apiFetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });
        window.location.href = '/dashboard.html';
      } catch (err) {
        showAlert(alertEl, err.message || 'Login failed. Please check your credentials.', 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In to Dashboard';
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('adminLoginForm')) {
      initLoginPage();
    }
  });

  window.WCCAdmin = {
    escapeHtml,
    formatDate,
    toInputDate,
    getInitials,
    getStatusBadgeHtml,
    renderAvatarHtml,
    showAlert,
    hideAlert,
    apiFetch,
    initAdminShell,
  };
})();
