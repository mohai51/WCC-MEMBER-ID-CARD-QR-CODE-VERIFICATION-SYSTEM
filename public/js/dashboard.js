document.addEventListener('DOMContentLoaded', async () => {
  const { initAdminShell, apiFetch, escapeHtml, formatDate, renderAvatarHtml, getStatusBadgeHtml, showAlert } =
    window.WCCAdmin;

  const admin = await initAdminShell();
  if (!admin) return;

  const alertEl = document.getElementById('dashboardAlert');
  const tbody = document.getElementById('recentMembersBody');

  try {
    const data = await apiFetch('/api/admin/dashboard');
    const stats = data.stats || {};

    document.getElementById('statTotal').textContent = stats.totalMembers ?? 0;
    document.getElementById('statActive').textContent = stats.activeMembers ?? 0;
    document.getElementById('statInactive').textContent = stats.inactiveMembers ?? 0;
    document.getElementById('statExpired').textContent = stats.expiredMembers ?? 0;

    const recent = data.recentMembers || [];
    if (recent.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="loading-text">No members registered yet. Click "Register New Member" to add your first member.</td></tr>';
      return;
    }

    tbody.innerHTML = recent
      .map(
        (m) => `
      <tr>
        <td>${renderAvatarHtml(m)}</td>
        <td><strong>${escapeHtml(m.fullName)}</strong></td>
        <td><code>${escapeHtml(m.memberId)}</code></td>
        <td>${escapeHtml(m.designation)}</td>
        <td><span class="badge badge-blood">${escapeHtml(m.bloodGroup)}</span></td>
        <td>${getStatusBadgeHtml(m)}</td>
        <td>${escapeHtml(formatDate(m.issueDate, 'N/A'))}</td>
        <td>
          <a href="/member-details.html?id=${encodeURIComponent(m._id)}" class="btn btn-secondary btn-sm">View</a>
        </td>
      </tr>`
      )
      .join('');
  } catch (err) {
    showAlert(alertEl, err.message || 'Failed to load dashboard data.', 'error');
    tbody.innerHTML = '<tr><td colspan="8" class="loading-text">Unable to load data.</td></tr>';
  }
});
