const express = require('express');
const mongoose = require('mongoose');
const QRCode = require('qrcode');
const Member = require('../models/Member');
const { requireAdmin } = require('../middleware/authMiddleware');
const {
  handleProfilePhotoUpload,
  fetchImageFromUrl,
  persistUploadedImage,
  deleteUploadedFile,
} = require('../middleware/uploadMiddleware');
const {
  generateVerificationToken,
  buildVerificationUrl,
  getStartOfToday,
  isMemberExpired,
  escapeRegex,
  validateMemberInput,
  withAllowDiskUse,
  getPhotoVersion,
  resolvePhotoPresenceMap,
  docHasPhoto,
  sendMemberPhoto,
} = require('../utils/memberHelpers');
const {
  detectColumnMapping,
  normalizeBloodGroup,
  normalizePhone,
  normalizeEmail,
  extractFirstUrl,
  formatIssueDate,
  fetchGoogleSheetCsv,
} = require('../utils/sheetParser');

const router = express.Router();

router.use(requireAdmin);

function formatAdminMember(memberDoc, photoOverride) {
  const m = memberDoc.toObject ? memberDoc.toObject() : memberDoc;
  return {
    _id: m._id,
    fullName: m.fullName,
    mobileNumber: m.mobileNumber,
    bloodGroup: m.bloodGroup,
    email: m.email,
    memberId: m.memberId,
    designation: m.designation,
    profilePhoto: photoOverride !== undefined ? photoOverride : m.profilePhoto,
    issueDate: m.issueDate,
    expiryDate: m.expiryDate,
    status: m.status,
    isExpired: isMemberExpired(m),
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

function adminPhotoUrl(memberDoc, hasPhoto) {
  if (!hasPhoto) return null;
  return `/api/admin/members/${encodeURIComponent(memberDoc._id)}/photo?v=${getPhotoVersion(memberDoc)}`;
}

async function resolveMemberPhoto(req) {
  if (req.file) {
    return persistUploadedImage(req.file);
  }
  const photoUrl = typeof req.body.profilePhotoUrl === 'string' ? req.body.profilePhotoUrl.trim() : '';
  if (!photoUrl) return null;

  const fetched = await fetchImageFromUrl(photoUrl);
  // Store fetched Drive/URL images as Data URI so they work seamlessly across local & Vercel
  return `data:${fetched.mimetype};base64,${fetched.buffer.toString('base64')}`;
}

function buildMemberFilterQuery(queryParams) {
  const search = typeof queryParams.search === 'string' ? queryParams.search.trim() : '';
  const designation =
    typeof queryParams.designation === 'string' ? queryParams.designation.trim() : '';
  const status =
    typeof queryParams.status === 'string' ? queryParams.status.trim().toLowerCase() : '';

  const query = {};
  const startOfToday = getStartOfToday();

  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    query.$or = [
      { fullName: regex },
      { memberId: regex },
      { mobileNumber: regex },
    ];
  }

  if (designation && designation !== 'all') {
    query.designation = new RegExp(`^${escapeRegex(designation)}$`, 'i');
  }

  if (status === 'active') {
    query.status = 'active';
    query.$and = [
      {
        $or: [{ expiryDate: null }, { expiryDate: { $gte: startOfToday } }],
      },
    ];
  } else if (status === 'inactive') {
    query.status = 'inactive';
  } else if (status === 'expired') {
    query.status = 'active';
    query.expiryDate = { $ne: null, $lt: startOfToday };
  }

  return query;
}

function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

// GET /api/admin/members
router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const query = buildMemberFilterQuery(req.query);

    const skip = (page - 1) * limit;

    const [total, members, designations] = await Promise.all([
      Member.countDocuments(query),
      withAllowDiskUse(
        Member.find(query)
          .select('-profilePhoto -verificationToken')
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
      ).lean(),
      Member.distinct('designation'),
    ]);

    const photoSet = await resolvePhotoPresenceMap(Member, members);

    res.json({
      members: members.map((m) => formatAdminMember(m, adminPhotoUrl(m, docHasPhoto(m, photoSet)))),
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      designations: designations.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/members
router.post('/', handleProfilePhotoUpload, async (req, res, next) => {
  let uploadedFilePath = null;

  try {
    const { errors, data } = validateMemberInput(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ error: errors[0], errors });
    }

    const [existingMemberId, existingEmail] = await Promise.all([
      Member.findOne({ memberId: data.memberId }).select('_id').lean(),
      Member.findOne({ email: data.email }).select('_id').lean(),
    ]);

    if (existingMemberId) {
      return res.status(409).json({ error: 'A member with this Member ID already exists.' });
    }

    if (existingEmail) {
      return res.status(409).json({ error: 'A member with this email address already exists.' });
    }

    let photoWarning = null;
    if (req.file || (typeof req.body.profilePhotoUrl === 'string' && req.body.profilePhotoUrl.trim())) {
      try {
        uploadedFilePath = await resolveMemberPhoto(req);
      } catch (photoErr) {
        if (req.body.ignorePhotoFetchError === 'true') {
          photoWarning = photoErr.message || 'Could not fetch Drive photo';
          uploadedFilePath = null;
        } else {
          throw photoErr;
        }
      }
    }

    const verificationToken = generateVerificationToken();

    const member = await Member.create({
      ...data,
      profilePhoto: uploadedFilePath,
      hasPhoto: Boolean(uploadedFilePath),
      verificationToken,
    });

    const verificationUrl = buildVerificationUrl(req, member.verificationToken);
    const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
      width: 500,
      margin: 2,
      errorCorrectionLevel: 'H',
    });

    return res.status(201).json({
      message: 'Member registered successfully.',
      member: formatAdminMember(member),
      verificationUrl,
      qrDataUrl,
      ...(photoWarning ? { photoWarning } : {}),
    });
  } catch (err) {
    deleteUploadedFile(uploadedFilePath);
    if (err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0];
      if (field === 'memberId') {
        return res.status(409).json({ error: 'A member with this Member ID already exists.' });
      }
      if (field === 'email') {
        return res.status(409).json({ error: 'A member with this email address already exists.' });
      }
      return res.status(409).json({ error: 'Duplicate member information detected.' });
    }
    next(err);
  }
});

