// background.js
// Local secrets live in config.js (gitignored). Copy from config.example.js.

importScripts("config.js");

const API_BASE_URL = EXTENSION_CONFIG.apiBaseUrl || "http://localhost:3000";
const API_KEY = EXTENSION_CONFIG.apiKey || "";
const MERGE_WINDOW_MS = 15 * 60 * 1000;
const LAST_CHECKOUT_KEY = "lastMeetingCheckout";
const ACTIVE_MEETING_SYNC_MS = 30_000;

function apiFetch(path, options = {}) {
  if (!API_KEY || API_KEY === "REPLACE_WITH_EXTENSION_API_KEY") {
    return Promise.reject(new Error("Set apiKey in extension/config.js"));
  }
  return fetch(`${API_BASE_URL}/${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": API_KEY,
      ...(options.headers || {}),
    },
  });
}

function rememberLastCheckout(meetingId, originalStartTime, checkoutTime) {
  chrome.storage.local.set({
    [LAST_CHECKOUT_KEY]: {
      meetingId,
      originalStartTime,
      checkoutTime,
    },
  });
}

function clearLastCheckout() {
  chrome.storage.local.remove(LAST_CHECKOUT_KEY);
}

function mergedStartTimeForMeeting(meetingId, callback) {
  chrome.storage.local.get([LAST_CHECKOUT_KEY], (result) => {
    const last = result[LAST_CHECKOUT_KEY];
    const now = new Date();
    let startTime = now.toISOString();
    let shouldUndo = false;

    if (!last || last.meetingId !== meetingId) {
      clearLastCheckout();
      callback(startTime, shouldUndo);
      return;
    }

    const checkoutTime = new Date(last.checkoutTime);
    if (Number.isNaN(checkoutTime.getTime())) {
      clearLastCheckout();
      callback(startTime, shouldUndo);
      return;
    }

    const gap = now.getTime() - checkoutTime.getTime();
    if (gap < 0 || gap > MERGE_WINDOW_MS) {
      clearLastCheckout();
      callback(startTime, shouldUndo);
      return;
    }

    if (last.originalStartTime) {
      startTime = last.originalStartTime;
      shouldUndo = true;
    } else {
      clearLastCheckout();
    }

    callback(startTime, shouldUndo);
  });
}

function postUndoLastSession(meetingId, callback) {
  apiFetch("api/track/undo-last-session", {
    method: "POST",
    body: JSON.stringify({ meetingId }),
  })
    .then((res) => {
      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
      }
      return res.json();
    })
    .then(() => callback(true))
    .catch((err) => {
      console.error("Failed to undo last session:", err);
      callback(false);
    });
}

function syncActiveMeeting(meeting) {
  const payload = {
    meetingId: meeting.meetingId,
    startTime: meeting.startTime,
    title: `Meet: ${meeting.meetingId}`,
    attendees: Array.from(meeting.attendees || []),
  };

  return apiFetch("api/active-meeting", {
    method: "POST",
    body: JSON.stringify(payload),
  })
    .then((res) => {
      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
      }
      return res.json();
    })
    .catch((err) => {
      console.error("Failed to sync active meeting:", err);
    });
}

function clearActiveMeetingStub(meetingId) {
  const url = `api/active-meeting?meetingId=${encodeURIComponent(meetingId)}`;
  return apiFetch(url, { method: "DELETE" }).catch((err) => {
    console.error("Failed to clear active meeting stub:", err);
  });
}

function hasOpenTabForMeeting(activeMeetings, meetingId, exceptTabId) {
  return Object.entries(activeMeetings).some(([tabId, meeting]) => {
    if (Number(tabId) === exceptTabId) return false;
    return meeting.meetingId === meetingId;
  });
}

function trackMeetingLeave(meeting, tabId, activeMeetingsAfterLeave) {
  const endTime = new Date().toISOString();
  console.log(`Left meeting ${meeting.meetingId} at ${endTime}`);

  rememberLastCheckout(meeting.meetingId, meeting.startTime, endTime);

  apiFetch("api/track", {
    method: "POST",
    body: JSON.stringify({
      meetingId: meeting.meetingId,
      startTime: meeting.startTime,
      endTime,
      attendees: Array.from(meeting.attendees || []),
      source: "extension",
    }),
  })
    .then((res) => {
      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
      }
      return res.json();
    })
    .then((data) => {
      console.log("Tracking data sent successfully:", data);
      chrome.storage.local.set({
        lastSyncStatus: "success",
        lastSyncTime: new Date().toISOString(),
      });

      if (!hasOpenTabForMeeting(activeMeetingsAfterLeave, meeting.meetingId, tabId)) {
        clearActiveMeetingStub(meeting.meetingId);
      }
    })
    .catch((err) => {
      console.error("Failed to send tracking data:", err);
      chrome.storage.local.set({
        lastSyncStatus: "error",
        lastSyncError: err.message,
        lastSyncTime: new Date().toISOString(),
      });
    });
}

function beginMeeting(tabId, meetingId) {
  mergedStartTimeForMeeting(meetingId, (startTime, shouldUndo) => {
    const startJoin = () => {
      chrome.storage.local.get(["activeMeetings"], (result) => {
        const activeMeetings = result.activeMeetings || {};
        const meeting = {
          meetingId,
          startTime,
          attendees: activeMeetings[tabId]?.attendees || [],
        };
        activeMeetings[tabId] = meeting;
        chrome.storage.local.set({ activeMeetings }, () => {
          syncActiveMeeting(meeting);
        });
      });
    };

    if (!shouldUndo) {
      startJoin();
      return;
    }

    postUndoLastSession(meetingId, (success) => {
      if (success) {
        clearLastCheckout();
      } else {
        console.log("Merge undo failed; starting fresh meeting segment");
        clearLastCheckout();
        startTime = new Date().toISOString();
      }
      startJoin();
    });
  });
}

function parseMeetingFromUrl(url) {
  try {
    if (!url.includes("meet.google.com/")) return null;
    const meetingId = new URL(url).pathname.slice(1);
    if (!meetingId || meetingId.startsWith("_meet")) return null;
    return meetingId;
  } catch (e) {
    return null;
  }
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!tab.url) return;

  const newMeetingId = parseMeetingFromUrl(tab.url);
  const isMeetingUrl = Boolean(newMeetingId);

  chrome.storage.local.get(["activeMeetings"], (result) => {
    const activeMeetings = result.activeMeetings || {};
    const currentMeeting = activeMeetings[tabId];

    if (currentMeeting) {
      if (!isMeetingUrl || currentMeeting.meetingId !== newMeetingId) {
        delete activeMeetings[tabId];
        chrome.storage.local.set({ activeMeetings }, () => {
          trackMeetingLeave(currentMeeting, tabId, activeMeetings);
        });
      }
    }

    if (isMeetingUrl && !activeMeetings[tabId]) {
      beginMeeting(tabId, newMeetingId);
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.local.get(["activeMeetings"], (result) => {
    const activeMeetings = result.activeMeetings || {};
    if (!activeMeetings[tabId]) return;

    const meeting = activeMeetings[tabId];
    delete activeMeetings[tabId];
    chrome.storage.local.set({ activeMeetings }, () => {
      trackMeetingLeave(meeting, tabId, activeMeetings);
    });
  });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "MEETING_ATTENDEES" && sender.tab) {
    const tabId = sender.tab.id;
    chrome.storage.local.get(["activeMeetings"], (result) => {
      const activeMeetings = result.activeMeetings || {};
      if (!activeMeetings[tabId]) return;

      const currentAttendees = new Set(activeMeetings[tabId].attendees || []);
      message.attendees.forEach((a) => currentAttendees.add(a));
      activeMeetings[tabId].attendees = Array.from(currentAttendees);
      chrome.storage.local.set({ activeMeetings }, () => {
        syncActiveMeeting(activeMeetings[tabId]);
      });
    });
  }
});

setInterval(() => {
  chrome.storage.local.get(["activeMeetings"], (result) => {
    const activeMeetings = result.activeMeetings || {};
    Object.values(activeMeetings).forEach((meeting) => {
      syncActiveMeeting(meeting);
    });
  });
}, ACTIVE_MEETING_SYNC_MS);
