let driversData = [];
let allConditions = [];
let grid = { rows: [], cols: [] };

let usedDrivers = new Set();
let correctCells = 0;
let activeCell = null;
let cellFails = Array(3).fill().map(() => Array(3).fill(0));
let failedCells = 0;
let daily = false; // today's grid, the same for everyone
let rand = Math.random;
let cellState = []; // per cell: null, { ok: true, name } or { ok: false, name }

// Elements
const gridContainer = document.getElementById('grid-container');
const statusSpan = document.getElementById('failed-cells');
const searchModal = document.getElementById('search-modal');
const driverSearch = document.getElementById('driver-search');
const searchResults = document.getElementById('search-results');
const closeSearchBtn = document.getElementById('close-search');
const gameOverModal = document.getElementById('game-over-modal');
const gameOverTitle = document.getElementById('game-over-title');
const playAgainBtn = document.getElementById('play-again-btn');

// Square face crops from telemetry-one.com, with the shared portrait as fallback.
let driverFaces = {};
let sharedImages = {};
let teamLogos = {};
const loadJson = url => fetch(url).then(r => r.ok ? r.json() : {}).catch(() => ({}));
const facesReady = Promise.all([loadJson('faces.json'), loadJson('/shared/driver_images.json'), loadJson('team-logos.json')])
    .then(([faces, shared, logos]) => { driverFaces = faces; sharedImages = shared; teamLogos = logos; });

const countryCodes = {
    'United States Of America': 'us', 'United Kingdom': 'gb', 'Italy': 'it', 'France': 'fr', 'Germany': 'de',
    'Brazil': 'br', 'Switzerland': 'ch', 'Belgium': 'be', 'Argentina': 'ar', 'Japan': 'jp', 'South Africa': 'za',
    'Australia': 'au', 'Netherlands': 'nl', 'Austria': 'at', 'Spain': 'es', 'Canada': 'ca', 'Sweden': 'se',
    'New Zealand': 'nz', 'Finland': 'fi', 'Mexico': 'mx'
};

// Purple stopwatch, the colour F1 uses for the fastest lap.
const fastestLapIcon = '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="19" y="3" width="10" height="5" rx="1.5" fill="#a855f7"/><rect x="22.5" y="7" width="3" height="5" fill="#a855f7"/><path d="M35 10.5l3.5-3.5 2.6 2.6-3.5 3.5z" fill="#a855f7"/><circle cx="24" cy="28" r="16" fill="none" stroke="#a855f7" stroke-width="4"/><path d="M24 28V18" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/><circle cx="24" cy="28" r="2.6" fill="#fff"/></svg>';

function headerImage(src, className, fallbacks = []) {
    const img = document.createElement('img');
    img.className = className;
    img.alt = '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    const queue = fallbacks.slice();
    img.onerror = () => { const next = queue.shift(); if (next) img.src = next; else img.remove(); };
    img.src = src;
    return img;
}

function fillHeader(cell, condition) {
    const label = document.createElement('span');
    label.className = 'header-label';
    let visual = null;
    if (condition.type === 'year') {
        cell.classList.add('header-year');
        visual = document.createElement('span');
        visual.className = 'header-year-number';
        visual.textContent = condition.value;
        label.textContent = 'Raced in';
    } else {
        label.textContent = condition.label;
        if (condition.type === 'team' && teamLogos[condition.value]) {
            visual = headerImage(teamLogos[condition.value], 'header-logo');
        } else if (condition.type === 'nationality' && countryCodes[condition.value]) {
            visual = headerImage(`https://flagcdn.com/w160/${countryCodes[condition.value]}.png`, 'header-flag');
        } else if (condition.type === 'raced_with') {
            const sources = [driverFaces[condition.value], window.GameImages ? GameImages.resolve(sharedImages[condition.value]) : sharedImages[condition.value]].filter(Boolean);
            if (sources.length) visual = headerImage(sources[0], 'header-face', sources.slice(1));
        } else if (condition.type === 'stat' && condition.value === 'hadFastestLap') {
            visual = document.createElement('span');
            visual.className = 'header-icon';
            visual.innerHTML = fastestLapIcon;
        }
    }
    cell.replaceChildren(...[visual, label].filter(Boolean));
}