// POST /api/admin/members/fetch-photo (Preview Google Drive / remote image URL)
router.post('/fetch-photo', async (req, res) => {
  try {
    const url = typeof req.body.url === 'string' ? req.body.url.trim() : '';
    const fetched = await fetchImageFromUrl(url);
    const previewDataUrl = `data:${fetched.mimetype};base64,${fetched.buffer.toString('base64')}`;
    return res.json({ previewDataUrl, mimetype: fetched.mimetype });
  } catch (err) {
    return res.status(err.status || 400).json({
      error: err.message || 'Unable to fetch image from that URL.',
    });
  }
});

// POST /api/admin/members/sheet-preview
router.post('/sheet-preview', async (req, res, next) => {
  try {
    const sheetUrl = typeof req.body.sheetUrl === 'string' ? req.body.sheetUrl.trim() : '';
    const rawPrefix = typeof req.body.idPrefix === 'string' ? req.body.idPrefix.trim().toUpperCase() : '';
    const idPrefix = /^[A-Z0-9_-]{2,20}$/.test(rawPrefix) ? rawPrefix : 'WCC-2026-';

    const csvRows = await fetchGoogleSheetCsv(sheetUrl);
    const headerRow = csvRows[0];
    const mapping = detectColumnMapping(headerRow);

    if (mapping.fullName === -1 || mapping.email === -1) {
      return res.status(400).json({
        error: 'Could not detect Full Name or Email column in this Google Sheet.',
      });
    }

    const existingDocs = await Member.find().select('email memberId').lean();
    const existingEmails = new Set(existingDocs.map((d) => String(d.email || '').toLowerCase()));
    const existingMemberIds = new Set(existingDocs.map((d) => String(d.memberId || '').toUpperCase()));

    let maxSeq = 0;
    for (const mid of existingMemberIds) {
      if (mid.startsWith(idPrefix)) {
        const numPart = mid.slice(idPrefix.length);
        if (/^\d+$/.test(numPart)) {
          maxSeq = Math.max(maxSeq, Number(numPart));
        }
      }
    }

    function nextAvailableMemberId() {
      let candidate;
      do {
        maxSeq += 1;
        candidate = `${idPrefix}${String(maxSeq).padStart(3, '0')}`;
      } while (existingMemberIds.has(candidate));
      existingMemberIds.add(candidate);
      return candidate;
    }

    const seenSheetEmails = new Set();
    const previewRows = [];

    for (let i = 1; i < csvRows.length; i++) {
      const cols = csvRows[i];
      const fullName = mapping.fullName >= 0 ? (cols[mapping.fullName] || '').trim() : '';
      const email = mapping.email >= 0 ? normalizeEmail(cols[mapping.email] || '') : '';
      const mobileNumber =
        mapping.mobileNumber >= 0 ? normalizePhone(cols[mapping.mobileNumber] || '') : '';
      const bloodGroup =
        mapping.bloodGroup >= 0 ? normalizeBloodGroup(cols[mapping.bloodGroup] || '') : '';
      const profilePhotoUrl =
        mapping.profilePhotoUrl >= 0 ? extractFirstUrl(cols[mapping.profilePhotoUrl] || '') : '';
      const rawMemberId =
        mapping.memberId >= 0 ? (cols[mapping.memberId] || '').trim().toUpperCase() : '';
      const designation =
        mapping.designation >= 0 && (cols[mapping.designation] || '').trim()
          ? (cols[mapping.designation] || '').trim()
          : 'General Member';
      const issueDate =
        mapping.issueDate >= 0 ? formatIssueDate(cols[mapping.issueDate] || '') : formatIssueDate('');
      const paymentVerification =
        mapping.paymentVerification >= 0 ? (cols[mapping.paymentVerification] || '').trim() : '';

      if (!fullName && !email && !mobileNumber) {
        continue;
      }

      let rowStatus = 'ready';
      let reason = '';
      let memberId = rawMemberId;

      if (email && existingEmails.has(email)) {
        rowStatus = 'duplicate_db';
        reason = 'Email already registered in database';
      } else if (memberId && existingMemberIds.has(memberId)) {
        rowStatus = 'duplicate_db';
        reason = 'Member ID already registered in database';
      } else if (email && seenSheetEmails.has(email)) {
        rowStatus = 'duplicate_sheet';
        reason = 'Duplicate email in sheet';
      } else {
        const provisionalId = memberId || 'WCC-TEMP-001';
        const { errors } = validateMemberInput({
          fullName,
          mobileNumber,
          bloodGroup,
          email,
          memberId: provisionalId,
          designation,
          issueDate,
          expiryDate: '2031-12-31',
          status: 'active',
        });
        if (errors.length > 0) {
          rowStatus = 'invalid';
          reason = errors[0];
        } else {
          memberId = memberId || nextAvailableMemberId();
        }
      }

      if (email) seenSheetEmails.add(email);

      previewRows.push({
        rowNumber: i + 1,
        fullName,
        mobileNumber,
        bloodGroup,
        email,
        memberId,
        designation,
        profilePhotoUrl,
        issueDate,
        expiryDate: '2031-12-31',
        paymentVerification,
        rowStatus,
        reason,
      });
    }

    const readyCount = previewRows.filter((r) => r.rowStatus === 'ready').length;
    const duplicateCount = previewRows.filter(
      (r) => r.rowStatus === 'duplicate_db' || r.rowStatus === 'duplicate_sheet'
    ).length;
    const invalidCount = previewRows.filter((r) => r.rowStatus === 'invalid').length;

    res.json({
      totalRows: previewRows.length,
      readyCount,
      duplicateCount,
      invalidCount,
      hasPaymentColumn: mapping.paymentVerification !== -1,
      rows: previewRows,
    });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }
    next(err);
  }
});

