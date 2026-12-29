/**
 * Client-side Google Sheets REST API v4 Integration
 * Using direct HTTPS requests with client-side Service Account Auth (via Web Crypto)
 */

import { getServiceAccountToken } from './googleAuth';

const API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

// Extract Google Spreadsheet ID from a full Google Sheets URL if pasted
export function sanitizeSpreadsheetId(id) {
  if (!id) return '';
  const trimmed = id.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

// Helper to format Date object to YYYY-MM-DD
export function formatDate(date) {
  if (isNaN(date.getTime())) return '';
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

// Robust, timezone-safe date parser to handle "8/18", "8/18/2026", "2026-08-18" without offsets
export function parseFlexDate(cellVal) {
  if (!cellVal) return null;
  const str = String(cellVal).trim();
  
  // 1. Try ISO format (YYYY-MM-DD)
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const parts = str.split('-');
    return new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
  }
  
  // 2. Try MM/DD/YYYY or MM/DD format
  const slashMatch = str.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (slashMatch) {
    const month = parseInt(slashMatch[1], 10) - 1;
    const day = parseInt(slashMatch[2], 10);
    let year = new Date().getFullYear();
    if (slashMatch[3]) {
      let y = parseInt(slashMatch[3], 10);
      if (y < 100) y += 2000;
      year = y;
    }
    return new Date(year, month, day);
  }
  
  // 3. Fallback to standard JS Date parsing
  const d = new Date(str);
  if (!isNaN(d.getTime())) {
    return d;
  }
  return null;
}

// Robust response parser to handle HTML errors gracefully
async function handleResponse(response, defaultMsg) {
  const text = await response.text();
  
  if (response.ok) {
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error(`Successfully connected, but failed to parse response: ${e.message}`);
    }
  } else {
    try {
      const err = JSON.parse(text);
      throw new Error(err.error?.message || `${defaultMsg} (Status ${response.status})`);
    } catch (e) {
      console.error('Raw Google API error response:', text);
      
      if (response.status === 401 || text.includes('signin') || text.includes('login')) {
        throw new Error('Authentication expired or invalid. Check your Google Service Account config.');
      }
      
      if (response.status === 403) {
        throw new Error('Access Forbidden: Verify the spreadsheet has been shared with dbtod-278@schoolspreadsheetstuff.iam.gserviceaccount.com as an Editor.');
      }
      
      if (response.status === 404) {
        throw new Error('Spreadsheet not found. Please verify the Spreadsheet ID in your Settings is correct.');
      }
      
      throw new Error(`Google API Connection Error (Status ${response.status}): Verify your Spreadsheet ID and account access.`);
    }
  }
}

// In-memory cache structures
let rosterCache = {
  spreadsheetId: null,
  rows: null,
  timestamp: 0
};

const answerKeyCache = {}; // key: `${cleanId}_Lvl${level}_${todayStr}`

let finalAnswerKeyCache = {
  spreadsheetId: null,
  keysByLevel: null,
  timestamp: 0
};

export function clearSheetsCache() {
  rosterCache = { spreadsheetId: null, rows: null, timestamp: 0 };
  finalAnswerKeyCache = { spreadsheetId: null, keysByLevel: null, timestamp: 0 };
  for (const k in answerKeyCache) {
    delete answerKeyCache[k];
  }
  console.log("OMR Sheets Cache cleared.");
}

// 1. Fetch Roster values via client-side service account auth with caching
export async function fetchRoster(spreadsheetId, forceRefresh = false) {
  const cleanId = sanitizeSpreadsheetId(spreadsheetId);
  if (!cleanId) return [];

  const now = Date.now();
  // Return cached roster if fresh within 30 minutes and not force-refreshed
  if (!forceRefresh && rosterCache.rows && rosterCache.spreadsheetId === cleanId && (now - rosterCache.timestamp < 30 * 60 * 1000)) {
    return rosterCache.rows;
  }

  const token = await getServiceAccountToken();
  const url = `${API_BASE}/${cleanId}/values/Roster!A:E?valueRenderOption=FORMATTED_VALUE`;
  const response = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });

  const data = await handleResponse(response, 'Failed to fetch Roster sheet values');
  const rows = data.values || [];

  if (rows.length > 0) {
    rosterCache = {
      spreadsheetId: cleanId,
      rows: rows,
      timestamp: now
    };
    console.log(`OMR Roster cached: ${rows.length > 1 ? rows.length - 1 : 0} student(s) loaded.`);
  }

  return rows;
}

