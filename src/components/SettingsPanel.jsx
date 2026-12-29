import React, { useState, useEffect } from 'react';
import { fetchRoster, sanitizeSpreadsheetId } from '../utils/sheetsApi';

export default function SettingsPanel({ settings, onSaveSettings }) {
  const [spreadsheetId, setSpreadsheetId] = useState(settings.spreadsheetId || '');
  const [isDebugMode, setIsDebugMode] = useState(settings.isDebugMode || false);
  const [gridScaleX, setGridScaleX] = useState(settings.gridScaleX || 1.0);
  const [gridScaleY, setGridScaleY] = useState(settings.gridScaleY || 1.0);
  const [gridOffsetX, setGridOffsetX] = useState(settings.gridOffsetX || 0);
  const [gridOffsetY, setGridOffsetY] = useState(settings.gridOffsetY || 0);
  const [gridThreshold, setGridThreshold] = useState(settings.gridThreshold || 0.50);
  
  // Camera selection & rotation configurations
  const [selectedCameraId, setSelectedCameraId] = useState(settings.cameraId || '');
  const [cameraRotation, setCameraRotation] = useState(settings.cameraRotation || 0);
  const [mirrorDisplay, setMirrorDisplay] = useState(settings.mirrorDisplay !== false);
  const [cameras, setCameras] = useState([]);
  const [calibrationCollapsed, setCalibrationCollapsed] = useState(true);
  
  const [testResult, setTestResult] = useState(null);
  const [testing, setTesting] = useState(false);

  // Fetch available camera devices on mount
  useEffect(() => {
    const getDevices = async () => {
      try {
        // Temporarily request camera permission to verify labels
        const tempStream = await navigator.mediaDevices.getUserMedia({ video: true });
        tempStream.getTracks().forEach(track => track.stop());

        const devices = await navigator.mediaDevices.enumerateDevices();
        const videoDevices = devices.filter(device => device.kind === 'videoinput');
        setCameras(videoDevices);
        
        // Auto-select first camera if none is set
        if (!selectedCameraId && videoDevices.length > 0) {
          setSelectedCameraId(videoDevices[0].deviceId);
        }
      } catch (e) {
        console.error('Error listing camera devices:', e);
      }
    };
    getDevices();
  }, []);

  const saveSettingsValue = (key, value) => {
    const updatedSettings = {
      ...settings,
      spreadsheetId,
      isDebugMode,
      gridScaleX,
      gridScaleY,
      gridOffsetX,
      gridOffsetY,
      gridThreshold,
      cameraId: selectedCameraId,
      cameraRotation: parseInt(cameraRotation, 10),
      mirrorDisplay,
      [key]: value
    };
    onSaveSettings(updatedSettings);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
  };

  // Test the Google Sheets API connection
  const handleTestConnection = async () => {
    const cleanId = sanitizeSpreadsheetId(spreadsheetId);
    setSpreadsheetId(cleanId);

    if (!cleanId) {
      alert('Please enter your Google Spreadsheet ID first.');
      return;
    }
    
    setTesting(true);
    setTestResult(null);

    try {
      const rosterValues = await fetchRoster(cleanId);
      setTesting(false);
      setTestResult({
        success: true,
        message: 'Connected successfully to Google Sheets serverless proxy!',
        detail: `Roster sheet read successfully. Found ${rosterValues.length > 0 ? rosterValues.length - 1 : 0} student(s) registered.`
      });
    } catch (err) {
      console.error(err);
      setTesting(false);
      
      const errMsg = err.message || err.toString();
      let detailMsg = errMsg;
      if (errMsg.includes('GOOGLE_SERVICE_ACCOUNT_KEY')) {
        detailMsg = 'Server Configuration Error: GOOGLE_SERVICE_ACCOUNT_KEY environment variable is missing or invalid on Netlify.';
      } else if (errMsg.includes('403') || errMsg.includes('Forbidden') || errMsg.includes('permission')) {
        detailMsg = 'Access Forbidden: Verify the spreadsheet has been shared with dbtod-278@schoolspreadsheetstuff.iam.gserviceaccount.com as an Editor.';
      }

      setTestResult({
        success: false,
        message: 'Failed to access Google Spreadsheet.',
        detail: detailMsg
      });
    }
  };

  return (
    <div className="settings-panel">
      <h2>Teacher Settings & Configurations</h2>
      <p className="subtitle">Configure your kiosk environment and link your Google Spreadsheet database directly.</p>

      <div className="settings-grid">
        <form onSubmit={handleSubmit} className="settings-form card">
          <h3>Spreadsheet Database Sync</h3>
          
          <div className="input-group">
            <label htmlFor="spreadsheetId">Google Spreadsheet ID</label>
            <input 
              id="spreadsheetId"
              type="text" 
              value={spreadsheetId} 
              onChange={(e) => setSpreadsheetId(e.target.value)} 
              onBlur={() => {
                const cleanId = sanitizeSpreadsheetId(spreadsheetId);
                setSpreadsheetId(cleanId);
                saveSettingsValue('spreadsheetId', cleanId);
              }}
              placeholder="e.g. 1oLlm5USpncAkYOLksp_t1qu4aifHeh1Dl2MiIXCiPUE"
              required
            />
            <small style={{ display: 'block', marginTop: '6px', lineHeight: '1.4' }}>
              Extracts automatically if you paste the entire sheet URL. 
              <br />
              <strong>Important:</strong> Share your Google Sheet with the Service Account email: 
              <code style={{ background: 'rgba(255,255,255,0.1)', padding: '2px 4px', borderRadius: '3px', marginLeft: '4px', fontSize: '11px', color: '#ffeb3b', wordBreak: 'break-all' }}>
                dbtod-278@schoolspreadsheetstuff.iam.gserviceaccount.com
              </code> (Role: Editor).
            </small>
          </div>

          <div className="input-group">
            <label htmlFor="cameraId">Select Camera Device</label>
            <select 
              id="cameraId"
              value={selectedCameraId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedCameraId(val);
                saveSettingsValue('cameraId', val);
              }}
            >
              {cameras.length === 0 ? (
                <option value="">Default Camera</option>
              ) : (
                cameras.map((device, idx) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label || `Camera ${idx + 1}`}
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="input-group">
            <label htmlFor="cameraRotation">Camera Rotation</label>
            <select 
              id="cameraRotation"
              value={cameraRotation}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                setCameraRotation(val);
                saveSettingsValue('cameraRotation', val);
              }}
            >
              <option value="0">0° (Default)</option>
              <option value="90">90° Clockwise</option>
              <option value="180">180° Flip</option>
              <option value="270">270° Counter-Clockwise</option>
            </select>
          </div>

          <div className="input-group checkbox-group">
            <label className="checkbox-label">
              <input 
                type="checkbox" 
                checked={mirrorDisplay} 
                onChange={(e) => {
                  const val = e.target.checked;
                  setMirrorDisplay(val);
                  saveSettingsValue('mirrorDisplay', val);
                }} 
              />
              <span>Mirror Camera Feed (Selfie Mode)</span>
            </label>
          </div>

          <div className="input-group checkbox-group">
            <label className="checkbox-label">
              <input 
                type="checkbox" 
                checked={isDebugMode} 
                onChange={(e) => {
                  const val = e.target.checked;
                  setIsDebugMode(val);
                  saveSettingsValue('isDebugMode', val);
                }} 
              />
              <span>Enable OMR Debug Overlay (shows bubble search circles & camera alignment logs)</span>
            </label>
          </div>

          <div className="calibration-sliders-box" style={{ marginTop: '20px', padding: '15px', background: 'rgba(255,255,255,0.03)', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.08)', marginBottom: '20px' }}>
            <h4 
              onClick={() => setCalibrationCollapsed(!calibrationCollapsed)} 
              style={{ margin: 0, fontSize: '15px', color: '#fff', letterSpacing: '1.5px', textTransform: 'uppercase', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', userSelect: 'none' }}
            >
              <span>OMR Grid Calibration (Fine-Tuning)</span>
              <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)', fontWeight: 'normal' }}>
                {calibrationCollapsed ? 'Expand ➕' : 'Collapse ➖'}
              </span>
            </h4>
            
            {!calibrationCollapsed && (
              <div style={{ marginTop: '18px' }}>
                <div className="input-group" style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: 'rgba(255,255,255,0.7)' }}>
                    Horizontal Spacing Scale: <strong>{gridScaleX.toFixed(3)}x</strong>
                  </label>
                  <input 
                    type="range" 
                    min="0.80" 
                    max="1.30" 
                    step="0.005" 
                    value={gridScaleX} 
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setGridScaleX(val);
                      saveSettingsValue('gridScaleX', val);
                    }} 
                    style={{ width: '100%' }}
                  />
                </div>

                <div className="input-group" style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: 'rgba(255,255,255,0.7)' }}>
                    Vertical Spacing Scale: <strong>{gridScaleY.toFixed(3)}x</strong>
                  </label>
                  <input 
                    type="range" 
                    min="0.80" 
                    max="1.30" 
                    step="0.005" 
                    value={gridScaleY} 
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setGridScaleY(val);
                      saveSettingsValue('gridScaleY', val);
                    }} 
                    style={{ width: '100%' }}
                  />
                </div>

                <div className="input-group" style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: 'rgba(255,255,255,0.7)' }}>
                    Horizontal Offset Shift: <strong>{gridOffsetX > 0 ? `+${gridOffsetX}` : gridOffsetX}px</strong>
                  </label>
                  <input 
                    type="range" 
                    min="-60" 
                    max="60" 
                    step="1" 
                    value={gridOffsetX} 
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setGridOffsetX(val);
                      saveSettingsValue('gridOffsetX', val);
                    }} 
                    style={{ width: '100%' }}
                  />
                </div>

                <div className="input-group" style={{ marginBottom: '15px' }}>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: 'rgba(255,255,255,0.7)' }}>
                    Vertical Offset Shift: <strong>{gridOffsetY > 0 ? `+${gridOffsetY}` : gridOffsetY}px</strong>
                  </label>
                  <input 
                    type="range" 
                    min="-60" 
                    max="60" 
                    step="1" 
                    value={gridOffsetY} 
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setGridOffsetY(val);
                      saveSettingsValue('gridOffsetY', val);
                    }} 
                    style={{ width: '100%' }}
                  />
                </div>

                <div className="input-group" style={{ marginBottom: '5px' }}>
                  <label style={{ display: 'block', marginBottom: '8px', fontSize: '13px', color: 'rgba(255,255,255,0.7)' }}>
                    OMR Bubble Fill Threshold: <strong>{Math.round(gridThreshold * 100)}%</strong>
                  </label>
                  <input 
                    type="range" 
                    min="0.15" 
                    max="0.70" 
                    step="0.01" 
                    value={gridThreshold} 
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setGridThreshold(val);
                      saveSettingsValue('gridThreshold', val);
                    }} 
                    style={{ width: '100%' }}
                  />
                  <small style={{ color: 'rgba(255,255,255,0.4)', fontSize: '11px', display: 'block', marginTop: '4px' }}>
                    Lower values make it more sensitive to light pencil marks. Higher values prevent empty bubbles from triggering false positives.
                  </small>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setGridScaleX(1.0);
                    setGridScaleY(1.0);
                    setGridOffsetX(0);
                    setGridOffsetY(0);
                    setGridThreshold(0.50);
                    
                    const resetSettings = {
                      ...settings,
                      gridScaleX: 1.0,
                      gridScaleY: 1.0,
                      gridOffsetX: 0,
                      gridOffsetY: 0,
                      gridThreshold: 0.50
                    };
                    onSaveSettings(resetSettings);
                  }}
                  className="btn btn-secondary"
                  style={{ width: '100%', marginTop: '15px', padding: '10px', fontSize: '12px', borderColor: 'rgba(255,255,255,0.2)' }}
                >
                  🔄 Reset Calibration to Defaults
                </button>
              </div>
            )}
          </div>

          <div className="form-actions">
            <span style={{ fontSize: '13px', color: '#00E676', display: 'flex', alignItems: 'center', gap: '6px', fontWeight: '500' }}>
              ⚡ Settings Auto-Saved
            </span>
            <button 
              type="button" 
              onClick={handleTestConnection} 
              className="btn btn-secondary"
              disabled={testing}
            >
              {testing ? 'Testing...' : 'Test Spreadsheet Connection'}
            </button>
          </div>

          {testResult && (
            <div className={`alert ${testResult.success ? 'alert-success' : 'alert-danger'}`}>
              <strong>{testResult.message}</strong>
              <p>{testResult.detail}</p>
            </div>
          )}
        </form>

      </div>
    </div>
  );
}
