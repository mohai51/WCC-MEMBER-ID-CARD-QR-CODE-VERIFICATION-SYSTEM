document.addEventListener('DOMContentLoaded', async () => {
  const { initAdminShell, apiFetch, escapeHtml, formatDate, getInitials, getStatusBadgeHtml, showAlert, hideAlert } =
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
  const downloadAllPdfBtn = document.getElementById('downloadAllPdfBtn');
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

  async function trimLogoMargins(src) {
    const img = await loadImageElement(src);
    if (!img || !img.width || !img.height) return src;
    try {
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);

      let minX = width;
      let minY = height;
      let maxX = -1;
      let maxY = -1;

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a > 20 && (r < 245 || g < 245 || b < 245)) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }

      if (maxX <= minX || maxY <= minY) return src;

      const cropW = maxX - minX + 1;
      const cropH = maxY - minY + 1;
      const side = Math.max(cropW, cropH);
      const out = document.createElement('canvas');
      out.width = side;
      out.height = side;
      const outCtx = out.getContext('2d');
      const offsetX = Math.round((side - cropW) / 2);
      const offsetY = Math.round((side - cropH) / 2);
      outCtx.drawImage(c, minX, minY, cropW, cropH, offsetX, offsetY, cropW, cropH);
      return out.toDataURL('image/png');
    } catch (_e) {
      return src;
    }
  }

  async function resolveDefaultAssets() {
    if (!customLogoSrc) {
      const probe = await loadImageElement('/assets/wcc-logo.png');
      if (probe) customLogoSrc = '/assets/wcc-logo.png';
    }
    if (customLogoSrc) {
      customLogoSrc = await trimLogoMargins(customLogoSrc);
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

  function handleAssetFileInput(inputEl, storageKey, setterFn, shouldTrimLogo = false) {
    inputEl.addEventListener('change', () => {
      const file = inputEl.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (ev) => {
        let dataUrl = ev.target.result;
        if (shouldTrimLogo) {
          dataUrl = await trimLogoMargins(dataUrl);
        }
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

  handleAssetFileInput(
    logoAssetInput,
    STORAGE_LOGO_KEY,
    (v) => {
      customLogoSrc = v;
    },
    true
  );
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
        <path d="M0,0 L244,0 C186,112 104,202 0,292 Z" fill="#E5AB2D" opacity="0.28"></path>
        <path d="M0,0 L238,0 C180,108 98,198 0,285 Z" fill="#A81217"></path>
        <path d="M0,0 L205,0 C150,92 82,170 0,238 Z" fill="#4D1619"></path>
      </svg>`;
  }

  function waveBottomSvg() {
    return `
      <svg class="card-wave-bottom" viewBox="0 0 600 240" preserveAspectRatio="none" aria-hidden="true">
        <path d="M600,240 L0,240 L0,214 C245,212 465,134 600,26 Z" fill="#E5AB2D" opacity="0.35"></path>
        <path d="M600,240 L0,240 L0,216 C248,214 468,140 600,36 Z" fill="#A81217"></path>
        <path d="M600,240 L0,240 L0,224 C256,222 478,172 600,88 Z" fill="#4D1619"></path>
      </svg>`;
  }

  function renderLogoHtml() {
    if (customLogoSrc) {
      return `<img src="${escapeHtml(customLogoSrc)}" alt="WCC Logo" />`;
    }
    return `<div class="card-logo-placeholder">WCC<br />LOGO</div>`;
  }

  function getPhotoStorageKey(cardId) {
    return `wcc_photo_pos_${cardId}`;
  }

  function getPhotoPos(cardId) {
    const fallback = { x: 50, y: 12, zoom: 1 };
    try {
      const raw = localStorage.getItem(getPhotoStorageKey(cardId));
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        x: Math.min(100, Math.max(0, Number(parsed.x ?? 50))),
        y: Math.min(100, Math.max(0, Number(parsed.y ?? 12))),
        zoom: Math.min(2.2, Math.max(1, Number(parsed.zoom ?? 1))),
      };
    } catch (_e) {
      return fallback;
    }
  }

  function savePhotoPos(cardId, pos) {
    try {
      localStorage.setItem(getPhotoStorageKey(cardId), JSON.stringify(pos));
    } catch (_e) {
      // Ignore storage quota errors
    }
  }

  function getPhotoStyleString(pos) {
    return `object-position: ${pos.x}% ${pos.y}%; transform-origin: ${pos.x}% ${pos.y}%; transform: scale(${pos.zoom});`;
  }

  function buildCardPairHtml(card, idx) {
    const safeName = escapeHtml(card.fullName);
    const safeMemberId = escapeHtml(card.memberId);
    const safeDesignation = escapeHtml(card.designation || 'General Member');
    const safeBlood = escapeHtml(card.bloodGroup);
    const safePhone = escapeHtml(card.mobileNumber);
    const expiryLabel = card.expiryDate ? formatDate(card.expiryDate) : '31 Dec 2031';
    const nameFontSize = card.fullName.length > 24 ? '17.5px' : card.fullName.length > 18 ? '19px' : '21px';
    const pos = getPhotoPos(card._id);
    const hasPhoto = Boolean(card.profilePhoto);

    const photoHtml = hasPhoto
      ? `<img src="${escapeHtml(card.profilePhoto)}" alt="${safeName}" style="${getPhotoStyleString(pos)}" />`
      : `<span class="card-photo-initials">${escapeHtml(getInitials(card.fullName))}</span>`;

    const sigHtml = customSigSrc ? `<img src="${escapeHtml(customSigSrc)}" alt="Chairman Signature" />` : '';

    const photoControlsHtml = hasPhoto
      ? `<div class="card-photo-controls no-print">
           <span>Drag photo</span>
           <label style="display: inline-flex; align-items: center; gap: 5px;">
             Zoom
             <input type="range" class="photo-zoom-slider" data-idx="${idx}" min="1" max="2.2" step="0.05" value="${pos.zoom}" />
           </label>
           <button type="button" class="btn btn-secondary btn-sm photo-reset-btn" data-idx="${idx}" style="padding: 3px 8px; font-size: 0.74rem;">Reset</button>
         </div>`
      : '';

    return `
      <article class="member-card-pair" data-card-index="${idx}">
        <div class="member-card-pair-header">
          <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
            <strong>${safeName}</strong>
            <code>${safeMemberId}</code>
            ${getStatusBadgeHtml(card)}
          </div>
          <div class="table-actions">
            <button type="button" class="btn btn-primary btn-sm" data-dl="pdf" data-idx="${idx}">Download PDF (2 Pages)</button>
            <button type="button" class="btn btn-secondary btn-sm" data-dl="front" data-idx="${idx}">Front PNG</button>
            <button type="button" class="btn btn-secondary btn-sm" data-dl="back" data-idx="${idx}">Back PNG</button>
            <a href="/member-details.html?id=${encodeURIComponent(card._id)}" class="btn btn-secondary btn-sm">Profile</a>
          </div>
        </div>

        <div class="member-card-pair-body">
          <!-- FRONT CARD -->
          <div class="card-side-col">
            <div class="wcc-id-card">
              ${waveTopSvg()}
              ${waveBottomSvg()}
              <div class="card-content">
                <div class="card-logo-box">${renderLogoHtml()}</div>
                <h3 class="card-org-title">WE CAN CHANGE - WCC</h3>

                <div class="card-photo-outer">
                  <div class="card-photo-ring ${hasPhoto ? 'is-draggable' : ''}" data-idx="${idx}" title="${hasPhoto ? 'Drag to position photo' : ''}">${photoHtml}</div>
                </div>

                <div class="card-member-name" style="font-size: ${nameFontSize};">${safeName}</div>
                <div class="card-designation-pill">${safeDesignation}</div>

                <div class="card-front-info-box">
                  <span class="card-front-info-label">Member ID</span>
                  <span class="card-front-info-colon">:</span>
                  <span class="card-front-info-val">${safeMemberId}</span>

                  <span class="card-front-info-label">Blood Group</span>
                  <span class="card-front-info-colon">:</span>
                  <span class="card-front-info-val">${safeBlood}</span>

                  <span class="card-front-info-label">Phone</span>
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
            ${photoControlsHtml}
          </div>

          <!-- BACK CARD -->
          <div class="card-side-col">
            <div class="wcc-id-card">
              ${waveTopSvg()}
              ${waveBottomSvg()}
              <div class="card-content">
                <div class="card-logo-box">${renderLogoHtml()}</div>
                <h3 class="card-org-title">WE CAN CHANGE - WCC</h3>

                <div class="card-terms-heading">TERMS AND CONDITIONS</div>
                <div class="card-heading-rule"></div>

                <ul class="card-terms-list">
                  ${TERMS_BULLETS.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}
                </ul>

                <div class="card-qr-panel">
                  <div class="card-scan-heading">SCAN TO VERIFY</div>
                  <div class="card-qr-box">
                    <img src="${escapeHtml(card.qrDataUrl)}" alt="QR Code for ${safeName}" />
                  </div>
                  <div class="card-valid-text">Valid Until: ${escapeHtml(expiryLabel)}</div>
                </div>
              </div>

              <div class="card-back-corner-logo">${renderLogoHtml()}</div>
            </div>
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
  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function drawWaves(ctx) {
    // Top-left gold accent shimmer (kept clear of center title)
    ctx.save();
    ctx.fillStyle = 'rgba(229, 171, 45, 0.28)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(244, 0);
    ctx.bezierCurveTo(186, 112, 104, 202, 0, 292);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Top-left crimson crescent
    ctx.fillStyle = '#A81217';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(238, 0);
    ctx.bezierCurveTo(180, 108, 98, 198, 0, 285);
    ctx.closePath();
    ctx.fill();

    // Top-left dark maroon inner wave
    ctx.fillStyle = '#4D1619';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(205, 0);
    ctx.bezierCurveTo(150, 92, 82, 170, 0, 238);
    ctx.closePath();
    ctx.fill();

    // Bottom-right gold accent shimmer
    ctx.save();
    ctx.fillStyle = 'rgba(229, 171, 45, 0.35)';
    ctx.beginPath();
    ctx.moveTo(600, 960);
    ctx.lineTo(0, 960);
    ctx.lineTo(0, 934);
    ctx.bezierCurveTo(245, 932, 465, 854, 600, 746);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Bottom-right crimson crescent
    ctx.fillStyle = '#A81217';
    ctx.beginPath();
    ctx.moveTo(600, 960);
    ctx.lineTo(0, 960);
    ctx.lineTo(0, 936);
    ctx.bezierCurveTo(248, 934, 468, 860, 600, 756);
    ctx.closePath();
    ctx.fill();

    // Bottom-right dark maroon lower wave
    ctx.fillStyle = '#4D1619';
    ctx.beginPath();
    ctx.moveTo(600, 960);
    ctx.lineTo(0, 960);
    ctx.lineTo(0, 944);
    ctx.bezierCurveTo(256, 942, 478, 892, 600, 808);
    ctx.closePath();
    ctx.fill();
  }

  function drawLogoOnCanvas(ctx, logoImg, cx, cy, size) {
    ctx.save();
    ctx.shadowColor = 'rgba(77, 22, 25, 0.22)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (logoImg) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
      ctx.clip();
      const scale = 1.01;
      const imgRatio = logoImg.width / logoImg.height;
      let drawW = size * scale;
      let drawH = size * scale;
      if (imgRatio > 1) {
        drawW = drawH * imgRatio;
      } else {
        drawH = drawW / imgRatio;
      }
      ctx.drawImage(logoImg, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
      ctx.restore();
      return;
    }

    ctx.save();
    ctx.fillStyle = '#FFF9EC';
    ctx.strokeStyle = '#C9911D';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, size / 2 - 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#4D1619';
    ctx.font = '800 12px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WCC', cx, cy - 7);
    ctx.fillText('LOGO', cx, cy + 8);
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

  async function renderCardCanvas(card, side) {
    if (document.fonts && document.fonts.ready) {
      await Promise.all([
        document.fonts.ready,
        document.fonts.load('800 30px "League Spartan"').catch(() => { }),
        document.fonts.load('700 42px "Antonio"').catch(() => { }),
      ]);
    }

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

    const bgGrad = ctx.createLinearGradient(0, 0, 0, 960);
    bgGrad.addColorStop(0, '#FFFFFF');
    bgGrad.addColorStop(1, '#FCFBF8');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 600, 960);

    drawWaves(ctx);
    drawLogoOnCanvas(ctx, logoImg, 300, 90, 152);

    ctx.fillStyle = '#1A0B0C';
    ctx.font = '800 29px "League Spartan", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('WE CAN CHANGE - WCC', 300, 198);

    if (side === 'front') {
      const cx = 300;
      const cy = 364;
      const outerR = 132;
      const innerR = 116;

      // Metallic Gold outer ring + white separator + maroon inner backdrop
      ctx.save();
      ctx.shadowColor = 'rgba(77, 22, 25, 0.24)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 8;
      const ringGrad = ctx.createLinearGradient(cx - outerR, cy - outerR, cx + outerR, cy + outerR);
      ringGrad.addColorStop(0, '#F4C858');
      ringGrad.addColorStop(0.5, '#C68B19');
      ringGrad.addColorStop(1, '#F4C858');
      ctx.fillStyle = ringGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(cx, cy, innerR + 4, 0, Math.PI * 2);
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

        const pos = getPhotoPos(card._id);
        const boxSize = innerR * 2;
        const baseScale = Math.max(boxSize / photoImg.width, boxSize / photoImg.height);
        const effScale = baseScale * pos.zoom;
        const drawW = photoImg.width * effScale;
        const drawH = photoImg.height * effScale;
        const slackX = Math.max(0, drawW - boxSize);
        const slackY = Math.max(0, drawH - boxSize);
        const drawX = cx - innerR - slackX * (pos.x / 100);
        const drawY = cy - innerR - slackY * (pos.y / 100);
        ctx.drawImage(photoImg, drawX, drawY, drawW, drawH);
        ctx.restore();
      } else {
        ctx.fillStyle = '#F4C858';
        ctx.font = '800 64px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(getInitials(card.fullName), cx, cy);
      }

      // Member Full Name (Antonio)
      const upperName = String(card.fullName || '').toUpperCase();
      let nameFont = 40;
      const antonioFont = '"Antonio", "Segoe UI", Arial, sans-serif';
      ctx.font = `700 ${nameFont}px ${antonioFont}`;
      while (ctx.measureText(upperName).width > 520 && nameFont > 26) {
        nameFont -= 2;
        ctx.font = `700 ${nameFont}px ${antonioFont}`;
      }
      ctx.fillStyle = '#C78916';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(upperName, 300, 558);

      // Designation Pill
      const upperDesig = String(card.designation || 'General Member').toUpperCase();
      ctx.font = `700 22px ${antonioFont}`;
      const pillW = Math.min(480, Math.max(260, ctx.measureText(upperDesig).width + 86));
      const pillX = 300 - pillW / 2;
      const pillY = 576;
      const pillH = 42;

      ctx.save();
      ctx.shadowColor = 'rgba(77, 22, 25, 0.22)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 4;
      const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX + pillW, pillY);
      pillGrad.addColorStop(0, '#4D1619');
      pillGrad.addColorStop(0.5, '#731B21');
      pillGrad.addColorStop(1, '#4D1619');
      ctx.fillStyle = pillGrad;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 22);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = 'rgba(229, 171, 45, 0.5)';
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, pillX, pillY, pillW, pillH, 22);
      ctx.stroke();

      ctx.fillStyle = '#F6CA5E';
      ctx.textBaseline = 'middle';
      ctx.fillText(upperDesig, 300, pillY + pillH / 2 + 1);

      // Framed Info Card Box
      const boxX = 68;
      const boxY = 638;
      const boxW = 464;
      const boxH = 118;
      ctx.fillStyle = '#FAF7F0';
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 16);
      ctx.fill();
      ctx.strokeStyle = '#EBDAB4';
      ctx.lineWidth = 2;
      ctx.stroke();

      const rows = [
        ['Member ID', String(card.memberId || '')],
        ['Blood Group', String(card.bloodGroup || '')],
        ['Phone', String(card.mobileNumber || '')],
      ];

      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      rows.forEach(([label, val], i) => {
        const yPos = boxY + 38 + i * 36;
        ctx.fillStyle = '#4D1619';
        ctx.font = '700 20px "Segoe UI", Arial, sans-serif';
        ctx.fillText(label, boxX + 28, yPos);

        ctx.fillStyle = '#8C6214';
        ctx.fillText(':', boxX + 188, yPos);

        ctx.fillStyle = '#111827';
        ctx.font = '700 20px "Segoe UI", Arial, sans-serif';
        ctx.fillText(val, boxX + 212, yPos);
      });

      // Chairman signature bottom-left (raised higher above bottom wave)
      if (sigImg) {
        const sigMaxW = 165;
        const sigMaxH = 54;
        const ratio = Math.min(sigMaxW / sigImg.width, sigMaxH / sigImg.height);
        const w = sigImg.width * ratio;
        const h = sigImg.height * ratio;
        ctx.drawImage(sigImg, 122 - w / 2, 840 - h, w, h);
      }
      ctx.save();
      ctx.strokeStyle = '#374151';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([9, 6]);
      ctx.beginPath();
      ctx.moveTo(32, 846);
      ctx.lineTo(212, 846);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#1A0B0C';
      ctx.font = '700 20px "Antonio", "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CHAIRMAN', 122, 872);
    } else {
      // BACK CARD
      ctx.fillStyle = '#C78916';
      ctx.font = '700 34px "Antonio", "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('TERMS AND CONDITIONS', 300, 254);

      // Accent Rule
      const ruleGrad = ctx.createLinearGradient(232, 266, 368, 266);
      ruleGrad.addColorStop(0, '#E5AB2D');
      ruleGrad.addColorStop(0.5, '#4D1619');
      ruleGrad.addColorStop(1, '#E5AB2D');
      ctx.fillStyle = ruleGrad;
      drawRoundedRect(ctx, 232, 264, 136, 4.5, 2);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.font = '400 14.3px "Segoe UI", Arial, sans-serif';

      let curY = 302;
      for (const bullet of TERMS_BULLETS) {
        ctx.fillStyle = '#C78916';
        ctx.beginPath();
        ctx.arc(60, curY - 5, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#27272A';
        curY = drawWrappedText(ctx, bullet, 78, curY, 466, 19.5);
        curY += 10;
      }

      // Framed QR Panel
      const qrBoxX = 188;
      const qrBoxY = Math.max(648, curY + 10);
      const qrBoxW = 224;
      const qrBoxH = 226;

      ctx.save();
      ctx.shadowColor = 'rgba(77, 22, 25, 0.12)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 5;
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, 16);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = '#EBDAB4';
      ctx.lineWidth = 2.5;
      drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxW, qrBoxH, 16);
      ctx.stroke();

      ctx.fillStyle = '#4D1619';
      ctx.font = '700 22px "Antonio", "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SCAN TO VERIFY', 300, qrBoxY + 28);

      if (qrImg) {
        ctx.drawImage(qrImg, 222, qrBoxY + 36, 156, 156);
      }

      const expiryLabel = card.expiryDate ? formatDate(card.expiryDate) : '31 Dec 2031';
      ctx.fillStyle = '#6B7280';
      ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
      ctx.fillText(`Valid Until: ${expiryLabel}`, 300, qrBoxY + 212);

      drawLogoOnCanvas(ctx, logoImg, 546, 906, 80);
    }

    return canvas;
  }

  function canvasToBlob(canvas, type = 'image/png', quality = 0.95) {
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }

  async function renderCardPngBlob(card, side) {
    const canvas = await renderCardCanvas(card, side);
    return canvasToBlob(canvas, 'image/png');
  }

  async function renderCardJpegBytes(card, side) {
    const canvas = await renderCardCanvas(card, side);
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.96);
    const buf = await blob.arrayBuffer();
    return {
      bytes: new Uint8Array(buf),
      width: canvas.width,
      height: canvas.height,
      pageW: 600,
      pageH: 960,
    };
  }

  function buildPdfFromJpegs(pages) {
    const encoder = new TextEncoder();
    const chunks = [];
    const offsets = {};
    let offset = 0;

    function pushStr(str) {
      const b = encoder.encode(str);
      chunks.push(b);
      offset += b.length;
    }

    function pushBytes(u8) {
      chunks.push(u8);
      offset += u8.length;
    }

    pushStr('%PDF-1.4\n');
    pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');

    offsets[1] = offset;
    pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    offsets[2] = offset;
    pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`);

    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const pageId = 3 + i * 3;
      const imgId = 4 + i * 3;
      const contentId = 5 + i * 3;
      const contentStream = `q ${p.pageW} 0 0 ${p.pageH} 0 0 cm /Im${i} Do Q`;

      offsets[pageId] = offset;
      pushStr(
        `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.pageW} ${p.pageH}] /Resources << /XObject << /Im${i} ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
      );

      offsets[imgId] = offset;
      pushStr(
        `${imgId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`
      );
      pushBytes(p.bytes);
      pushStr('\nendstream\nendobj\n');

      offsets[contentId] = offset;
      pushStr(
        `${contentId} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`
      );
    }

    const totalObjs = 2 + pages.length * 3;
    const xrefOffset = offset;
    pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
    for (let id = 1; id <= totalObjs; id++) {
      pushStr(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    return new Blob(chunks, { type: 'application/pdf' });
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

  // Interactive drag-to-reposition and zoom for member photos
  let activeDrag = null;

  function updateCardPhotoDom(idx, pos) {
    const ring = cardsContainer.querySelector(`.card-photo-ring[data-idx="${idx}"]`);
    if (!ring) return;
    const img = ring.querySelector('img');
    if (img) {
      img.style.objectPosition = `${pos.x}% ${pos.y}%`;
      img.style.transformOrigin = `${pos.x}% ${pos.y}%`;
      img.style.transform = `scale(${pos.zoom})`;
    }
    const slider = cardsContainer.querySelector(`.photo-zoom-slider[data-idx="${idx}"]`);
    if (slider) {
      slider.value = String(pos.zoom);
    }
  }

  cardsContainer.addEventListener('pointerdown', (e) => {
    const ring = e.target.closest('.card-photo-ring.is-draggable');
    if (!ring) return;
    const img = ring.querySelector('img');
    if (!img || !img.naturalWidth || !img.naturalHeight) return;

    const idx = Number(ring.dataset.idx);
    const card = currentCards[idx];
    if (!card) return;

    e.preventDefault();
    ring.setPointerCapture(e.pointerId);
    ring.classList.add('is-dragging');

    const pos = getPhotoPos(card._id);
    const d = ring.clientWidth || 124;
    const baseScale = Math.max(d / img.naturalWidth, d / img.naturalHeight);
    const effScale = baseScale * pos.zoom;
    const slackX = Math.max(0, img.naturalWidth * effScale - d);
    const slackY = Math.max(0, img.naturalHeight * effScale - d);

    activeDrag = {
      idx,
      cardId: card._id,
      ring,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      zoom: pos.zoom,
      slackX,
      slackY,
    };
  });

  cardsContainer.addEventListener('pointermove', (e) => {
    if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
    const dx = e.clientX - activeDrag.startX;
    const dy = e.clientY - activeDrag.startY;

    const nextX =
      activeDrag.slackX > 0.5
        ? Math.min(100, Math.max(0, activeDrag.origX - (dx / activeDrag.slackX) * 100))
        : activeDrag.origX;
    const nextY =
      activeDrag.slackY > 0.5
        ? Math.min(100, Math.max(0, activeDrag.origY - (dy / activeDrag.slackY) * 100))
        : activeDrag.origY;

    const nextPos = { x: Number(nextX.toFixed(2)), y: Number(nextY.toFixed(2)), zoom: activeDrag.zoom };
    savePhotoPos(activeDrag.cardId, nextPos);
    updateCardPhotoDom(activeDrag.idx, nextPos);
  });

  function endPhotoDrag(e) {
    if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
    activeDrag.ring.classList.remove('is-dragging');
    try {
      activeDrag.ring.releasePointerCapture(e.pointerId);
    } catch (_err) {
      // Ignore if pointer capture already released
    }
    activeDrag = null;
  }

  cardsContainer.addEventListener('pointerup', endPhotoDrag);
  cardsContainer.addEventListener('pointercancel', endPhotoDrag);

  cardsContainer.addEventListener('input', (e) => {
    const slider = e.target.closest('.photo-zoom-slider');
    if (!slider) return;
    const idx = Number(slider.dataset.idx);
    const card = currentCards[idx];
    if (!card) return;
    const pos = getPhotoPos(card._id);
    pos.zoom = Number(slider.value);
    savePhotoPos(card._id, pos);
    updateCardPhotoDom(idx, pos);
  });

  cardsContainer.addEventListener('click', async (e) => {
    const resetBtn = e.target.closest('.photo-reset-btn');
    if (resetBtn) {
      const idx = Number(resetBtn.dataset.idx);
      const card = currentCards[idx];
      if (!card) return;
      const defaultPos = { x: 50, y: 12, zoom: 1 };
      savePhotoPos(card._id, defaultPos);
      updateCardPhotoDom(idx, defaultPos);
      return;
    }

    const btn = e.target.closest('button[data-dl]');
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    const side = btn.dataset.dl;
    const card = currentCards[idx];
    if (!card) return;

    btn.disabled = true;
    const oldText = btn.textContent;
    btn.textContent = side === 'pdf' ? 'Building PDF...' : 'Rendering...';
    try {
      if (side === 'pdf') {
        const [frontPage, backPage] = await Promise.all([
          renderCardJpegBytes(card, 'front'),
          renderCardJpegBytes(card, 'back'),
        ]);
        const pdfBlob = buildPdfFromJpegs([frontPage, backPage]);
        triggerBlobDownload(pdfBlob, `${safeFileBase(card.fullName)}-id-card.pdf`);
      } else {
        const blob = await renderCardPngBlob(card, side);
        if (blob) {
          triggerBlobDownload(blob, `${safeFileBase(card.fullName)}-${side}.png`);
        }
      }
    } finally {
      btn.disabled = false;
      btn.textContent = oldText;
    }
  });

  if (downloadAllPdfBtn) {
    downloadAllPdfBtn.addEventListener('click', async () => {
      if (currentCards.length === 0) return;
      downloadAllPdfBtn.disabled = true;
      try {
        const pages = [];
        for (let i = 0; i < currentCards.length; i++) {
          const card = currentCards[i];
          downloadAllPdfBtn.textContent = `Building PDF ${i + 1}/${currentCards.length}...`;
          const [frontPage, backPage] = await Promise.all([
            renderCardJpegBytes(card, 'front'),
            renderCardJpegBytes(card, 'back'),
          ]);
          pages.push(frontPage, backPage);
        }
        const pdfBlob = buildPdfFromJpegs(pages);
        triggerBlobDownload(pdfBlob, 'wcc-member-id-cards.pdf');
      } finally {
        downloadAllPdfBtn.disabled = false;
        downloadAllPdfBtn.textContent = 'Download All PDF';
      }
    });
  }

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
