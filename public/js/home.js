document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('manualVerifyForm');
  const input = document.getElementById('tokenInput');
  const alertBox = document.getElementById('homeAlert');

  if (!form || !input) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    alertBox.classList.add('hidden');
    const raw = input.value.trim();

    if (!raw) {
      alertBox.textContent = 'Please paste a verification link or token.';
      alertBox.classList.remove('hidden');
      return;
    }

    let token = raw;
    try {
      if (raw.includes('/verify/')) {
        const parts = raw.split('/verify/');
        token = parts[parts.length - 1].split(/[?#]/)[0].trim();
      }
    } catch (_err) {
      token = raw;
    }

    if (!token) {
      alertBox.textContent = 'Invalid verification link or token.';
      alertBox.classList.remove('hidden');
      return;
    }

    window.location.href = `/verify/${encodeURIComponent(token)}`;
  });
});
