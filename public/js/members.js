document.addEventListener('DOMContentLoaded', async () => {
  const {
    initAdminShell,
    apiFetch,
    escapeHtml,
    formatDate,
    renderAvatarHtml,
    getStatusBadgeHtml,
    showAlert,
    hideAlert,
  } = window.WCCAdmin;

  const admin = await initAdminShell();
  if (!admin) return;

  const alertEl = document.getElementById('membersAlert');
  const searchInput = document.getElementById('searchInput');
  const designationFilter = document.getElementById('designationFilter');
  const statusFilter = document.getElementById('statusFilter');
  const resetFiltersBtn = document.getElementById('resetFiltersBtn');
  const tbody = document.getElementById('membersTableBody');
  const totalResultsText = document.getElementById('totalResultsText');
  const paginationInfo = document.getElementById('paginationInfo');
  const prevPageBtn = document.getElementById('prevPageBtn');
  const nextPageBtn = document.getElementById('nextPageBtn');

  // QR Modal elements
  const qrModal = document.getElementById('qrModal');
  const qrModalMemberLabel = document.getElementById('qrModalMemberLabel');
  const qrModalImage = document.getElementById('qrModalImage');
  const qrModalUrl = document.getElementById('qrModalUrl');
  const qrModalDownloadLink = document.getElementById('qrModalDownloadLink');
  const closeQrModalBtn = document.getElementById('closeQrModalBtn');
  const closeQrModalFooterBtn = document.getElementById('closeQrModalFooterBtn');

  // Delete Modal elements
  const deleteModal = document.getElementById('deleteModal');
  const deleteModalMessage = document.getElementById('deleteModalMessage');
  const confirmDeleteBtn = document.getElementById('confirmDeleteBtn');
  const cancelDeleteBtn = document.getElementById('cancelDeleteBtn');
  const closeDeleteModalBtn = document.getElementById('closeDeleteModalBtn');

  let currentPage = 1;
  let totalPages = 1;
  let pendingDeleteId = null;
  let searchDebounceTimer = null;
  let activeFetchController = null;
  let latestRequestSeq = 0;

  function closeQrModal() {
    qrModal.classList.add('hidden');
  }

  function closeDeleteModal() {
    deleteModal.classList.add('hidden');
    pendingDeleteId = null;
  }

  closeQrModalBtn.addEventListener('click', closeQrModal);
  closeQrModalFooterBtn.addEventListener('click', closeQrModal);
  cancelDeleteBtn.addEventListener('click', closeDeleteModal);
  closeDeleteModalBtn.addEventListener('click', closeDeleteModal);

  function populateDesignationOptions(designations) {
    const selected = designationFilter.value;
    const baseOptions = ['<option value="all">All Designations</option>'];
    designations.forEach((d) => {
      baseOptions.push(`<option value="${escapeHtml(d)}">${escapeHtml(d)}</option>`);
    });
    designationFilter.innerHTML = baseOptions.join('');
    if (Array.from(designationFilter.options).some((opt) => opt.value === selected)) {
      designationFilter.value = selected;
    }
  }

  async function loadMembers() {
    const requestSeq = ++latestRequestSeq;
    if (activeFetchController) {
      activeFetchController.abort();
    }
    activeFetchController = new AbortController();

    const params = new URLSearchParams({
      page: String(currentPage),
      limit: '10',
    });

    const search = searchInput.value.trim();
    const designation = designationFilter.value;
    const status = statusFilter.value;

    if (search) params.set('search', search);
    if (designation && designation !== 'all') params.set('designation', designation);
    if (status && status !== 'all') params.set('status', status);

    tbody.innerHTML = '<tr><td colspan="9" class="loading-text">Loading members...</td></tr>';

    try {
      const data = await apiFetch(`/api/admin/members?${params.toString()}`, {
        signal: activeFetchController.signal,
      });
      if (requestSeq !== latestRequestSeq) return;
      hideAlert(alertEl);
      const members = data.members || [];
      const pagination = data.pagination || { total: 0, page: 1, totalPages: 1 };

      currentPage = pagination.page;
      totalPages = pagination.totalPages;

      if (data.designations) {
        populateDesignationOptions(data.designations);
      }

      totalResultsText.textContent = `${pagination.total} member${pagination.total === 1 ? '' : 's'} found`;
      paginationInfo.textContent = `Page ${currentPage} of ${totalPages}`;
      prevPageBtn.disabled = currentPage <= 1;
      nextPageBtn.disabled = currentPage >= totalPages;

      if (members.length === 0) {
        tbody.innerHTML =
          '<tr><td colspan="9" class="loading-text">No members matched your search or filters.</td></tr>';
        return;
      }

      tbody.innerHTML = members
        .map((m) => {
          const toggleText = m.status === 'active' ? 'Deactivate' : 'Activate';
          const nextStatus = m.status === 'active' ? 'inactive' : 'active';
          return `
            <tr>
              <td>${renderAvatarHtml(m)}</td>
              <td><strong>${escapeHtml(m.fullName)}</strong></td>
              <td><code>${escapeHtml(m.memberId)}</code></td>
              <td>${escapeHtml(m.mobileNumber)}</td>
              <td>${escapeHtml(m.designation)}</td>
              <td><span class="badge badge-blood">${escapeHtml(m.bloodGroup)}</span></td>
              <td>${getStatusBadgeHtml(m)}</td>
              <td>${escapeHtml(formatDate(m.issueDate, 'N/A'))}</td>
              <td>
                <div class="table-actions">
                  <a href="/member-details.html?id=${encodeURIComponent(m._id)}" class="btn btn-secondary btn-sm">View</a>
                  <a href="/id-cards.html?id=${encodeURIComponent(m._id)}" class="btn btn-gold btn-sm">ID Card</a>
                  <a href="/add-member.html?id=${encodeURIComponent(m._id)}" class="btn btn-secondary btn-sm">Edit</a>
                  <button type="button" class="btn btn-secondary btn-sm" data-action="qr" data-id="${escapeHtml(m._id)}">Generate QR</button>
                  <a href="/api/admin/members/${encodeURIComponent(m._id)}/qrcode?format=png" class="btn btn-primary btn-sm">Download QR</a>
                  <button type="button" class="btn btn-secondary btn-sm" data-action="toggle-status" data-id="${escapeHtml(m._id)}" data-next-status="${nextStatus}">${toggleText}</button>
                  <button type="button" class="btn btn-outline-danger btn-sm" data-action="delete" data-id="${escapeHtml(m._id)}" data-name="${escapeHtml(m.fullName)}" data-member-id="${escapeHtml(m.memberId)}">Delete</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join('');
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (requestSeq !== latestRequestSeq) return;
      showAlert(alertEl, err.message || 'Failed to load members.', 'error');
      tbody.innerHTML = '<tr><td colspan="9" class="loading-text">Unable to load members.</td></tr>';
    }
  }

  tbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;

    const action = btn.dataset.action;
    const id = btn.dataset.id;

    if (action === 'qr') {
      try {
        const data = await apiFetch(`/api/admin/members/${encodeURIComponent(id)}/qrcode`);
        qrModalMemberLabel.textContent = `${data.fullName} (${data.memberId})`;
        qrModalImage.src = data.qrDataUrl;
        qrModalUrl.textContent = data.verificationUrl;
        qrModalDownloadLink.href = `/api/admin/members/${encodeURIComponent(id)}/qrcode?format=png`;
        qrModal.classList.remove('hidden');
      } catch (err) {
        showAlert(alertEl, err.message || 'Failed to generate QR code.', 'error');
      }
      return;
    }

    if (action === 'toggle-status') {
      const nextStatus = btn.dataset.nextStatus;
      btn.disabled = true;
      try {
        const res = await apiFetch(`/api/admin/members/${encodeURIComponent(id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: nextStatus }),
        });
        showAlert(alertEl, res.message || 'Membership status updated.', 'success');
        await loadMembers();
      } catch (err) {
        showAlert(alertEl, err.message || 'Failed to update status.', 'error');
        btn.disabled = false;
      }
      return;
    }

    if (action === 'delete') {
      pendingDeleteId = id;
      const name = btn.dataset.name;
      const memberId = btn.dataset.memberId;
      deleteModalMessage.textContent = `Are you sure you want to permanently delete ${name} (${memberId})? Their QR verification link will stop working immediately.`;
      deleteModal.classList.remove('hidden');
    }
  });

  confirmDeleteBtn.addEventListener('click', async () => {
    if (!pendingDeleteId) return;
    confirmDeleteBtn.disabled = true;
    confirmDeleteBtn.textContent = 'Deleting...';

    try {
      const res = await apiFetch(`/api/admin/members/${encodeURIComponent(pendingDeleteId)}`, {
        method: 'DELETE',
      });
      closeDeleteModal();
      showAlert(alertEl, res.message || 'Member deleted.', 'success');
      if (tbody.querySelectorAll('tr').length === 1 && currentPage > 1) {
        currentPage -= 1;
      }
      await loadMembers();
    } catch (err) {
      closeDeleteModal();
      showAlert(alertEl, err.message || 'Failed to delete member.', 'error');
    } finally {
      confirmDeleteBtn.disabled = false;
      confirmDeleteBtn.textContent = 'Delete Member';
    }
  });

  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      currentPage = 1;
      loadMembers();
    }, 300);
  });

  designationFilter.addEventListener('change', () => {
    currentPage = 1;
    loadMembers();
  });

  statusFilter.addEventListener('change', () => {
    currentPage = 1;
    loadMembers();
  });

  resetFiltersBtn.addEventListener('click', () => {
    hideAlert(alertEl);
    searchInput.value = '';
    designationFilter.value = 'all';
    statusFilter.value = 'all';
    currentPage = 1;
    loadMembers();
  });

  prevPageBtn.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage -= 1;
      loadMembers();
    }
  });

  nextPageBtn.addEventListener('click', () => {
    if (currentPage < totalPages) {
      currentPage += 1;
      loadMembers();
    }
  });

  await loadMembers();
});
