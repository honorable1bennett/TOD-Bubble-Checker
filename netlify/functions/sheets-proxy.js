import crypto from 'crypto';

// Generate Google API Access Token using JWT authentication
async function getAccessToken(credentials) {
  const now = Math.floor(Date.now() / 1000);
  const claimSet = {
    iss: credentials.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now
  };
  
  const header = { alg: "RS256", typ: "JWT" };
  const encodedHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify(claimSet)).toString("base64url");
  
  const signInput = `${encodedHeader}.${encodedPayload}`;
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signInput);
  
  const signature = signer.sign(credentials.private_key, "base64url");
  const assertion = `${signInput}.${signature}`;
  
  const tokenUrl = "https://oauth2.googleapis.com/token";
  const bodyParams = new URLSearchParams();
  bodyParams.append("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer");
  bodyParams.append("assertion", assertion);
  
  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: bodyParams.toString()
  });
  
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Google token exchange failed: ${errText}`);
  }
  
  const tokenData = await res.json();
  return tokenData.access_token;
}

export async function handler(event, context) {
  // Coerce CORS or methods that are not POST
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 200,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS"
      },
      body: ""
    };
  }

  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  try {
    const serviceAccountKey = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
    if (!serviceAccountKey) {
      return {
        statusCode: 500,
        body: JSON.stringify({ error: { message: "Server Configuration Error: GOOGLE_SERVICE_ACCOUNT_KEY environment variable is missing on Netlify." } })
      };
    }

    let credentials;
    try {
      credentials = JSON.parse(serviceAccountKey);
    } catch (e) {
      return {
        statusCode: 500,
        body: JSON.stringify({ error: { message: "Server Configuration Error: GOOGLE_SERVICE_ACCOUNT_KEY is not a valid JSON string." } })
      };
    }

    const body = JSON.parse(event.body || "{}");
    const { action, spreadsheetId, level, scoreData } = body;

    if (!action || !spreadsheetId) {
      return {
        statusCode: 400,
        body: JSON.stringify({ error: { message: "Missing action or spreadsheetId parameters." } })
      };
    }

    // Generate authorized access token for the request
    const token = await getAccessToken(credentials);

    const API_BASE = "https://sheets.googleapis.com/v4/spreadsheets";
    const cleanId = spreadsheetId.trim();

    if (action === "fetchRoster") {
      const url = `${API_BASE}/${cleanId}/values/Roster!A:E?valueRenderOption=FORMATTED_VALUE`;
      const res = await fetch(url, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      
      const text = await res.text();
      return {
        statusCode: res.status,
        headers: { 
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*"
        },
        body: text
      };
    } 
    
    else if (action === "fetchAnswerKey") {
      const tabName = `Lvl${level}`;
      const url = `${API_BASE}/${cleanId}/values/${tabName}!A:G?valueRenderOption=FORMATTED_VALUE`;
      const res = await fetch(url, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      
      const text = await res.text();
      return {
        statusCode: res.status,
        headers: { 
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*"
        },
        body: text
      };
    } 
    
    else if (action === "logPerfectScore") {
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

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
      });

      if (res.ok) {
        const text = await res.text();
        return {
          statusCode: 200,
          headers: { 
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*"
          },
          body: text
        };
      }

      // Check if sheet range error (Perfect Scores tab doesn't exist)
      const text = await res.text();
      let isRangeError = false;
      try {
        const err = JSON.parse(text);
        if (err.error?.message?.toLowerCase().includes("range")) {
          isRangeError = true;
        }
      } catch (e) {
        if (text.includes("range")) {
          isRangeError = true;
        }
      }

      if (res.status === 400 && isRangeError) {
        console.log("Perfect Scores tab missing. Re-creating tab automatically...");
        
        // 1. Create tab
        const createUrl = `${API_BASE}/${cleanId}:batchUpdate`;
        const createPayload = {
          requests: [{ addSheet: { properties: { title: "Perfect Scores" } } }]
        };
        const createRes = await fetch(createUrl, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(createPayload)
        });
        if (!createRes.ok) {
          const createErr = await createRes.text();
          return { statusCode: createRes.status, body: createErr };
        }

        // 2. Write headers
        const headerUrl = `${API_BASE}/${cleanId}/values/'Perfect Scores'!A1:E1?valueInputOption=USER_ENTERED`;
        const headerPayload = {
          values: [["Timestamp", "Student ID", "Student Name", "Level", "Score"]]
        };
        const headerRes = await fetch(headerUrl, {
          method: "PUT",
          headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(headerPayload)
        });
        if (!headerRes.ok) {
          const headerErr = await headerRes.text();
          return { statusCode: headerRes.status, body: headerErr };
        }

        // 3. Retry append operation
        const retryRes = await fetch(url, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        });
        
        const retryText = await retryRes.text();
        return {
          statusCode: retryRes.status,
          headers: { 
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*"
          },
          body: retryText
        };
      } else {
        return {
          statusCode: res.status,
          headers: { 
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*"
          },
          body: text
        };
      }
    }

    return {
      statusCode: 400,
      body: JSON.stringify({ error: { message: `Unsupported proxy action: ${action}` } })
    };
  } catch (err) {
    console.error("Sheets proxy internal error:", err);
    return {
      statusCode: 500,
      headers: { 
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*"
      },
      body: JSON.stringify({ error: { message: `Internal serverless proxy error: ${err.message}` } })
    };
  }
};