// 2. Fetch Daily Answer Key for specific Level via client-side service account auth with caching
export async function fetchAnswerKey(spreadsheetId, level, forceRefresh = false) {
  const cleanId = sanitizeSpreadsheetId(spreadsheetId);
  if (!cleanId) return [];

  const todayStr = formatDate(new Date());
  const cacheKey = `${cleanId}_Lvl${level}_${todayStr}`;
  const now = Date.now();

  // Return cached answer key if fresh within 30 minutes and not force-refreshed
  if (!forceRefresh && answerKeyCache[cacheKey] && (now - answerKeyCache[cacheKey].timestamp < 30 * 60 * 1000)) {
    return answerKeyCache[cacheKey].rows;
  }

  const token = await getServiceAccountToken();
  const tabName = `Lvl${level}`;
  const url = `${API_BASE}/${cleanId}/values/${tabName}!A:G?valueRenderOption=FORMATTED_VALUE`;
  const response = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });

  const data = await handleResponse(response, `Failed to fetch answer keys for ${tabName}`);
  const rows = data.values || [];

  if (rows.length > 0) {
    answerKeyCache[cacheKey] = {
      rows: rows,
      timestamp: now
    };
    console.log(`OMR Answer key cached for ${tabName}.`);
  }

  return rows;
}

// Normalize an answer cell from the spreadsheet (handles Unicode sharp/flat & full solfege names)
function normalizeAnswerValue(rawVal, isSolfege = false) {
  if (rawVal === undefined || rawVal === null) return '';
  let str = String(rawVal)
    .trim()
    .toLowerCase()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/\s+/g, '');

  if (isSolfege) {
    const solfegeAliases = {
      do: 'd',
      re: 'r',
      mi: 'm',
      fa: 'f',
      sol: 's',
      so: 's',
      la: 'l',
      ti: 't'
    };
    if (solfegeAliases[str]) {
      return solfegeAliases[str];
    }
  }
  return str;
}

