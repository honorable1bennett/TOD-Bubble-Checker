import React, { useState, useEffect } from 'react';

export default function AuthPanel({ settings, onSaveSettings, setActiveTab, onTriggerLogin }) {
  const [isGisLoaded, setIsGisLoaded] = useState(false);

  // Check if Google GSI SDK is loaded on the page
  useEffect(() => {
    const checkGis = () => {
      if (window.google && window.google.accounts) {
        setIsGisLoaded(true);
      } else {
        setTimeout(checkGis, 500);
      }
    };
    checkGis();
  }, []);

  // Handle Google OAuth Access Token request
  const handleGoogleLogin = () => {
    if (onTriggerLogin) {
      onTriggerLogin();
    }
  };

  const handleLogout = () => {
    const updatedSettings = {
      ...settings,
      token: '',
      tokenExpiry: null,
      userEmail: ''
    };
    onSaveSettings(updatedSettings);
  };

  const hasToken = settings.token && settings.tokenExpiry && settings.tokenExpiry > Date.now();

  return (
    <div className="settings-panel">
      <h2>Google Workspace Authentication</h2>
      <p className="subtitle">Authorize the kiosk using your school Google Workspace account to log student grades directly.</p>

      <div className="settings-grid" style={{ gridTemplateColumns: '1fr' }}>
        <div className="auth-and-instructions card" style={{ maxWidth: '800px', margin: '0 auto', width: '100%' }}>
          <h3>Session Authorization</h3>
          
          {hasToken ? (
            <div className="auth-status active">
              <div className="user-avatar">👤</div>
              <div className="user-details">
                <span className="user-lbl">Authorized Session:</span>
                <span className="user-email">{settings.userEmail}</span>
                <span className="token-expiry">
                  Token expires in {Math.max(0, Math.round((settings.tokenExpiry - Date.now()) / 60000))} minutes
                </span>
              </div>
              <button onClick={handleLogout} className="btn btn-danger btn-sm">Log Out</button>
            </div>
          ) : (
            <div className="auth-status inactive">
              <p>Authorize the kiosk using your teacher Google account to let it read Roster keys and write scores directly to your spreadsheet.</p>
              <button 
                onClick={handleGoogleLogin} 
                className="btn btn-google"
                disabled={!isGisLoaded}
              >
                {!isGisLoaded ? 'Loading Google SDK...' : 'Sign In with Google'}
              </button>
            </div>
          )}

          <div className="setup-guide" style={{ marginTop: '30px' }}>
            <h4>Direct API Setup Checklist</h4>
            <ol>
              <li>Go to the <a href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer">Google Cloud Console</a>.</li>
              <li>Create a new project (e.g. <strong>TOD-Bubble-Reader</strong>).</li>
              <li>Go to <strong>API & Services &gt; Library</strong>. Search for and enable the <strong>Google Sheets API</strong>.</li>
              <li>Configure the <strong>OAuth Consent Screen</strong> (select Internal for school Workspace domains to limit access to teachers only).</li>
              <li>Go to <strong>Credentials &gt; Create Credentials &gt; OAuth client ID</strong>:
                <ul>
                  <li>Application type: <strong>Web application</strong></li>
                  <li>Authorized JavaScript origins: <code>http://localhost:5173</code> (or your Netlify hosting domain)</li>
                </ul>
              </li>
              <li>Copy the generated <strong>Client ID</strong> and paste it in the Settings tab.</li>
              <li>Ensure your Google Sheet is shared with your account and has tabs named: <code>Roster</code>, <code>Lvl1</code>, <code>Lvl2</code>, <code>Lvl3</code>, and <code>Lvl4</code>.</li>
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
