import React, { useState } from 'react';
import {
  FINAL_PAGE_W_IN,
  FINAL_PAGE_H_IN,
  FINAL_MARKER_SIZE_IN,
  FINAL_BUBBLE_DIAM_IN,
  FINAL_ID_BOX,
  FINAL_ID_FIRST_Y_IN,
  FINAL_ID_PITCH_Y_IN,
  FINAL_NUM_COLS,
  FINAL_ROWS_PER_COL,
  FINAL_COL_WIDTH_IN,
  FINAL_ANS_TOP_IN,
  FINAL_ANS_HEIGHT_IN,
  FINAL_ANS_FIRST_Y_IN,
  FINAL_ANS_PITCH_Y_IN,
  getFinalColLeftIn,
  getFinalIdBubbleCenterIn,
  getFinalAnsBubbleCenterIn
} from '../utils/finalExamLayout';

export default function PrintSheet({ isFinalMode = false }) {
  const [levelType, setLevelType] = useState('standard'); // 'standard' (L1, L2, L4) or 'solfege' (L3)

  const standardAnswers = ['A', 'B', 'C', 'D', 'E', 'F', 'G', '#', 'b'];
  const solfegeAnswers = ['d', 'r', 'm', 'f', 's', 'l', 't', '', ''];
  const finalSolfegeAnswers = ['d', 'r', 'm', 'f', 's', 'l', 't'];

  const answers = levelType === 'standard' ? standardAnswers : solfegeAnswers;
  const finalAnswers = levelType === 'standard' ? standardAnswers : finalSolfegeAnswers;

  const handlePrint = () => {
    window.print();
  };

  if (isFinalMode) {
    return (
      <div className="print-sheet-container final-print-container">
        {/* Override @page orientation to Landscape ONLY in Final Mode */}
        <style>{`
          @media print {
            @page {
              size: letter landscape !important;
              margin: 0 !important;
            }
          }
        `}</style>

        <div className="print-controls">
          <h3>Print Final Exam Sheets (100 Questions)</h3>
          <p>
            Single-page <strong>Landscape Letter (11" × 8.5")</strong> bubble sheet for the 100-question Final Exam.
            Print at <strong>100% / Actual Size</strong> in Landscape orientation.
          </p>
          <div className="control-group">
            <label className="radio-label">
              <input
                type="radio"
                name="levelType"
                value="standard"
                checked={levelType === 'standard'}
                onChange={() => setLevelType('standard')}
              />
              <span>Levels 1, 2, 4 (Standard: A, B, C, D, E, F, G, #, b)</span>
            </label>
            <label className="radio-label">
              <input
                type="radio"
                name="levelType"
                value="solfege"
                checked={levelType === 'solfege'}
                onChange={() => setLevelType('solfege')}
              />
              <span>Level 3 (Solfège: d, r, m, f, s, l, t)</span>
            </label>
          </div>
          <button onClick={handlePrint} className="btn btn-primary btn-print">
            🖨️ Print Final Exam Sheet (Landscape)
          </button>
        </div>

        <div className="sheet-preview-box final-preview-box">
          <div
            className="print-page final-print-page"
            style={{
              width: `${FINAL_PAGE_W_IN}in`,
              height: `${FINAL_PAGE_H_IN}in`
            }}
          >
            {/* 4 Corner Fiducial Markers (0.4in x 0.4in) */}
            <div className="marker tl" style={{ width: `${FINAL_MARKER_SIZE_IN}in`, height: `${FINAL_MARKER_SIZE_IN}in` }} />
            <div className="marker tr" style={{ width: `${FINAL_MARKER_SIZE_IN}in`, height: `${FINAL_MARKER_SIZE_IN}in` }} />
            <div className="marker bl" style={{ width: `${FINAL_MARKER_SIZE_IN}in`, height: `${FINAL_MARKER_SIZE_IN}in` }} />
            <div className="marker br" style={{ width: `${FINAL_MARKER_SIZE_IN}in`, height: `${FINAL_MARKER_SIZE_IN}in` }} />

            {/* Left Header & Name Block */}
            <div className="final-header-block">
              <div className="final-title">THEORY FINAL EXAM</div>
              <div className="final-subtitle">
                {levelType === 'standard'
                  ? 'LEVELS 1, 2, 4 — NOTE IDENTIFICATION (100 QUESTIONS)'
                  : 'LEVEL 3 — SOLFÈGE IDENTIFICATION (100 QUESTIONS)'}
              </div>
              <div className="final-name-line">
                <span>NAME:</span>
                <span className="final-name-underline" />
              </div>
              <div className="final-instructions">
                Fill bubbles completely with dark pencil.{' '}
                {levelType === 'standard'
                  ? 'For sharps/flats, bubble BOTH the note letter and # or b.'
                  : 'Bubble one solfège syllable (d–t) per question.'}
              </div>
            </div>

            {/* Right Student ID Block (Horizontal: 6 rows = 6 digits, 10 cols = 0..9) */}
            <div
              className="final-id-box"
              style={{
                left: `${FINAL_ID_BOX.leftIn}in`,
                top: `${FINAL_ID_BOX.topIn}in`,
                width: `${FINAL_ID_BOX.widthIn}in`,
                height: `${FINAL_ID_BOX.heightIn}in`
              }}
            >
              <div className="final-id-title">STUDENT ID (6 DIGITS — 1 ROW PER DIGIT)</div>
            </div>

            {[...Array(6)].map((_, digitIdx) => {
              const rowY = FINAL_ID_FIRST_Y_IN + digitIdx * FINAL_ID_PITCH_Y_IN;
              return (
                <React.Fragment key={`id-row-${digitIdx}`}>
                  <div
                    className="final-id-row-label"
                    style={{
                      left: `${FINAL_ID_BOX.leftIn + 0.12}in`,
                      top: `${rowY}in`
                    }}
                  >
                    D{digitIdx + 1}
                  </div>
                  <div
                    className="final-id-write-box"
                    style={{
                      left: `${FINAL_ID_BOX.leftIn + 0.44}in`,
                      top: `${rowY}in`
                    }}
                  />
                  {[...Array(10)].map((__, num) => {
                    const { x, y } = getFinalIdBubbleCenterIn(digitIdx, num);
                    return (
                      <div
                        key={`id-${digitIdx}-${num}`}
                        className="final-bubble"
                        style={{
                          left: `${x}in`,
                          top: `${y}in`,
                          width: `${FINAL_BUBBLE_DIAM_IN}in`,
                          height: `${FINAL_BUBBLE_DIAM_IN}in`
                        }}
                      >
                        {num}
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            })}

            {/* 4 Answer Column Frames + Column Headers + 5-row Divider Guides */}
            {[...Array(FINAL_NUM_COLS)].map((_, colGroup) => {
              const colLeft = getFinalColLeftIn(colGroup);
              return (
                <React.Fragment key={`col-frame-${colGroup}`}>
                  <div
                    className="final-col-box"
                    style={{
                      left: `${colLeft}in`,
                      top: `${FINAL_ANS_TOP_IN}in`,
                      width: `${FINAL_COL_WIDTH_IN}in`,
                      height: `${FINAL_ANS_HEIGHT_IN}in`
                    }}
                  />

                  {/* Column Header Labels */}
                  <div
                    className="final-col-q-hdr"
                    style={{
                      left: `${colLeft + 0.04}in`,
                      top: `${FINAL_ANS_TOP_IN + 0.12}in`
                    }}
                  >
                    #
                  </div>
                  {finalAnswers.map((label, ansIdx) => {
                    const { x } = getFinalAnsBubbleCenterIn(colGroup * FINAL_ROWS_PER_COL, ansIdx);
                    return (
                      <div
                        key={`hdr-${colGroup}-${ansIdx}`}
                        className="final-col-hdr-label"
                        style={{
                          left: `${x}in`,
                          top: `${FINAL_ANS_TOP_IN + 0.12}in`
                        }}
                      >
                        {label}
                      </div>
                    );
                  })}

                  {/* Subtle horizontal guide line after every 5th question */}
                  {[4, 9, 14, 19].map((rowAfter) => {
                    const lineY = FINAL_ANS_FIRST_Y_IN + rowAfter * FINAL_ANS_PITCH_Y_IN + FINAL_ANS_PITCH_Y_IN / 2;
                    return (
                      <div
                        key={`div-${colGroup}-${rowAfter}`}
                        className="final-row-divider"
                        style={{
                          left: `${colLeft + 0.04}in`,
                          top: `${lineY}in`,
                          width: `${FINAL_COL_WIDTH_IN - 0.08}in`
                        }}
                      />
                    );
                  })}
                </React.Fragment>
              );
            })}

            {/* All 100 Question Numbers and Bubbles at Exact Inch Coordinates */}
            {[...Array(FINAL_NUM_COLS * FINAL_ROWS_PER_COL)].map((_, qIdx) => {
              const colGroup = Math.floor(qIdx / FINAL_ROWS_PER_COL);
              const row = qIdx % FINAL_ROWS_PER_COL;
              const colLeft = getFinalColLeftIn(colGroup);
              const rowY = FINAL_ANS_FIRST_Y_IN + row * FINAL_ANS_PITCH_Y_IN;

              return (
                <React.Fragment key={`q-${qIdx}`}>
                  <div
                    className="final-q-num"
                    style={{
                      left: `${colLeft + 0.03}in`,
                      top: `${rowY}in`
                    }}
                  >
                    {qIdx + 1}.
                  </div>
                  {finalAnswers.map((ans, ansIdx) => {
                    const { x, y } = getFinalAnsBubbleCenterIn(qIdx, ansIdx);
                    return (
                      <div
                        key={`q-${qIdx}-a-${ansIdx}`}
                        className="final-bubble"
                        style={{
                          left: `${x}in`,
                          top: `${y}in`,
                          width: `${FINAL_BUBBLE_DIAM_IN}in`,
                          height: `${FINAL_BUBBLE_DIAM_IN}in`
                        }}
                      >
                        {ans}
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="print-sheet-container">
      <div className="print-controls">
        <h3>Print Answer Sheets</h3>
        <p>Select the level type to generate the correct sheet format. Print on standard Letter size paper.</p>
        <div className="control-group">
          <label className="radio-label">
            <input 
              type="radio" 
              name="levelType" 
              value="standard" 
              checked={levelType === 'standard'} 
              onChange={() => setLevelType('standard')} 
            />
            <span>Levels 1, 2, 4 (Standard: A, B, C, D, E, F, G, #, b)</span>
          </label>
          <label className="radio-label">
            <input 
              type="radio" 
              name="levelType" 
              value="solfege" 
              checked={levelType === 'solfege'} 
              onChange={() => setLevelType('solfege')} 
            />
            <span>Level 3 (Solfège: d, r, m, f, s, l, t)</span>
          </label>
        </div>
        <button onClick={handlePrint} className="btn btn-primary btn-print">
          Print Sheet
        </button>
      </div>

      <div className="sheet-preview-box">
        {/* The actual sheet to be printed */}
        <div className="print-page">
          {/* Fiducial Corners */}
          <div className="marker tl"></div>
          <div className="marker tr"></div>
          <div className="marker bl"></div>
          <div className="marker br"></div>

          <h1>Theory of the Day</h1>

          {/* Student ID Block */}
          <div className="id-section">
            <div className="id-title">STUDENT ID</div>
            <div className="id-grid">
              {[...Array(6)].map((_, col) => (
                <div key={col} className="id-col">
                  <div className="write-box"></div>
                  {[...Array(10)].map((_, num) => (
                    <div key={num} className="bubble">
                      {num}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Answer Block */}
          <div className="questions-section">
            <div className="q-title">
              ANSWERS {levelType === 'standard' ? '(LEVELS 1, 2, 4)' : '(LEVEL 3)'}
            </div>
            {[...Array(6)].map((_, rowIdx) => (
              <div key={rowIdx} className="row">
                <div className="q-num">{rowIdx + 1}.</div>
                {answers.map((ans, ansIdx) => (
                  <div key={ansIdx} className="bubble">
                    {ans}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
