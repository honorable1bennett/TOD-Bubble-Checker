/**
 * Shared exact physical layout constants for Final Exam Mode (100 questions, Landscape Letter).
 * Both PrintSheet.jsx and KioskScanner.jsx import from this single source of truth so
 * printed bubble positions and OMR sampling coordinates match to the pixel.
 */

export const FINAL_PAGE_W_IN = 10.0;
export const FINAL_PAGE_H_IN = 7.5;

// Warped canvas resolution: 160 px per inch exact (4:3 aspect ratio)
export const FINAL_PX_PER_IN = 160;
export const FINAL_WARP_W = FINAL_PAGE_W_IN * FINAL_PX_PER_IN; // 1600
export const FINAL_WARP_H = FINAL_PAGE_H_IN * FINAL_PX_PER_IN; // 1200

// Corner fiducial markers (0.4in x 0.4in in all 4 corners of the 10in x 7.5in page)
export const FINAL_MARKER_SIZE_IN = 0.4;
export const FINAL_MARKER_CENTER_OFFSET_IN = FINAL_MARKER_SIZE_IN / 2; // 0.20in

// Distance between marker centers (used for HUD aspect ratio matching)
export const FINAL_MARKER_SPAN_W_IN = FINAL_PAGE_W_IN - FINAL_MARKER_SIZE_IN; // 9.60in
export const FINAL_MARKER_SPAN_H_IN = FINAL_PAGE_H_IN - FINAL_MARKER_SIZE_IN; // 7.10in
export const FINAL_SHEET_ASPECT_RATIO = FINAL_MARKER_SPAN_W_IN / FINAL_MARKER_SPAN_H_IN; // ~1.3521

// Bubble dimensions
export const FINAL_BUBBLE_DIAM_IN = 0.15; // 3.81 mm (~24 px in warped space)

// Student ID Grid (Horizontal: 6 rows = 6 digits, 10 columns = 0..9)
export const FINAL_ID_BOX = {
  leftIn: 4.95,
  topIn: 0.06,
  widthIn: 4.50,
  heightIn: 1.38
};

export const FINAL_ID_FIRST_X_IN = 6.38;
export const FINAL_ID_PITCH_X_IN = 0.30; // 10 bubbles: 6.38 -> 9.08in
export const FINAL_ID_FIRST_Y_IN = 0.32;
export const FINAL_ID_PITCH_Y_IN = 0.20; // 6 rows: 0.32 -> 1.32in

export function getFinalIdBubbleCenterIn(digitIdx, num) {
  return {
    x: FINAL_ID_FIRST_X_IN + num * FINAL_ID_PITCH_X_IN,
    y: FINAL_ID_FIRST_Y_IN + digitIdx * FINAL_ID_PITCH_Y_IN
  };
}

// 100-Question Answer Grid (4 columns x 25 rows)
export const FINAL_NUM_COLS = 4;
export const FINAL_ROWS_PER_COL = 25;
export const FINAL_TOTAL_QUESTIONS = FINAL_NUM_COLS * FINAL_ROWS_PER_COL; // 100

export const FINAL_COL_LEFT_START_IN = 0.15;
export const FINAL_COL_WIDTH_IN = 2.32;
export const FINAL_COL_GAP_IN = 0.14;
export const FINAL_COL_STEP_IN = FINAL_COL_WIDTH_IN + FINAL_COL_GAP_IN; // 2.46in

export const FINAL_ANS_TOP_IN = 1.52;
export const FINAL_ANS_HEIGHT_IN = 5.52; // ends at 7.04in (clear of bottom markers at 7.10in)

export const FINAL_ANS_FIRST_X_OFFSET_IN = 0.48; // relative to column box left
export const FINAL_ANS_PITCH_X_IN = 0.215;       // 9 bubbles: +0.48 -> +2.20in (inside 2.32in)
export const FINAL_ANS_FIRST_Y_IN = 1.84;
export const FINAL_ANS_PITCH_Y_IN = 0.21;        // 25 rows: 1.84 -> 6.88in

export function getFinalColLeftIn(colGroup) {
  return FINAL_COL_LEFT_START_IN + colGroup * FINAL_COL_STEP_IN;
}

export function getFinalAnsBubbleCenterIn(qIdx, ansIdx) {
  const colGroup = Math.floor(qIdx / FINAL_ROWS_PER_COL);
  const row = qIdx % FINAL_ROWS_PER_COL;
  const colLeft = getFinalColLeftIn(colGroup);
  return {
    x: colLeft + FINAL_ANS_FIRST_X_OFFSET_IN + ansIdx * FINAL_ANS_PITCH_X_IN,
    y: FINAL_ANS_FIRST_Y_IN + row * FINAL_ANS_PITCH_Y_IN
  };
}

// Helper to convert inches to warped canvas pixel coordinates
export function inToWarpPx(inches) {
  return inches * FINAL_PX_PER_IN;
}

// Check URL query string for ?Finalmode=true (case-insensitive)
export function detectFinalModeFromUrl() {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  for (const [key, val] of params.entries()) {
    if (key.toLowerCase() === 'finalmode') {
      return val.toLowerCase() === 'true' || val === '1';
    }
  }
  return false;
}
