import React, { useState, useEffect, useRef } from 'react';
import KioskScanner from './components/KioskScanner';
import PrintSheet from './components/PrintSheet';
import SettingsPanel from './components/SettingsPanel';
import { detectFinalModeFromUrl } from './utils/finalExamLayout';
import './index.css';

export default function App() {
  const [isFinalMode] = useState(() => detectFinalModeFromUrl());
  const [activeTab, setActiveTab] = useState('scanner');
  const [settings, setSettings] = useState({
    clientId: '834567674549-5dkvbd6r1j526fahd35ubo22jtjf06nd.apps.googleusercontent.com',
    spreadsheetId: '1oLlm5USpncAkYOLksp_t1qu4aifHeh1Dl2MiIXCiPUE',
    isTestMode: false,
    isDebugMode: false,
    gridScaleX: 1.0,
    gridScaleY: 1.0,
    gridOffsetX: 0,
    gridOffsetY: 0,
    gridThreshold: 0.50,
    cameraId: '',
    cameraRotation: 0,
    mirrorDisplay: true,
    token: '',
    tokenExpiry: null,
    userEmail: ''
  });

  const [isLocked, setIsLocked] = useState(false);
  const [unlockProgress, setUnlockProgress] = useState(0);
  const unlockTimerRef = useRef(null);

  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [showMobileSettings, setShowMobileSettings] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Load settings from localStorage on startup
  useEffect(() => {
    const saved = localStorage.getItem('tod_bubble_reader_settings');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        
        setSettings(prev => ({ 
          ...prev, 
          ...parsed,
          clientId: parsed.clientId || '834567674549-5dkvbd6r1j526fahd35ubo22jtjf06nd.apps.googleusercontent.com',
          spreadsheetId: parsed.spreadsheetId || '1oLlm5USpncAkYOLksp_t1qu4aifHeh1Dl2MiIXCiPUE',
          isTestMode: false,
          cameraId: parsed.cameraId || '',
          cameraRotation: parsed.cameraRotation ?? 0,
          mirrorDisplay: parsed.mirrorDisplay ?? true
        }));
      } catch (e) {
        console.error('Failed to parse saved settings:', e);
      }
    }
  }, []);

  const handleSaveSettings = (newSettings) => {
    setSettings(newSettings);
    localStorage.setItem('tod_bubble_reader_settings', JSON.stringify(newSettings));
  };

  const handleLockKiosk = () => {
    if (!settings.spreadsheetId) {
      alert('Please configure your Google Spreadsheet ID in Settings before locking.');
      setActiveTab('settings');
      return;
    }
    setIsLocked(true);
    setActiveTab('scanner');
  };

  // Nav Unlock logic: 3-second press-and-hold
  const startUnlockTimer = () => {
    setUnlockProgress(0);
    let start = Date.now();
    unlockTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min((elapsed / 3000) * 100, 100);
      setUnlockProgress(pct);
      
      if (elapsed >= 3000) {
        clearInterval(unlockTimerRef.current);
        setIsLocked(false);
        setUnlockProgress(0);
      }
    }, 50);
  };

  const cancelUnlockTimer = () => {
    clearInterval(unlockTimerRef.current);
    setUnlockProgress(0);
  };

  if (isMobile) {
    return (
      <div className={`app-root mobile-view ${isLocked ? 'kiosk-mode-active' : ''}`}>
        {/* Floating Settings Gear Button */}
        {!isLocked && (
          <button 
            className="mobile-settings-btn" 
            onClick={() => setShowMobileSettings(true)}
            title="Settings"
          >
            ⚙️
          </button>
        )}

        {/* Full-screen settings overlay */}
        {showMobileSettings && (
          <div className="mobile-settings-overlay">
            <div className="mobile-settings-header">
              <h2 style={{ margin: 0, fontSize: '20px' }}>⚙️ Settings</h2>
              <button 
                className="mobile-settings-close-btn"
                onClick={() => setShowMobileSettings(false)}
              >
                Close
              </button>
            </div>
            <SettingsPanel 
              settings={settings} 
              onSaveSettings={handleSaveSettings} 
            />
          </div>
        )}

        {/* Hidden Unlock Header for Teachers when locked */}
        {isLocked && (
          <div className="kiosk-unlock-bar">
            <div className="kiosk-indicator">
              <span className="live-dot"></span>
              Kiosk Active
            </div>
            <button 
              onMouseDown={startUnlockTimer}
              onMouseUp={cancelUnlockTimer}
              onMouseLeave={cancelUnlockTimer}
              onTouchStart={startUnlockTimer}
              onTouchEnd={cancelUnlockTimer}
              className="btn btn-unlock-hold"
              style={{
                background: `linear-gradient(90deg, rgba(33,150,243,0.2) ${unlockProgress}%, rgba(0,0,0,0.4) ${unlockProgress}%)`
              }}
            >
              Hold 3s to Unlock ({Math.ceil((100 - unlockProgress) / 33)}s)
            </button>
          </div>
        )}

        <main className="app-content">
          <KioskScanner 
            settings={settings} 
            onSaveSettings={handleSaveSettings}
            setIsLocked={setIsLocked}
            setActiveTab={setActiveTab}
            isFinalMode={isFinalMode}
          />
        </main>
      </div>
    );
  }

  return (
    <div className={`app-root ${isLocked ? 'kiosk-mode-active' : ''}`}>
      {/* Navigation Bar */}
      {!isLocked ? (
        <header className="app-header">
          <div className="brand">
            <span className="logo-icon">🎹</span>
            <h1>TOD Bubble Reader</h1>
            {isFinalMode && (
              <span className="final-mode-badge">FINAL EXAM MODE (100 Q)</span>
            )}
          </div>
          <nav className="nav-tabs">
            <button 
              className={`nav-item ${activeTab === 'scanner' ? 'active' : ''}`}
              onClick={() => setActiveTab('scanner')}
            >
              📷 OMR Scanner
            </button>
            <button 
              className={`nav-item ${activeTab === 'print' ? 'active' : ''}`}
              onClick={() => setActiveTab('print')}
            >
              🖨️ Print Sheets
            </button>
            <button 
              className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              ⚙️ Settings
            </button>
          </nav>
          <div className="header-actions">
            <button 
              onClick={handleLockKiosk} 
              className="btn btn-lock"
              title="Lock app in Student Kiosk Mode"
            >
              🔒 Lock Kiosk
            </button>
          </div>
        </header>
      ) : (
        /* Hidden Unlock Header for Teachers */
        <div className="kiosk-unlock-bar">
          <div className="kiosk-indicator">
            <span className="live-dot"></span>
            Kiosk Mode Active
          </div>
          <button 
            onMouseDown={startUnlockTimer}
            onMouseUp={cancelUnlockTimer}
            onMouseLeave={cancelUnlockTimer}
            onTouchStart={startUnlockTimer}
            onTouchEnd={cancelUnlockTimer}
            className="btn btn-unlock-hold"
            style={{
              background: `linear-gradient(90deg, rgba(33,150,243,0.2) ${unlockProgress}%, rgba(0,0,0,0.4) ${unlockProgress}%)`
            }}
          >
            Hold 3s to Unlock Settings ({Math.ceil((100 - unlockProgress) / 33)}s)
          </button>
        </div>
      )}

      {/* Main Tab Content Panels */}
      <main className="app-content">
        {activeTab === 'scanner' && (
          <KioskScanner 
            settings={settings} 
            onSaveSettings={handleSaveSettings}
            setIsLocked={setIsLocked}
            setActiveTab={setActiveTab}
            isFinalMode={isFinalMode}
          />
        )}
        
        {activeTab === 'print' && (
          <PrintSheet isFinalMode={isFinalMode} />
        )}
        
        {activeTab === 'settings' && (
          <SettingsPanel 
            settings={settings} 
            onSaveSettings={handleSaveSettings} 
          />
        )}
      </main>
    </div>
  );
}
