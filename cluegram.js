// ==========================================================================
// 11th Floor Cluegram — Core Interactive Game Engine & Archive Integration
// v0.5 changes (marked "v0.5"), same rules as TYKB and Questions:
//  - First wrong answer of the session recorded (a timeout never counts)
//  - Every fall logged in stats (floor + wrong/timeout)
//  - Attempt counter, receipt reads "on Nth attempt", date, Accuracy (x/10)
//  - Falls say "Ground Floor", never "1st floor"
//  - Flash after a correct answer is 0.4s (was 0.8s)
//  - Archive list loads in batches of 5 instead of 100 requests at once
//  - "?" rules pop-up, landing screen only
//  - Debug switch: cluegram.html?debug=win&attempt=3&fail=4&time=92
// v0.7: CHILL MODE. The start screen has a Timed / Chill switch (choice remembered on the device).
//  - Chill: no 20-second floor timer and no timeout. The big clock still runs. A wrong answer still drops you to Ground Floor.
//  - Chill keeps its own stats (key 11th_floor_cluegram_stats_chill). Timed stats are untouched (key 11th_floor_cluegram_stats).
//  - Chill receipts show a MODE line. The stats window has Timed / Chill tabs. Rules text explains Chill.
//  - Both modes can be played on the same day. Debug preview: cluegram.html?debug=win&mode=chill
// v0.6.4: the first-floor message is now a callout box above the clue (was five typed lines in the floor-rule line, v0.6.3).
//  - One line: "Solve the anagram from the clue provided". Types out once, then stays until the player taps their first letter.
//  - First-time players only (never played and not seen before). Tap the box to show the full line at once.
//  - Preview without clearing anything: add ?intro=1 to the address. Nothing is saved in preview.
//  - Nothing about the clocks changes. Seen flag: 11th_floor_cluegram_intro_seen (set on the first letter tap).
// v0.6.2: Start Climb and Submit now buzz the moment they are pressed (a short tap, like Clusters).
//  - Submit still gives its own buzz afterwards for a correct answer or a fall.
// v0.6.1: haptics added (same patterns as the other games: tap, correct, fall, victory)
// v0.6: dated queue + manifest (cluegram-manifest.json), game day changes at 03:00 London time,
//  - Replay list reads the manifest instead of guessing file names (old way kept as a fallback)
// ==========================================================================

