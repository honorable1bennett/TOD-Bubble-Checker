/**
 * Theory of the Day Bubble Reader Backend
 * Deployed as a Web App:
 * - Execute as: Me
 * - Who has access: Anyone
 */

// POST requests entry point
function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents);
    var studentId = String(payload.studentId).trim();
    var rawAnswers = payload.answers; // 2D array: 6 rows x 9 columns (booleans)
    var authToken = payload.authToken; // Teacher's OAuth token
    var sheetId = payload.sheetId; // Target Spreadsheet ID (optional)
    
    // Optional secure authentication check
    var teacherEmail = "Authorized User";
    if (authToken) {
      teacherEmail = verifyToken(authToken);
      if (!teacherEmail) {
        return jsonResponse({ success: false, error: "Unauthorized: Invalid Google SSO token." });
      }
    }
    
    // Open Spreadsheet
    var ss = sheetId ? SpreadsheetApp.openById(sheetId) : SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) {
      return jsonResponse({ success: false, error: "Spreadsheet not found or inaccessible." });
    }
    
    // 1. Roster Lookup
    var rosterSheet = ss.getSheetByName("Roster");
    if (!rosterSheet) {
      return jsonResponse({ success: false, error: "'Roster' tab not found in spreadsheet." });
    }
    
    var rosterData = rosterSheet.getDataRange().getValues();
    if (rosterData.length < 2) {
      return jsonResponse({ success: false, error: "'Roster' tab is empty." });
    }
    
    // Identify columns from headers
    var headers = rosterData[0].map(function(h) { return String(h).trim().toLowerCase(); });
    var idColIndex = headers.indexOf("student id");
    if (idColIndex === -1) idColIndex = headers.indexOf("id");
    if (idColIndex === -1) idColIndex = 0; // fallback to column A
    
    var nameColIndex = headers.indexOf("student name");
    if (nameColIndex === -1) nameColIndex = headers.indexOf("name");
    if (nameColIndex === -1) nameColIndex = 1; // fallback to column B
    
    var levelColIndex = headers.indexOf("level");
    if (levelColIndex === -1) levelColIndex = 2; // fallback to column C
    
    var studentRow = null;
    for (var r = 1; r < rosterData.length; r++) {
      var rowId = String(rosterData[r][idColIndex]).trim();
      if (rowId === studentId) {
        studentRow = rosterData[r];
        break;
      }
    }
    
    if (!studentRow) {
      return jsonResponse({ success: false, error: "Student ID " + studentId + " not found in roster." });
    }
    
    var studentName = String(studentRow[nameColIndex]).trim();
    // Parse level, normalize to integer (1, 2, 3, or 4)
    var studentLevelStr = String(studentRow[levelColIndex]).replace(/\D/g, "");
    var studentLevel = parseInt(studentLevelStr, 10);
    if (isNaN(studentLevel) || studentLevel < 1 || studentLevel > 4) {
      return jsonResponse({ success: false, error: "Invalid level assigned to student in Roster: " + studentRow[levelColIndex] });
    }
    
    // 2. Fetch Answer Key for Student's Level & Current Date
    var levelTabName = "Lvl" + studentLevel;
    var levelSheet = ss.getSheetByName(levelTabName);
    if (!levelSheet) {
      return jsonResponse({ success: false, error: "'" + levelTabName + "' answer key tab not found." });
    }
    
    var keyData = levelSheet.getDataRange().getValues();
    if (keyData.length < 2) {
      return jsonResponse({ success: false, error: "'" + levelTabName + "' answer key tab is empty." });
    }
    
    // Locate row for current date
    // We expect Date in Column A. KeyAnswers in Columns B-G.
    // The client can send a local date string (YYYY-MM-DD) to prevent timezone mismatch.
    var targetDateString = payload.localDate || getLocalDateString();
    var keyRow = null;
    
    for (var k = 1; k < keyData.length; k++) {
      var cellVal = keyData[k][0];
      var cellDateStr = "";
      if (cellVal instanceof Date) {
        cellDateStr = formatAppsScriptDate(cellVal);
      } else {
        cellDateStr = formatAppsScriptDate(new Date(cellVal));
      }
      
      if (cellDateStr === targetDateString) {
        keyRow = keyData[k];
        break;
      }
    }
    
    if (!keyRow) {
      return jsonResponse({ success: false, error: "No answer key found for date " + targetDateString + " (Level " + studentLevel + ")." });
    }
    
    // Key answers are in the next 6 columns (B to G)
    var keyAnswers = [];
    for (var c = 1; c <= 6; c++) {
      keyAnswers.push(String(keyRow[c] !== undefined ? keyRow[c] : "").trim());
    }
    
    // 3. Translate Student's OMR Bubbles to Answer Strings
    // Columns OMR mappings
    var l124Map = ['A', 'B', 'C', 'D', 'E', 'F', 'G', '#', 'b'];
    var l3Map   = ['d', 'r', 'm', 'f', 's', 'l', 't', '', ''];
    var activeMap = (studentLevel === 3) ? l3Map : l124Map;
    
    var studentAnswers = [];
    for (var rowIdx = 0; rowIdx < 6; rowIdx++) {
      var studentRowBubbles = rawAnswers[rowIdx] || [];
      var ansString = "";
      for (var colIdx = 0; colIdx < 9; colIdx++) {
        if (studentRowBubbles[colIdx]) {
          ansString += activeMap[colIdx];
        }
      }
      studentAnswers.push(ansString);
    }
    
    // 4. Calculate Score
    var score = 0;
    var questionDetails = [];
    for (var qIdx = 0; qIdx < 6; qIdx++) {
      var sAns = studentAnswers[qIdx];
      var kAns = keyAnswers[qIdx];
      var isCorrect = (sAns.toLowerCase() === kAns.toLowerCase());
      if (isCorrect) {
        score++;
      }
      questionDetails.push({
        question: qIdx + 1,
        studentAnswer: sAns,
        correctAnswer: kAns,
        correct: isCorrect
      });
    }
    
    var isPerfect = (score === 6);
    
    // 5. If Perfect Score (6/6), Log to "Perfect Scores" Tab
    if (isPerfect) {
      var logSheet = ss.getSheetByName("Perfect Scores");
      if (!logSheet) {
        logSheet = ss.insertSheet("Perfect Scores");
        logSheet.appendRow(["Timestamp", "Student ID", "Student Name", "Level", "Score"]);
      }
      
      var timestamp = new Date();
      logSheet.appendRow([timestamp, studentId, studentName, "Level " + studentLevel, score]);
    }
    
    return jsonResponse({
      success: true,
      studentId: studentId,
      name: studentName,
      level: studentLevel,
      score: score,
      perfect: isPerfect,
      questions: questionDetails,
      date: targetDateString,
      logged: isPerfect
    });
    
  } catch (err) {
    return jsonResponse({ success: false, error: err.toString() });
  }
}

// Enable CORS and helper JSON responses
function jsonResponse(data) {
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}

// Verify OAuth token info
function verifyToken(token) {
  try {
    var response = UrlFetchApp.fetch("https://oauth2.googleapis.com/tokeninfo?access_token=" + encodeURIComponent(token));
    var json = JSON.parse(response.getContentText());
    return json.email;
  } catch (e) {
    return null;
  }
}

// Format Date object to YYYY-MM-DD
function formatAppsScriptDate(date) {
  if (isNaN(date.getTime())) return "";
  var yyyy = date.getFullYear();
  var mm = String(date.getMonth() + 1).padStart(2, "0");
  var dd = String(date.getDate()).padStart(2, "0");
  return yyyy + "-" + mm + "-" + dd;
}

// Get Local Date String in YYYY-MM-DD
function getLocalDateString() {
  var date = new Date();
  return formatAppsScriptDate(date);
}
