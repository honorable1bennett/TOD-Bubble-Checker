import React, { useState, useEffect, useRef } from 'react';
import {
  fetchRoster,
  fetchAnswerKey,
  fetchFinalAnswerKeys,
  logPerfectScore,
  logFinalScore,
  formatDate,
  parseFlexDate,
  preloadRosterAndKeys
} from '../utils/sheetsApi';
import {
  FINAL_PAGE_W_IN,
  FINAL_PAGE_H_IN,
  FINAL_WARP_W,
  FINAL_WARP_H,
  FINAL_MARKER_CENTER_OFFSET_IN,
  FINAL_SHEET_ASPECT_RATIO,
  FINAL_TOTAL_QUESTIONS,
  getFinalIdBubbleCenterIn,
  getFinalAnsBubbleCenterIn,
  inToWarpPx
} from '../utils/finalExamLayout';

// Web Audio API Sound generator
function playTone(type) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    
    osc.connect(gain);
    gain.connect(ctx.destination);
    
    if (type === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      osc.start();
      
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.12); // E5
      gain.gain.setValueAtTime(0.1, ctx.currentTime + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
      osc.stop(ctx.currentTime + 0.4);
    } else if (type === 'try-again') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(329.63, ctx.currentTime); // E4
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      osc.start();
      
      gain.gain.setValueAtTime(0, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.15, ctx.currentTime + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.stop(ctx.currentTime + 0.3);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(150, ctx.currentTime);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      osc.start();
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
      osc.stop(ctx.currentTime + 0.35);
    }
  } catch (err) {
    console.error('Audio tone error:', err);
  }
}

const ConfettiEffect = () => {
  const pieces = [];
  const colors = ['#FF1744', '#FF9100', '#00E676', '#2979FF', '#D500F9', '#FFEA00', '#00E5FF'];
  
  for (let i = 0; i < 60; i++) {
    const left = Math.random() * 100;
    const delay = Math.random() * 0.8;
    const duration = 1.2 + Math.random() * 1.0;
    const color = colors[Math.floor(Math.random() * colors.length)];
    const width = 6 + Math.round(Math.random() * 4);
    const height = 12 + Math.round(Math.random() * 6);
    
    pieces.push(
      <div 
        key={i} 
        className="confetti-piece" 
        style={{
          left: `${left}%`,
          animationDelay: `${delay}s`,
          animationDuration: `${duration}s`,
          backgroundColor: color,
          width: `${width}px`,
          height: `${height}px`,
        }}
      />
    );
  }
  return <div className="confetti-container">{pieces}</div>;
};