document.addEventListener('DOMContentLoaded', () => {
    // Current Game State Variables
    let currentFloorIndex = 0; // 0 = 1st Floor, 9 = 10th Floor
    let userGuess = [];
    let rackTiles = [];
    let isProcessing = false;
    let soundEnabled = true;
    let activeGameData = [];
    let manifestData = null; // v0.6
    let dailyReady = Promise.resolve(); // v0.6

    // v0.5: attempt and accuracy tracking
    let attemptsToday = 1;
    let firstWrongFloor = null; // floor of first WRONG ANSWER (timeouts never count)
    let debugMode = false;
    
    // Timer Variables
    let startTime = 0;
    let timerInterval = null;
    let timeElapsedSeconds = 0;

    // Question Timer Bar Variables (20-Second Countdown)
    let questionTimer = null;
    let questionTimeLeft = 20;

    // Local Storage Player Stats Key
    const STATS_KEY = '11th_floor_cluegram_stats';
    // v0.7: chill mode
    const STATS_KEY_CHILL = '11th_floor_cluegram_stats_chill';
    const MODE_KEY = '11th_floor_cluegram_mode';
    let gameMode = 'timed';      // 'timed' or 'chill'
    let statsViewMode = 'timed'; // which mode's stats the stats window is showing

    // v0.6.4: first-floor callout (these sit here, above the point where init() runs)
    const INTRO_KEY = '11th_floor_cluegram_intro_seen';
    const INTRO_MESSAGE = 'Solve the anagram from the clue provided';
    let introTimer = null;
    let pendingIntro = false;
    let introActive = false;

    // DOM Element References
    const startScreen = document.getElementById('start-screen');
    const startClimbBtn = document.getElementById('start-climb-btn');
    const hudContainer = document.getElementById('floor-hud-container');
    const gameWorkspace = document.getElementById('game-workspace');
    const gameControls = document.getElementById('game-controls');
    const gameplayHeader = document.getElementById('gameplay-header');
    
    const victoryScreen = document.getElementById('victory-screen');
    const victoryStatsBtn = document.getElementById('btn-victory-stats');
    const victoryTimeDisplay = document.getElementById('victory-time-display');
    const activeGameTimer = document.getElementById('active-game-timer');
    const footerText = document.getElementById('footer-text');
    
    const floorNumberVal = document.getElementById('floor-number-val');
    const floorRuleText = document.getElementById('floor-rule-text');
    // v0.7: chill mode elements
    const modeTimedBtn = document.getElementById('mode-timed-btn');
    const modeChillBtn = document.getElementById('mode-chill-btn');
    const modeDesc = document.getElementById('mode-desc');
    const statsTabTimed = document.getElementById('stats-tab-timed');
    const statsTabChill = document.getElementById('stats-tab-chill');
    const clueText = document.getElementById('clue-text');
    const targetSlotsContainer = document.getElementById('target-word-slots');
    const letterRackContainer = document.getElementById('letter-rack');
    const messageBox = document.getElementById('message-box');

    const backspaceBtn = document.getElementById('action-backspace-btn');
    const shuffleBtn = document.getElementById('action-shuffle-btn');
    const submitBtn = document.getElementById('action-submit-btn');

    const statsModal = document.getElementById('modal-vault');
    const statsBtn = document.getElementById('btn-landing-stats');
    const closeVaultBtn = document.getElementById('btn-close-vault');
    const soundBtn = document.getElementById('btn-sound');
    const vaultList = document.getElementById('vault-list');
    const rulesBtn = document.getElementById('btn-rules');
    const closeRulesBtn = document.getElementById('btn-close-rules');
    const rulesModal = document.getElementById('modal-rules');

    const ordinals = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th"];
    const CORRECT_FLASH_MS = 400; // v0.5: was 800

    // v0.5: general ordinal helper (1st, 2nd, 3rd, 4th ... 11th, 21st)
    // v0.6.1: haptics, same as the other games. Needs a phone that supports vibration.
    function triggerHaptic(pattern) {
        if ('vibrate' in navigator) {
            try {
                navigator.vibrate(pattern);
            } catch (e) {}
        }
    }

    function ordinal(n) {
        const mod100 = n % 100;
        if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
        const mod10 = n % 10;
        if (mod10 === 1) return `${n}st`;
        if (mod10 === 2) return `${n}nd`;
        if (mod10 === 3) return `${n}rd`;
        return `${n}th`;
    }

    // v0.5: same date format as the other games, e.g. "Mon 19th Oct 2026"
    function getFormattedDateString() {
        const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const now = new Date();
        return `${days[now.getDay()]} ${ordinal(now.getDate())} ${months[now.getMonth()]} ${now.getFullYear()}`;
    }

// ==========================================
// LIFT RIDE (opening ride and rise between floors)
// ==========================================

const LIFT_OPENING_MS = 1400;
const LIFT_RISE_MS = 1000;
const LIFT_VICTORY_MS = 2000;
let liftRideToken = 0;
let liftFirstRideDone = false;

function playLiftRide(durationMs, onArrive, options) {
    const overlay = document.getElementById('lift-overlay');
    const graphic = document.getElementById('lift-graphic');

    // If the overlay markup is missing, never block the game.
    if (!overlay || !graphic) {
        onArrive();
        return;
    }

    const myToken = ++liftRideToken;
    let finished = false;
    let arriveTimeout = null;

    const finish = () => {
        if (finished || myToken !== liftRideToken) return;
        finished = true;
        clearTimeout(arriveTimeout);
        overlay.onclick = null;
        onArrive();
        overlay.classList.add('hidden');
        graphic.classList.remove('rising');
    };

    graphic.classList.remove('rising');
    graphic.style.setProperty('--lift-ms', `${durationMs}ms`);
    overlay.classList.toggle('victory', !!(options && options.victory));
    overlay.classList.remove('hidden');
    void graphic.offsetWidth;
    graphic.classList.add('rising');

    arriveTimeout = setTimeout(finish, durationMs);

    // Tap to skip. Short delay so the tap that started the ride cannot skip it.
    setTimeout(() => {
        if (!finished && myToken === liftRideToken) {
            overlay.onclick = finish;
        }
    }, 250);
}

    // Initialize Game Engine
    init();

    function getDailyDataset() {
        if (typeof window.CLUEGRAM_DAILY_SET !== 'undefined') {
            if (Array.isArray(window.CLUEGRAM_DAILY_SET)) {
                return window.CLUEGRAM_DAILY_SET;
            }
            if (window.CLUEGRAM_DAILY_SET && window.CLUEGRAM_DAILY_SET.floors && Array.isArray(window.CLUEGRAM_DAILY_SET.floors)) {
                return window.CLUEGRAM_DAILY_SET.floors;
            }
        }
        return [];
    }

    function init() {
        // Force Landing Screen visibility explicitly on initial load
        if (startScreen) startScreen.style.display = 'flex';
        if (hudContainer) hudContainer.style.display = 'none';
        if (gameWorkspace) gameWorkspace.style.display = 'none';
        if (gameControls) gameControls.style.display = 'none';
        if (gameplayHeader) gameplayHeader.style.display = 'none';
        if (victoryScreen) victoryScreen.style.display = 'none';

        activeGameData = getDailyDataset();
        dailyReady = resolveDailyFromQueue(activeGameData).catch(() => {}); // v0.6
        loadSavedMode(); // v0.7
        bindEvents();
        updateStatsDisplay();
        runDebugSwitch();
    }

    // v0.5: jump straight to the victory screen for testing.
    // Example: cluegram.html?debug=win&attempt=3&fail=4&time=92
    // attempt = which attempt it was, fail = floor of first wrong answer (omit for clean run),
    // time = seconds. Nothing is saved to real stats. REMOVE OR LOCK BEFORE LAUNCH.
    function runDebugSwitch() {
        let params;
        try {
            params = new URLSearchParams(window.location.search);
        } catch (e) {
            return;
        }
        if (params.get('debug') !== 'win') return;

        debugMode = true;
        if (params.get('mode') === 'chill') { gameMode = 'chill'; statsViewMode = 'chill'; renderModeUI(); } // v0.7
        const attempt = parseInt(params.get('attempt'), 10);
        const fail = parseInt(params.get('fail'), 10);
        const time = parseInt(params.get('time'), 10);

        attemptsToday = attempt > 0 ? attempt : 1;
        firstWrongFloor = fail >= 1 && fail <= 10 ? fail : null;
        timeElapsedSeconds = time >= 0 ? time : 92;

        setRulesButtonVisible(false);
        if (startScreen) startScreen.style.display = 'none';
        showVictoryReceipt();
    }

    function setRulesButtonVisible(visible) {
        if (rulesBtn) rulesBtn.style.display = visible ? '' : 'none';
    }

    function bindEvents() {
        // v0.7: mode switch on the start screen and tabs in the stats window
        if (modeTimedBtn) modeTimedBtn.addEventListener('click', () => setMode('timed'));
        if (modeChillBtn) modeChillBtn.addEventListener('click', () => setMode('chill'));
        if (statsTabTimed) statsTabTimed.addEventListener('click', () => { statsViewMode = 'timed'; updateStatsDisplay(); });
        if (statsTabChill) statsTabChill.addEventListener('click', () => { statsViewMode = 'chill'; updateStatsDisplay(); });

        if (startClimbBtn) startClimbBtn.addEventListener('click', startGame);
        if (startClimbBtn) startClimbBtn.addEventListener('pointerdown', () => triggerHaptic(15)); // v0.6.2
        if (backspaceBtn) backspaceBtn.addEventListener('click', handleBackspace);
        if (shuffleBtn) shuffleBtn.addEventListener('click', handleShuffle);
        if (submitBtn) submitBtn.addEventListener('click', handleSubmit);
        if (submitBtn) submitBtn.addEventListener('pointerdown', () => triggerHaptic(15)); // v0.6.2

        if (statsBtn) {
            statsBtn.addEventListener('click', () => {
                statsViewMode = gameMode; // v0.7
                updateStatsDisplay();
                if (statsModal) statsModal.classList.remove('hidden');
                populateVault();
            });
        }

        if (victoryStatsBtn) {
            victoryStatsBtn.addEventListener('click', () => {
                statsViewMode = gameMode; // v0.7
                updateStatsDisplay();
                if (statsModal) statsModal.classList.remove('hidden');
                populateVault();
            });
        }

        if (closeVaultBtn) {
            closeVaultBtn.addEventListener('click', () => {
                if (statsModal) statsModal.classList.add('hidden');
                if (victoryScreen && victoryScreen.style.display !== 'none') {
                    resetToStartScreen();
                }
            });
        }

        // v0.5: rules pop-up
        if (rulesBtn) rulesBtn.addEventListener('click', () => { if (rulesModal) rulesModal.classList.remove('hidden'); });
        if (closeRulesBtn) closeRulesBtn.addEventListener('click', () => { if (rulesModal) rulesModal.classList.add('hidden'); });

        if (soundBtn) {
            soundBtn.addEventListener('click', () => {
                soundEnabled = !soundEnabled;
                soundBtn.textContent = `SOUND: ${soundEnabled ? 'ON' : 'OFF'}`;
            });
        }

        document.addEventListener('keydown', (e) => {
            if (!gameWorkspace || gameWorkspace.style.display === 'none' || isProcessing) return;

            const key = e.key.toUpperCase();
            if (/^[A-Z]$/.test(key)) {
                selectFirstAvailableLetter(key);
            } else if (e.key === 'Backspace') {
                handleBackspace();
            } else if (e.key === 'Enter') {
                handleSubmit();
            }
        });
    }

    // --- Timer Functions ---
    function startTimer() {
        if (!timerInterval) {
            timeElapsedSeconds = 0;
            startTime = Date.now();
            if (activeGameTimer) {
                activeGameTimer.style.display = 'block';
                activeGameTimer.textContent = '00:00';
            }
            timerInterval = setInterval(updateTimerDisplay, 1000);
        }
    }

    function stopTimer() {
        if (timerInterval) {
            clearInterval(timerInterval);
            timerInterval = null;
        }
    }

    function updateTimerDisplay() {
        timeElapsedSeconds = Math.floor((Date.now() - startTime) / 1000);
        if (activeGameTimer) {
            activeGameTimer.textContent = formatTime(timeElapsedSeconds);
        }
    }

    function formatTime(totalSeconds) {
        if (totalSeconds === null || totalSeconds === undefined) return "--:--";
        const m = Math.floor(totalSeconds / 60);
        const s = (totalSeconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    }

    // --- 20-Second Question Timer Bar Engine ---
    function startQuestionTimer() {
        clearInterval(questionTimer);
        const totalDuration = 20000;
        const qStartTime = Date.now();
        questionTimeLeft = 20;
        const timerBar = document.getElementById('timer-bar');
        
        if (timerBar) {
            timerBar.style.width = '100%';
            timerBar.style.backgroundColor = 'var(--state-active)';
        }

        questionTimer = setInterval(() => {
            const elapsed = Date.now() - qStartTime;
            const remaining = Math.max(0, totalDuration - elapsed);
            questionTimeLeft = Math.ceil(remaining / 1000);

            if (timerBar) {
                timerBar.style.width = `${(remaining / totalDuration) * 100}%`;
                if (remaining <= totalDuration / 2) {
                    timerBar.style.backgroundColor = 'var(--state-error)';
                } else {
                    timerBar.style.backgroundColor = 'var(--state-active)';
                }
            }

            if (remaining <= 0) {
                clearInterval(questionTimer);
                handleTimeExpired();
            }
        }, 50);
    }

    function stopQuestionTimer() {
        clearInterval(questionTimer);
    }

    function handleTimeExpired() {
        if (isProcessing) return;
        isProcessing = true;

        const slots = targetSlotsContainer ? targetSlotsContainer.querySelectorAll('.target-slot') : [];
        slots.forEach(slot => slot.classList.add('state-error'));
        showMessage('TIME EXPIRED — DROPPED TO GROUND FLOOR', false);
        triggerHaptic([80, 50, 120]);

        const towerFloors = document.querySelectorAll('.tower-floor');
        const activeTowerFloor = Array.from(towerFloors).find(
            f => parseInt(f.dataset.floor) === currentFloorIndex + 1
        );
        if (activeTowerFloor) activeTowerFloor.classList.add('failed');

        // v0.5: a timeout is logged as a fall but never sets the first wrong answer
        recordGameResult(false, currentFloorIndex + 1, 'timeout');
        attemptsToday++;

        setTimeout(() => {
            currentFloorIndex = 0;
            rideToFirstFloor();
        }, 1500);
    }

    // ==========================================
    // v0.6: QUEUE + MANIFEST
    // cluegram-manifest.json holds the dated queue (which set plays on which day) and the
    // replay shelf. The game day changes at 03:00 London time, all year round.
    // If the manifest is missing, or has no entry for today, the game uses cluegram-data.js
    // and the old file-by-file archive list, exactly as before.
    // ==========================================
    function pad2(n) {
        return String(n).padStart(2, '0');
    }

    // Game day as "YYYY-MM-DD". Before 03:00 London wall-clock time it is still yesterday.
    function getGameDayKey(now) {
        now = now || new Date();
        try {
            const parts = new Intl.DateTimeFormat('en-GB', {
                timeZone: 'Europe/London', year: 'numeric', month: '2-digit',
                day: '2-digit', hour: '2-digit', hourCycle: 'h23'
            }).formatToParts(now);
            const get = (t) => parseInt(parts.find(p => p.type === t).value, 10);
            const day = new Date(Date.UTC(get('year'), get('month') - 1, get('day')));
            if (get('hour') < 3) day.setUTCDate(day.getUTCDate() - 1);
            return day.toISOString().slice(0, 10);
        } catch (e) {
            // Browser without time zone support: use the device clock, same 03:00 rule
            const d = new Date(now.getTime() - 3 * 60 * 60 * 1000);
            return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
        }
    }

    function fetchManifest() {
        return fetch('./cluegram-manifest.json', { cache: 'no-cache' })
            .then(res => (res.ok ? res.json() : null))
            .catch(() => null);
    }

    // Replay list: the shelf, then every queued set whose day has passed (oldest first)
    function getReplayList(m) {
        const key = getGameDayKey();
        const played = m.queue.filter(q => q.date < key)
            .sort((a, b) => (a.date < b.date ? -1 : 1)).map(q => q.set);
        const seen = {};
        return [...(m.replay || []), ...played].filter(n => (seen[n] ? false : (seen[n] = true)));
    }

    async function resolveDailyFromQueue(fallbackData) {
        const m = await fetchManifest();
        if (!m || !Array.isArray(m.queue) || m.queue.length === 0) return;
        manifestData = m;

        const key = getGameDayKey();
        let slot = null;
        const hit = m.queue.find(q => q.date === key);
        if (hit) {
            slot = hit.set;
        } else {
            const lastDate = m.queue.reduce((a, q) => (q.date > a ? q.date : a), '');
            if (key > lastDate) {
                // Queue has run dry: replay a set rather than show a blank page
                const pool = [...(m.replay || []), ...m.queue.map(q => q.set)];
                if (pool.length > 0) {
                    const dayNumber = Math.floor(Date.parse(key + 'T00:00:00Z') / 86400000);
                    slot = pool[dayNumber % pool.length];
                }
            }
        }
        if (slot === null) return; // before the queue starts: keep cluegram-data.js

        const data = await fetchFileWithFallbacks(`cluegram-${pad2(slot)}.json`);
        const floors = data ? (Array.isArray(data) ? data : (data.floors || [])) : [];
        if (floors.length > 0 && activeGameData === fallbackData) {
            activeGameData = floors;
        }
    }

    // --- Data Loading ---
    function fetchFileWithFallbacks(filename) {
        const candidatePaths = [`./archives/${filename}`, `./${filename}`, `./data/${filename}`, filename];
        return new Promise(async (resolve) => {
            for (const path of candidatePaths) {
                try {
                    const res = await fetch(path);
                    if (res.ok) return resolve(await res.json());
                } catch (e) {}
            }
            resolve(null);
        });
    }

    // v0.5: batches of 5, stops at the first batch with a missing file
    async function populateVault() {
        if (!vaultList) return;
        vaultList.innerHTML = '<div style="grid-column: 1 / -1; color: var(--text-muted); font-size: 0.75rem; padding: 10px;">Loading Archives...</div>';
        
        // v0.6: use the manifest's replay list when there is one
        await dailyReady;
        if (manifestData) {
            const slots = getReplayList(manifestData);
            vaultList.innerHTML = '';
            if (slots.length === 0) {
                vaultList.innerHTML = '<div style="grid-column: 1 / -1; color: var(--text-muted); font-size: 0.75rem; padding: 10px;">No archives found.</div>';
            } else {
                slots.forEach((n, i) => {
                    const id = pad2(n);
                    const btn = document.createElement('button');
                    btn.className = 'vault-item-btn';
                    btn.innerHTML = `<strong>Archive ${pad2(i + 1)}</strong>`; // numbered by place in the list (Archive 01, 02, ...), not by set number
                    btn.onclick = () => loadVaultArchive(id);
                    vaultList.appendChild(btn);
                });
            }
            return;
        }

        const BATCH_SIZE = 5;
        const MAX_ARCHIVES = 100;
        const buttons = [];
        let currentId = 1;

        while (currentId <= MAX_ARCHIVES) {
            const batchPromises = [];
            for (let i = 0; i < BATCH_SIZE && (currentId + i) <= MAX_ARCHIVES; i++) {
                const paddedId = String(currentId + i).padStart(2, '0');
                batchPromises.push(
                    fetchFileWithFallbacks(`cluegram-${paddedId}.json`).then(data => ({ id: paddedId, data }))
                );
            }

            const batchResults = await Promise.all(batchPromises);
            let missingFound = false;

            batchResults.forEach(({ id, data }) => {
                if (data) {
                    const btn = document.createElement('button');
                    btn.className = 'vault-item-btn';
                    btn.innerHTML = `<strong>Archive ${id}</strong>`;
                    btn.onclick = () => loadVaultArchive(id);
                    buttons.push(btn);
                } else {
                    missingFound = true;
                }
            });

            if (missingFound) break;
            currentId += BATCH_SIZE;
        }

        vaultList.innerHTML = '';
        if (buttons.length === 0) {
            vaultList.innerHTML = '<div style="grid-column: 1 / -1; color: var(--text-muted); font-size: 0.75rem; padding: 10px;">No archives found.</div>';
        } else {
            buttons.forEach(btn => vaultList.appendChild(btn));
        }
    }

    async function loadVaultArchive(paddedId) {
        const data = await fetchFileWithFallbacks(`cluegram-${paddedId}.json`);
        let extractedFloors = [];
        if (data) extractedFloors = Array.isArray(data) ? data : (data.floors || []);

        if (extractedFloors.length > 0) {
            activeGameData = extractedFloors;
            launchGameUI();
        } else {
            showMessage(`COULD NOT LOAD ARCHIVE ${paddedId}`, false);
        }
    }

    async function startGame() {
        pendingIntro = introPreview() || (!introSeen() && getStats('timed').played === 0 && getStats('chill').played === 0); // v0.6.4: first-time players only (or ?intro=1 preview)
        await dailyReady; // v0.6: make sure today's queued set has loaded
        if (!activeGameData || activeGameData.length === 0) {
            activeGameData = getDailyDataset();
        }
        if (!activeGameData || activeGameData.length === 0) {
            console.warn('No cluegram dataset found.');
            return;
        }
        launchGameUI();
    }

    function launchGameUI() {
        if (startScreen) startScreen.style.display = 'none';
        if (victoryScreen) victoryScreen.style.display = 'none';
        if (hudContainer) hudContainer.style.display = 'flex';
        if (gameWorkspace) gameWorkspace.style.display = 'flex';
        if (gameControls) gameControls.style.display = 'flex';
        if (statsModal) statsModal.classList.add('hidden');
        if (gameplayHeader) gameplayHeader.style.display = 'flex';
        if (footerText) footerText.style.display = 'block';

        setRulesButtonVisible(false); // v0.5

        currentFloorIndex = 0;
        rideToFirstFloor();
    }

    // Lobby to the 1st floor: the opening ride, and the ride back after every fall.
    // The session clock starts (or keeps running) when floor 1 appears.
    function rideToFirstFloor() {
        isProcessing = true;
        prepareFloorOneHud();

        const rideMs = liftFirstRideDone ? LIFT_RISE_MS : LIFT_OPENING_MS;
        liftFirstRideDone = true;
        playLiftRide(rideMs, () => {
            startTimer();
            loadFloor(0);
        });
    }

    // ==========================================
    // v0.7: CHILL MODE
    // Timed (default): 20 seconds a floor. Chill: no floor timer. In both, the big clock runs and a
    // wrong answer drops you to Ground Floor. Each mode keeps its own stats.
    // ==========================================
    function statsKeyFor(mode) {
        return mode === 'chill' ? STATS_KEY_CHILL : STATS_KEY;
    }

    function loadSavedMode() {
        try {
            if (localStorage.getItem(MODE_KEY) === 'chill') gameMode = 'chill';
        } catch (e) {}
        statsViewMode = gameMode;
        renderModeUI();
    }

    function setMode(mode) {
        if (mode !== 'timed' && mode !== 'chill') return;
        if (mode !== gameMode) {
            attemptsToday = 1;      // a different mode is a fresh climb
            firstWrongFloor = null;
        }
        gameMode = mode;
        statsViewMode = mode;
        try { localStorage.setItem(MODE_KEY, mode); } catch (e) {}
        triggerHaptic(15);
        renderModeUI();
    }

    function renderModeUI() {
        const chill = gameMode === 'chill';
        if (modeTimedBtn) { modeTimedBtn.classList.toggle('active', !chill); modeTimedBtn.setAttribute('aria-pressed', String(!chill)); }
        if (modeChillBtn) { modeChillBtn.classList.toggle('active', chill); modeChillBtn.setAttribute('aria-pressed', String(chill)); }
        if (modeDesc) {
            modeDesc.textContent = chill
                ? 'No floor timer. The big clock still runs, and one mistake still drops you.'
                : '20 seconds a floor. The big clock never stops.';
        }
        if (footerText) {
            footerText.textContent = chill
                ? 'CHILL: NO FLOOR TIMER. ONE MISTAKE STILL RESETS THE CLIMB.'
                : 'ONE MISTAKE RESETS THE CLIMB TO GROUND FLOOR.';
        }
    }

    // Chill: the floor timer bar sits still and dim, so it is clear nothing is counting down
    function showChillBar() {
        stopQuestionTimer();
        const timerBar = document.getElementById('timer-bar');
        if (timerBar) {
            timerBar.style.width = '100%';
            timerBar.style.backgroundColor = 'var(--surface-border-light)';
        }
    }

    // v0.6.4: first-floor callout
    function introSeen() {
        try { return localStorage.getItem(INTRO_KEY) === '1'; } catch (e) { return false; }
    }

    function markIntroSeen() {
        try { localStorage.setItem(INTRO_KEY, '1'); } catch (e) {}
    }

    function introPreview() {
        try { return new URLSearchParams(window.location.search).get('intro') === '1'; } catch (e) { return false; }
    }

    function stopFloorIntro() {
        if (introTimer) { clearTimeout(introTimer); introTimer = null; }
        introActive = false;
        const box = document.getElementById('intro-callout');
        if (box) box.style.display = 'none';
    }

    function startFloorIntro() {
        const box = document.getElementById('intro-callout');
        const textEl = document.getElementById('intro-callout-text');
        if (!box || !textEl) return;
        const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        introActive = true;
        textEl.textContent = '';
        box.style.display = 'block';
        box.classList.remove('typing-done');
        const finish = () => {
            if (introTimer) { clearTimeout(introTimer); introTimer = null; }
            textEl.textContent = INTRO_MESSAGE;
            box.classList.add('typing-done');
        };
        box.onclick = finish; // tap the box to show the whole line at once
        if (reduceMotion) { finish(); return; }
        let n = 0;
        const next = () => {
            n++;
            textEl.textContent = INTRO_MESSAGE.slice(0, n);
            if (n < INTRO_MESSAGE.length) {
                introTimer = setTimeout(next, 32);
            } else {
                introTimer = null;
                box.classList.add('typing-done');
            }
        };
        introTimer = setTimeout(next, 350);
    }

    function prepareFloorOneHud() {
        stopFloorIntro();
        updateTowerStack(1);
        if (floorNumberVal) floorNumberVal.innerHTML = getOrdinalFloorHTML(1);
        const firstFloor = activeGameData && activeGameData[0];
        if (floorRuleText && firstFloor) {
            floorRuleText.textContent = `${firstFloor.target.length}-letter Anagram • No mistakes!`;
        }
    }

    function resetToStartScreen() {
        stopFloorIntro(); // v0.6.3
        stopTimer();
        stopQuestionTimer();
        if (victoryScreen) victoryScreen.style.display = 'none';
        if (hudContainer) hudContainer.style.display = 'none';
        if (gameWorkspace) gameWorkspace.style.display = 'none';
        if (gameControls) gameControls.style.display = 'none';
        if (gameplayHeader) gameplayHeader.style.display = 'none';
        if (activeGameTimer) activeGameTimer.style.display = 'none';
        if (startScreen) startScreen.style.display = 'flex';
        setRulesButtonVisible(true); // v0.5
    }

    // --- Core Logic ---
    function getOrdinalFloorHTML(floorNum) {
        const ord = ordinals[floorNum - 1] || `${floorNum}th`;
        return `<span style="color: var(--genre-magenta); font-weight: 800;">${ord}</span> <span style="color: #ffffff;">Floor</span>`;
    }

    function loadFloor(index) {
        if (!activeGameData || index >= activeGameData.length) return;
        stopFloorIntro(); // v0.6.3

        const floorData = activeGameData[index];
        userGuess = [];
        showMessage('', false);
        isProcessing = false;

        if (floorNumberVal) floorNumberVal.innerHTML = getOrdinalFloorHTML(index + 1);
        if (floorRuleText) floorRuleText.textContent = `${floorData.target.length}-letter Anagram • No mistakes!`;
        if (index === 0 && pendingIntro) { pendingIntro = false; startFloorIntro(); } // v0.6.3
        if (clueText) clueText.textContent = floorData.clue;

        updateTowerStack(index + 1);

        if (targetSlotsContainer) {
            targetSlotsContainer.innerHTML = '';
            for (let i = 0; i < floorData.target.length; i++) {
                const slot = document.createElement('div');
                slot.className = 'target-slot';
                slot.dataset.slotIndex = i;
                slot.addEventListener('click', () => handleSlotClick(i));
                targetSlotsContainer.appendChild(slot);
            }
        }

        rackTiles = floorData.scrambled.split('').map((char, i) => ({
            id: i,
            letter: char,
            used: false
        }));

        renderRack();
        if (gameMode === 'chill') { showChillBar(); } else { startQuestionTimer(); } // v0.7
    }

    function renderRack() {
        if (!letterRackContainer) return;
        letterRackContainer.innerHTML = '';
        rackTiles.forEach((tile) => {
            const tileElem = document.createElement('div');
            tileElem.className = `rack-tile ${tile.used ? 'used' : ''}`;
            tileElem.textContent = tile.letter;
            tileElem.addEventListener('click', () => handleTileClick(tile));
            letterRackContainer.appendChild(tileElem);
        });
        renderTargetSlots();
    }

    function renderTargetSlots() {
        if (!targetSlotsContainer) return;
        const slots = targetSlotsContainer.querySelectorAll('.target-slot');
        slots.forEach((slot, i) => {
            if (i < userGuess.length) {
                slot.textContent = userGuess[i].letter;
                slot.classList.add('filled');
            } else {
                slot.textContent = '';
                slot.classList.remove('filled');
            }
            slot.classList.remove('state-error', 'state-success');
        });
    }

    function handleTileClick(tile) {
        if (tile.used || isProcessing) return;
        const currentFloor = activeGameData[currentFloorIndex];
        if (introActive) { // v0.6.4: first letter tapped, the callout has done its job
            if (!introPreview()) markIntroSeen();
            stopFloorIntro();
        }
        if (userGuess.length < currentFloor.target.length) {
            tile.used = true;
            userGuess.push(tile);
            triggerHaptic(15);
            renderRack();
        }
    }

    function handleSlotClick(index) {
        if (isProcessing || index >= userGuess.length) return;
        const removedTile = userGuess.splice(index, 1)[0];
        const originalTile = rackTiles.find(t => t.id === removedTile.id);
        if (originalTile) originalTile.used = false;
        renderRack();
    }

    function selectFirstAvailableLetter(letter) {
        const availableTile = rackTiles.find(t => !t.used && t.letter === letter);
        if (availableTile) handleTileClick(availableTile);
    }

    function handleBackspace() {
        if (userGuess.length === 0 || isProcessing) return;
        const removedTile = userGuess.pop();
        const originalTile = rackTiles.find(t => t.id === removedTile.id);
        if (originalTile) originalTile.used = false;
        renderRack();
    }

    function handleShuffle() {
        if (isProcessing) return;
        for (let i = rackTiles.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [rackTiles[i], rackTiles[j]] = [rackTiles[j], rackTiles[i]];
        }
        renderRack();
    }

    function handleSubmit() {
        if (isProcessing) return;
        const currentFloor = activeGameData[currentFloorIndex];
        if (userGuess.length < currentFloor.target.length) {
            showMessage('FILL ALL SLOTS BEFORE SUBMITTING', false);
            return;
        }

        stopQuestionTimer();
        isProcessing = true;
        const submittedWord = userGuess.map(t => t.letter).join('');
        const slots = targetSlotsContainer.querySelectorAll('.target-slot');

        if (submittedWord === currentFloor.target) {
            slots.forEach(slot => slot.classList.add('state-success'));
            showMessage('CORRECT ANAGRAM!', true);
            triggerHaptic([35, 40, 35]);

            setTimeout(() => {
                if (currentFloorIndex + 1 >= activeGameData.length) {
                    playLiftRide(LIFT_VICTORY_MS, showVictoryReceipt, { victory: true });
                } else {
                    playLiftRide(LIFT_RISE_MS, () => {
                        currentFloorIndex++;
                        loadFloor(currentFloorIndex);
                    });
                }
            }, CORRECT_FLASH_MS);
        } else {
            slots.forEach(slot => slot.classList.add('state-error'));
            showMessage('INCORRECT — DROPPED TO GROUND FLOOR', false);
            triggerHaptic([80, 50, 120]);

            const towerFloors = document.querySelectorAll('.tower-floor');
            const activeTowerFloor = Array.from(towerFloors).find(
                f => parseInt(f.dataset.floor) === currentFloorIndex + 1
            );
            if (activeTowerFloor) activeTowerFloor.classList.add('failed');

            // v0.5: first wrong answer of the session, on any attempt
            if (firstWrongFloor === null) {
                firstWrongFloor = currentFloorIndex + 1;
            }
            recordGameResult(false, currentFloorIndex + 1, 'wrong');
            attemptsToday++;

            setTimeout(() => {
                currentFloorIndex = 0;
                rideToFirstFloor();
            }, 1500);
        }
    }

    function showVictoryReceipt() {
        stopTimer();
        triggerHaptic([50, 50, 50, 50, 100]);
        recordGameResult(true, 11);

        const badgeDisplay = document.getElementById('receipt-badge-display');
        const dateDisplay = document.getElementById('receipt-date-display');
        const runSummaryDisplay = document.getElementById('victory-run-summary-display');

        if (victoryTimeDisplay) victoryTimeDisplay.textContent = formatTime(timeElapsedSeconds);
        if (dateDisplay) dateDisplay.textContent = getFormattedDateString();
        const modeRow = document.getElementById('receipt-mode-row'); // v0.7: Chill receipts say so
        if (modeRow) modeRow.style.display = gameMode === 'chill' ? '' : 'none';

        // v0.5: attempt line reads "on 1st attempt", "on 2nd attempt", ...
        if (badgeDisplay) badgeDisplay.textContent = `on ${ordinal(attemptsToday)} attempt`;

        // v0.5: Accuracy. Green 10/10 = no wrong answer all session.
        // Otherwise red = floor of the first wrong answer, green 10.
        if (runSummaryDisplay) {
            const left = firstWrongFloor === null ? '10' : String(firstWrongFloor);
            const leftColour = firstWrongFloor === null ? 'var(--state-success)' : 'var(--state-error)';
            runSummaryDisplay.innerHTML = `<span style="color: ${leftColour};">${left}</span><span style="color: var(--text-muted);">/</span><span style="color: var(--state-success);">10</span>`;
        }

        if (hudContainer) hudContainer.style.display = 'none';
        if (gameWorkspace) gameWorkspace.style.display = 'none';
        if (gameControls) gameControls.style.display = 'none';
        if (gameplayHeader) gameplayHeader.style.display = 'none';
        if (activeGameTimer) activeGameTimer.style.display = 'none';
        if (footerText) footerText.style.display = 'none';

        if (victoryScreen) victoryScreen.style.display = 'flex';
    }

    function updateTowerStack(activeFloorNum) {
        const towerFloors = document.querySelectorAll('.tower-floor');
        towerFloors.forEach(floorElem => {
            const floorVal = parseInt(floorElem.dataset.floor);
            floorElem.classList.remove('active', 'completed', 'failed');

            if (floorVal === activeFloorNum) {
                floorElem.classList.add('active');
            } else if (floorVal < activeFloorNum) {
                floorElem.classList.add('completed');
            }
        });
    }

    function showMessage(msg, isSuccess = false) {
        if (!messageBox) return;
        messageBox.textContent = msg;
        messageBox.style.color = isSuccess ? 'var(--state-success)' : 'var(--state-error)';
    }

    // v0.5: failType is 'wrong' or 'timeout' for falls, ignored for wins
    function recordGameResult(isWin, peakFloor, failType) {
        const stats = getStats(gameMode); // v0.7: each mode has its own stats
        stats.played++;
        if (isWin) {
            stats.wins++;
            stats.streak++;
            if (stats.bestTimeSeconds === null || timeElapsedSeconds < stats.bestTimeSeconds) {
                stats.bestTimeSeconds = timeElapsedSeconds;
            }
        } else {
            stats.streak = 0;
            const key = String(peakFloor);
            if (!stats.fallsByFloor[key]) stats.fallsByFloor[key] = { wrong: 0, timeout: 0 };
            stats.fallsByFloor[key][failType === 'timeout' ? 'timeout' : 'wrong']++;
            stats.totalFalls = (stats.totalFalls || 0) + 1;
        }

        if (peakFloor > stats.bestFloor) {
            stats.bestFloor = peakFloor;
        }

        if (!debugMode) { // v0.5: debug never touches real stats
            try {
                localStorage.setItem(statsKeyFor(gameMode), JSON.stringify(stats));
            } catch (e) {
                console.warn('LocalStorage save blocked.');
            }
        }
        updateStatsDisplay();
        return stats;
    }

    function defaultStats() {
        return { played: 0, wins: 0, streak: 0, bestFloor: 1, bestTimeSeconds: null, fallsByFloor: {}, totalFalls: 0 };
    }

    function getStats(mode = gameMode) {
        try {
            const raw = localStorage.getItem(statsKeyFor(mode)); // v0.7
            if (!raw) return defaultStats();
            const merged = { ...defaultStats(), ...JSON.parse(raw) };
            if (!merged.fallsByFloor || typeof merged.fallsByFloor !== 'object') merged.fallsByFloor = {};
            return merged;
        } catch (e) {
            return defaultStats();
        }
    }

    function updateStatsDisplay() {
        const stats = getStats(statsViewMode); // v0.7: the tab being viewed
        if (statsTabTimed) { statsTabTimed.classList.toggle('active', statsViewMode === 'timed'); statsTabTimed.setAttribute('aria-pressed', String(statsViewMode === 'timed')); }
        if (statsTabChill) { statsTabChill.classList.toggle('active', statsViewMode === 'chill'); statsTabChill.setAttribute('aria-pressed', String(statsViewMode === 'chill')); }
        const playedElem = document.getElementById('stat-played');
        const winsElem = document.getElementById('stat-wins');
        const winrateElem = document.getElementById('stat-winrate');
        const streakElem = document.getElementById('stat-streak');
        const bestfloorElem = document.getElementById('stat-bestfloor');
        const besttimeElem = document.getElementById('stat-besttime');
        const fallsElem = document.getElementById('stat-falls');

        if (playedElem) playedElem.textContent = stats.played;
        if (winsElem) winsElem.textContent = stats.wins;
        
        const winRate = stats.played > 0 ? Math.round((stats.wins / stats.played) * 100) : 0;
        if (winrateElem) winrateElem.textContent = `${winRate}%`;
        if (streakElem) streakElem.textContent = `${stats.streak}`;
        
        if (bestfloorElem) {
            bestfloorElem.innerHTML = getOrdinalFloorHTML(stats.bestFloor);
        }

        if (besttimeElem) {
            besttimeElem.textContent = formatTime(stats.bestTimeSeconds);
        }

        // v0.5: falls by floor (wrong answer or timeout)
        if (fallsElem) {
            const by = stats.fallsByFloor || {};
            const floors = Object.keys(by).map(Number).sort((a, b) => a - b);
            if (floors.length === 0) {
                fallsElem.innerHTML = '';
                fallsElem.style.display = 'none';
            } else {
                fallsElem.style.display = 'block';
                fallsElem.innerHTML = '<div class="falls-title">Falls by floor</div>' + floors.map(f => {
                    const rec = by[f] || {};
                    const parts = [];
                    if (rec.wrong) parts.push(`${rec.wrong} wrong`);
                    if (rec.timeout) parts.push(`${rec.timeout} timeout`);
                    return `<div class="falls-row"><span>${ordinal(f)} Floor</span><span>${parts.join(' · ')}</span></div>`;
                }).join('');
            }
        }
    }
});
