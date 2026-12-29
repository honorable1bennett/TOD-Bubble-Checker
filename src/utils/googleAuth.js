// Google Service Account Client-Side Authentication
// Uses browser-native Web Crypto API to sign RS256 JWT assertions

const CREDENTIALS = {
  client_email: "dbtod-278@schoolspreadsheetstuff.iam.gserviceaccount.com",
  private_key: "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC21t0z/WlR3Ign\nfFg3VLw4cdG4eVhlIisNN+KUms+aLzHPPqMNIuRZmdCaSOPHF+pM5Koj+503fw3W\nS0PODTqhEH3O8Cn8izf6vf/G7YDEk/5Jo72FehNPXYyWLuv/NBEblzyfin+RRg/p\nA+7skb8s6wOzCtBpG6oEL2509RKFmJ8K4STwA3gw5R1EzQqKd/guPNVgH1e8BkSV\nLAeghMKpbtNJFABKO4PLitemzKiXY1jS8h+fIGfOYL7YyFmKxA69v3emA1LvQ1j7\nXcJ4F9+wk1oDz3V8kF/d07RRd/XihuZXVgzvKdKEGMq7WVacu0m/JX/grLci++AW\nZ46Sjc/tAgMBAAECggEABrQ8KiLZkMHYUDJT/btip2MtAGmanyKwl2x8J1zBzfJ7\nDhFK4zlrTAnCx1Vy3KL42VbtEiKwsg87j6b01oJPqwYyxrqxn2vvYodC8KVWul5+\nzW5ujY1bVealOACCcLoVAoD6HRNz9/ysqquVQCFb9Cat3QvBdokoI70lfK5bvoA5\nORRaRhgTtq1VSY2o6T2qxJ4TJIbiqG6jnO0GOECedtZYHdIIrtmT6GrOVnL0XFbK\nekU6H/Dnc4VykpwIKzR2LR1fYijpuCe5HHigKE3mGhrRVqPDJsqNkvvyAYd1O0/j\ng6G0TJNwGZq2hlnJDi0XL1G7CrM0qPzP44yLUgoRQQKBgQDkZwOXwDInh6umFVxE\nksqVKkxVTfuIVCYmwoaGBDs5bzfhSatKRgDc5IiqNAlk9GCpCHqLlQNwC650En8a\n91hlT6kUhIDA2ORJ+H4X/rZDnM2XI7NE2IFLbNO7VQu7FNl5530hEvQsj4WI9C59\ncVtkuDgVWwYTGyTBbwhNZWZZHQKBgQDM7nvt3yJoVnFmQjIwTGqW3ex6QQL6aVXU\nyYX09PC3oJ0dqKy7dkx4BzZMbCBlDpfaZdMMZ4o6uYucREA2dD7gjZAaGUZ/pluD\nwFF7tqHOXFSTUBDrcQ+S1uWo7cc8GziTKN9tYAT/OdeH+g6uIk2+2CsPfyBDfZ22\nGyC7u/lpEQKBgQCG95S47Lr2fwZgi0jNwMxzXt5inkVf5xHwX4zszr1MkDs+JrFQ\nn5NM9MMJiNxwSrR/zmHT78drQ4vgTTnM7pLOs0cft7j5vHESgQPKHBsKUzNt94us\nyB+HOZTYo0XeVFC6558alz+wwVLQfjKmsACowO9rNzGcwrJyl7EZQy06xQKBgBLP\n0ZCEayQoy0AX04ObgC1ZMdwHG77g7IAb/6/8zBwPIl0WnsSWl25tOw7I3jBopofl\n0PnSh13cqnQtz7cv9JWoaRH8P/x3yO7POKuimDfZQepD70mtl0BjebGIIkHiPc9E\ncT4ZElxbcu2IhtB1Va2vKkTB5rRLU67jzp1tI/gBAoGBALVOWBA+ZtiwtoFCOxeN\nkgbhUDWU0XgoLzZKOE5nTTF3pjNhYx68nKAkRmyfmcZg077UAxYg5zhvjNWRno3l\n280u1/IQLsYvEDOy2XSyzKcBXXwZ79DE1WmE33Ce7LcBz69UaVD6Iz6zfn8R78KM\nrg3gnPkjIHur2hHhEi4L1Sxb\n-----END PRIVATE KEY-----\n"
};

let cachedToken = null;
let cachedTokenExpiry = 0;

// Base64Url encoder helper
function base64url(source) {
  let encoded = '';
  if (typeof source === 'string') {
    encoded = window.btoa(unescape(encodeURIComponent(source)));
  } else {
    let binary = '';
    const bytes = new Uint8Array(source);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    encoded = window.btoa(binary);
  }
  return encoded
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

// Convert PEM PKCS#8 key into ArrayBuffer and import for signing
async function importPrivateKey(pem) {
  const cleanPem = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  
  const binaryDerString = window.atob(cleanPem);
  const len = binaryDerString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryDerString.charCodeAt(i);
  }
  
  return await window.crypto.subtle.importKey(
    "pkcs8",
    bytes.buffer,
    {
      name: "RSASSA-PKCS1-v1_5",
      hash: { name: "SHA-256" }
    },
    false,
    ["sign"]
  );
}

export async function getServiceAccountToken() {
  const now = Math.floor(Date.now() / 1000);
  
  // Return cached token if valid for at least 5 more minutes
  if (cachedToken && cachedTokenExpiry > now + 300) {
    return cachedToken;
  }

  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: CREDENTIALS.client_email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now
  };

  const encodedHeader = base64url(JSON.stringify(header));
  const encodedPayload = base64url(JSON.stringify(payload));
  const stringToSign = `${encodedHeader}.${encodedPayload}`;

  const privateKey = await importPrivateKey(CREDENTIALS.private_key);
  const encoder = new TextEncoder();
  const dataToSign = encoder.encode(stringToSign);
  
  const signatureBuffer = await window.crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    privateKey,
    dataToSign
  );

  const encodedSignature = base64url(signatureBuffer);
  const assertion = `${stringToSign}.${encodedSignature}`;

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
  cachedToken = tokenData.access_token;
  cachedTokenExpiry = now + tokenData.expires_in;
  return cachedToken;
}
