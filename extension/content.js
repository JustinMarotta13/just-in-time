// content.js

// Clean a raw string into a proper name
function cleanName(rawName) {
  if (!rawName || typeof rawName !== 'string') return null;
  let name = rawName.trim();
  
  // Reject strings that are too long
  if (name.length > 40) return null;
  // Reject strings containing CSS symbols
  if (/[{};]/.test(name)) return null;

  // Reject exact matches for generic UI labels
  const lowerName = name.toLowerCase();
  const blockedLabels = [
    "everyone", "you", "presentation", "meeting host",
    "sticker", "stickers", "pen", "eraser", "text box", "sticky note", "lines and shapes", "circle", "rectangle", "line", "arrow", "color", "black", "green", "red", "blue", "yellow", "white", "clear all", "stop annotating", "enter full screen", "you are presenting", "show my screen anyway", "stop presenting", "zoom in", "zoom out", "unpin"
  ];
  if (blockedLabels.includes(lowerName)) return null;

  // Remove common Google Meet suffixes and noisy strings
  name = name.replace(/\s*\(You\)/i, '');
  name = name.replace(/\s*\(Meeting host\)/i, '');
  name = name.replace(/\s*\(Presentation\)/i, '');
  name = name.replace(/Show more actions for\s*/i, '');
  name = name.replace(/More options for\s*/i, '');
  name = name.replace(/\s*started presenting\s*/i, '');
  name = name.replace(/\s*joined\s*/i, '');
  name = name.replace(/\s*left\s*/i, '');
  
  // Try to find "More options for <Name>" with a non-greedy match.
  // The trailing (?=[A-Z]|Others|$) checks for a capital letter, the word "Others", or the end of the string to stop the match.
  const moreOptionsMatch = name.match(/More options for\s+([a-zA-Z\s]+?)(?:[A-Z]|Others|$)/);
  if (moreOptionsMatch && moreOptionsMatch[1].trim().length > 0) {
     name = moreOptionsMatch[1].trim();
  } else {
     // If no "More options for", it might just be the duplicated name at the end
     // e.g. "Tejaswini MalagaTejaswini Malagadevices"
     // We will strip devices first
     name = name.replace(/devices$/i, '');
     name = name.replace(/Others might still see your full video\./i, '');
     
     // Deduplicate 3x
     const thirdLen = Math.floor(name.length / 3);
     if (name.length > 0 && name.length % 3 === 0) {
         const firstThird = name.substring(0, thirdLen);
         const secondThird = name.substring(thirdLen, thirdLen * 2);
         const thirdThird = name.substring(thirdLen * 2);
         if (firstThird === secondThird && secondThird === thirdThird) {
             name = firstThird;
         }
     }
     
     // Deduplicate 2x
     const halfLen = Math.floor(name.length / 2);
     if (name.length > 0 && name.length % 2 === 0) {
         const firstHalf = name.substring(0, halfLen);
         const secondHalf = name.substring(halfLen);
         if (firstHalf === secondHalf) {
             name = firstHalf;
         }
     }
  }
  name = name.replace(/.*More options for\s*/i, '');
  
  // After all specific replacements, if we are left with a very long string, it's probably junk
  if (name.length > 40) return null;
  
  name = name.trim();
  
  // Final safety checks
  if (name.includes('ink-canvas')) return null;
  if (name.includes('{') || name.includes('}')) return null;
  
  // Just in case it's still weirdly formatted, let's explicitly strip out the "Others might..." if it leaked through
  name = name.replace(/Others might still see your full video\./i, '');
  
  return name.length > 0 ? name : null;
}

function getAttendees() {
  const attendees = new Set();

  const addName = (name) => {
    const cleaned = cleanName(name);
    if (cleaned) attendees.add(cleaned);
  };

  // Strategy 1: The most reliable selector (Tiles & List)
  document.querySelectorAll('[data-self-name]').forEach(el => addName(el.textContent));

  // Strategy 2 (Removed because it scraped too much noisy CSS/UI text via textContent)

  // Strategy 3: Action buttons using templates
  document.querySelectorAll('[aria-label]').forEach(el => {
    const label = el.getAttribute('aria-label');
    if (!label) return;
    
    const matchShowMore = label.match(/^Show more actions for (.*)$/i);
    if (matchShowMore) addName(matchShowMore[1]);

    const matchMoreOptions = label.match(/^More options for (.*)$/i);
    if (matchMoreOptions) addName(matchMoreOptions[1]);

    const matchMute = label.match(/^Mute (.*)$/i);
    if (matchMute) addName(matchMute[1]);

    const matchPin = label.match(/^Pin (.*) to your main screen$/i);
    if (matchPin) addName(matchPin[1]);

    const matchUnpin = label.match(/^Unpin (.*) from your main screen$/i);
    if (matchUnpin) addName(matchUnpin[1]);
  });

  // Strategy 4: Generic list items fallback
  document.querySelectorAll('div[role="listitem"]').forEach(el => {
    const title = el.getAttribute('title');
    if (title) addName(title);
    
    // Sometimes it's only in aria-label, but we need to be careful not to grab
    // complex composite labels. Let's look for simple labels that just contain a name
    // or known safe templates.
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && !title && ariaLabel.length < 40 && !ariaLabel.includes('more_vert') && !ariaLabel.includes('keep_outlinePin')) {
      // If it doesn't match our known button templates, it might be a raw name
      // Strategy 3 already handles the known templates, so here we just look for simple strings
      // that might represent the participant in the list.
      addName(ariaLabel);
    }
  });

  return Array.from(attendees);
}

let scrapeTimeout;

function triggerScrape() {
  clearTimeout(scrapeTimeout);
  scrapeTimeout = setTimeout(() => {
    const attendees = getAttendees();
    if (attendees.length > 0) {
      chrome.runtime.sendMessage({
        type: 'MEETING_ATTENDEES',
        attendees: attendees
      });
    }
  }, 1000); // debounce 1 second
}

// Scrape periodically as a reliable heartbeat
setInterval(() => {
  triggerScrape();
}, 5000);

// Use MutationObserver for live updates when the DOM changes (e.g. people join/leave, panels open)
const observer = new MutationObserver((mutations) => {
  triggerScrape();
});

// Start observing the document body for injected participant lists/tiles
observer.observe(document.body, { childList: true, subtree: true });

// Initial scrape
triggerScrape();