export default function KioskScanner({ settings, onSaveSettings, setIsLocked, setActiveTab, isFinalMode = false }) {
  const [cvLoaded, setCvLoaded] = useState(false);
  const [scanState, setScanState] = useState('SCANNING'); // SCANNING, PROCESSING, SUCCESS, TRY_AGAIN, ERROR
  const [scanResult, setScanResult] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [debugClickCoord, setDebugClickCoord] = useState(null);
  const [toastMsg, setToastMsg] = useState(null);
  const [hudActive, setHudActive] = useState(true);
  const [streamDimensions, setStreamDimensions] = useState(
    isFinalMode ? { width: 1920, height: 1080 } : { width: 1280, height: 720 }
  );
  const [tryAgainBanner, setTryAgainBanner] = useState(null);

  // References
  const videoRef = useRef(null);
  const canvasRef = useRef(null); // Overlay canvas
  const warpedCanvasRef = useRef(null);
  const fileInputRef = useRef(null);
  const streamRef = useRef(null);
  const processIntervalRef = useRef(null);
  const lastScanTimeRef = useRef(0);
  const lastScanSuccessRef = useRef(false);
  const lastFinalLoggedRef = useRef({ studentId: null, timestamp: 0 });
  const tryAgainTimerRef = useRef(null);
  const startingRef = useRef(false);

  // Offscreen canvas for frame capture (avoids CV lags)
  const offscreenCanvasRef = useRef(null);

  const warpW = isFinalMode ? FINAL_WARP_W : 750;
  const warpH = isFinalMode ? FINAL_WARP_H : 1000;

  // Preload Roster and Answer Keys when Spreadsheet ID is set
  useEffect(() => {
    if (settings.spreadsheetId) {
      preloadRosterAndKeys(settings.spreadsheetId, isFinalMode);
    }
  }, [settings.spreadsheetId, isFinalMode]);

  // Monitor OpenCV.js loading
  useEffect(() => {
    const checkCv = () => {
      if (window.cv && window.cv.Mat) {
        setCvLoaded(true);
      } else {
        setTimeout(checkCv, 500);
      }
    };
    checkCv();
    
    // Create offscreen canvas on mount
    offscreenCanvasRef.current = document.createElement('canvas');

    return () => {
      clearInterval(processIntervalRef.current);
      if (tryAgainTimerRef.current) clearTimeout(tryAgainTimerRef.current);
    };
  }, []);

  // Initialize and maintain camera stream continuously (avoid stopping on scan state changes)
  useEffect(() => {
    if (cvLoaded) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [cvLoaded, settings.cameraId]);

  const handleWarpedCanvasClick = (e) => {
    if (!warpedCanvasRef.current) return;
    const rect = warpedCanvasRef.current.getBoundingClientRect();
    
    // Calculate coordinates mapped to the warped canvas resolution
    const canvasX = e.clientX - rect.left;
    const canvasY = e.clientY - rect.top;
    
    const x = Math.round((canvasX / rect.width) * warpW);
    const y = Math.round((canvasY / rect.height) * warpH);
    
    setDebugClickCoord({ x, y });
    
    // Copy coordinates to clipboard
    try {
      navigator.clipboard.writeText(`X = ${x}, Y = ${y}`);
    } catch (err) {
      console.warn('Clipboard write failed:', err);
    }
  };

  const startCamera = async () => {
    // Guard against concurrent overlapping startups
    if (startingRef.current) return;

    // Avoid restarting if camera is already running the requested device
    if (streamRef.current) {
      const activeTrack = streamRef.current.getVideoTracks()[0];
      if (activeTrack && activeTrack.readyState === 'live') {
        const currentDeviceId = activeTrack.getSettings().deviceId;
        if (settings.cameraId === currentDeviceId || (!settings.cameraId && currentDeviceId)) {
          startProcessingLoop();
          return;
        }
      }
      stopCamera();
    }

    startingRef.current = true;
    setCameraError(null);
    try {
      const constraints = {
        video: {
          deviceId: settings.cameraId ? { ideal: settings.cameraId } : undefined,
          facingMode: settings.cameraId ? undefined : { ideal: 'environment' },
          width: { ideal: isFinalMode ? 1920 : 1280 },
          height: { ideal: isFinalMode ? 1080 : 720 }
        }
      };
      
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        streamRef.current = stream;

        // Query active track to set actual camera dimensions
        const track = stream.getVideoTracks()[0];
        if (track) {
          const trackSettings = track.getSettings();
          if (trackSettings.width && trackSettings.height) {
            setStreamDimensions({ width: trackSettings.width, height: trackSettings.height });
          }
        }
        
        // Explicitly trigger play to override browser autoplay restrictions (crucial for macOS/iOS)
        try {
          await videoRef.current.play();
        } catch (playErr) {
          console.warn('Video play triggered exception, checking play state:', playErr);
        }
        
        setCameraActive(true);
        startProcessingLoop();
      }
    } catch (err) {
      console.error('Webcam initialization failed:', err);
      setCameraError('Unable to access webcam. Please check your camera selection and permissions.');
    } finally {
      startingRef.current = false;
    }
  };

  const stopCamera = () => {
    clearInterval(processIntervalRef.current);
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const startProcessingLoop = () => {
    clearInterval(processIntervalRef.current);
    processIntervalRef.current = setInterval(() => {
      if (scanState === 'SCANNING') {
        processVideoFrame();
      }
    }, 400);
  };

  const processVideoFrame = () => {
    const cv = window.cv;
    const video = videoRef.current;
    const overlayCanvas = canvasRef.current;
    const offscreenCanvas = offscreenCanvasRef.current;
    
    if (!video || !overlayCanvas || !offscreenCanvas || video.readyState !== video.HAVE_ENOUGH_DATA) return;

    const width = video.videoWidth;
    const height = video.videoHeight;

    // Align offscreen processing canvas to raw unrotated video size
    offscreenCanvas.width = width;
    offscreenCanvas.height = height;

    const offscreenCtx = offscreenCanvas.getContext('2d');
    
    // Draw current stream frame onto hidden offscreen canvas
    offscreenCtx.drawImage(video, 0, 0, width, height);

    let rawSrc = null;
    let rotatedSrc = null;
    let src = null;
    let gray = null;
    let thresh = null;
    let contours = null;
    let hierarchy = null;

    try {
      // 1. Read OMR frame from offscreen canvas
      rawSrc = cv.imread(offscreenCanvas);
      
      // Perform physical matrix rotation if settings specify
      const rotation = parseInt(settings.cameraRotation, 10) || 0;
      if (rotation === 90) {
        rotatedSrc = new cv.Mat();
        cv.rotate(rawSrc, rotatedSrc, cv.ROTATE_90_CLOCKWISE);
        src = rotatedSrc;
      } else if (rotation === 180) {
        rotatedSrc = new cv.Mat();
        cv.rotate(rawSrc, rotatedSrc, cv.ROTATE_180);
        src = rotatedSrc;
      } else if (rotation === 270) {
        rotatedSrc = new cv.Mat();
        cv.rotate(rawSrc, rotatedSrc, cv.ROTATE_90_COUNTERCLOCKWISE);
        src = rotatedSrc;
      } else {
        src = rawSrc;
      }

      // Establish target coordinate boundaries based on rotated matrix size
      const frameWidth = src.cols;
      const frameHeight = src.rows;

      // Align overlay canvas dimension to rotated output size
      overlayCanvas.width = frameWidth;
      overlayCanvas.height = frameHeight;

      const displayW = overlayCanvas.clientWidth || frameWidth;
      const drawScale = frameWidth / displayW;

      const ctx = overlayCanvas.getContext('2d');
      ctx.clearRect(0, 0, frameWidth, frameHeight);

      gray = new cv.Mat();
      cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

      thresh = new cv.Mat();
      cv.adaptiveThreshold(gray, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 29, 4);

      contours = new cv.MatVector();
      hierarchy = new cv.Mat();
      cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

      const fiducialCandidates = [];
      const frameAreaScale = Math.max(1, (frameWidth * frameHeight) / (1280 * 720));
      const minFiducialArea = 50;
      const maxFiducialArea = Math.round(16000 * frameAreaScale);

      for (let i = 0; i < contours.size(); i++) {
        const contour = contours.get(i);
        const area = cv.contourArea(contour);
        
        if (area > minFiducialArea && area < maxFiducialArea) {
          const rect = cv.boundingRect(contour);
          const aspectRatio = rect.width / rect.height;
          
          if (aspectRatio >= 0.65 && aspectRatio <= 1.5) {
            const approx = new cv.Mat();
            cv.approxPolyDP(contour, approx, 0.04 * cv.arcLength(contour, true), true);
            
            if (approx.rows >= 4 && approx.rows <= 8) {
              fiducialCandidates.push({
                x: rect.x + rect.width / 2,
                y: rect.y + rect.height / 2,
                w: rect.width,
                h: rect.height
              });
            }
            approx.delete();
          }
        }
        contour.delete();
      }

      const centerX = frameWidth / 2;
      const centerY = frameHeight / 2;
      const isVertical = frameWidth < frameHeight;
      
      let guideHalfW, guideYTop, guideYBottom;

      if (isFinalMode) {
        // Landscape Final Exam sheet marker-center aspect ratio (9.60 / 7.10 = 1.352)
        if (isVertical) {
          const targetW = Math.round(frameWidth * 0.85);
          const targetH = Math.round(targetW / FINAL_SHEET_ASPECT_RATIO);
          guideHalfW = Math.round(targetW / 2);
          guideYTop = Math.round(centerY - targetH / 2);
          guideYBottom = Math.round(centerY + targetH / 2);
        } else {
          let targetH = Math.round(frameHeight * 0.78);
          let targetW = Math.round(targetH * FINAL_SHEET_ASPECT_RATIO);
          if (targetW > frameWidth * 0.88) {
            targetW = Math.round(frameWidth * 0.88);
            targetH = Math.round(targetW / FINAL_SHEET_ASPECT_RATIO);
          }
          guideHalfW = Math.round(targetW / 2);
          guideYTop = Math.round(centerY - targetH / 2);
          guideYBottom = Math.round(centerY + targetH / 2);
        }
      } else {
        // Standard portrait sheet visual aspect ratio (460 / 576 = 0.7986)
        const sheetAspectRatio = 460 / 576;

        if (isVertical) {
          const targetW = Math.round(frameWidth * 0.80);
          guideHalfW = Math.round(targetW / 2);
          const targetH = Math.round(targetW / sheetAspectRatio);
          guideYTop = Math.round(centerY - targetH / 2);
          guideYBottom = Math.round(centerY + targetH / 2);
        } else {
          const targetH = 576;
          const targetW = 460;
          guideHalfW = Math.round(targetW / 2);
          guideYTop = Math.round(centerY - targetH / 2);
          guideYBottom = Math.round(centerY + targetH / 2);
        }
      }

      // Tolerance in pixels around each guide center
      const searchRadius = isFinalMode
        ? Math.round(Math.min(frameWidth, frameHeight) * 0.16)
        : 115;

      const guides = [
        { name: 'tl', cx: centerX - guideHalfW, cy: guideYTop },
        { name: 'tr', cx: centerX + guideHalfW, cy: guideYTop },
        { name: 'bl', cx: centerX - guideHalfW, cy: guideYBottom },
        { name: 'br', cx: centerX + guideHalfW, cy: guideYBottom }
      ];

      // Match detected fiducials to target guides (ensuring unique 1-to-1 matching)
      const matchedPoints = {};
      const usedFiducials = new Set();
      for (const guide of guides) {
        let closest = null;
        let minDist = searchRadius;
        for (const cand of fiducialCandidates) {
          if (usedFiducials.has(cand)) continue;
          const dist = Math.hypot(cand.x - guide.cx, cand.y - guide.cy);
          if (dist < minDist) {
            minDist = dist;
            closest = cand;
          }
        }
        if (closest) {
          usedFiducials.add(closest);
          matchedPoints[guide.name] = { x: closest.x, y: closest.y };
        }
      }

      // Draw HUD alignment targets (squares) on overlay canvas
      for (const guide of guides) {
        const isMatched = !!matchedPoints[guide.name];
        ctx.strokeStyle = isMatched ? '#00E676' : 'rgba(255, 255, 255, 0.3)';
        ctx.lineWidth = (isMatched ? 4 : 2) * drawScale;

        // Draw square target box centered at guide coordinate
        const boxSize = 52 * drawScale;
        ctx.strokeRect(guide.cx - boxSize / 2, guide.cy - boxSize / 2, boxSize, boxSize);

        // Draw target center dot
        ctx.beginPath();
        ctx.arc(guide.cx, guide.cy, 5 * drawScale, 0, 2 * Math.PI);
        ctx.fillStyle = isMatched ? '#00E676' : 'rgba(255, 255, 255, 0.2)';
        ctx.fill();
      }

      const matchedCount = Object.keys(matchedPoints).length;

      if (matchedCount === 4) {
        if (hudActive) setHudActive(false);

        // Draw connection guidelines
        ctx.strokeStyle = 'rgba(0, 230, 118, 0.35)';
        ctx.lineWidth = 2 * drawScale;
        ctx.beginPath();
        ctx.moveTo(matchedPoints.tl.x, matchedPoints.tl.y);
        ctx.lineTo(matchedPoints.tr.x, matchedPoints.tr.y);
        ctx.lineTo(matchedPoints.br.x, matchedPoints.br.y);
        ctx.lineTo(matchedPoints.bl.x, matchedPoints.bl.y);
        ctx.closePath();
        ctx.stroke();

        const now = Date.now();
        const minCooldown = isFinalMode
          ? (lastScanSuccessRef.current ? 3200 : 1200)
          : (lastScanSuccessRef.current ? 2200 : 900);
        if (now - lastScanTimeRef.current > minCooldown) {
          const sortedPoints = {
            tl: matchedPoints.tl,
            tr: matchedPoints.tr,
            bl: matchedPoints.bl,
            br: matchedPoints.br
          };
          if (isFinalMode) {
            warpAndReadFinalSheet(src, sortedPoints, overlayCanvas);
          } else {
            warpAndReadSheet(src, thresh, sortedPoints, overlayCanvas);
          }
        }
      } else {
        if (!hudActive) setHudActive(true);
      }
    } catch (e) {
      console.error('Frame processing error:', e);
    } finally {
      if (rawSrc) rawSrc.delete();
      if (rotatedSrc) rotatedSrc.delete();
      if (gray) gray.delete();
      if (thresh) thresh.delete();
      if (contours) contours.delete();
      if (hierarchy) hierarchy.delete();
    }
  };

  const sortFiducials = (points) => {
    const sorted = [...points].sort((a, b) => a.y - b.y);
    const topTwo = sorted.slice(0, 2).sort((a, b) => a.x - b.x);
    const bottomTwo = sorted.slice(2, 4).sort((a, b) => a.x - b.x);
    return {
      tl: topTwo[0],
      tr: topTwo[1],
  bl: bottomTwo[0],
      br: bottomTwo[1]
    };
  };

  const renderWarpedDebug = (srcMat, M, debugDrawings, targetW = 750, targetH = 1000, circleRadius = 9) => {
    const cv = window.cv;
    const warpedCanvas = warpedCanvasRef.current;
    if (!warpedCanvas) return;

    try {
      warpedCanvas.width = targetW;
      warpedCanvas.height = targetH;
      let warpedColor = new cv.Mat();
      cv.warpPerspective(srcMat, warpedColor, M, new cv.Size(targetW, targetH));
      cv.imshow(warpedCanvas, warpedColor);
      warpedColor.delete();

      // Calculate dynamic display scale to keep circles readable on small viewports
      const displayW = warpedCanvas.clientWidth || targetW;
      const warpedScale = targetW / displayW;

      // Overlay debug circles
      const warpedCtx = warpedCanvas.getContext('2d');
      debugDrawings.forEach(d => {
        warpedCtx.beginPath();
        warpedCtx.arc(d.x, d.y, circleRadius * (isFinalMode ? 1 : warpedScale), 0, 2 * Math.PI);
        if (d.filled) {
          warpedCtx.fillStyle = 'rgba(0, 230, 118, 0.55)';
          warpedCtx.fill();
          warpedCtx.strokeStyle = '#00E676';
        } else {
          warpedCtx.strokeStyle = 'rgba(255, 23, 68, 0.4)';
        }
        warpedCtx.lineWidth = Math.max(1.5, 1.5 * (isFinalMode ? 1 : warpedScale));
        warpedCtx.stroke();
      });
    } catch (e) {
      console.error('Debug render failure:', e);
    }
  };

  // Handle photo upload / static image scan in Final Mode (great for phone photos or flatbed scans)
  const handleFinalPhotoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file || !window.cv || !window.cv.Mat) return;
    e.target.value = '';

    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const cv = window.cv;
        const tempCanvas = document.createElement('canvas');
        const maxDim = 2400;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        tempCanvas.width = Math.round(img.width * scale);
        tempCanvas.height = Math.round(img.height * scale);
        const tCtx = tempCanvas.getContext('2d');
        tCtx.drawImage(img, 0, 0, tempCanvas.width, tempCanvas.height);

        let src = null;
        let gray = null;
        let thresh = null;
        let contours = null;
        let hierarchy = null;

        try {
          src = cv.imread(tempCanvas);
          gray = new cv.Mat();
          cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
          thresh = new cv.Mat();
          cv.adaptiveThreshold(gray, thresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 4);

          contours = new cv.MatVector();
          hierarchy = new cv.Mat();
          cv.findContours(thresh, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

          const w = src.cols;
          const h = src.rows;
          const areaScale = Math.max(1, (w * h) / (1280 * 720));
          const candidates = [];

          for (let i = 0; i < contours.size(); i++) {
            const cnt = contours.get(i);
            const area = cv.contourArea(cnt);
            if (area > 60 * areaScale && area < 25000 * areaScale) {
              const rect = cv.boundingRect(cnt);
              const ar = rect.width / rect.height;
              if (ar >= 0.65 && ar <= 1.5) {
                const approx = new cv.Mat();
                cv.approxPolyDP(cnt, approx, 0.04 * cv.arcLength(cnt, true), true);
                if (approx.rows >= 4 && approx.rows <= 8) {
                  candidates.push({
                    x: rect.x + rect.width / 2,
                    y: rect.y + rect.height / 2
                  });
                }
                approx.delete();
              }
            }
            cnt.delete();
          }

          // Pick the 4 corner markers closest to each image corner
          const targets = {
            tl: { x: 0, y: 0 },
            tr: { x: w, y: 0 },
            bl: { x: 0, y: h },
            br: { x: w, y: h }
          };
          const picked = {};
          const used = new Set();
          for (const key of ['tl', 'tr', 'bl', 'br']) {
            let best = null;
            let bestDist = Infinity;
            for (const cand of candidates) {
              if (used.has(cand)) continue;
              const d = Math.hypot(cand.x - targets[key].x, cand.y - targets[key].y);
              if (d < bestDist) {
                bestDist = d;
                best = cand;
              }
            }
            if (best) {
              used.add(best);
              picked[key] = best;
            }
          }

          if (Object.keys(picked).length === 4) {
            warpAndReadFinalSheet(src, picked, canvasRef.current);
          } else {
            setToastMsg('Could not detect all 4 black corner markers in the uploaded photo.');
            setTimeout(() => setToastMsg(null), 3500);
          }
        } catch (err) {
          console.error('Photo scan error:', err);
          setToastMsg('Failed to process uploaded photo.');
          setTimeout(() => setToastMsg(null), 3500);
        } finally {
          if (src) src.delete();
          if (gray) gray.delete();
          if (thresh) thresh.delete();
          if (contours) contours.delete();
          if (hierarchy) hierarchy.delete();
        }
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };

  // Final Mode OMR reader: 1600x1200 landscape warp, horizontal 6x10 Student ID, 100 questions (4 cols x 25 rows)
  const warpAndReadFinalSheet = (srcMat, corners, overlayCanvas) => {
    const cv = window.cv;
    const warpedCanvas = warpedCanvasRef.current;

    let srcTri = null;
    let dstTri = null;
    let M = null;
    let warpedColor = null;
    let warpedGray = null;
    let warpedThresh = null;
    const debugDrawings = [];

    const offX = settings.gridOffsetX ?? 0;
    const offY = settings.gridOffsetY ?? 0;

    try {
      const { tl, tr, bl, br } = corners;
      const mOff = inToWarpPx(FINAL_MARKER_CENTER_OFFSET_IN); // 32px
      const mRight = FINAL_WARP_W - mOff; // 1568px
      const mBottom = FINAL_WARP_H - mOff; // 1168px

      srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y]);
      dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [mOff, mOff, mRight, mOff, mRight, mBottom, mOff, mBottom]);

      M = cv.getPerspectiveTransform(srcTri, dstTri);
      warpedColor = new cv.Mat();
      cv.warpPerspective(srcMat, warpedColor, M, new cv.Size(FINAL_WARP_W, FINAL_WARP_H));

      warpedGray = new cv.Mat();
      cv.cvtColor(warpedColor, warpedGray, cv.COLOR_RGBA2GRAY);

      warpedThresh = new cv.Mat();
      cv.adaptiveThreshold(warpedGray, warpedThresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 4);

      // Collect physical bubble contours for gentle local snapping (compensates for minor paper curl)
      let tempContours = new cv.MatVector();
      let tempHierarchy = new cv.Mat();
      cv.findContours(warpedThresh, tempContours, tempHierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

      const detectedBubbles = [];
      for (let i = 0; i < tempContours.size(); i++) {
        const cnt = tempContours.get(i);
        const area = cv.contourArea(cnt);
        if (area > 120 && area < 950) {
          const rect = cv.boundingRect(cnt);
          const ar = rect.width / rect.height;
          if (ar >= 0.7 && ar <= 1.4) {
            detectedBubbles.push({
              cx: rect.x + rect.width / 2,
              cy: rect.y + rect.height / 2
            });
          }
        }
        cnt.delete();
      }
      tempContours.delete();
      tempHierarchy.delete();

      const snapLocal = (expectedX, expectedY, maxDist = 10, usedBubbles = null) => {
        let closest = null;
        let minDist = maxDist;
        for (const b of detectedBubbles) {
          if (usedBubbles && usedBubbles.has(b)) continue;
          const dist = Math.hypot(b.cx - expectedX, b.cy - expectedY);
          if (dist < minDist) {
            minDist = dist;
            closest = b;
          }
        }
        if (closest) {
          if (usedBubbles) usedBubbles.add(closest);
          return { x: Math.round(closest.cx), y: Math.round(closest.cy) };
        }
        return { x: Math.round(expectedX), y: Math.round(expectedY) };
      };

      // 1. Read Horizontal 6-digit Student ID (6 rows x 10 columns)
      const idGrid = [];
      const usedIdBubbles = new Set();

      for (let digitIdx = 0; digitIdx < 6; digitIdx++) {
        const rowFills = [];
        for (let num = 0; num < 10; num++) {
          const posIn = getFinalIdBubbleCenterIn(digitIdx, num);
          const expectedX = inToWarpPx(posIn.x) + offX;
          const expectedY = inToWarpPx(posIn.y) + offY;
          const { x, y } = snapLocal(expectedX, expectedY, 10, usedIdBubbles);
          const meanVal = getBubbleMeanBrightness(warpedGray, x, y, 6);
          rowFills.push({ num, mean: meanVal, x, y });
        }

        rowFills.sort((a, b) => a.mean - b.mean);
        const darkest = rowFills[0];
        const secondDarkest = rowFills[1];

        const isRowValid = (darkest.mean < 195 && (secondDarkest.mean - darkest.mean > 25));
        const selectedDigit = isRowValid ? darkest.num : '?';
        idGrid.push(selectedDigit);

        for (let num = 0; num < 10; num++) {
          const isSelected = (num === selectedDigit && selectedDigit !== '?');
          const cell = rowFills.find(item => item.num === num);
          if (cell) {
            debugDrawings.push({ x: cell.x, y: cell.y, filled: isSelected });
          }
        }
      }

      const questionMarkCount = idGrid.filter(ch => ch === '?').length;
      if (questionMarkCount > 1) {
        console.log("Final OMR: Sheet detected, but Student ID is incomplete or faint. Scanned ID:", idGrid.join(''));
        if (overlayCanvas) {
          const ctx = overlayCanvas.getContext('2d');
          const displayW = overlayCanvas.clientWidth || overlayCanvas.width;
          const drawScale = overlayCanvas.width / displayW;
          ctx.fillStyle = '#FF9100';
          ctx.font = `bold ${Math.round(20 * drawScale)}px Outfit, sans-serif`;
          ctx.textAlign = 'center';
          const text = settings.isDebugMode
            ? `Final OMR Debug: ID faint/incomplete (${idGrid.join('')}). Hold steady.`
            : 'OMR: Student ID incomplete or faint. Hold steady.';
          ctx.fillText(text, overlayCanvas.width / 2, overlayCanvas.height - 40 * drawScale);
        }
        if (settings.isDebugMode) {
          renderWarpedDebug(srcMat, M, debugDrawings, FINAL_WARP_W, FINAL_WARP_H, 10);
        }
        return;
      }

      if (!settings.isTestMode) {
        const firstDigit = idGrid[0];
        if (firstDigit !== '?' && parseInt(firstDigit, 10) < 6) {
          console.log(`Final OMR: Discarding invalid Student ID ${idGrid.join('')} (< 600,000 threshold).`);
          return;
        }
        if (questionMarkCount === 0) {
          const idNum = parseInt(idGrid.join(''), 10);
          if (!isNaN(idNum) && idNum < 600000) {
            console.log(`Final OMR: Discarding invalid Student ID ${idGrid.join('')} (< 600,000 threshold).`);
            return;
          }
        }
      }

      const studentId = idGrid.join('');

      // 2. Read 100-question Answer Grid (4 columns x 25 rows, 9 choices per row)
      const answersGrid = [];
      const usedAnsBubbles = new Set();
      const thresholdVal = settings.gridThreshold ?? 0.50;
      const contrastDelta = Math.round(20 + (thresholdVal * 40));

      for (let qIdx = 0; qIdx < FINAL_TOTAL_QUESTIONS; qIdx++) {
        const rowBubbles = [];
        const rowFills = [];

        for (let ansIdx = 0; ansIdx < 9; ansIdx++) {
          const posIn = getFinalAnsBubbleCenterIn(qIdx, ansIdx);
          const expectedX = inToWarpPx(posIn.x) + offX;
          const expectedY = inToWarpPx(posIn.y) + offY;
          const { x, y } = snapLocal(expectedX, expectedY, 10, usedAnsBubbles);
          const meanVal = getBubbleMeanBrightness(warpedGray, x, y, 6);
          rowFills.push({ col: ansIdx, mean: meanVal, x, y });
        }

        // Compute baseline from the brightest 4 of columns 0..6 so both 9-bubble Standard
        // and 7-bubble Solfege sheets share an identical, unbiased paper baseline.
        const firstSevenSorted = rowFills.slice(0, 7).sort((a, b) => b.mean - a.mean);
        const baselinePaperBrightness =
          (firstSevenSorted[0].mean + firstSevenSorted[1].mean + firstSevenSorted[2].mean + firstSevenSorted[3].mean) / 4;

        for (let ansIdx = 0; ansIdx < 9; ansIdx++) {
          const cell = rowFills[ansIdx];
          const isFilled = (cell.mean < baselinePaperBrightness - contrastDelta);
          rowBubbles.push(isFilled);
          debugDrawings.push({ x: cell.x, y: cell.y, filled: isFilled });
        }
        answersGrid.push(rowBubbles);
      }

      if (settings.isDebugMode || warpedCanvas) {
        renderWarpedDebug(srcMat, M, debugDrawings, FINAL_WARP_W, FINAL_WARP_H, 10);
      }

      setTryAgainBanner(null);
      triggerGrade(studentId, answersGrid);
    } catch (err) {
      console.error('Final OMR extraction error:', err);
    } finally {
      if (srcTri) srcTri.delete();
      if (dstTri) dstTri.delete();
      if (M) M.delete();
      if (warpedColor) warpedColor.delete();
      if (warpedGray) warpedGray.delete();
      if (warpedThresh) warpedThresh.delete();
    }
  };

  const warpAndReadSheet = (srcMat, threshMat, corners, overlayCanvas) => {
    const cv = window.cv;
    const warpedCanvas = warpedCanvasRef.current;

    let srcTri = null;
    let dstTri = null;
    let M = null;
    let warpedColor = null;
    let warpedGray = null;
    let warpedThresh = null;
    const debugDrawings = [];
    
    // Grid Calibration Settings (Default offsets if box alignment fails)
    const scaleX = settings.gridScaleX ?? 1.0;
    const scaleY = settings.gridScaleY ?? 1.0;
    const offX = settings.gridOffsetX ?? 0;
    const offY = settings.gridOffsetY ?? 0;

    try {
      const { tl, tr, bl, br } = corners;
      
      srcTri = cv.matFromArray(4, 1, cv.CV_32FC2, [tl.x, tl.y, tr.x, tr.y, br.x, br.y, bl.x, bl.y]);
      dstTri = cv.matFromArray(4, 1, cv.CV_32FC2, [20, 20, 730, 20, 730, 980, 20, 980]);
      
      M = cv.getPerspectiveTransform(srcTri, dstTri);
      warpedColor = new cv.Mat();
      cv.warpPerspective(srcMat, warpedColor, M, new cv.Size(750, 1000));

      warpedGray = new cv.Mat();
      cv.cvtColor(warpedColor, warpedGray, cv.COLOR_RGBA2GRAY);

      warpedThresh = new cv.Mat();
      cv.adaptiveThreshold(warpedGray, warpedThresh, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 31, 4);

      // Find the local boundaries of the ID grid box and Answers grid box
      let boxContours = new cv.MatVector();
      let boxHierarchy = new cv.Mat();
      cv.findContours(warpedThresh, boxContours, boxHierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

      let idBoxRect = null;
      let answersBoxRect = null;

      for (let i = 0; i < boxContours.size(); i++) {
        const cnt = boxContours.get(i);
        const area = cv.contourArea(cnt);
        if (area > 20000 && area < 250000) {
          const rect = cv.boundingRect(cnt);
          const cy = rect.y + rect.height / 2;

          // ID Box Outline candidate check (width: ~311px, height: ~407px)
          if (rect.width >= 280 && rect.width <= 360 &&
              rect.height >= 380 && rect.height <= 480 &&
              cy < 500) {
            idBoxRect = rect;
          }

          // Answers Box Outline candidate check (width: ~580px, height: ~370px)
          if (rect.width >= 500 && rect.width <= 630 &&
              rect.height >= 330 && rect.height <= 410 &&
              cy > 500) {
            answersBoxRect = rect;
          }
        }
        cnt.delete();
      }
      boxContours.delete();
      boxHierarchy.delete();

      // Calculate dynamic alignment shifts (pure translation offsets to avoid spacing scaling noise)
      let idShiftX = offX;
      let idShiftY = offY;
      if (idBoxRect) {
        const shiftX = idBoxRect.x - 222.0;
        const shiftY = idBoxRect.y - 138.0;
        // Clamp shifts to safe 6px limit to prevent jumping onto handwritten boxes
        if (Math.abs(shiftX) <= 6) idShiftX = shiftX;
        if (Math.abs(shiftY) <= 6) idShiftY = shiftY;
      }

      let ansShiftX = idShiftX;
      let ansShiftY = idShiftY;
      if (answersBoxRect) {
        const shiftX = answersBoxRect.x - 80.0;
        const shiftY = answersBoxRect.y - 575.0;
        // Clamp shifts to safe 6px limit
        if (Math.abs(shiftX) <= 6) ansShiftX = shiftX;
        if (Math.abs(shiftY) <= 6) ansShiftY = shiftY;
      }

      if (idBoxRect || answersBoxRect) {
        console.log(`OMR Local Box Match: ID Box=${!!idBoxRect} (Shift: ${Math.round(idShiftX)}, ${Math.round(idShiftY)}), Answers Box=${!!answersBoxRect} (Shift: ${Math.round(ansShiftX)}, ${Math.round(ansShiftY)})`);
      }

      // Find all physical bubble contours on the warped page
      let tempContours = new cv.MatVector();
      let tempHierarchy = new cv.Mat();
      cv.findContours(warpedThresh, tempContours, tempHierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

      // Separate contours by vertical grid zones and filter spatially to prevent snapping to noise/text
      const detectedIDBubbles = [];
      const detectedAnsBubbles = [];
      for (let i = 0; i < tempContours.size(); i++) {
        const cnt = tempContours.get(i);
        const area = cv.contourArea(cnt);
        if (area > 80 && area < 1200) {
          const rect = cv.boundingRect(cnt);
          const cx = rect.x + rect.width / 2;
          const cy = rect.y + rect.height / 2;
          const ar = rect.width / rect.height;
          
          if (ar >= 0.7 && ar <= 1.4) {
            // Student ID bubble zone (Y: 150 to 580)
            if (cy >= 150 && cy <= 580) {
              let alignedWithCol = false;
              for (let col = 0; col < 6; col++) {
                const expectedColX = Math.round(255.0 + idShiftX + col * 48.0);
                if (Math.abs(cx - expectedColX) < 18) {
                  alignedWithCol = true;
                  break;
                }
              }
              if (alignedWithCol) {
                detectedIDBubbles.push({ cx, cy });
              }
            }
            // Answers bubble zone (Y: 600 to 960)
            else if (cy >= 600 && cy <= 960) {
              let alignedWithCol = false;
              for (let col = 0; col < 9; col++) {
                const expectedColX = Math.round(213.0 + ansShiftX + col * 45.25);
                if (Math.abs(cx - expectedColX) < 18) {
                  alignedWithCol = true;
                  break;
                }
              }
              if (alignedWithCol) {
                detectedAnsBubbles.push({ cx, cy });
              }
            }
          }
        }
        cnt.delete();
      }
      tempContours.delete();
      tempHierarchy.delete();

      const snapToNearestBubble = (expectedX, expectedY, bubbleList, maxDist = 24, usedBubbles = null) => {
        let closest = null;
        let minDist = maxDist;
        for (const b of bubbleList) {
          if (usedBubbles && usedBubbles.has(b)) continue; // Skip physical contours already snapped in this grid

          const dist = Math.hypot(b.cx - expectedX, b.cy - expectedY);
          if (dist < minDist) {
            minDist = dist;
            closest = b;
          }
        }
        if (closest) {
          if (usedBubbles) usedBubbles.add(closest);
          return { x: Math.round(closest.cx), y: Math.round(closest.cy) };
        }
        return { x: expectedX, y: expectedY };
      };

      // 1. Analyze 6-digit Student ID Grid (using unique snapping)
      const idGrid = [];
      let validIdGrid = true;
      const usedIDBubbles = new Set();

      for (let col = 0; col < 6; col++) {
        const colFills = [];

        for (let num = 0; num < 10; num++) {
          const expectedX = Math.round(255.0 + idShiftX + col * 48.0);
          const expectedY = Math.round(211.0 + idShiftY + num * 37.333);
          const { x, y } = snapToNearestBubble(expectedX, expectedY, detectedIDBubbles, 24, usedIDBubbles);
          const meanVal = getBubbleMeanBrightness(warpedGray, x, y, 8);
          colFills.push({ num, mean: meanVal, x, y });
        }

        // Sort by average brightness ascending (darkest first)
        colFills.sort((a, b) => a.mean - b.mean);
        const darkest = colFills[0];
        const secondDarkest = colFills[1];
        
        console.log(`OMR Col ${col} ranking: ${colFills.slice(0, 3).map(c => `#${c.num}:${Math.round(c.mean)}`).join(' | ')}`);

        // Column check: darkest must be dark (<195) and significantly darker than empty baseline (>30 difference)
        const isColumnValid = (darkest.mean < 195 && (secondDarkest.mean - darkest.mean > 30));
        const selectedDigit = isColumnValid ? darkest.num : '?';
        idGrid.push(selectedDigit);
        if (!isColumnValid) {
          validIdGrid = false;
        }

        // Store ID column debug circles
        for (let num = 0; num < 10; num++) {
          const isSelected = (num === selectedDigit && selectedDigit !== '?');
          const cell = colFills.find(item => item.num === num);
          if (cell) {
            debugDrawings.push({ x: cell.x, y: cell.y, filled: isSelected });
          }
        }
      }

      const questionMarkCount = idGrid.filter(ch => ch === '?').length;
      if (questionMarkCount > 1) {
        console.log("OMR: Sheet detected, but Student ID is incomplete or faint. Scanned ID:", idGrid.join(''));
        
        // Draw warning HUD in camera overlay
        const ctx = overlayCanvas.getContext('2d');
        const displayW = overlayCanvas.clientWidth || overlayCanvas.width;
        const drawScale = overlayCanvas.width / displayW;
        ctx.fillStyle = '#FF9100';
        ctx.font = `bold ${Math.round(20 * drawScale)}px Outfit, sans-serif`;
        ctx.textAlign = 'center';
        
        const text = settings.isDebugMode
          ? `OMR Debug: ID faint/incomplete (Scanned: ${idGrid.join('')}). Hold steady.`
          : 'OMR: ID incomplete or faint. Hold steady.';
        ctx.fillText(text, overlayCanvas.width / 2, overlayCanvas.height - 40 * drawScale);

        if (settings.isDebugMode) {
          renderWarpedDebug(srcMat, M, debugDrawings);
        }
        return;
      }

      // Reject any Student ID below 600,000 immediately (district graduating seniors are 650,000+)
      if (!settings.isTestMode) {
        const firstDigit = idGrid[0];
        if (firstDigit !== '?' && parseInt(firstDigit, 10) < 6) {
          console.log(`OMR: Discarding invalid Student ID ${idGrid.join('')} (< 600,000 threshold). Rescanning...`);
          return;
        }
        if (questionMarkCount === 0) {
          const idNum = parseInt(idGrid.join(''), 10);
          if (!isNaN(idNum) && idNum < 600000) {
            console.log(`OMR: Discarding invalid Student ID ${idGrid.join('')} (< 600,000 threshold). Rescanning...`);
            return;
          }
        }
      }
      
      const studentId = idGrid.join('');

      // 2. Analyze 6-row x 9-column Answer Grid (using unique snapping)
      const answersGrid = [];
      const fillLogs = [];
      const usedAnsBubbles = new Set();
      
      // Dynamic contrast threshold mapped to settings slider:
      // threshold=0.50 -> delta=40, threshold=0.70 -> delta=48
      const thresholdVal = settings.gridThreshold ?? 0.50;
      const contrastDelta = Math.round(20 + (thresholdVal * 40));

      for (let row = 0; row < 6; row++) {
        const rowBubbles = [];
        const rowFills = [];
        
        for (let col = 0; col < 9; col++) {
          const expectedX = Math.round(213.0 + ansShiftX + col * 45.25);
          const expectedY = Math.round(661.0 + ansShiftY + row * 50.2);
          const { x, y } = snapToNearestBubble(expectedX, expectedY, detectedAnsBubbles, 22, usedAnsBubbles);
          const meanVal = getBubbleMeanBrightness(warpedGray, x, y, 7);
          rowFills.push({ col, mean: meanVal, x, y });
        }

        // Sort by average brightness descending to extract paper baseline (brightest first)
        const sortedRow = [...rowFills].sort((a, b) => b.mean - a.mean);
        const baselinePaperBrightness = (sortedRow[0].mean + sortedRow[1].mean + sortedRow[2].mean + sortedRow[3].mean) / 4;

        const rowLogs = [];
        for (let col = 0; col < 9; col++) {
          const cell = rowFills.find(item => item.col === col);
          const isFilled = (cell.mean < baselinePaperBrightness - contrastDelta);
          
          rowBubbles.push(isFilled);
          
          const colLabel = ['A', 'B', 'C', 'D', 'E', 'F', 'G', '#', 'b'][col];
          rowLogs.push(`${colLabel}: ${Math.round(cell.mean)}/Base:${Math.round(baselinePaperBrightness)}`);
          debugDrawings.push({ x: cell.x, y: cell.y, filled: isFilled });
        }
        fillLogs.push(`Row ${row + 1}: ${rowLogs.join(' | ')}`);
        answersGrid.push(rowBubbles);
      }
      console.log("OMR Grayscale Relative Intensity Logs:\n" + fillLogs.join('\n'));

      // 3. Render warped preview
      if (settings.isDebugMode || warpedCanvas) {
        renderWarpedDebug(srcMat, M, debugDrawings);
      }

      setTryAgainBanner(null);
      triggerGrade(studentId, answersGrid);

    } catch (err) {
      console.error('OMR extraction error:', err);
    } finally {
      if (srcTri) srcTri.delete();
      if (dstTri) dstTri.delete();
      if (M) M.delete();
      if (warpedColor) warpedColor.delete();
      if (warpedGray) warpedGray.delete();
      if (warpedThresh) warpedThresh.delete();
    }
  };

  const getBubbleMeanBrightness = (mat, centerX, centerY, r = 8) => {
    const cv = window.cv;
    let roi = null;
    try {
      // Ensure the crop rect is 100% strictly within the matrix boundaries
      const xStart = Math.max(0, Math.min(mat.cols - 1, centerX - r));
      const yStart = Math.max(0, Math.min(mat.rows - 1, centerY - r));
      const width = Math.min(mat.cols - xStart, r * 2);
      const height = Math.min(mat.rows - yStart, r * 2);

      if (width <= 0 || height <= 0) {
        return 255.0;
      }

      const rect = new cv.Rect(xStart, yStart, width, height);
      roi = mat.roi(rect);

      if (roi.empty()) {
        return 255.0;
      }

      const mean = cv.mean(roi);
      if (!mean) {
        return 255.0;
      }

      // Handle both plain array and Scalar wrapper structures safely
      const meanVal = mean.val ? mean.val[0] : mean[0];
      return meanVal;
    } catch (e) {
      console.error(`OMR ROI crop exception at center (${centerX}, ${centerY}):`, e);
      return 255.0; // Fail-safe (white paper brightness)
    } finally {
      if (roi) roi.delete();
    }
  };

  const triggerGrade = async (studentId, answersGrid) => {
    // District student IDs are sequential and graduating seniors are 650000+
    if (!settings.isTestMode) {
      const rawNum = parseInt(studentId.replace(/\?/g, '0'), 10);
      if (!isNaN(rawNum) && rawNum < 600000 && studentId[0] !== '?') {
        console.log(`OMR: Student ID ${studentId} < 600,000 threshold. Discarding immediately.`);
        setScanState('SCANNING');
        return;
      }
    }

    setScanState('PROCESSING');
    lastScanTimeRef.current = Date.now();

    const sheetId = settings.spreadsheetId;

    if (settings.isTestMode && !sheetId) {
      setTimeout(() => {
        const scoreVal = parseInt(mockScore, 10);
        const nameVal = mockId === '123456' ? 'John Doe' : `Student #${mockId}`;
        const levelVal = parseInt(mockLevel, 10);
        const isPerfect = (scoreVal === 6);
        
        if (isPerfect) {
          lastScanSuccessRef.current = true;
          setTryAgainBanner(null);
          setScanResult({
            success: true,
            name: nameVal,
            level: levelVal,
            score: scoreVal,
            perfect: true
          });
          setScanState('SUCCESS');
          playTone('success');
          setTimeout(() => {
            setScanState('SCANNING');
            setScanResult(null);
          }, 2000);
        } else {
          lastScanSuccessRef.current = false;
          playTone('try-again');
          setTryAgainBanner({
            score: scoreVal,
            name: nameVal,
            level: levelVal,
            debugAnswers: null
          });
          if (tryAgainTimerRef.current) clearTimeout(tryAgainTimerRef.current);
          tryAgainTimerRef.current = setTimeout(() => {
            setTryAgainBanner(null);
          }, 3500);
          setScanState('SCANNING');
          setScanResult(null);
        }
      }, 500);
      return;
    }

    try {
      let rosterRows = await fetchRoster(sheetId);
      if (rosterRows.length < 2) {
        throw new Error("Roster sheet database is empty.");
      }

      let headers = rosterRows[0].map(h => String(h).trim().toLowerCase());
      let idCol = headers.indexOf("student id");
      if (idCol === -1) idCol = headers.indexOf("id");
      if (idCol === -1) idCol = 0;

      let nameCol = headers.indexOf("student name");
      if (nameCol === -1) nameCol = headers.indexOf("name");
      if (nameCol === -1) nameCol = 1;

      let levelCol = headers.indexOf("level");
      if (levelCol === -1) levelCol = 2;

      let matchedRow = null;
      let finalStudentId = studentId;

      const findInRoster = (rows, idC) => {
        const qmCount = (studentId.match(/\?/g) || []).length;
        if (qmCount === 1) {
          const candidates = [];
          for (let i = 1; i < rows.length; i++) {
            const rId = String(rows[i][idC]).trim();
            if (rId.length === studentId.length) {
              let match = true;
              for (let j = 0; j < studentId.length; j++) {
                if (studentId[j] !== '?' && studentId[j] !== rId[j]) {
                  match = false;
                  break;
                }
              }
              if (match) candidates.push(rows[i]);
            }
          }
          if (candidates.length === 1) {
            return { row: candidates[0], resolvedId: String(candidates[0][idC]).trim() };
          }
        } else if (qmCount === 0) {
          for (let i = 1; i < rows.length; i++) {
            if (String(rows[i][idC]).trim() === studentId) {
              return { row: rows[i], resolvedId: studentId };
            }
          }
        }
        return null;
      };

      const initialMatch = findInRoster(rosterRows, idCol);
      if (initialMatch) {
        matchedRow = initialMatch.row;
        finalStudentId = initialMatch.resolvedId;
      } else {
        // If unfamiliar ID: Check live Google Sheet roster again for newly enrolled students!
        console.log(`OMR: Student ID ${studentId} not in cached roster. Refreshing live Google Sheet roster...`);
        try {
          const freshRosterRows = await fetchRoster(sheetId, true);
          if (freshRosterRows && freshRosterRows.length >= 2) {
            rosterRows = freshRosterRows;
            headers = rosterRows[0].map(h => String(h).trim().toLowerCase());
            idCol = headers.indexOf("student id");
            if (idCol === -1) idCol = headers.indexOf("id");
            if (idCol === -1) idCol = 0;

            nameCol = headers.indexOf("student name");
            if (nameCol === -1) nameCol = headers.indexOf("name");
            if (nameCol === -1) nameCol = 1;

            levelCol = headers.indexOf("level");
            if (levelCol === -1) levelCol = 2;

            const freshMatch = findInRoster(rosterRows, idCol);
            if (freshMatch) {
              matchedRow = freshMatch.row;
              finalStudentId = freshMatch.resolvedId;
              console.log(`OMR: Match found in refreshed roster! ${finalStudentId}`);
            }
          }
        } catch (refreshErr) {
          console.warn("OMR: Failed to refresh live roster from sheet:", refreshErr);
        }
      }

      if (!matchedRow) {
        throw new Error(`Student ID ${studentId} not found in database roster.`);
      }

      const studentName = String(matchedRow[nameCol]).trim();
      const levelDigits = String(matchedRow[levelCol]).replace(/\D/g, "");
      const studentLevel = parseInt(levelDigits, 10);
      
      const targetStudentId = finalStudentId;

      if (isNaN(studentLevel) || studentLevel < 1 || studentLevel > 4) {
        throw new Error(`Invalid Level assigned to student in sheet: ${matchedRow[levelCol]}`);
      }

      const standardMap = ['A', 'B', 'C', 'D', 'E', 'F', 'G', '#', 'b'];
      const solfegeMap   = ['d', 'r', 'm', 'f', 's', 'l', 't', '', ''];
      const activeMap = (studentLevel === 3) ? solfegeMap : standardMap;

      // === FINAL EXAM MODE (100 Questions, log every score to Column F) ===
      if (isFinalMode) {
        const now = Date.now();
        if (
          lastFinalLoggedRef.current.studentId === targetStudentId &&
          now - lastFinalLoggedRef.current.timestamp < 10000
        ) {
          setToastMsg(`Already logged Final Exam for ${studentName} moments ago. Switch sheets to scan the next student.`);
          setTimeout(() => setToastMsg(null), 2500);
          setScanState('SCANNING');
          return;
        }

        const keysByLevel = await fetchFinalAnswerKeys(sheetId);
        const correctAnswers = keysByLevel?.[studentLevel];
        if (!correctAnswers || correctAnswers.length < FINAL_TOTAL_QUESTIONS) {
          throw new Error(`Final Exam answer key for Level ${studentLevel} is missing or incomplete in "exam questions" tab.`);
        }

        const studentAnswers = [];
        for (let q = 0; q < FINAL_TOTAL_QUESTIONS; q++) {
          const rowBubs = answersGrid[q] || [];
          let ansString = '';
          for (let c = 0; c < 9; c++) {
            if (rowBubs[c]) {
              ansString += activeMap[c];
            }
          }
          studentAnswers.push(ansString.toLowerCase());
        }

        let score = 0;
        for (let q = 0; q < FINAL_TOTAL_QUESTIONS; q++) {
          if (correctAnswers[q] && studentAnswers[q] === correctAnswers[q]) {
            score++;
          }
        }

        console.log(`Final Exam Grading Complete. Student ID: ${targetStudentId}, Name: ${studentName}, Level: ${studentLevel}, Score: ${score}/${FINAL_TOTAL_QUESTIONS}`);

        lastScanSuccessRef.current = true;
        lastFinalLoggedRef.current = { studentId: targetStudentId, timestamp: Date.now() };
        setTryAgainBanner(null);

        await logFinalScore(sheetId, {
          studentId: targetStudentId,
          name: studentName,
          level: studentLevel,
          score: score
        });

        setScanResult({
          name: studentName,
          level: studentLevel,
          score: score,
          total: FINAL_TOTAL_QUESTIONS,
          perfect: score === FINAL_TOTAL_QUESTIONS,
          isFinal: true,
          debugAnswers: {
            scanned: studentAnswers,
            correct: correctAnswers
          }
        });

        setScanState('SUCCESS');
        playTone('success');
        setTimeout(() => {
          setScanState('SCANNING');
          setScanResult(null);
        }, 3000);
        return;
      }

      const keyRows = await fetchAnswerKey(sheetId, studentLevel);
      if (keyRows.length < 2) {
        throw new Error(`Answer Key tab Lvl${studentLevel} is empty.`);
      }

      const targetDateStr = formatDate(new Date());
      let keyRow = null;
      for (let i = 1; i < keyRows.length; i++) {
        const cellVal = keyRows[i][0];
        let cellDateStr = '';
        if (cellVal) {
          const parsedDate = parseFlexDate(cellVal);
          if (parsedDate) {
            cellDateStr = formatDate(parsedDate);
          }
        }
        if (cellDateStr === targetDateStr) {
          keyRow = keyRows[i];
          break;
        }
      }

      if (!keyRow) {
        throw new Error(`No daily answer key posted for ${targetDateStr} (Lvl ${studentLevel}).`);
      }

      const correctAnswers = [];
      for (let c = 1; c <= 6; c++) {
        correctAnswers.push(String(keyRow[c] !== undefined ? keyRow[c] : '').trim().toLowerCase());
      }

      const studentAnswers = [];
      for (let r = 0; r < 6; r++) {
        const rowBubs = answersGrid[r] || [];
        let ansString = '';
        for (let c = 0; c < 9; c++) {
          if (rowBubs[c]) {
            ansString += activeMap[c];
          }
        }
        studentAnswers.push(ansString.toLowerCase());
      }

      console.log("OMR Grading Complete. Student ID:", studentId, "Name:", studentName);
      console.log("Scanned Answers: ", studentAnswers);
      console.log("Correct Answers: ", correctAnswers);

      let score = 0;
      for (let q = 0; q < 6; q++) {
        if (studentAnswers[q] === correctAnswers[q]) {
          score++;
        }
      }

      const isPerfect = (score === 6);

      if (isPerfect) {
        lastScanSuccessRef.current = true;
        setTryAgainBanner(null);
        await logPerfectScore(sheetId, {
          studentId: targetStudentId,
          name: studentName,
          level: studentLevel,
          score: 6
        });

        setScanResult({
          name: studentName,
          level: studentLevel,
          score: 6,
          perfect: true,
          debugAnswers: {
            scanned: studentAnswers,
            correct: correctAnswers
          }
        });

        setScanState('SUCCESS');
        playTone('success');
        setTimeout(() => {
          setScanState('SCANNING');
          setScanResult(null);
        }, 2000);
      } else {
        lastScanSuccessRef.current = false;
        playTone('try-again');

        // Immediately display orange Try-Again HUD badge while keeping scanner live!
        setTryAgainBanner({
          score: score,
          name: studentName,
          level: studentLevel,
          debugAnswers: settings.isDebugMode ? { scanned: studentAnswers, correct: correctAnswers } : null
        });

        if (tryAgainTimerRef.current) clearTimeout(tryAgainTimerRef.current);
        tryAgainTimerRef.current = setTimeout(() => {
          setTryAgainBanner(null);
        }, 3500);

        // Resume scanning immediately so students can adjust and rescan without delay
        setScanState('SCANNING');
        setScanResult(null);
      }

    } catch (err) {
      console.error('OMR grading error:', err);
      lastScanSuccessRef.current = false;
      
      const errMsg = err.message || '';
      if (errMsg.includes('GOOGLE_SERVICE_ACCOUNT_KEY')) {
        setToastMsg('Proxy Configuration Error: GOOGLE_SERVICE_ACCOUNT_KEY is missing or invalid in your Netlify settings.');
      } else if (errMsg.includes('Access Forbidden') || errMsg.includes('403') || errMsg.includes('permission')) {
        setToastMsg('Google Sheets Error: Verify the sheet is shared with dbtod-278@schoolspreadsheetstuff.iam.gserviceaccount.com as an Editor.');
      } else {
        setToastMsg(errMsg || 'Error communicating with Google Sheets proxy.');
      }
      
      setScanState('SCANNING');
      setScanResult(null);

      // Auto-dismiss the toast notification after 3.5 seconds
      setTimeout(() => {
        setToastMsg(null);
      }, 3500);
    }
  };

  const isStreamPortrait = streamDimensions.width < streamDimensions.height;
  const isRotationVertical = (settings.cameraRotation === 90 || settings.cameraRotation === 270);
  const isVertical = isRotationVertical ? !isStreamPortrait : isStreamPortrait;

  const processedWidth = isRotationVertical ? streamDimensions.height : streamDimensions.width;
  const processedHeight = isRotationVertical ? streamDimensions.width : streamDimensions.height;

  const wrapperStyle = {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: `translate(-50%, -50%) rotate(${settings.cameraRotation || 0}deg)`,
    width: isRotationVertical 
      ? `${(streamDimensions.width / streamDimensions.height) * 100}%` 
      : '100%',
    height: isRotationVertical 
      ? `${(streamDimensions.height / streamDimensions.width) * 100}%` 
      : '100%',
    overflow: 'hidden'
  };

  const videoTransformStyle = {
    transform: `scaleX(${settings.mirrorDisplay !== false ? -1 : 1})`,
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    display: 'block'
  };

  const canvasTransformStyle = {
    position: 'absolute',
    top: 0,
    left: 0,
    transform: `scaleX(${settings.mirrorDisplay !== false ? -1 : 1})`,
    width: '100%',
    height: '100%'
  };

  return (
    <div className="kiosk-scanner-panel">
      {!cvLoaded && (
        <div className="cv-loader-overlay">
          <div className="spinner"></div>
          <h2>Initializing OMR Scanner</h2>
          <p>Please wait while the computer vision engine compiles (OpenCV.js)...</p>
        </div>
      )}

      <div className="kiosk-grid">
        <div className="camera-card card">
          <div 
            className="scanner-container" 
            style={{ 
              aspectRatio: `${processedWidth} / ${processedHeight}`, 
              position: 'absolute', 
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              overflow: 'hidden',
              maxHeight: '100%',
              maxWidth: '100%',
              height: '100%',
              width: 'auto'
            }}
          >
            {toastMsg && (
              <div className="toast-notification">
                <div className="toast-icon">⚠️</div>
                <div className="toast-body">
                  <strong>OMR Scanner Alert</strong>
                  <p>{toastMsg}</p>
                </div>
              </div>
            )}

            {scanState === 'SUCCESS' && (!isFinalMode || scanResult?.perfect) && <ConfettiEffect />}

            {isFinalMode && cvLoaded && scanState === 'SCANNING' && (
              <div className="final-photo-upload-bar">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFinalPhotoUpload}
                  style={{ display: 'none' }}
                />
                <button
                  type="button"
                  className="final-upload-btn"
                  onClick={() => fileInputRef.current?.click()}
                  title="Scan a high-resolution photo or flatbed scan of a Final Exam bubble sheet"
                >
                  📸 Scan Photo / Image
                </button>
              </div>
            )}

            <div className="live-scanner-ui" style={{ width: '100%', height: '100%' }}>
              {cameraError ? (
                <div className="camera-error">
                  <p>{cameraError}</p>
                  <button onClick={startCamera} className="btn btn-secondary">Try Again</button>
                </div>
              ) : (
                <>
                  <div className="scanner-video-wrapper" style={wrapperStyle}>
                    <video 
                      ref={videoRef} 
                      id="videoInput" 
                      className="scanner-video"
                      playsInline 
                      muted
                      autoPlay
                      style={videoTransformStyle}
                    ></video>
                    <canvas 
                      ref={canvasRef} 
                      className="scanner-overlay-canvas"
                      style={canvasTransformStyle}
                    ></canvas>
                  </div>
                  {hudActive && scanState === 'SCANNING' && !tryAgainBanner && (
                    <div className="hud-helper-text-overlay">
                      Align Sheet Corners inside HUD Brackets
                    </div>
                  )}
                </>
              )}
            </div>

            {tryAgainBanner && (
              <div className="try-again-hud-banner">
                <div className="try-again-icon">📝</div>
                <div className="try-again-content">
                  <div className="try-again-title">Score: {tryAgainBanner.score} / 6</div>
                  <div className="try-again-subtitle">
                    {tryAgainBanner.name} (Lvl {tryAgainBanner.level}) • Keep practicing! Adjust sheet to rescan.
                  </div>
                  {tryAgainBanner.debugAnswers && (
                    <div className="try-again-debug">
                      Scanned: {JSON.stringify(tryAgainBanner.debugAnswers.scanned)} | Correct: {JSON.stringify(tryAgainBanner.debugAnswers.correct)}
                    </div>
                  )}
                </div>
              </div>
            )}

            {scanState === 'PROCESSING' && (
              <div className="status-overlay overlay-processing">
                <div className="spinner"></div>
                <h2>Analyzing OMR Grid...</h2>
              </div>
            )}

            {scanState === 'SUCCESS' && scanResult && (
              <div className="status-overlay overlay-success">
                <div className="icon">{scanResult.isFinal ? '✅' : '🏆'}</div>
                <h2>{scanResult.isFinal ? 'Final Exam Logged!' : 'Perfect Score Logged!'}</h2>
                <div className="meta">
                  <span className="student-name">{scanResult.name}</span>
                  <span className="student-level">Level {scanResult.level}</span>
                  <span className="student-score">
                    Score: {scanResult.score}/{scanResult.total || 6}
                    {scanResult.isFinal ? ` (${Math.round((scanResult.score / (scanResult.total || 100)) * 100)}%)` : ''}
                  </span>
                </div>
                <p className="timer-msg">
                  {scanResult.isFinal ? 'Logged to Column F • Resetting in 3s...' : 'Resetting scanner in 2s...'}
                </p>
              </div>
            )}

            {scanState === 'ERROR' && scanResult && (
              <div className="status-overlay overlay-error">
                <div className="icon">⚠️</div>
                <h2>Scan Error</h2>
                <p>{scanResult.error || 'Unable to recognize OMR sheets.'}</p>
                <p className="timer-msg">Try again shortly...</p>
              </div>
            )}
          </div>
        </div>

        {cvLoaded && (
          <div className="calibration-card card">
            <h3>Warp Rectification Feed</h3>
            <p>Displays the rectified {warpW}x{warpH} flat OMR template when corners are aligned.</p>
            
            {settings.isDebugMode && (
              <div className="debug-coordinate-hud" style={{ marginTop: '10px', padding: '10px', background: 'rgba(255, 145, 0, 0.1)', border: '1px solid #FF9100', borderRadius: '4px', textAlign: 'center', marginBottom: '15px' }}>
                {debugClickCoord ? (
                  <p style={{ margin: 0, fontSize: '14px', color: '#FF9100', fontWeight: 'bold' }}>
                    📍 Clicked: {debugClickCoord.x}, {debugClickCoord.y} (Copied to Clipboard!)
                  </p>
                ) : (
                  <p style={{ margin: 0, fontSize: '13px', color: 'rgba(255,255,255,0.6)' }}>
                    💡 Click anywhere on the Warp Feed below to copy its exact (X, Y) pixel coordinates!
                  </p>
                )}
              </div>
            )}

            <div className="canvas-wrapper">
              <canvas 
                ref={warpedCanvasRef} 
                className="warped-canvas" 
                width={warpW} 
                height={warpH}
                onClick={handleWarpedCanvasClick}
                style={{ cursor: 'crosshair' }}
              ></canvas>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
