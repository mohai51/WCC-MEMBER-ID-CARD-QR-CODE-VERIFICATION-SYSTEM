const { BLOOD_GROUPS } = require('../models/Member');

function extractGoogleSheetInfo(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    const err = new Error('Please paste a Google Sheet link.');
    err.status = 400;
    throw err;
  }

  const trimmed = rawUrl.trim();
  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch (_err) {
    const err = new Error('Invalid Google Sheet URL.');
    err.status = 400;
    throw err;
  }

  if (parsed.hostname.toLowerCase() !== 'docs.google.com') {
    const err = new Error('Please paste a valid Google Sheets URL (docs.google.com/spreadsheets/...).');
    err.status = 400;
    throw err;
  }

  const match = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(parsed.pathname);
  if (!match) {
    const err = new Error('Could not find a Spreadsheet ID in this Google Sheet URL.');
    err.status = 400;
    throw err;
  }

  const spreadsheetId = match[1];
  let gid = parsed.searchParams.get('gid');
  if (!gid && parsed.hash) {
    const hashMatch = /gid=(\d+)/.exec(parsed.hash);
    if (hashMatch) gid = hashMatch[1];
  }

  const exportUrl = new URL(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/export`);
  exportUrl.searchParams.set('format', 'csv');
  if (gid) {
    exportUrl.searchParams.set('gid', gid);
  }

  return { spreadsheetId, gid, exportUrl: exportUrl.toString() };
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let val = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        val += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        val += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(val);
      val = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      row.push(val);
      rows.push(row);
      row = [];
      val = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(val);
      rows.push(row);
      row = [];
      val = '';
    } else {
      val += ch;
    }
  }

  if (val.length > 0 || row.length > 0) {
    row.push(val);
    rows.push(row);
  }

  return rows;
}

function findColumnIndex(headers, matchers) {
  for (const matcher of matchers) {
    const idx = headers.findIndex((h) => matcher(h));
    if (idx !== -1) return idx;
  }
  return -1;
}

function detectColumnMapping(rawHeaders) {
  const headers = rawHeaders.map((h) => String(h || '').toLowerCase().replace(/\s+/g, ' ').trim());

  return {
    fullName: findColumnIndex(headers, [
      (h) => h.includes('পূর্ণ নাম') || h.includes('full name'),
      (h) => h === 'name' || h.includes('নাম'),
    ]),
    mobileNumber: findColumnIndex(headers, [
      (h) => h.includes('মোবাইল নম্বর') || h.includes('mobile number'),
      (h) => (h.includes('mobile') || h.includes('phone') || h.includes('মোবাইল')) && !h.includes('পেমেন্ট') && !h.includes('payment'),
    ]),
    email: findColumnIndex(headers, [
      (h) => h.includes('ই-মেইল') || h.includes('ইমেইল') || h.includes('gmail') || h.includes('email'),
    ]),
    bloodGroup: findColumnIndex(headers, [
      (h) => h.includes('রক্তের গ্রুপ') || h.includes('blood group') || h.includes('blood'),
    ]),
    profilePhotoUrl: findColumnIndex(headers, [
      (h) => (h.includes('ছবি আপলোড') || h.includes('photo') || h.includes('picture')) && !h.includes('বেতন') && !h.includes('আইডি কার্ড') && !h.includes('id card') && !h.includes('student'),
      (h) => h.includes('ছবি') || h.includes('image'),
    ]),
    memberId: findColumnIndex(headers, [
      (h) => h.includes('member id') || h === 'id' || h.includes('মেম্বার আইডি'),
    ]),
    designation: findColumnIndex(headers, [
      (h) => h.includes('designation') || h.includes('পদবী') || h.includes('role'),
    ]),
    issueDate: findColumnIndex(headers, [
      (h) => h.includes('issue date'),
      (h) => h === 'timestamp' || h.includes('তারিখ'),
    ]),
    paymentVerification: findColumnIndex(headers, [
      (h) => h.includes('payment verification') || h.includes('verification'),
    ]),
  };
}

function normalizeBloodGroup(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '').replace(/[()]/g, '');
  if (BLOOD_GROUPS.includes(cleaned)) return cleaned;
  return '';
}

function normalizePhone(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, '').trim();
}

function normalizeEmail(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/\s+/g, '')
    .trim()
    .toLowerCase()
    .replace(/@gmail$/i, '@gmail.com');
}

function extractFirstUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const parts = raw
    .split(/[\s,]+/)
    .map((p) => p.trim())
    .filter((p) => /^https?:\/\//i.test(p));
  return parts[0] || '';
}

function formatIssueDate(raw) {
  const todayIso = new Date().toISOString().slice(0, 10);
  if (!raw || typeof raw !== 'string') return todayIso;
  const trimmed = raw.trim();
  if (!trimmed) return todayIso;

  // DD/MM/YYYY [HH:mm:ss] (Google Forms default in Bangladesh)
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(trimmed);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    const yyyy = dmy[3];
    const dt = new Date(Date.UTC(Number(yyyy), Number(mm) - 1, Number(dd)));
    if (!Number.isNaN(dt.getTime())) {
      return `${yyyy}-${mm}-${dd}`;
    }
  }

  // YYYY-MM-DD
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;

  return todayIso;
}

async function fetchGoogleSheetCsv(sheetUrl) {
  const { spreadsheetId, gid, exportUrl } = extractGoogleSheetInfo(sheetUrl);
  const gvizUrl = new URL(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq`);
  gvizUrl.searchParams.set('tqx', 'out:csv');
  if (gid) gvizUrl.searchParams.set('gid', gid);

  const timeoutMs = process.env.VERCEL ? 8000 : 25000;
  const candidates = [exportUrl, gvizUrl.toString()];

  let lastErrMsg = '';
  for (const targetUrl of candidates) {
    try {
      const res = await fetch(targetUrl, {
        redirect: 'follow',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/csv,text/plain,*/*;q=0.8',
        },
      });

      if (!res.ok) {
        lastErrMsg = `HTTP ${res.status}`;
        continue;
      }

      const contentType = res.headers.get('content-type') || '';
      const text = await res.text();

      if (contentType.includes('text/html') || text.trim().startsWith('<!DOCTYPE html')) {
        const err = new Error(
          'Google Sheet returned a sign-in/HTML page instead of CSV. Set sharing to "Anyone with the link" (Viewer).'
        );
        err.status = 400;
        throw err;
      }

      const rows = parseCsv(text);
      if (rows.length < 2) {
        const err = new Error('The Google Sheet has no member rows.');
        err.status = 400;
        throw err;
      }

      return rows;
    } catch (err) {
      if (err.status) throw err;
      lastErrMsg = err.name === 'TimeoutError' ? 'Request timed out' : err.message;
    }
  }

  const err = new Error(
    `Could not fetch Google Sheet (${lastErrMsg || 'network error'}). Make sure sharing is set to "Anyone with the link" (Viewer).`
  );
  err.status = 400;
  throw err;
}

module.exports = {
  extractGoogleSheetInfo,
  parseCsv,
  detectColumnMapping,
  normalizeBloodGroup,
  normalizePhone,
  normalizeEmail,
  extractFirstUrl,
  formatIssueDate,
  fetchGoogleSheetCsv,
};
