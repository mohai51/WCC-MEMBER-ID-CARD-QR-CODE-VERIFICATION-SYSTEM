document.addEventListener('DOMContentLoaded', async () => {
  const { initAdminShell, apiFetch, escapeHtml, getInitials, getStatusBadgeHtml, showAlert, hideAlert } =
    window.WCCAdmin;

  const admin = await initAdminShell();
  if (!admin) return;

  const STORAGE_LOGO_KEY = 'wcc_card_logo_data';
  const STORAGE_SIG_KEY = 'wcc_card_sig_data';

  const TERMS_BULLETS = [
    'This identification card is the official property of We Can Change (WCC) and is issued solely for authorized organizational purposes. It must be presented whenever required by the organization or its authorized representatives.',
    'The cardholder is expected to maintain professional conduct, uphold the values and reputation of WCC, and strictly follow all organizational rules, policies, guidelines, and instructions while performing any assigned responsibilities.',
    'This ID card is strictly personal and non-transferable. It must not be shared, altered, duplicated, or used by any unauthorized person. In case of loss, theft, damage, or misuse, the cardholder must immediately notify the WCC authority. The card must be returned upon termination of membership or whenever requested by the organization.',
  ];

  const params = new URLSearchParams(window.location.search);
  const singleMemberId = params.get('id');

  const alertEl = document.getElementById('cardsAlert');
  const cardsContainer = document.getElementById('cardsContainer');
  const cardsCountText = document.getElementById('cardsCountText');
  const searchInput = document.getElementById('cardSearchInput');
  const statusFilter = document.getElementById('cardStatusFilter');
  const loadCardsBtn = document.getElementById('loadCardsBtn');
  const printAllCardsBtn = document.getElementById('printAllCardsBtn');
  const downloadAllPngBtn = document.getElementById('downloadAllPngBtn');

  const logoAssetInput = document.getElementById('logoAssetInput');
  const sigAssetInput = document.getElementById('sigAssetInput');
  const logoAssetThumb = document.getElementById('logoAssetThumb');
  const sigAssetThumb = document.getElementById('sigAssetThumb');
  const resetBrandAssetsBtn = document.getElementById('resetBrandAssetsBtn');

  let currentCards = [];
  let customLogoSrc = localStorage.getItem(STORAGE_LOGO_KEY) || '';
  let customSigSrc = localStorage.getItem(STORAGE_SIG_KEY) || '';
  let searchDebounce = null;

  function loadImageElement(src) {
    return new Promise((resolve) => {
      if (!src) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  async function resolveDefaultAssets() {
    if (!customLogoSrc) {
      const probe = await loadImageElement('/assets/wcc-logo.png');
      if (probe) customLogoSrc = '/assets/wcc-logo.png';
    }
    if (!customSigSrc) {
      const probe = await loadImageElement('/assets/chairman-signature.png');
      if (probe) customSigSrc = '/assets/chairman-signature.png';
    }
    updateAssetThumbs();
  }

  function updateAssetThumbs() {
    logoAssetThumb.textContent = '';
    if (customLogoSrc) {
      const img = document.createElement('img');
      img.src = customLogoSrc;
      img.alt = 'WCC Logo';
      logoAssetThumb.appendChild(img);
    } else {
      logoAssetThumb.innerHTML = 'WCC<br />Logo';
    }

    sigAssetThumb.textContent = '';
    if (customSigSrc) {
      const img = document.createElement('img');
      img.src = customSigSrc;
      img.alt = 'Chairman Signature';
      sigAssetThumb.appendChild(img);
    } else {
      sigAssetThumb.textContent = 'Sign';
    }
  }

  function handleAssetFileInput(inputEl, storageKey, setterFn) {
    inputEl.addEventListener('change', () => {
      const file = inputEl.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target.result;
        try {
          localStorage.setItem(storageKey, dataUrl);
        } catch (_e) {
          // Ignore quota error if very large image
        }
        setterFn(dataUrl);
        updateAssetThumbs();
        renderCards();
      };
      reader.readAsDataURL(file);
    });
  }

  handleAssetFileInput(logoAssetInput, STORAGE_LOGO_KEY, (v) => {
    customLogoSrc = v;
  });
  handleAssetFileInput(sigAssetInput, STORAGE_SIG_KEY, (v) => {
    customSigSrc = v;
  });

  resetBrandAssetsBtn.addEventListener('click', async () => {
    localStorage.removeItem(STORAGE_LOGO_KEY);
    localStorage.removeItem(STORAGE_SIG_KEY);
    logoAssetInput.value = '';
    sigAssetInput.value = '';
    customLogoSrc = '';
    customSigSrc = '';
    await resolveDefaultAssets();
    renderCards();
  });

  function waveTopSvg() {
    return `
      <svg class="card-wave-top" viewBox="0 0 600 370" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0,0 L355,0 C268,145 142,262 0,368 Z" fill="#A81217"></path>
        <path d="M0,0 L315,0 C235,122 125,222 0,298 Z" fill="#4D1619"></path>
      </svg>`;
  }

  function waveBottomSvg() {
    return `
      <svg class="card-wave-bottom" viewBox="0 0 600 240" preserveAspectRatio="none" aria-hidden="true">
        <path d="M600,240 L0,240 L0,192 C238,190 462,122 600,18 Z" fill="#A81217"></path>
        <path d="M600,240 L0,240 L0,212 C248,210 474,155 600,76 Z" fill="#4D1619"></path>
      </svg>`;
  }

  function renderLogoHtml() {
    if (customLogoSrc) {
      return `<img src="${escapeHtml(customLogoSrc)}" alt="WCC Logo" />`;
    }
    return `<div class="card-logo-placeholder">WCC<br />LOGO</div>`;
  }

  function buildCardPairHtml(card, idx) {
    const safeName = escapeHtml(card.fullName);
    const safeDesignation = escapeHtml(card.designation || 'General Member');
    const safeBlood = escapeHtml(card.bloodGroup);
    const safePhone = escapeHtml(card.mobileNumber);
    const nameFontSize = card.fullName.length > 24 ? '15.5px' : card.fullName.length > 18 ? '17px' : '19px';

    const photoHtml = card.profilePhoto
      ? `<img src="${escapeHtml(card.profilePhoto)}" alt="${safeName}" />`
      : `<span class="card-photo-initials">${escapeHtml(getInitials(card.fullName))}</span>`;

    const sigHtml = customSigSrc ? `<img src="${escapeHtml(customSigSrc)}" alt="Chairman Signature" />` : '';

    return `
      <article class="member-card-pair" data-card-index="${idx}">
        <div class="member-card-pair-header">
          <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
            <strong>${safeName}</strong>
            <code>${escapeHtml(card.memberId)}</code>
            ${getStatusBadgeHtml(card)}
          </div>
          <div class="table-actions">
            <button type="button" class="btn btn-primary btn-sm" data-dl="front" data-idx="${idx}">Download Front PNG</button>
            <button type="button" class="btn btn-secondary btn-sm" data-dl="back" data-idx="${idx}">Download Back PNG</button>
            <a href="/member-details.html?id=${encodeURIComponent(card._id)}" class="btn btn-secondary btn-sm">Profile</a>
          </div>
        </div>

        <div class="member-card-pair-body">
          <!-- FRONT CARD -->
          <div class="wcc-id-card">
            ${waveTopSvg()}
            ${waveBottomSvg()}
            <div class="card-content">
              <div class="card-logo-box">${renderLogoHtml()}</div>
              <h3 class="card-org-title">WE CAN CHANGE - WCC</h3>

              <div class="card-photo-ring">${photoHtml}</div>

              <div class="card-member-name" style="font-size: ${nameFontSize};">${safeName}</div>
              <div class="card-designation-pill">${safeDesignation}</div>

              <div class="card-front-info">
                <span class="card-front-info-label">Blood Group</span>
                <span class="card-front-info-colon">:</span>
                <span class="card-front-info-val">${safeBlood}</span>

                <span class="card-front-info-label">Phone Number</span>
                <span class="card-front-info-colon">:</span>
                <span class="card-front-info-val">${safePhone}</span>
              </div>
            </div>

            <div class="card-signature-block">
              <div class="card-signature-img-wrap">${sigHtml}</div>
              <div class="card-signature-line"></div>
              <div class="card-signature-label">CHAIRMAN</div>
            </div>
          </div>

          <!-- BACK CARD -->
          <div class="wcc-id-card">
            ${waveTopSvg()}
            ${waveBottomSvg()}
            <div class="card-content">
              <div class="card-logo-box">${renderLogoHtml()}</div>
              <h3 class="card-org-title">WE CAN CHANGE - WCC</h3>

              <div class="card-terms-heading">TERMS AND CONDITIONS</div>
              <ul class="card-terms-list">
                ${TERMS_BULLETS.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
              </ul>

              <div class="card-scan-heading">SCAN ME</div>
              <div class="card-qr-box">
                <img src="${escapeHtml(card.qrDataUrl)}" alt="QR Code for ${safeName}" />
              </div>
            </div>

            <div class="card-back-corner-logo">${renderLogoHtml()}</div>
          </div>
        </div>
      </article>
    `;
  }

  function renderCards() {
    if (currentCards.length === 0) {
      cardsContainer.innerHTML =
        '<div class="panel panel-body loading-text">No members found for ID card generation.</div>';
      return;
    }
    cardsContainer.innerHTML = currentCards.map((c, idx) => buildCardPairHtml(c, idx)).join('');
  }

  async function fetchCards() {
    hideAlert(alertEl);
    cardsContainer.innerHTML =
      '<div class="panel panel-body loading-text">Generating ID cards and unique QR codes...</div>';

    const query = new URLSearchParams();
    if (singleMemberId) {
      query.set('id', singleMemberId);
    } else {
      const search = searchInput.value.trim();
      const status = statusFilter.value;
      if (search) query.set('search', search);
      if (status && status !== 'all') query.set('status', status);
    }

    try {
      const data = await apiFetch(`/api/admin/members/id-card-batch?${query.toString()}`);
      currentCards = data.cards || [];
      cardsCountText.textContent = `${currentCards.length} member ID card${currentCards.length === 1 ? '' : 's'} ready (Front + Back).`;
      renderCards();
    } catch (err) {
      showAlert(alertEl, err.message || 'Failed to generate ID cards.', 'error');
      cardsContainer.innerHTML =
        '<div class="panel panel-body loading-text">Unable to load member cards.</div>';
    }
  }

  // High-DPI Canvas Renderer (1200x1920 PNG)
  function drawWaves(ctx) {
    // Top-left bright red outer crescent
    ctx.fillStyle = '#A81217';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(355, 0);
    ctx.bezierCurveTo(268, 145, 142, 262, 0, 368);
    ctx.closePath();
    ctx.fill();

    // Top-left dark maroon inner wave
    ctx.fillStyle = '#4D1619';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(315, 0);
    ctx.bezierCurveTo(235, 122, 125, 222, 0, 298);
    ctx.closePath();
    ctx.fill();

    // Bottom-right bright red upper crescent
    ctx.fillStyle = '#A81217';
    ctx.beginPath();
    ctx.moveTo(600, 960);
    ctx.lineTo(0, 960);
    ctx.lineTo(0, 912);
    ctx.bezierCurveTo(238, 910, 462, 842, 600, 738);
    ctx.closePath();
    ctx.fill();

    // Bottom-right dark maroon lower wave
    ctx.fillStyle = '#4D1619';
    ctx.beginPath();
    ctx.moveTo(600, 960);
    ctx.lineTo(0, 960);
    ctx.lineTo(0, 932);
    ctx.bezierCurveTo(248, 930, 474, 875, 600, 796);
    ctx.closePath();
    ctx.fill();
  }

  function drawLogoOnCanvas(ctx, logoImg, cx, cy, size) {
    if (logoImg) {
      ctx.drawImage(logoImg, cx - size / 2, cy - size / 2, size, size);
      return;
    }
    ctx.save();
    ctx.fillStyle = '#FFF9EC';
    ctx.strokeStyle = '#E5AB2D';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2 - 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#4D1619';
    ctx.font = '800 13px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WCC', cx, cy - 7);
    ctx.fillText('LOGO', cx, cy + 9);
    ctx.restore();
  }

  function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = text.split(' ');
    let line = '';
    let curY = y;
    for (let i = 0; i < words.length; i++) {
      const testLine = line ? `${line} ${words[i]}` : words[i];
      if (ctx.measureText(testLine).width > maxWidth && line) {
        ctx.fillText(line, x, curY);
        line = words[i];
        curY += lineHeight;
      } else {
        line = testLine;
      }
    }
    if (line) {
      ctx.fillText(line, x, curY);
      curY += lineHeight;
    }
    return curY;
  }

  async function renderCardPngBlob(card, side) {
    const [logoImg, sigImg, photoImg, qrImg] = await Promise.all([
      loadImageElement(customLogoSrc),
      loadImageElement(customSigSrc),
      loadImageElement(card.profilePhoto),
      loadImageElement(card.qrDataUrl),
    ]);

    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1920;
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2); // 600x960 logical coordinates

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 600, 960);

    drawWaves(ctx);
    drawLogoOnCanvas(ctx, logoImg, 300, 88, 114);

    ctx.fillStyle = '#000000';
    ctx.font = '800 30px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('WE CAN CHANGE - WCC', 300, 180);

    if (side === 'front') {
      const cx = 300;
      const cy = 370;
      const outerR = 156;
      const innerR = 140;

      // Gold outer ring + maroon inner backdrop
      ctx.fillStyle = '#E5AB2D';
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#4D1619';
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.fill();

      if (photoImg) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
        ctx.clip();

        // Cover-crop photo inside circle
        const imgRatio = photoImg.width / photoImg.height;
        const boxSize = innerR * 2;
        let drawW = boxSize;
        let drawH = boxSize;
        if (imgRatio > 1) {
          drawW = boxSize * imgRatio;
        } else {
          drawH = boxSize / imgRatio;
        }
        ctx.drawImage(photoImg, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
        ctx.restore();
      } else {
        ctx.fillStyle = '#E5AB2D';
        ctx.font = '800 68px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(getInitials(card.fullName), cx, cy);
      }

      // Member Full Name (auto-fit width)
      const upperName = String(card.fullName || '').toUpperCase();
      let nameFont = 38;
      ctx.font = `800 ${nameFont}px "Segoe UI", Arial, sans-serif`;
      while (ctx.measureText(upperName).width > 540 && nameFont > 22) {
        nameFont -= 2;
        ctx.font = `800 ${nameFont}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillStyle = '#E5AB2D';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(upperName, 300, 585);

      // Designation Pill
      const upperDesig = String(card.designation || 'General Member').toUpperCase();
      ctx.font = '800 22px "Segoe UI", Arial, sans-serif';
      const pillW = Math.min(500, Math.max(280, ctx.measureText(upperDesig).width + 80));
      const pillX = 300 - pillW / 2;
      const pillY = 612;
      const pillH = 48;
      const r = 24;

      ctx.fillStyle = '#4D1619';
      ctx.beginPath();
      ctx.moveTo(pillX + r, pillY);
      ctx.lineTo(pillX + pillW - r, pillY);
      ctx.quadraticCurveTo(pillX + pillW, pillY, pillX + pillW, pillY + r);
      ctx.quadraticCurveTo(pillX + pillW, pillY + pillH, pillX + pillW - r, pillY + pillH);
      ctx.lineTo(pillX + r, pillY + pillH);
      ctx.quadraticCurveTo(pillX, pillY + pillH, pillX, pillY + r);
      ctx.quadraticCurveTo(pillX, pillY, pillX + r, pillY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#E5AB2D';
      ctx.textBaseline = 'middle';
      ctx.fillText(upperDesig, 300, pillY + pillH / 2 + 1);

      // Info Lines
      ctx.fillStyle = '#111111';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '700 23px "Segoe UI", Arial, sans-serif';
      ctx.fillText('Blood Group', 130, 712);
      ctx.fillText(':', 305, 712);
      ctx.font = '500 23px "Segoe UI", Arial, sans-serif';
      ctx.fillText(String(card.bloodGroup || ''), 332, 712);

      ctx.font = '700 23px "Segoe UI", Arial, sans-serif';
      ctx.fillText('Phone Number', 130, 750);
      ctx.fillText(':', 305, 750);
      ctx.font = '500 23px "Segoe UI", Arial, sans-serif';
      ctx.fillText(String(card.mobileNumber || ''), 332, 750);

      // Chairman signature bottom-left
      if (sigImg) {
        const sigMaxW = 160;
        const sigMaxH = 54;
        const ratio = Math.min(sigMaxW / sigImg.width, sigMaxH / sigImg.height);
        const w = sigImg.width * ratio;
        const h = sigImg.height * ratio;
        ctx.drawImage(sigImg, 120 - w / 2, 876 - h, w, h);
      }
      ctx.save();
      ctx.strokeStyle = '#111111';
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 7]);
      ctx.beginPath();
      ctx.moveTo(28, 882);
      ctx.lineTo(212, 882);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#000000';
      ctx.font = '800 19px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CHAIRMAN', 120, 910);
    } else {
      // BACK CARD
      ctx.fillStyle = '#E5AB2D';
      ctx.font = '800 33px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('TERMS AND CONDITIONS', 300, 246);

      ctx.fillStyle = '#111111';
      ctx.textAlign = 'left';
      ctx.font = '400 16.5px "Segoe UI", Arial, sans-serif';

      let curY = 294;
      for (const bullet of TERMS_BULLETS) {
        ctx.beginPath();
        ctx.arc(76, curY - 5, 4, 0, Math.PI * 2);
        ctx.fill();
        curY = drawWrappedText(ctx, bullet, 98, curY, 444, 23.5);
        curY += 16;
      }

      ctx.fillStyle = '#E5AB2D';
      ctx.font = '800 26px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SCAN ME', 300, 718);

      if (qrImg) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(210, 728, 180, 180);
        ctx.drawImage(qrImg, 214, 732, 172, 172);
      }

      drawLogoOnCanvas(ctx, logoImg, 548, 912, 62);
    }

    return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  }

  function triggerBlobDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function safeFileBase(name) {
    return (
      String(name || 'member')
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
        .replace(/\s+/g, ' ')
        .trim() || 'member'
    );
  }

  cardsContainer.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-dl]');
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    const side = btn.dataset.dl;
    const card = currentCards[idx];
    if (!card) return;

    btn.disabled = true;
    const oldText = btn.textContent;
    btn.textContent = 'Rendering...';
    try {
      const blob = await renderCardPngBlob(card, side);
      if (blob) {
        triggerBlobDownload(blob, `${safeFileBase(card.fullName)}-${side}.png`);
      }
    } finally {
      btn.disabled = false;
      btn.textContent = oldText;
    }
  });

  downloadAllPngBtn.addEventListener('click', async () => {
    if (currentCards.length === 0) return;
    downloadAllPngBtn.disabled = true;
    try {
      for (let i = 0; i < currentCards.length; i++) {
        const card = currentCards[i];
        downloadAllPngBtn.textContent = `Downloading ${i + 1}/${currentCards.length}...`;
        const frontBlob = await renderCardPngBlob(card, 'front');
        if (frontBlob) triggerBlobDownload(frontBlob, `${safeFileBase(card.fullName)}-front.png`);
        await new Promise((r) => setTimeout(r, 200));

        const backBlob = await renderCardPngBlob(card, 'back');
        if (backBlob) triggerBlobDownload(backBlob, `${safeFileBase(card.fullName)}-back.png`);
        await new Promise((r) => setTimeout(r, 200));
      }
    } finally {
      downloadAllPngBtn.disabled = false;
      downloadAllPngBtn.textContent = 'Download All PNGs';
    }
  });

  printAllCardsBtn.addEventListener('click', () => {
    window.print();
  });

  loadCardsBtn.addEventListener('click', fetchCards);
  statusFilter.addEventListener('change', fetchCards);
  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(fetchCards, 300);
  });

  await resolveDefaultAssets();
  await fetchCards();
});