function fillCell(cellEl, name) {
    cellEl.replaceChildren();
    const photo = document.createElement('div');
    photo.className = 'cell-photo';
    const sources = [driverFaces[name], window.GameImages ? GameImages.resolve(sharedImages[name]) : sharedImages[name]].filter(Boolean);
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    const next = () => {
        const src = sources.shift();
        if (src) img.src = src; else photo.classList.add('empty');
    };
    img.onerror = next;
    photo.append(img);
    next();
    const label = document.createElement('span');
    label.className = 'cell-name';
    label.textContent = name;
    cellEl.append(photo, label);
}

Papa.parse('driver_statistics.csv', {
    download: true,
    header: true,
    skipEmptyLines: true,
    complete: function(results) {
        processData(results.data);
        facesReady.then(startDaily);
    }
});

function removeDiacritics(str) {
    return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function processData(data) {
    let natCounts = {};
    let teamCounts = {};
    let yearCounts = {};
    
    data.forEach(row => {
        // Read every Team_N / Year_N column, however many the CSV has.
        let teams = [];
        for (let i = 1; row[`Team_${i}`] !== undefined; i++) {
            if (row[`Team_${i}`]) teams.push(row[`Team_${i}`]);
        }
        let years = [];
        for (let i = 1; row[`Year_${i}`] !== undefined; i++) {
            if (row[`Year_${i}`]) years.push(row[`Year_${i}`]);
        }
        
        let driver = {
            name: row.Driver,
            nationality: row.Nationality,
            scoredPoint: row['Scored Point'],
            hadPodium: row['Had Podium'],
            wonRace: row['Won Race'],
            wonChampionship: row['Won Championship'],
            hadPolePosition: row['Had Pole Position'],
            hadFastestLap: row['Had Fastest Lap'],
            teams: teams,
            years: years
        };
        driversData.push(driver);
        
        // Count frequencies
        natCounts[driver.nationality] = (natCounts[driver.nationality] || 0) + 1;
        teams.forEach(t => teamCounts[t] = (teamCounts[t] || 0) + 1);
        years.forEach(y => yearCounts[y] = (yearCounts[y] || 0) + 1);
    });

    // Generate conditions
    for (let nat in natCounts) {
        if (natCounts[nat] >= 5 && nat !== 'Unknown') {
            allConditions.push({ type: 'nationality', value: nat, label: nat });
        }
    }
    for (let team in teamCounts) {
        if (teamCounts[team] >= 5) {
            allConditions.push({ type: 'team', value: team, label: team });
        }
    }
    for (let year in yearCounts) {
        if (yearCounts[year] >= 10) {
            allConditions.push({ type: 'year', value: year, label: `Raced in ${year}` });
        }
    }
    allConditions.push({ type: 'stat', value: 'wonRace', label: 'Won a Race' });
    allConditions.push({ type: 'stat', value: 'hadPodium', label: 'Scored a Podium' });
    allConditions.push({ type: 'stat', value: 'scoredPoint', label: 'Scored a Point' });
    allConditions.push({ type: 'stat', value: 'wonChampionship', label: 'World Champion' });
    allConditions.push({ type: 'stat', value: 'hadPolePosition', label: 'Pole Position' });
    allConditions.push({ type: 'stat', value: 'hadFastestLap', label: 'Fastest Lap' });

    let candidateTeammates = driversData.filter(d => d.years.length >= 10);
    candidateTeammates.forEach(d => {
        allConditions.push({ type: 'raced_with', value: d.name, years: d.years, label: `Shared a season with ${d.name}` });
    });
}

function matches(driver, condition) {
    if (condition.type === 'nationality') return driver.nationality === condition.value;
    if (condition.type === 'team') return driver.teams.includes(condition.value);
    if (condition.type === 'year') return driver.years.includes(condition.value);
    if (condition.type === 'stat') {
        if (condition.value === 'wonRace') return driver.wonRace === 'Y';
        if (condition.value === 'hadPodium') return driver.hadPodium === 'Y';
        if (condition.value === 'scoredPoint') return driver.scoredPoint === 'Y';
        if (condition.value === 'wonChampionship') return driver.wonChampionship === 'Y';
        if (condition.value === 'hadPolePosition') return driver.hadPolePosition === 'Y';
        if (condition.value === 'hadFastestLap') return driver.hadFastestLap === 'Y';
    }
    if (condition.type === 'raced_with') {
        return driver.name !== condition.value && driver.years.some(y => condition.years.includes(y));
    }
    return false;
}

function isGridSolvable(rows, cols, driversData) {
    let possible = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            let cellDrivers = driversData.filter(d => matches(d, rows[r]) && matches(d, cols[c]));
            if (cellDrivers.length === 0) return false;
            possible.push(cellDrivers);
        }
    }
    
    let cells = possible.map((list, index) => ({ list, index }));
    cells.sort((a, b) => a.list.length - b.list.length);
    
    let usedNames = new Set();
    
    function backtrack(cellIndex) {
        if (cellIndex === 9) return true;
        
        let candidates = cells[cellIndex].list;
        for (let i = 0; i < candidates.length; i++) {
            let dName = candidates[i].name;
            if (!usedNames.has(dName)) {
                usedNames.add(dName);
                if (backtrack(cellIndex + 1)) return true;
                usedNames.delete(dName);
            }
        }
        return false;
    }
    
    return backtrack(0);
}

