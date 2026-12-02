document.addEventListener('DOMContentLoaded', async () => {
  const { initAdminShell, apiFetch, escapeHtml, getStatusBadgeHtml, showAlert } = window.WCCAdmin;

  const admin = await initAdminShell();
  if (!admin) return;

  const alertEl = document.getElementById('qrMgmtAlert');
  const searchInput = document.getElementById('qrSearchInput');
  const tbody = document.getElementById('qrMembersBody');
  const totalText = document.getElementById('qrTotalText');
  const paginationInfo = document.getElementById('qrPaginationInfo');
  const prevBtn = document.getElementById('qrPrevPageBtn');
  const nextBtn = document.getElementById('qrNextPageBtn');

  const modal = document.getElementById('qrPreviewModal');
  const previewName = document.getElementById('qrPreviewMemberName');
  const previewImg = document.getElementById('qrPreviewImage');
  const previewUrl = document.getElementById('qrPreviewUrl');
  const previewDownload = document.getElementById('qrPreviewDownload');
  const closePreviewBtn = document.getElementById('closeQrPreviewBtn');
  const closePreviewFooterBtn = document.getElementById('closeQrPreviewFooterBtn');

  let currentPage = 1;
  let totalPages = 1;
  let searchTimer = null;

  const closePreview = () => modal.classList.add('hidden');
  closePreviewBtn.addEventListener('click', closePreview);
  closePreviewFooterBtn.addEventListener('click', closePreview);

  async function loadQrMembers() {
    const params = new URLSearchParams({ page: String(currentPage), limit: '10' });
    const search = searchInput.value.trim();
    if (search) params.set('search', search);

    tbody.innerHTML = '<tr><td colspan="5" class="loading-text">Loading members...</td></tr>';

    try {
      const data = await apiFetch(`/api/admin/members?${params.toString()}`);
      const members = data.members || [];
      const pagination = data.pagination || { total: 0, page: 1, totalPages: 1 };

      currentPage = pagination.page;
      totalPages = pagination.totalPages;

      totalText.textContent = `${pagination.total} member${pagination.total === 1 ? '' : 's'}`;
      paginationInfo.textContent = `Page ${currentPage} of ${totalPages}`;
      prevBtn.disabled = currentPage <= 1;
      nextBtn.disabled = currentPage >= totalPages;

      if (members.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="loading-text">No members found.</td></tr>';
        return;
      }

      tbody.innerHTML = members
        .map(
          (m) => `
          <tr>
            <td><strong>${escapeHtml(m.fullName)}</strong></td>
            <td><code>${escapeHtml(m.memberId)}</code></td>
            <td>${escapeHtml(m.designation)}</td>
            <td>${getStatusBadgeHtml(m)}</td>
            <td>
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-action="view-qr" data-id="${escapeHtml(m._id)}">Preview QR</button>
                <a href="/api/admin/members/${encodeURIComponent(m._id)}/qrcode?format=png" class="btn btn-primary btn-sm">Download PNG</a>
                <button type="button" class="btn btn-outline-danger btn-sm" data-action="regen-qr" data-id="${escapeHtml(m._id)}" data-name="${escapeHtml(m.fullName)}">Regenerate Token</button>
                <a href="/member-details.html?id=${encodeURIComponent(m._id)}" class="btn btn-secondary btn-sm">Profile</a>
              </div>
            </td>
          </tr>`
        )
        .join('');
    } catch (err) {
      showAlert(alertEl, err.message || 'Failed to load members.', 'error');
    }
  }

  tbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const id = btn.dataset.id;

    if (action === 'view-qr') {
      try {
        const data = await apiFetch(`/api/admin/members/${encodeURIComponent(id)}/qrcode`);
        previewName.textContent = `${data.fullName} (${data.memberId})`;
        previewImg.src = data.qrDataUrl;
        previewUrl.textContent = data.verificationUrl;
        previewDownload.href = `/api/admin/members/${encodeURIComponent(id)}/qrcode?format=png`;
        modal.classList.remove('hidden');
      } catch (err) {
        showAlert(alertEl, err.message || 'Failed to load QR code.', 'error');
      }
      return;
    }

    if (action === 'regen-qr') {
      const name = btn.dataset.name;
      if (!window.confirm(`Regenerate QR code for ${name}? Their old QR code will immediately become invalid.`)) {
        return;
      }
      btn.disabled = true;
      try {
        const data = await apiFetch(`/api/admin/members/${encodeURIComponent(id)}/regenerate-qr`, {
          method: 'POST',
        });
        showAlert(alertEl, data.message || 'QR code regenerated.', 'success');
        previewName.textContent = `${name} (${data.memberId})`;
        previewImg.src = data.qrDataUrl;
        previewUrl.textContent = data.verificationUrl;
        previewDownload.href = `/api/admin/members/${encodeURIComponent(id)}/qrcode?format=png`;
        modal.classList.remove('hidden');
      } catch (err) {
        showAlert(alertEl, err.message || 'Failed to regenerate QR code.', 'error');
      } finally {
        btn.disabled = false;
      }
    }
  });

  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      currentPage = 1;
      loadQrMembers();
    }, 300);
  });

  prevBtn.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadQrMembers();
    }
  });

  nextBtn.addEventListener('click', () => {
    if (currentPage < totalPages) {
      currentPage += 1;
      loadQrMembers();
    }
  });

  await loadQrMembers();
});
