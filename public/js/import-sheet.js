document.addEventListener('DOMContentLoaded', async () => {
  const { initAdminShell, apiFetch, escapeHtml, showAlert, hideAlert } = window.WCCAdmin;

  const admin = await initAdminShell();
  if (!admin) return;

  const alertEl = document.getElementById('importAlert');
  const form = document.getElementById('sheetPreviewForm');
  const sheetUrlInput = document.getElementById('sheetUrlInput');
  const idPrefixInput = document.getElementById('idPrefixInput');
  const defaultStatusSelect = document.getElementById('defaultStatusSelect');
  const ignorePhotoErrorCheckbox = document.getElementById('ignorePhotoErrorCheckbox');
  const loadPreviewBtn = document.getElementById('loadPreviewBtn');

  const previewSection = document.getElementById('previewSection');
  const previewSummaryText = document.getElementById('previewSummaryText');
  const selectVerifiedOnlyBtn = document.getElementById('selectVerifiedOnlyBtn');
  const selectAllReadyBtn = document.getElementById('selectAllReadyBtn');
  const importSelectedBtn = document.getElementById('importSelectedBtn');
  const importProgressWrap = document.getElementById('importProgressWrap');
  const importProgressText = document.getElementById('importProgressText');
  const importProgressBar = document.getElementById('importProgressBar');
  const previewTableBody = document.getElementById('previewTableBody');

  let previewRows = [];

  function renderStatusCell(row) {
    if (row.rowStatus === 'ready') {
      return '<span class="badge badge-active">Ready</span>';
    }
    if (row.rowStatus === 'duplicate_db' || row.rowStatus === 'duplicate_sheet') {
      return `<span class="badge badge-inactive">Skipped</span><div class="form-help">${escapeHtml(row.reason)}</div>`;
    }
    if (row.rowStatus === 'invalid') {
      return `<span class="badge badge-expired">Invalid</span><div class="form-help">${escapeHtml(row.reason)}</div>`;
    }
    if (row.rowStatus === 'importing') {
      return '<span class="badge badge-blood">Importing...</span>';
    }
    if (row.rowStatus === 'imported') {
      const warn = row.photoWarning
        ? `<div class="form-help" style="color: var(--wcc-warning);">Saved without photo</div>`
        : '';
      return `<span class="badge badge-active">Imported</span>
        <div style="margin-top: 4px; display: flex; gap: 6px;">
          <a href="/member-details.html?id=${encodeURIComponent(row.savedId)}" class="btn btn-secondary btn-sm">View</a>
          <a href="/api/admin/members/${encodeURIComponent(row.savedId)}/qrcode?format=png" class="btn btn-primary btn-sm">QR</a>
        </div>${warn}`;
    }
    if (row.rowStatus === 'error') {
      return `<span class="badge badge-inactive">Failed</span><div class="form-help">${escapeHtml(row.reason)}</div>`;
    }
    return '';
  }

  function renderPreviewTable() {
    previewTableBody.innerHTML = previewRows
      .map((row, idx) => {
        const isReady = row.rowStatus === 'ready';
        const checkedAttr = isReady && row.selected ? 'checked' : '';
        const disabledAttr = isReady ? '' : 'disabled';
        const photoLabel = row.profilePhotoUrl
          ? '<span class="badge badge-active">Drive Link</span>'
          : '<span class="form-help">No Photo</span>';
        const paymentBadge = row.paymentVerification
          ? `<div class="form-help">Pay: ${escapeHtml(row.paymentVerification)}</div>`
          : '';

        return `
          <tr data-row-index="${idx}">
            <td>
              <input type="checkbox" class="row-select-cb" data-idx="${idx}" ${checkedAttr} ${disabledAttr} />
            </td>
            <td>${row.rowNumber}</td>
            <td>
              <input type="text" class="form-control row-memberid-input" data-idx="${idx}" value="${escapeHtml(row.memberId)}" ${disabledAttr} style="min-width: 130px; padding: 6px 8px;" />
            </td>
            <td><strong>${escapeHtml(row.fullName)}</strong>${paymentBadge}</td>
            <td>${escapeHtml(row.mobileNumber)}</td>
            <td><span class="badge badge-blood">${escapeHtml(row.bloodGroup || '-')}</span></td>
            <td>${escapeHtml(row.email)}</td>
            <td>
              <input type="text" class="form-control row-designation-input" data-idx="${idx}" value="${escapeHtml(row.designation)}" ${disabledAttr} style="min-width: 145px; padding: 6px 8px;" />
            </td>
            <td>${photoLabel}</td>
            <td class="row-status-cell">${renderStatusCell(row)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function updateRowStatusDom(idx) {
    const tr = previewTableBody.querySelector(`tr[data-row-index="${idx}"]`);
    if (!tr) return;
    const cell = tr.querySelector('.row-status-cell');
    if (cell) {
      cell.innerHTML = renderStatusCell(previewRows[idx]);
    }
    const cb = tr.querySelector('.row-select-cb');
    if (cb && previewRows[idx].rowStatus !== 'ready') {
      cb.disabled = true;
    }
  }

  previewTableBody.addEventListener('change', (e) => {
    const idx = Number(e.target.dataset.idx);
    if (Number.isNaN(idx) || !previewRows[idx]) return;

    if (e.target.classList.contains('row-select-cb')) {
      previewRows[idx].selected = e.target.checked;
    } else if (e.target.classList.contains('row-memberid-input')) {
      previewRows[idx].memberId = e.target.value.trim().toUpperCase();
    } else if (e.target.classList.contains('row-designation-input')) {
      previewRows[idx].designation = e.target.value.trim() || 'General Member';
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(alertEl);

    const sheetUrl = sheetUrlInput.value.trim();
    if (!sheetUrl) {
      showAlert(alertEl, 'Please paste a Google Sheet link.', 'error');
      return;
    }

    loadPreviewBtn.disabled = true;
    loadPreviewBtn.textContent = 'Loading Sheet...';
    importProgressWrap.classList.add('hidden');

    try {
      const data = await apiFetch('/api/admin/members/sheet-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sheetUrl,
          idPrefix: idPrefixInput.value.trim() || 'WCC-2026-',
        }),
      });

      previewRows = (data.rows || []).map((r) => ({
        ...r,
        selected: r.rowStatus === 'ready',
      }));

      previewSummaryText.textContent =
        `Total: ${data.totalRows} | Ready: ${data.readyCount} | Duplicates skipped: ${data.duplicateCount} | Invalid: ${data.invalidCount}`;

      if (data.hasPaymentColumn) {
        selectVerifiedOnlyBtn.classList.remove('hidden');
      } else {
        selectVerifiedOnlyBtn.classList.add('hidden');
      }

      renderPreviewTable();
      previewSection.classList.remove('hidden');
      importSelectedBtn.disabled = data.readyCount === 0;
    } catch (err) {
      previewSection.classList.add('hidden');
      showAlert(alertEl, err.message || 'Failed to read Google Sheet.', 'error');
    } finally {
      loadPreviewBtn.disabled = false;
      loadPreviewBtn.textContent = 'Load Sheet Preview';
    }
  });

  selectAllReadyBtn.addEventListener('click', () => {
    previewRows.forEach((r) => {
      if (r.rowStatus === 'ready') r.selected = true;
    });
    renderPreviewTable();
  });

  selectVerifiedOnlyBtn.addEventListener('click', () => {
    previewRows.forEach((r) => {
      if (r.rowStatus === 'ready') {
        r.selected = String(r.paymentVerification || '').toLowerCase() === 'done';
      }
    });
    renderPreviewTable();
  });

  importSelectedBtn.addEventListener('click', async () => {
    hideAlert(alertEl);
    const targets = previewRows
      .map((r, idx) => ({ r, idx }))
      .filter(({ r }) => r.rowStatus === 'ready' && r.selected);

    if (targets.length === 0) {
      showAlert(alertEl, 'No ready rows selected for import.', 'error');
      return;
    }

    importSelectedBtn.disabled = true;
    loadPreviewBtn.disabled = true;
    importProgressWrap.classList.remove('hidden');

    let importedCount = 0;
    let failedCount = 0;
    const statusValue = defaultStatusSelect.value || 'active';
    const ignorePhotoErr = ignorePhotoErrorCheckbox.checked ? 'true' : 'false';

    for (let i = 0; i < targets.length; i++) {
      const { r, idx } = targets[i];
      r.rowStatus = 'importing';
      updateRowStatusDom(idx);

      importProgressText.textContent = `Importing ${i + 1} of ${targets.length}: ${r.fullName}...`;
      importProgressBar.style.width = `${Math.round(((i + 1) / targets.length) * 100)}%`;

      const formData = new FormData();
      formData.append('fullName', r.fullName);
      formData.append('mobileNumber', r.mobileNumber);
      formData.append('bloodGroup', r.bloodGroup);
      formData.append('email', r.email);
      formData.append('memberId', r.memberId);
      formData.append('designation', r.designation || 'General Member');
      formData.append('issueDate', r.issueDate);
      formData.append('expiryDate', '2031-12-31');
      formData.append('status', statusValue);
      if (r.profilePhotoUrl) {
        formData.append('profilePhotoUrl', r.profilePhotoUrl);
      }
      formData.append('ignorePhotoFetchError', ignorePhotoErr);

      try {
        const res = await apiFetch('/api/admin/members', {
          method: 'POST',
          body: formData,
        });
        r.rowStatus = 'imported';
        r.savedId = res.member._id;
        r.photoWarning = res.photoWarning || null;
        importedCount += 1;
      } catch (err) {
        r.rowStatus = 'error';
        r.reason = err.message || 'Import failed';
        failedCount += 1;
      }

      updateRowStatusDom(idx);
    }

    importProgressText.textContent = `Finished: ${importedCount} imported, ${failedCount} failed.`;
    showAlert(
      alertEl,
      `Google Sheet import complete: ${importedCount} member${importedCount === 1 ? '' : 's'} imported${failedCount ? `, ${failedCount} failed` : ''}.`,
      failedCount > 0 && importedCount === 0 ? 'error' : 'success'
    );
    loadPreviewBtn.disabled = false;
  });
});