function generateGrid() {
    let attempts = 0;
    while (attempts < 15000) {
        attempts++;
        
        let typeCounts = { nationality: 0, team: 0, year: 0, stat: 0, raced_with: 0 };
        let selected = [];
        
        let shuffled = [...allConditions];
        for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
        
        function canAdd(c) {
            if (selected.includes(c)) return false;
            if (c.type === 'nationality' && typeCounts.nationality >= 1) return false;
            if (c.type === 'stat' && typeCounts.stat >= 1) return false;
            if (c.type === 'team' && typeCounts.team >= 2) return false;
            if (c.type === 'year' && typeCounts.year >= 2) return false;
            if (c.type === 'raced_with' && typeCounts.raced_with >= 1) return false;
            return true;
        }
        
        let rows = [];
        for (let c of shuffled) {
            if (canAdd(c)) {
                typeCounts[c.type]++;
                rows.push(c);
                selected.push(c);
                if (rows.length === 3) break;
            }
        }
        
        let cols = [];
        for (let c of shuffled) {
            if (canAdd(c)) {
                let ok = true;
                for (let r of rows) {
                    if (!driversData.some(d => matches(d, r) && matches(d, c))) {
                        ok = false;
                        break;
                    }
                }
                if (ok) {
                    typeCounts[c.type]++;
                    cols.push(c);
                    selected.push(c);
                    if (cols.length === 3) break;
                }
            }
        }
        
        if (rows.length === 3 && cols.length === 3) {
            if (isGridSolvable(rows, cols, driversData)) {
                return { rows, cols };
            }
        }
    }
    console.error("Failed to generate grid");
    return null;
}

function startDaily() {
    daily = true;
    startGame();
    const saved = GameDaily.saved('bingo');
    if (saved?.cells) {
        saved.cells.forEach((cell, i) => {
            if (!cell) return;
            const r = Math.floor(i / 3), c = i % 3;
            const el = document.getElementById(`cell-${r}-${c}`);
            cellState[i] = cell;
            usedDrivers.add(cell.name);
            if (cell.ok) { el.classList.add('correct'); correctCells++; }
            else { el.classList.add('revealed'); failedCells++; }
            fillCell(el, cell.name);
        });
        (saved.fails || []).forEach((row, r) => row.forEach((n, c) => {
            cellFails[r][c] = n;
            const marker = document.getElementById(`fails-${r}-${c}`);
            if (marker && n && !cellState[r * 3 + c]) marker.textContent = '❌'.repeat(n);
        }));
        statusSpan.textContent = failedCells;
    }
    if (saved?.done) {
        if (failedCells >= 3) revealRemaining();
        showDailyCard(false);
    }
}

