document.addEventListener('DOMContentLoaded', async () => {
  const {
    initAdminShell,
    apiFetch,
    escapeHtml,
    formatDate,
    getInitials,
    getStatusBadgeHtml,
    showAlert,
    hideAlert,
  } = window.WCCAdmin;

  const admin = await initAdminShell();
  if (!admin) return;

  const params = new URLSearchParams(window.location.search);
  const memberIdParam = params.get('id');

  const alertEl = document.getElementById('detailsAlert');
  const loadingEl = document.getElementById('detailsLoading');
  const containerEl = document.getElementById('detailsContainer');

  const editMemberLink = document.getElementById('editMemberLink');
  const toggleStatusBtn = document.getElementById('toggleStatusBtn');
  const deleteMemberBtn = document.getElementById('deleteMemberBtn');
  const downloadQrPngBtn = document.getElementById('downloadQrPngBtn');
  const openIdCardBtn = document.getElementById('openIdCardBtn');
  const copyVerifyUrlBtn = document.getElementById('copyVerifyUrlBtn');
  const openPublicVerifyBtn = document.getElementById('openPublicVerifyBtn');
  const regenerateQrBtn = document.getElementById('regenerateQrBtn');

  // Confirmation modal
  const confirmModal = document.getElementById('confirmActionModal');
  const confirmTitle = document.getElementById('confirmActionTitle');
  const confirmMessage = document.getElementById('confirmActionMessage');
  const proceedConfirmBtn = document.getElementById('proceedConfirmBtn');
  const cancelConfirmBtn = document.getElementById('cancelConfirmBtn');
  const closeConfirmModalBtn = document.getElementById('closeConfirmModalBtn');

  let currentMember = null;
  let currentVerifyUrl = '';
  let pendingAction = null;

  function closeModal() {
    confirmModal.classList.add('hidden');
    pendingAction = null;
  }

  cancelConfirmBtn.addEventListener('click', closeModal);
  closeConfirmModalBtn.addEventListener('click', closeModal);

  function openConfirmModal(title, message, btnText, actionFn) {
    confirmTitle.textContent = title;
    confirmMessage.textContent = message;
    proceedConfirmBtn.textContent = btnText;
    pendingAction = actionFn;
    confirmModal.classList.remove('hidden');
  }

  proceedConfirmBtn.addEventListener('click', async () => {
    if (!pendingAction) return;
    proceedConfirmBtn.disabled = true;
    try {
      await pendingAction();
    } finally {
      proceedConfirmBtn.disabled = false;
      closeModal();
    }
  });

  function renderMemberProfile(data) {
    const m = data.member;
    currentMember = m;
    currentVerifyUrl = data.verificationUrl;

    const photoBox = document.getElementById('profilePhotoBox');
    photoBox.textContent = '';
    if (m.profilePhoto) {
      const img = document.createElement('img');
      img.src = m.profilePhoto;
      img.alt = m.fullName;
      photoBox.appendChild(img);
    } else {
      photoBox.textContent = getInitials(m.fullName);
    }

    document.getElementById('detailFullName').textContent = m.fullName;
    document.getElementById('detailDesignation').textContent = m.designation;
    document.getElementById('detailStatusBadge').innerHTML = getStatusBadgeHtml(m);

    document.getElementById('detailMemberId').textContent = m.memberId;
    document.getElementById('detailBloodGroup').textContent = m.bloodGroup;
    document.getElementById('detailMobile').textContent = m.mobileNumber;
    document.getElementById('detailEmail').textContent = m.email;
    document.getElementById('detailIssueDate').textContent = formatDate(m.issueDate, 'N/A');
    document.getElementById('detailExpiryDate').textContent = m.expiryDate
      ? formatDate(m.expiryDate)
      : 'No predefined expiry date';

    document.getElementById('detailQrImage').src = data.qrDataUrl;
    document.getElementById('detailVerifyUrl').textContent = data.verificationUrl;

    editMemberLink.href = `/add-member.html?id=${encodeURIComponent(m._id)}`;
    if (openIdCardBtn) {
      openIdCardBtn.href = `/id-cards.html?id=${encodeURIComponent(m._id)}`;
    }
    downloadQrPngBtn.href = `/api/admin/members/${encodeURIComponent(m._id)}/qrcode?format=png`;
    openPublicVerifyBtn.href = data.verificationUrl;

    toggleStatusBtn.textContent = m.status === 'active' ? 'Deactivate' : 'Activate';

    loadingEl.classList.add('hidden');
    containerEl.classList.remove('hidden');
  }

  async function loadMemberDetails() {
    if (!memberIdParam) {
      loadingEl.classList.add('hidden');
      showAlert(alertEl, 'No member ID specified.', 'error');
      return;
    }

    try {
      const data = await apiFetch(`/api/admin/members/${encodeURIComponent(memberIdParam)}`);
      renderMemberProfile(data);
    } catch (err) {
      loadingEl.classList.add('hidden');
      showAlert(alertEl, err.message || 'Member not found.', 'error');
    }
  }

  copyVerifyUrlBtn.addEventListener('click', async () => {
    if (!currentVerifyUrl) return;
    try {
      await navigator.clipboard.writeText(currentVerifyUrl);
      showAlert(alertEl, 'Verification URL copied to clipboard.', 'success');
    } catch (_err) {
      showAlert(alertEl, 'Copy failed. You can copy the URL manually from the box above.', 'error');
    }
  });

  toggleStatusBtn.addEventListener('click', async () => {
    if (!currentMember) return;
    hideAlert(alertEl);
    const nextStatus = currentMember.status === 'active' ? 'inactive' : 'active';
    toggleStatusBtn.disabled = true;
    try {
      const res = await apiFetch(`/api/admin/members/${encodeURIComponent(currentMember._id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      showAlert(alertEl, res.message || 'Status updated.', 'success');
      await loadMemberDetails();
    } catch (err) {
      showAlert(alertEl, err.message || 'Failed to update status.', 'error');
    } finally {
      toggleStatusBtn.disabled = false;
    }
  });

  regenerateQrBtn.addEventListener('click', () => {
    if (!currentMember) return;
    openConfirmModal(
      'Regenerate QR Code',
      `Regenerating the QR code for ${currentMember.fullName} (${currentMember.memberId}) will immediately invalidate their previous QR code. Continue?`,
      'Regenerate QR',
      async () => {
        try {
          const data = await apiFetch(
            `/api/admin/members/${encodeURIComponent(currentMember._id)}/regenerate-qr`,
            { method: 'POST' }
          );
          document.getElementById('detailQrImage').src = data.qrDataUrl;
          document.getElementById('detailVerifyUrl').textContent = data.verificationUrl;
          openPublicVerifyBtn.href = data.verificationUrl;
          currentVerifyUrl = data.verificationUrl;
          showAlert(alertEl, data.message || 'QR code regenerated.', 'success');
        } catch (err) {
          showAlert(alertEl, err.message || 'Failed to regenerate QR code.', 'error');
        }
      }
    );
  });

  deleteMemberBtn.addEventListener('click', () => {
    if (!currentMember) return;
    openConfirmModal(
      'Confirm Deletion',
      `Are you sure you want to permanently delete ${currentMember.fullName} (${currentMember.memberId})? This action cannot be undone.`,
      'Delete Member',
      async () => {
        try {
          await apiFetch(`/api/admin/members/${encodeURIComponent(currentMember._id)}`, {
            method: 'DELETE',
          });
          window.location.href = '/members.html';
        } catch (err) {
          showAlert(alertEl, err.message || 'Failed to delete member.', 'error');
        }
      }
    );
  });

  await loadMemberDetails();
});