// Detect if a row looks like a header row rather than actual music answers
function isHeaderRow(row) {
  if (!row || row.length === 0) return false;
  const noteOrSolfegePattern = /^([a-g][#b]?|[drmfslt]|do|re|mi|fa|sol|so|la|ti)$/i;
  let nonEmptyCount = 0;
  let nonAnswerCount = 0;
  for (let i = 0; i < Math.min(4, row.length); i++) {
    const val = String(row[i] ?? '').trim().replace(/♯/g, '#').replace(/♭/g, 'b');
    if (!val) continue;
    nonEmptyCount++;
    if (!noteOrSolfegePattern.test(val)) {
      nonAnswerCount++;
    }
  }
  return nonEmptyCount > 0 && nonAnswerCount === nonEmptyCount;
}

// 2b. Fetch Final Exam 100-question answer keys from "exam questions" tab (Cols H=L1, I=L2, J=L3, K=L4)
export async function fetchFinalAnswerKeys(spreadsheetId, forceRefresh = false) {
  const cleanId = sanitizeSpreadsheetId(spreadsheetId);
  if (!cleanId) return null;

  const now = Date.now();
  if (
    !forceRefresh &&
    finalAnswerKeyCache.keysByLevel &&
    finalAnswerKeyCache.spreadsheetId === cleanId &&
    (now - finalAnswerKeyCache.timestamp < 30 * 60 * 1000)
  ) {
    return finalAnswerKeyCache.keysByLevel;
  }

  const token = await getServiceAccountToken();

  // Discover exact tab title (handles casing, trailing spaces, underscores, or slight naming differences)
  let targetTabName = 'Exam Questions';
  try {
    const metaUrl = `${API_BASE}/${cleanId}?fields=sheets.properties.title`;
    const metaRes = await fetch(metaUrl, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    if (metaRes.ok) {
      const metaData = await metaRes.json();
      const titles = (metaData.sheets || []).map(s => s.properties?.title).filter(Boolean);
      const norm = (s) => s.toLowerCase().replace(/[\s_-]+/g, '');
      const exactMatch =
        titles.find(t => norm(t) === 'examquestions') ||
        titles.find(t => t.toLowerCase().includes('exam') && t.toLowerCase().includes('question')) ||
        titles.find(t => t.toLowerCase().includes('exam')) ||
        titles.find(t => t.toLowerCase().includes('final'));

      if (exactMatch) {
        targetTabName = exactMatch;
        console.log(`OMR Final Exam: Matched spreadsheet tab "${targetTabName}".`);
      } else {
        throw new Error(
          `Tab "Exam Questions" not found in this spreadsheet. Available tabs: ${titles.join(', ')}`
        );
      }
    }
  } catch (metaErr) {
    if (metaErr.message?.includes('Available tabs:')) {
      throw metaErr;
    }
    console.warn('OMR Final Exam: Could not list sheet tabs, falling back to "Exam Questions":', metaErr);
  }

  const escapedTab = targetTabName.replace(/'/g, "''");
  const range = encodeURIComponent(`'${escapedTab}'!H:K`);
  const url = `${API_BASE}/${cleanId}/values/${range}?valueRenderOption=FORMATTED_VALUE`;
  const response = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${token}`
    }
  });

  const data = await handleResponse(response, `Failed to fetch Final Exam answer keys from "${targetTabName}" tab`);
  const rows = data.values || [];

  const startIdx = (rows.length > 0 && isHeaderRow(rows[0])) ? 1 : 0;
  const keysByLevel = { 1: [], 2: [], 3: [], 4: [] };

  for (let q = 0; q < 100; q++) {
    const row = rows[startIdx + q] || [];
    keysByLevel[1].push(normalizeAnswerValue(row[0], false)); // Column H
    keysByLevel[2].push(normalizeAnswerValue(row[1], false)); // Column I
    keysByLevel[3].push(normalizeAnswerValue(row[2], true));  // Column J (Solfège)
    keysByLevel[4].push(normalizeAnswerValue(row[3], false)); // Column K
  }

  finalAnswerKeyCache = {
    spreadsheetId: cleanId,
    keysByLevel,
    timestamp: now
  };
  console.log(`OMR Final Exam answer keys cached (startRow=${startIdx + 1}, L1..L4 loaded).`);
  return keysByLevel;
}

// Preload helper to fetch Roster and Answer Keys concurrently in the background
export async function preloadRosterAndKeys(spreadsheetId, isFinalMode = false) {
  const cleanId = sanitizeSpreadsheetId(spreadsheetId);
  if (!cleanId) return;
  try {
    if (isFinalMode) {
      console.log("OMR: Preloading Roster and Final Exam Answer Keys in background...");
      await Promise.allSettled([
        fetchRoster(cleanId),
        fetchFinalAnswerKeys(cleanId)
      ]);
      console.log("OMR: Final Exam preloading complete!");
    } else {
      console.log("OMR: Preloading Roster and Answer Keys in background...");
      await Promise.allSettled([
        fetchRoster(cleanId),
        fetchAnswerKey(cleanId, 1),
        fetchAnswerKey(cleanId, 2),
        fetchAnswerKey(cleanId, 3),
        fetchAnswerKey(cleanId, 4)
      ]);
      console.log("OMR: Preloading complete! Scanning will be instant.");
    }
  } catch (err) {
    console.warn("OMR: Preload warning (non-fatal):", err);
  }
}

// 3. Log score. Creates tab automatically if it is missing.
export async function logPerfectScore(spreadsheetId, scoreData) {
  const cleanId = sanitizeSpreadsheetId(spreadsheetId);
  const token = await getServiceAccountToken();
  const range = "'Perfect Scores'!A:E";
  const url = `${API_BASE}/${cleanId}/values/${range}:append?valueInputOption=USER_ENTERED`;
  
  const payload = {
    values: [
      [
        new Date().toISOString(),
        scoreData.studentId,
        scoreData.name,
        `Level ${scoreData.level}`,
        scoreData.score
      ]
    ]
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (response.ok) {
      return await handleResponse(response, 'Failed to log score');
    }

    const text = await response.text();
    let isRangeError = false;
    try {
      const err = JSON.parse(text);
      if (err.error?.message?.includes("range")) {
        isRangeError = true;
      }
    } catch (e) {
      if (text.includes("range")) {
        isRangeError = true;
      }
    }

    if (response.status === 400 && isRangeError) {
      console.log("Perfect Scores tab missing. Attempting to create...");
      await createPerfectScoresTab(cleanId, token);
      
      const retryResponse = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      return await handleResponse(retryResponse, 'Failed to append score after creating tab');
    } else {
      const mockResponse = {
        ok: false,
        status: response.status,
        text: async () => text
      };
      return await handleResponse(mockResponse, 'Failed to log score');
    }
  } catch (e) {
    console.error('Logging failed:', e);
    throw e;
  }
}

// 3b. Log Final Exam score (every score, placed in Column F of "Perfect Scores" tab)
export async function logFinalScore(spreadsheetId, scoreData) {
  const cleanId = sanitizeSpreadsheetId(spreadsheetId);
  const token = await getServiceAccountToken();
  const range = "'Perfect Scores'!A:F";
  const url = `${API_BASE}/${cleanId}/values/${range}:append?valueInputOption=USER_ENTERED`;

  const payload = {
    values: [
      [
        new Date().toISOString(),
        scoreData.studentId,
        scoreData.name,
        `Level ${scoreData.level}`,
        '', // Keep Column E blank for daily Theory of the Day scores
        scoreData.score
      ]
    ]
  };

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (response.ok) {
      return await handleResponse(response, 'Failed to log Final Exam score');
    }

    const text = await response.text();
    let isRangeError = false;
    try {
      const err = JSON.parse(text);
      if (err.error?.message?.includes("range")) {
        isRangeError = true;
      }
    } catch (e) {
      if (text.includes("range")) {
        isRangeError = true;
      }
    }

    if (response.status === 400 && isRangeError) {
      console.log("Perfect Scores tab missing. Attempting to create...");
      await createPerfectScoresTab(cleanId, token);

      const retryResponse = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      return await handleResponse(retryResponse, 'Failed to append Final Exam score after creating tab');
    } else {
      const mockResponse = {
        ok: false,
        status: response.status,
        text: async () => text
      };
      return await handleResponse(mockResponse, 'Failed to log Final Exam score');
    }
  } catch (e) {
    console.error('Final Exam logging failed:', e);
    throw e;
  }
}

// Helper to create "Perfect Scores" sheet and write header
async function createPerfectScoresTab(spreadsheetId, token) {
  const createUrl = `${API_BASE}/${spreadsheetId}:batchUpdate`;
  const createPayload = {
    requests: [
      {
        addSheet: {
          properties: {
            title: "Perfect Scores"
          }
        }
      }
    ]
  };

  const createRes = await fetch(createUrl, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(createPayload)
  });

  await handleResponse(createRes, 'Failed to create "Perfect Scores" tab');

  const headerUrl = `${API_BASE}/${spreadsheetId}/values/'Perfect Scores'!A1:F1?valueInputOption=USER_ENTERED`;
  const headerPayload = {
    values: [
      ["Timestamp", "Student ID", "Student Name", "Level", "Score", "Final Exam"]
    ]
  };

  const headerRes = await fetch(headerUrl, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(headerPayload)
  });

  await handleResponse(headerRes, 'Failed to write headers to "Perfect Scores" tab');
}