function startRandom() {
    daily = false;
    gameOverModal.classList.add('hidden');
    document.getElementById('daily-card').classList.add('hidden');
    startGame();
}

function saveDaily(done) {
    if (daily) GameDaily.save('bingo', { cells: cellState, fails: cellFails, done });
}

function showDailyCard(send) {
    const hits = cellState.filter(c => c && c.ok).length;
    const squares = cellState.map(c => !c ? '⬛' : c.ok ? '🟩' : '🟥');
    const grid = [0, 3, 6].map(i => squares.slice(i, i + 3).join('')).join('\n');
    const en = () => GameI18n.language === 'en';
    GameDaily.renderCard(document.getElementById('daily-card'), {
        game: 'bingo',
        board: send ? GameDaily.submit('bingo', hits) : undefined,
        grid,
        unit: n => en() ? `${n}/9 squares` : `${n}/9 casillas`,
        headline: () => en() ? `${hits} of 9 squares` : `${hits} de 9 casillas`,
        share: () => ({
            es: `Completé ${hits}/9 casillas en el Bingo de F1 del día Nº ${GameDaily.number}.`,
            en: `I filled ${hits}/9 squares on F1 Bingo of the day No. ${GameDaily.number}.`
        }),
        onRandom: startRandom
    });
    document.getElementById('daily-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function startGame() {
    rand = daily ? GameDaily.rng('bingo') : Math.random;
    GameDaily.modeLabel(document.getElementById('daily-mode'), daily);
    cellState = Array(9).fill(null);
    grid = generateGrid();
    cellFails = Array(3).fill().map(() => Array(3).fill(0));
    failedCells = 0;
    usedDrivers.clear();
    correctCells = 0;
    updateStatus();
    renderGrid();
    gameOverModal.classList.add('hidden');
    searchModal.classList.add('hidden');
}

function renderGrid() {
    gridContainer.innerHTML = '';
    
    // Top-left empty
    let emptyCell = document.createElement('div');
    emptyCell.className = 'header-cell top-left-empty';
    gridContainer.appendChild(emptyCell);
    
    // Col headers
    for (let c = 0; c < 3; c++) {
        let cell = document.createElement('div');
        cell.className = 'header-cell';
        fillHeader(cell, grid.cols[c]);
        gridContainer.appendChild(cell);
    }
    
    for (let r = 0; r < 3; r++) {
        // Row header
        let rowHeader = document.createElement('div');
        rowHeader.className = 'header-cell';
        fillHeader(rowHeader, grid.rows[r]);
        gridContainer.appendChild(rowHeader);
        
        // Cells
        for (let c = 0; c < 3; c++) {
            let cell = document.createElement('div');
            cell.className = 'cell';
            cell.id = `cell-${r}-${c}`;
            cell.dataset.r = r;
            cell.setAttribute('role','button');
            cell.tabIndex = 0;
            cell.setAttribute('aria-label', 'Choose row ' + (r + 1) + ', column ' + (c + 1));
            cell.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onCellClick(r,c); } });
            cell.dataset.c = c;
            
            let failsIndicator = document.createElement('div');
            failsIndicator.className = 'cell-fails';
            failsIndicator.id = `fails-${r}-${c}`;
            cell.appendChild(failsIndicator);
            
            cell.addEventListener('click', () => onCellClick(r, c));
            gridContainer.appendChild(cell);
        }
    }
}

function updateStatus() {
    statusSpan.textContent = failedCells;
    if (failedCells >= 3) {
        endGame(false);
    }
}

function onCellClick(r, c) {
    let cellEl = document.getElementById(`cell-${r}-${c}`);
    if (cellEl.classList.contains('correct') || cellEl.classList.contains('revealed')) return;
    if (failedCells >= 3) return;
    
    activeCell = { r, c };
    driverSearch.value = '';
    searchResults.innerHTML = '';
    searchModal.classList.remove('hidden');
    driverSearch.focus();
}

closeSearchBtn.addEventListener('click', () => {
    searchModal.classList.add('hidden');
});