// GET /api/admin/members/export-csv
router.get('/export-csv', async (req, res, next) => {
  try {
    const query = buildMemberFilterQuery(req.query);
    const members = await withAllowDiskUse(
      Member.find(query).select('-profilePhoto').sort({ createdAt: -1 })
    ).lean();
    const photoSet = await resolvePhotoPresenceMap(Member, members);

    const header = [
      'Full Name',
      'Member ID',
      'Designation',
      'Blood Group',
      'Phone Number',
      'Email',
      'Issue Date',
      'Expiry Date',
      'Status',
      'Verification URL',
      'Has Photo',
    ];

    const lines = [header.map(escapeCsvCell).join(',')];

    for (const m of members) {
      const verificationUrl = buildVerificationUrl(req, m.verificationToken);
      const issueDate = m.issueDate ? new Date(m.issueDate).toISOString().slice(0, 10) : '';
      const expiryDate = m.expiryDate ? new Date(m.expiryDate).toISOString().slice(0, 10) : '';
      const effectiveStatus = m.status === 'inactive' ? 'inactive' : isMemberExpired(m) ? 'expired' : 'active';

      lines.push(
        [
          m.fullName,
          m.memberId,
          m.designation,
          m.bloodGroup,
          m.mobileNumber,
          m.email,
          issueDate,
          expiryDate,
          effectiveStatus,
          verificationUrl,
          docHasPhoto(m, photoSet) ? 'Yes' : 'No',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="wcc-members.csv"');
    res.send(csvContent);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/members/id-card-batch
router.get('/id-card-batch', async (req, res, next) => {
  try {
    const singleId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    let members;

    if (singleId) {
      if (!mongoose.isValidObjectId(singleId)) {
        return res.status(404).json({ error: 'Member not found.' });
      }
      const doc = await Member.findById(singleId).select('-profilePhoto').lean();
      if (!doc) {
        return res.status(404).json({ error: 'Member not found.' });
      }
      members = [doc];
    } else {
      const query = buildMemberFilterQuery(req.query);
      members = await withAllowDiskUse(
        Member.find(query).select('-profilePhoto').sort({ createdAt: -1 })
      ).lean();
    }

    const photoSet = await resolvePhotoPresenceMap(Member, members);

    const cards = await Promise.all(
      members.map(async (m) => {
        const verificationUrl = buildVerificationUrl(req, m.verificationToken);
        const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
          width: 480,
          margin: 1,
          errorCorrectionLevel: 'H',
          color: {
            dark: '#06452F',
            light: '#FFFFFF',
          },
        });
        return {
          ...formatAdminMember(m, adminPhotoUrl(m, docHasPhoto(m, photoSet))),
          verificationUrl,
          qrDataUrl,
        };
      })
    );

    res.json({ total: cards.length, cards });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/members/:id/photo
router.get('/:id/photo', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).end();
    }

    const member = await Member.findById(req.params.id).select('profilePhoto').lean();
    if (!member) {
      return res.status(404).end();
    }

    return sendMemberPhoto(req, res, member.profilePhoto, 'private, max-age=86400');
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/members/:id
router.get('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const member = await Member.findById(req.params.id).select('-profilePhoto').lean();
    if (!member) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const photoSet = await resolvePhotoPresenceMap(Member, [member]);
    const verificationUrl = buildVerificationUrl(req, member.verificationToken);
    const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
      width: 500,
      margin: 2,
      errorCorrectionLevel: 'H',
    });

    res.json({
      member: formatAdminMember(member, adminPhotoUrl(member, docHasPhoto(member, photoSet))),
      verificationUrl,
      qrDataUrl,
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/members/:id
router.put('/:id', handleProfilePhotoUpload, async (req, res, next) => {
  let newUploadedPhoto = null;

  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const member = await Member.findById(req.params.id);
    if (!member) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    // Support quick status-only updates (Activate / Deactivate button)
    const bodyKeys = Object.keys(req.body || {});
    if (!req.file && bodyKeys.length === 1 && bodyKeys[0] === 'status') {
      const nextStatus = typeof req.body.status === 'string' ? req.body.status.trim().toLowerCase() : '';
      if (!['active', 'inactive'].includes(nextStatus)) {
        return res.status(400).json({ error: 'Status must be active or inactive.' });
      }
      member.status = nextStatus;
      await member.save();
      return res.json({
        message: `Membership ${nextStatus === 'active' ? 'activated' : 'deactivated'} successfully.`,
        member: formatAdminMember(member),
      });
    }

    const { errors, data } = validateMemberInput(req.body);
    if (errors.length > 0) {
      return res.status(400).json({ error: errors[0], errors });
    }

    const [duplicateMemberId, duplicateEmail] = await Promise.all([
      Member.findOne({ memberId: data.memberId, _id: { $ne: member._id } }).select('_id').lean(),
      Member.findOne({ email: data.email, _id: { $ne: member._id } }).select('_id').lean(),
    ]);

    if (duplicateMemberId) {
      return res.status(409).json({ error: 'Another member already uses this Member ID.' });
    }

    if (duplicateEmail) {
      return res.status(409).json({ error: 'Another member already uses this email address.' });
    }

    const previousPhoto = member.profilePhoto;

    if (req.file || (typeof req.body.profilePhotoUrl === 'string' && req.body.profilePhotoUrl.trim())) {
      newUploadedPhoto = await resolveMemberPhoto(req);
    }

    member.fullName = data.fullName;
    member.mobileNumber = data.mobileNumber;
    member.bloodGroup = data.bloodGroup;
    member.email = data.email;
    member.memberId = data.memberId;
    member.designation = data.designation;
    member.status = data.status;
    member.issueDate = data.issueDate;
    member.expiryDate = data.expiryDate;

    if (newUploadedPhoto) {
      member.profilePhoto = newUploadedPhoto;
    } else if (req.body.removePhoto === 'true') {
      member.profilePhoto = null;
    }
    member.hasPhoto = Boolean(member.profilePhoto);

    await member.save();

    if ((newUploadedPhoto || req.body.removePhoto === 'true') && previousPhoto) {
      deleteUploadedFile(previousPhoto);
    }

    const verificationUrl = buildVerificationUrl(req, member.verificationToken);
    const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
      width: 500,
      margin: 2,
      errorCorrectionLevel: 'H',
    });

    res.json({
      message: 'Member updated successfully.',
      member: formatAdminMember(member),
      verificationUrl,
      qrDataUrl,
    });
  } catch (err) {
    deleteUploadedFile(newUploadedPhoto);
    if (err.code === 11000) {
      return res.status(409).json({ error: 'Duplicate Member ID or email address.' });
    }
    next(err);
  }
});

// DELETE /api/admin/members/:id
router.delete('/:id', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const member = await Member.findByIdAndDelete(req.params.id);
    if (!member) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    if (member.profilePhoto) {
      deleteUploadedFile(member.profilePhoto);
    }

    res.json({ message: 'Member deleted successfully.' });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/members/:id/qrcode
router.get('/:id/qrcode', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const member = await Member.findById(req.params.id)
      .select('fullName memberId verificationToken')
      .lean();

    if (!member) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const verificationUrl = buildVerificationUrl(req, member.verificationToken);

    if (req.query.format === 'png') {
      const pngBuffer = await QRCode.toBuffer(verificationUrl, {
        type: 'png',
        width: 800,
        margin: 2,
        errorCorrectionLevel: 'H',
        color: {
          dark: '#06452F',
          light: '#FFFFFF',
        },
      });

      const rawName = (member.fullName || member.memberId || 'member').trim();
      const cleanName =
        rawName
          .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
          .replace(/\s+/g, ' ')
          .trim() || 'member';
      const asciiFallback =
        cleanName.replace(/[^\x20-\x7E]/g, '').replace(/"/g, '').trim() || 'member';

      res.setHeader('Content-Type', 'image/png');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${asciiFallback}-qr.png"; filename*=UTF-8''${encodeURIComponent(`${cleanName}-qr.png`)}`
      );
      return res.send(pngBuffer);
    }

    const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
      width: 600,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#06452F',
        light: '#FFFFFF',
      },
    });

    res.json({
      memberId: member.memberId,
      fullName: member.fullName,
      verificationUrl,
      qrDataUrl,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/members/:id/regenerate-qr
router.post('/:id/regenerate-qr', async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    const member = await Member.findById(req.params.id);
    if (!member) {
      return res.status(404).json({ error: 'Member not found.' });
    }

    member.verificationToken = generateVerificationToken();
    await member.save();

    const verificationUrl = buildVerificationUrl(req, member.verificationToken);
    const qrDataUrl = await QRCode.toDataURL(verificationUrl, {
      width: 600,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#06452F',
        light: '#FFFFFF',
      },
    });

    res.json({
      message: 'QR code regenerated. The previous QR code is no longer valid.',
      memberId: member.memberId,
      verificationUrl,
      qrDataUrl,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
