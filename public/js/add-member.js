document.addEventListener('DOMContentLoaded', async () => {
  const { initAdminShell, apiFetch, toInputDate, showAlert, hideAlert } = window.WCCAdmin;

  const admin = await initAdminShell();
  if (!admin) return;

  const params = new URLSearchParams(window.location.search);
  const editId = params.get('id');
  const isEditMode = Boolean(editId);

  const form = document.getElementById('memberForm');
  const alertEl = document.getElementById('formAlert');
  const submitBtn = document.getElementById('submitMemberBtn');

  const fullNameInput = document.getElementById('fullName');
  const mobileInput = document.getElementById('mobileNumber');
  const bloodGroupSelect = document.getElementById('bloodGroup');
  const emailInput = document.getElementById('email');
  const memberIdInput = document.getElementById('memberId');
  const designationSelect = document.getElementById('designationSelect');
  const customDesignationGroup = document.getElementById('customDesignationGroup');
  const customDesignationInput = document.getElementById('customDesignation');
  const issueDateInput = document.getElementById('issueDate');
  const expiryDateInput = document.getElementById('expiryDate');
  const statusSelect = document.getElementById('status');
  const profilePhotoUrlInput = document.getElementById('profilePhotoUrl');
  const fetchPhotoBtn = document.getElementById('fetchPhotoBtn');
  const photoFetchStatus = document.getElementById('photoFetchStatus');
  const profilePhotoInput = document.getElementById('profilePhoto');
  const photoPreviewBox = document.getElementById('photoPreviewBox');
  const removePhotoWrap = document.getElementById('removePhotoWrap');
  const removePhotoCheckbox = document.getElementById('removePhotoCheckbox');

  const PRESET_DESIGNATIONS = new Set([
    'Chairman',
    'Vice Chairman',
    'General Secretary',
    'Joint Secretary',
    'Executive Member',
    'Coordinator',
    'Volunteer',
    'Doctor',
    'Admin',
  ]);

  function updateCustomDesignationVisibility() {
    if (designationSelect.value === 'Other') {
      customDesignationGroup.classList.remove('hidden');
      customDesignationInput.required = true;
    } else {
      customDesignationGroup.classList.add('hidden');
      customDesignationInput.required = false;
    }
  }

  function renderPhotoPreview(src) {
    photoPreviewBox.textContent = '';
    if (!src) {
      photoPreviewBox.textContent = 'No Photo';
      return;
    }
    const img = document.createElement('img');
    img.src = src;
    img.alt = 'Profile Photo Preview';
    photoPreviewBox.appendChild(img);
  }

  designationSelect.addEventListener('change', updateCustomDesignationVisibility);

  function setPhotoFetchStatus(message, isError = false) {
    if (!photoFetchStatus) return;
    if (!message) {
      photoFetchStatus.classList.add('hidden');
      photoFetchStatus.textContent = '';
      return;
    }
    photoFetchStatus.textContent = message;
    photoFetchStatus.style.color = isError ? 'var(--wcc-danger)' : 'var(--wcc-green)';
    photoFetchStatus.classList.remove('hidden');
  }

  async function previewPhotoFromUrl() {
    const url = profilePhotoUrlInput ? profilePhotoUrlInput.value.trim() : '';
    if (!url) return;
    hideAlert(alertEl);
    setPhotoFetchStatus('Fetching image from link...');

    if (fetchPhotoBtn) {
      fetchPhotoBtn.disabled = true;
      fetchPhotoBtn.textContent = 'Fetching...';
    }
    photoPreviewBox.textContent = 'Fetching...';

    try {
      const data = await apiFetch('/api/admin/members/fetch-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      profilePhotoInput.value = '';
      if (removePhotoCheckbox) removePhotoCheckbox.checked = false;
      renderPhotoPreview(data.previewDataUrl);
      setPhotoFetchStatus('Photo fetched successfully!', false);
    } catch (err) {
      renderPhotoPreview(null);
      const errMsg = err.message || 'Could not fetch image from that link.';
      setPhotoFetchStatus(errMsg, true);
      showAlert(alertEl, errMsg, 'error');
    } finally {
      if (fetchPhotoBtn) {
        fetchPhotoBtn.disabled = false;
        fetchPhotoBtn.textContent = 'Fetch & Preview';
      }
    }
  }

  if (fetchPhotoBtn) {
    fetchPhotoBtn.addEventListener('click', previewPhotoFromUrl);
  }

  if (profilePhotoUrlInput) {
    profilePhotoUrlInput.addEventListener('paste', () => {
      setTimeout(previewPhotoFromUrl, 50);
    });
  }

  profilePhotoInput.addEventListener('change', () => {
    hideAlert(alertEl);
    const file = profilePhotoInput.files[0];
    if (!file) return;

    if (profilePhotoUrlInput) {
      profilePhotoUrlInput.value = '';
    }

    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      showAlert(alertEl, 'Please select a valid JPG, JPEG, PNG, or WebP image.', 'error');
      profilePhotoInput.value = '';
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      showAlert(alertEl, 'Profile photo must be 2 MB or smaller.', 'error');
      profilePhotoInput.value = '';
      return;
    }

    if (removePhotoCheckbox) {
      removePhotoCheckbox.checked = false;
    }

    const reader = new FileReader();
    reader.onload = (ev) => renderPhotoPreview(ev.target.result);
    reader.readAsDataURL(file);
  });

  if (removePhotoCheckbox) {
    removePhotoCheckbox.addEventListener('change', () => {
      if (removePhotoCheckbox.checked) {
        profilePhotoInput.value = '';
        if (profilePhotoUrlInput) profilePhotoUrlInput.value = '';
        renderPhotoPreview(null);
      }
    });
  }

  // Default Issue Date to today on registration
  if (!isEditMode) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    issueDateInput.value = `${yyyy}-${mm}-${dd}`;
  } else {
    document.getElementById('formPageTitle').textContent = 'Edit Member';
    document.getElementById('formCardTitle').textContent = 'Update Member Information';
    submitBtn.textContent = 'Save Changes';

    try {
      const data = await apiFetch(`/api/admin/members/${encodeURIComponent(editId)}`);
      const m = data.member;

      fullNameInput.value = m.fullName || '';
      mobileInput.value = m.mobileNumber || '';
      bloodGroupSelect.value = m.bloodGroup || '';
      emailInput.value = m.email || '';
      memberIdInput.value = m.memberId || '';
      issueDateInput.value = toInputDate(m.issueDate);
      expiryDateInput.value = toInputDate(m.expiryDate);
      statusSelect.value = m.status || 'active';

      if (PRESET_DESIGNATIONS.has(m.designation)) {
        designationSelect.value = m.designation;
      } else {
        designationSelect.value = 'Other';
        customDesignationInput.value = m.designation || '';
      }
      updateCustomDesignationVisibility();

      if (m.profilePhoto) {
        renderPhotoPreview(m.profilePhoto);
        removePhotoWrap.classList.remove('hidden');
      }
    } catch (err) {
      showAlert(alertEl, err.message || 'Failed to load member details for editing.', 'error');
      submitBtn.disabled = true;
    }
  }

  function validateFormClient() {
    const fullName = fullNameInput.value.trim();
    const mobileNumber = mobileInput.value.trim();
    const bloodGroup = bloodGroupSelect.value;
    const email = emailInput.value.trim();
    const memberId = memberIdInput.value.trim();
    const designation =
      designationSelect.value === 'Other'
        ? customDesignationInput.value.trim()
        : designationSelect.value.trim();
    const issueDate = issueDateInput.value;
    const expiryDate = expiryDateInput.value;

    if (fullName.length < 2) return 'Please enter the member full name (at least 2 characters).';

    const digits = mobileNumber.replace(/\D/g, '');
    if (!mobileNumber || digits.length < 7 || digits.length > 15 || !/^[+\d\s\-()]+$/.test(mobileNumber)) {
      return 'Please enter a valid mobile number (e.g., 01712345678 or +8801712345678).';
    }

    if (!bloodGroup) return 'Please select a blood group.';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Please enter a valid email address.';
    if (!memberId || !/^[A-Za-z0-9\-_]{3,50}$/.test(memberId)) {
      return 'Member ID must be 3-50 characters (letters, numbers, hyphens, or underscores).';
    }
    if (!designation) return 'Please select or enter a designation.';
    if (!issueDate) return 'Please select an issue date.';
    if (expiryDate && expiryDate < issueDate) {
      return 'Expiry date cannot be earlier than the issue date.';
    }

    return null;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(alertEl);

    const validationError = validateFormClient();
    if (validationError) {
      showAlert(alertEl, validationError, 'error');
      return;
    }

    const designationValue =
      designationSelect.value === 'Other'
        ? customDesignationInput.value.trim()
        : designationSelect.value.trim();

    const formData = new FormData();
    formData.append('fullName', fullNameInput.value.trim());
    formData.append('mobileNumber', mobileInput.value.trim());
    formData.append('bloodGroup', bloodGroupSelect.value);
    formData.append('email', emailInput.value.trim());
    formData.append('memberId', memberIdInput.value.trim().toUpperCase());
    formData.append('designation', designationValue);
    formData.append('issueDate', issueDateInput.value);
    formData.append('expiryDate', expiryDateInput.value || '');
    formData.append('status', statusSelect.value);

    if (profilePhotoInput.files[0]) {
      formData.append('profilePhoto', profilePhotoInput.files[0]);
    } else if (profilePhotoUrlInput && profilePhotoUrlInput.value.trim()) {
      formData.append('profilePhotoUrl', profilePhotoUrlInput.value.trim());
    } else if (isEditMode && removePhotoCheckbox.checked) {
      formData.append('removePhoto', 'true');
    }

    submitBtn.disabled = true;
    const originalLabel = submitBtn.textContent;
    submitBtn.textContent = isEditMode ? 'Saving Changes...' : 'Registering Member...';

    try {
      const endpoint = isEditMode
        ? `/api/admin/members/${encodeURIComponent(editId)}`
        : '/api/admin/members';
      const method = isEditMode ? 'PUT' : 'POST';

      const result = await apiFetch(endpoint, {
        method,
        body: formData,
      });

      showAlert(alertEl, result.message || 'Saved successfully! Redirecting...', 'success');
      const targetId = result.member._id;
      setTimeout(() => {
        window.location.href = `/member-details.html?id=${encodeURIComponent(targetId)}`;
      }, 600);
    } catch (err) {
      showAlert(alertEl, err.message || 'Failed to save member.', 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = originalLabel;
    }
  });
});