driverSearch.addEventListener('input', (e) => {
    let q = removeDiacritics(e.target.value.toLowerCase().trim());
    searchResults.innerHTML = '';
    if (q.length < 2) return;
    
    let matchesDriver = driversData.filter(d => removeDiacritics(d.name.toLowerCase()).includes(q) && !usedDrivers.has(d.name));
    matchesDriver.slice(0, 10).forEach(d => {
        let li = document.createElement('li');
        li.textContent = d.name;
        li.addEventListener('click', () => submitGuess(d));
        searchResults.appendChild(li);
    });
});

function submitGuess(driver) {
    searchModal.classList.add('hidden');
    
    let r = activeCell.r;
    let c = activeCell.c;
    let rowCond = grid.rows[r];
    let colCond = grid.cols[c];
    
    let cellEl = document.getElementById(`cell-${r}-${c}`);
    
    if (matches(driver, rowCond) && matches(driver, colCond)) {
        // Correct
        usedDrivers.add(driver.name);
        cellEl.classList.add('correct');
        fillCell(cellEl, driver.name);
        cellState[r * 3 + c] = { ok: true, name: driver.name };
        correctCells++;
        saveDaily(false);
        
        if (correctCells + failedCells >= 9) {
            if (failedCells < 3) endGame(true);
        }
    } else {
        // Wrong
        cellEl.classList.remove('wrong-anim');
        void cellEl.offsetWidth; // trigger reflow
        cellEl.classList.add('wrong-anim');
        
        cellFails[r][c]++;
        let failsIndicator = document.getElementById(`fails-${r}-${c}`);
        if (failsIndicator) failsIndicator.textContent = '❌'.repeat(cellFails[r][c]);
        saveDaily(false);
        
        if (cellFails[r][c] >= 3) {
            // Reveal cell
            let validDriver = driversData.find(d => matches(d, rowCond) && matches(d, colCond) && !usedDrivers.has(d.name));
            if (!validDriver) validDriver = driversData.find(d => matches(d, rowCond) && matches(d, colCond));
            
            if (validDriver) usedDrivers.add(validDriver.name);
            cellEl.classList.add('revealed');
            if (validDriver) fillCell(cellEl, validDriver.name); else cellEl.textContent = "N/A";
            cellState[r * 3 + c] = { ok: false, name: validDriver ? validDriver.name : '' };
            failedCells++;
            saveDaily(false);
            updateStatus();
            
            if (correctCells + failedCells >= 9 && failedCells < 3) {
                endGame(true);
            }
        }
    }
}

/** Shows an answer in every cell still empty. */
function revealRemaining() {
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
            let cellEl = document.getElementById(`cell-${r}-${c}`);
            if (!cellEl.classList.contains('correct') && !cellEl.classList.contains('revealed')) {
                let validDriver = driversData.find(d => matches(d, grid.rows[r]) && matches(d, grid.cols[c]) && !usedDrivers.has(d.name));
                if (!validDriver) validDriver = driversData.find(d => matches(d, grid.rows[r]) && matches(d, grid.cols[c]));
                if (validDriver) usedDrivers.add(validDriver.name);
                cellEl.classList.add('revealed');
                if (validDriver) fillCell(cellEl, validDriver.name); else cellEl.textContent = "N/A";
            }
        }
    }
}

function endGame(win) {
    if (daily) {
        saveDaily(true);
        if (!win) revealRemaining();
        return showDailyCard(true);
    }
    if (win) {
        gameOverTitle.textContent = "You Win!";
    } else {
        gameOverTitle.textContent = "Game Over!";
        
        revealRemaining();
    }
    gameOverModal.classList.remove('hidden');
    if (window.GameShare) {
        const hits = correctCells;
        GameShare.render(document.getElementById('share-container'), win
            ? { es: `Completé el F1 Bingo con ${hits}/9 casillas. ¿Te animás?`, en: `I finished F1 Bingo with ${hits}/9 squares. Your turn?` }
            : { es: `Saqué ${hits}/9 en el F1 Bingo. ¿Lo superás?`, en: `I got ${hits}/9 on F1 Bingo. Can you beat it?` });
    }
}

playAgainBtn.addEventListener('click', startRandom);
