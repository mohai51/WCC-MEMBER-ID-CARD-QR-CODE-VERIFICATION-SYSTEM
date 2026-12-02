(function () {
  function formatDisplayDate(value) {
    if (!value) return 'No Expiry Date';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return 'N/A';
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }

  function getInitials(name) {
    if (!name) return 'WCC';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function extractTokenFromLocation() {
    const path = window.location.pathname;
    if (path.startsWith('/verify/')) {
      return decodeURIComponent(path.slice('/verify/'.length)).replace(/\/+$/, '');
    }
    const params = new URLSearchParams(window.location.search);
    return (params.get('token') || '').trim();
  }

  function renderResult(data) {
    const loadingEl = document.getElementById('verifyLoading');
    const resultEl = document.getElementById('verifyResult');
    const bannerEl = document.getElementById('statusBanner');
    const badgeEl = document.getElementById('statusBadge');
    const messageEl = document.getElementById('statusMessage');
    const detailsSection = document.getElementById('memberDetailsSection');

    loadingEl.classList.add('hidden');
    resultEl.classList.remove('hidden');

    const status = data.verificationStatus || 'invalid';
    bannerEl.className = `verify-status-banner status-${status}`;

    const badgeLabels = {
      active: '✓ VERIFIED / ACTIVE',
      inactive: '✕ INACTIVE',
      expired: '✕ EXPIRED',
      invalid: '✕ INVALID ID',
    };

    badgeEl.textContent = badgeLabels[status] || '✕ INVALID ID';
    messageEl.textContent =
      data.message || 'This ID card could not be verified. Please contact the WCC authority.';

    if (!data.member || status === 'invalid') {
      detailsSection.classList.add('hidden');
      return;
    }

    const member = data.member;
    detailsSection.classList.remove('hidden');

    const photoWrap = document.getElementById('memberPhotoWrap');
    photoWrap.textContent = '';

    if (member.profilePhoto) {
      const img = document.createElement('img');
      img.src = member.profilePhoto;
      img.alt = `${member.fullName} photo`;
      img.addEventListener('error', () => {
        photoWrap.textContent = '';
        const span = document.createElement('span');
        span.className = 'verify-initials';
        span.textContent = getInitials(member.fullName);
        photoWrap.appendChild(span);
      });
      photoWrap.appendChild(img);
    } else {
      const span = document.createElement('span');
      span.className = 'verify-initials';
      span.textContent = getInitials(member.fullName);
      photoWrap.appendChild(span);
    }

    document.getElementById('memberFullName').textContent = member.fullName || '';
    document.getElementById('memberDesignation').textContent = member.designation || '';
    document.getElementById('memberIdValue').textContent = member.memberId || '';
    document.getElementById('bloodGroupValue').textContent = member.bloodGroup || '';
    document.getElementById('issueDateValue').textContent = formatDisplayDate(member.issueDate);
    document.getElementById('expiryDateValue').textContent = member.expiryDate
      ? formatDisplayDate(member.expiryDate)
      : 'No Expiry';
  }

  async function verifyToken() {
    const token = extractTokenFromLocation();
    if (!token) {
      renderResult({
        verificationStatus: 'invalid',
        message: 'This ID card could not be verified. Please contact the WCC authority.',
        member: null,
      });
      return;
    }

    try {
      const res = await fetch(`/api/verify/${encodeURIComponent(token)}`, {
        headers: { Accept: 'application/json' },
      });
      const data = await res.json();
      renderResult(data);
    } catch (_err) {
      renderResult({
        verificationStatus: 'invalid',
        message: 'Unable to verify right now. Please try again shortly.',
        member: null,
      });
    }
  }

  document.addEventListener('DOMContentLoaded', verifyToken);
})();
