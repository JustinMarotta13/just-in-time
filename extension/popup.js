document.addEventListener('DOMContentLoaded', () => {
  // Load current state
  updateUI();

  // Handle test connection button
  document.getElementById('testConnectionBtn').addEventListener('click', testConnection);
});

function updateUI() {
  chrome.storage.local.get(['activeMeetings', 'lastSyncStatus', 'lastSyncTime', 'lastSyncError'], (result) => {
    // Update Active Meetings
    const activeMeetings = result.activeMeetings || {};
    const meetingIds = Object.values(activeMeetings).map(m => m.meetingId);
    const count = meetingIds.length;
    
    document.getElementById('activeMeetingsCount').textContent = `${count} meeting(s) tracked`;
    
    const listEl = document.getElementById('activeMeetingsList');
    if (count > 0) {
      listEl.textContent = `IDs: ${meetingIds.join(', ')}`;
    } else {
      listEl.textContent = 'Join a Google Meet to start tracking';
    }

    // Update Sync Status
    const statusEl = document.getElementById('lastSyncStatus');
    const timeEl = document.getElementById('lastSyncTime');
    
    if (result.lastSyncStatus === 'success') {
      statusEl.innerHTML = '<span class="status-indicator status-success"></span>Success';
    } else if (result.lastSyncStatus === 'error') {
      statusEl.innerHTML = `<span class="status-indicator status-error"></span>Error: ${result.lastSyncError || 'Unknown'}`;
    } else {
      statusEl.innerHTML = '<span class="status-indicator status-unknown"></span>No syncs yet';
    }

    if (result.lastSyncTime) {
      timeEl.textContent = new Date(result.lastSyncTime).toLocaleString();
    }
  });
}

function testConnection() {
  const btn = document.getElementById('testConnectionBtn');
  const resultEl = document.getElementById('testResult');
  
  btn.disabled = true;
  btn.textContent = 'Testing...';
  resultEl.style.display = 'none';

  const apiKey = (typeof EXTENSION_CONFIG !== 'undefined' && EXTENSION_CONFIG.apiKey) || '';
  const apiBaseUrl = (typeof EXTENSION_CONFIG !== 'undefined' && EXTENSION_CONFIG.apiBaseUrl) || 'http://localhost:3000';
  if (!apiKey || apiKey === 'REPLACE_WITH_EXTENSION_API_KEY') {
    showResult('Set apiKey in extension/config.js (see config.example.js).', false);
    btn.disabled = false;
    btn.textContent = 'Test Connection';
    return;
  }

  // Send a test OPTIONS request to verify CORS and connectivity
  fetch(`${apiBaseUrl}/api/track`, {
    method: 'OPTIONS',
    headers: {
      'x-api-key': apiKey,
    }
  })
  .then(res => {
    if (res.ok) {
      showResult('Connection successful! Backend is reachable.', true);
    } else {
      showResult(`Connection failed. Status: ${res.status}`, false);
    }
  })
  .catch(err => {
    showResult(`Connection failed: ${err.message}`, false);
  })
  .finally(() => {
    btn.disabled = false;
    btn.textContent = 'Test Connection';
  });
}

function showResult(message, isSuccess) {
  const resultEl = document.getElementById('testResult');
  resultEl.textContent = message;
  resultEl.className = isSuccess ? 'success-text' : 'error-text';
  resultEl.style.display = 'block';
}