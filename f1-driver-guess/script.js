let targetDriver = null;
let guessCount = 0;
let daily = false;
let dailyGuesses = [];
let dailyRows = [];
const DAILY_MAX = 10;
const CATEGORIES = ['firstYear', 'lastYear', 'wcs', 'wins', 'podiums', 'points', 'poles', 'gps'];

const input = document.getElementById('driver-input');
const autocompleteList = document.getElementById('autocomplete-list');
const guessesContainer = document.getElementById('guesses-container');
const guessCountSpan = document.getElementById('guess-count');
const winMessage = document.getElementById('win-message');
const playAgainBtn = document.getElementById('play-again-btn');

function normalizeString(str) {
    return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Today's driver, the same for everyone: drawn from drivers with 50 or more Grands Prix. */
function dailyDriver() {
    const pool = drivers.filter(d => d.gps >= 50).sort((a, b) => a.name.localeCompare(b.name));
    return pool[Math.floor(GameDaily.rng('piloto')() * pool.length)];
}

function setMode(isDaily) {
    daily = isDaily;
    GameDaily.modeLabel(document.getElementById('daily-mode'), daily);
    document.getElementById('mode-value').textContent = daily ? 'Daily' : 'Random';
    document.getElementById('guess-limit').textContent = daily ? ` / ${DAILY_MAX}` : '';
}

function startDaily() {
    const saved = GameDaily.saved('piloto');
    initGame(dailyDriver(), true);
    dailyGuesses = [];
    dailyRows = [];
    (saved?.guesses || []).forEach(name => {
        const driver = drivers.find(d => d.name === name);
        if (driver && !saved.done) makeGuess(driver);
        else if (driver) replayGuess(driver);
    });
    if (saved?.done) finishDaily(saved.won, false);
}

/** Puts back a finished day's guesses without saving or ending again. */
function replayGuess(driver) {
    dailyGuesses.push(driver.name);
    dailyRows.push(compare(driver, targetDriver));
    guessCount++;
    guessCountSpan.textContent = guessCount;
    guessesContainer.insertBefore(buildRow(driver), guessesContainer.firstChild);
}

function startRandom() {
    initGame(drivers[Math.floor(Math.random() * drivers.length)], false);
}

function initGame(target, isDaily) {
    setMode(isDaily);
    targetDriver = target;
    guessCount = 0;
    document.getElementById('daily-card').classList.add('hidden');

    guessCountSpan.textContent = guessCount;
    guessesContainer.innerHTML = '';
    winMessage.classList.add('hidden');
    input.value = '';
    input.disabled = false;
    input.focus();
    // For debugging, we can log the target driver
    // console.log("Target driver:", targetDriver.name);
}

// Autocomplete logic
input.addEventListener('input', function() {
    const val = normalizeString(this.value);
    closeAllLists();
    if (!val) return false;
    
    const filtered = drivers.filter(d => normalizeString(d.name).includes(val));
    
    filtered.forEach(driver => {
        const item = document.createElement('div');
        // Highlight matching text (simplified)
        item.innerHTML = driver.name;
        item.addEventListener('click', function() {
            input.value = driver.name;
            closeAllLists();
            makeGuess(driver);
        });
        autocompleteList.appendChild(item);
    });
});

function closeAllLists() {
    while (autocompleteList.firstChild) {
        autocompleteList.removeChild(autocompleteList.firstChild);
    }
}

document.addEventListener('click', function(e) {
    if (e.target !== input) {
        closeAllLists();
    }
});

input.addEventListener('keypress', function(e) {
    if (e.key === 'Enter') {
        const val = normalizeString(this.value);
        const driver = drivers.find(d => normalizeString(d.name) === val);
        if (driver) {
            closeAllLists();
            makeGuess(driver);
        } else {
            // Check if there is an autocomplete suggestion
            const firstSuggestion = autocompleteList.firstChild;
            if (firstSuggestion) {
                firstSuggestion.click();
            }
        }
    }
});

// "Close" = within the absolute margin or 20% of the answer, whichever is larger.
const closeMargin = { firstYear: 3, lastYear: 3, wcs: 1, wins: 3, podiums: 5, points: 50, poles: 3, gps: 20 };
const isClose = (cat, guess, target) => Math.abs(target - guess) <= Math.max(closeMargin[cat], cat.endsWith('Year') ? 0 : Math.abs(target) * 0.2);

/** 'correct', 'close' or 'far' for each category. */
function compare(guess, target) {
    return CATEGORIES.map(cat => guess[cat] === target[cat] ? 'correct' : isClose(cat, guess[cat], target[cat]) ? 'close' : 'far');
}

function buildRow(guessedDriver) {
    const row = document.createElement('div');
    row.className = 'guess-row';

    const imgCell = document.createElement('div');
    imgCell.className = 'guess-cell';
    imgCell.style.padding = '0';
    if (guessedDriver.image) {
        const img = document.createElement('img');
        img.src = GameImages.resolve(guessedDriver.image);
        img.alt = guessedDriver.name;
        img.referrerPolicy = "no-referrer";
        img.className = 'driver-image';
        img.onerror = () => { img.style.display = 'none'; imgCell.textContent = guessedDriver.name.substring(0, 3); };
        imgCell.appendChild(img);
    } else {
        imgCell.textContent = guessedDriver.name.substring(0, 3);
    }
    imgCell.title = guessedDriver.name;
    row.appendChild(imgCell);

    const result = compare(guessedDriver, targetDriver);
    CATEGORIES.forEach((cat, i) => {
        const cell = document.createElement('div');
        cell.className = 'guess-cell';
        const guessedValue = guessedDriver[cat];
        const targetValue = targetDriver[cat];
        if (result[i] === 'correct') {
            cell.classList.add('correct');
            cell.textContent = guessedValue;
        } else {
            if (result[i] === 'close') cell.classList.add('close');
            const arrow = document.createElement('div');
            arrow.className = 'arrow';
            arrow.textContent = targetValue > guessedValue ? '▲' : '▼';
            cell.appendChild(arrow);
            const valText = document.createElement('div');
            valText.textContent = guessedValue;
            cell.appendChild(valText);
        }
        row.appendChild(cell);
    });
    return row;
}

function makeGuess(guessedDriver) {
    input.value = '';
    guessCount++;
    guessCountSpan.textContent = guessCount;
    guessesContainer.insertBefore(buildRow(guessedDriver), guessesContainer.firstChild);
    const won = guessedDriver.name === targetDriver.name;

    if (daily) {
        dailyGuesses.push(guessedDriver.name);
        dailyRows.push(compare(guessedDriver, targetDriver));
        const done = won || guessCount >= DAILY_MAX;
        GameDaily.save('piloto', { guesses: dailyGuesses, done, won });
        if (done) finishDaily(won, true);
        return;
    }
    if (won) handleWin();
}

const SQUARES = { correct: '🟩', close: '🟨', far: '⬛' };

function finishDaily(won, send) {
    input.disabled = true;
    closeAllLists();
    const tries = dailyGuesses.length;
    const score = won ? tries : DAILY_MAX + 1;
    const rows = dailyRows.map(r => r.map(x => SQUARES[x]).join(''));
    const grid = rows.length > 8 ? [...rows.slice(0, 7), `… +${rows.length - 8}`, rows[rows.length - 1]].join('\n') : rows.join('\n');
    const answer = targetDriver.name;
    const unit = n => n > DAILY_MAX
        ? (GameI18n.language === 'en' ? 'not found' : 'sin acertar')
        : `${n} ${GameI18n.language === 'en' ? (n === 1 ? 'guess' : 'guesses') : (n === 1 ? 'intento' : 'intentos')}`;
    GameDaily.renderCard(document.getElementById('daily-card'), {
        game: 'piloto',
        board: send ? GameDaily.submit('piloto', score) : undefined,
        grid,
        unit,
        headline: () => won
            ? (GameI18n.language === 'en' ? `${answer} in ${unit(tries)}` : `${answer} en ${unit(tries)}`)
            : (GameI18n.language === 'en' ? `It was ${answer}` : `Era ${answer}`),
        share: () => ({
            es: won ? `Adiviné el piloto del día Nº ${GameDaily.number} en ${tries}/${DAILY_MAX}.` : `No adiviné el piloto del día Nº ${GameDaily.number} (X/${DAILY_MAX}).`,
            en: won ? `I guessed the driver of the day No. ${GameDaily.number} in ${tries}/${DAILY_MAX}.` : `I missed the driver of the day No. ${GameDaily.number} (X/${DAILY_MAX}).`
        }),
        onRandom: startRandom
    });
}

function handleWin() {
    input.disabled = true;
    winMessage.classList.remove('hidden');
    if (window.GameShare) {
        const tries = guessCount;
        GameShare.render(document.getElementById('share-container'), {
            es: `Adiviné el piloto de F1 en ${tries} ${tries === 1 ? 'intento' : 'intentos'}. ¿Lo sacás en menos?`,
            en: `I guessed the F1 driver in ${tries} ${tries === 1 ? 'try' : 'tries'}. Can you do it in fewer?`
        });
    }
}

playAgainBtn.addEventListener('click', startRandom);

// Start with today's challenge.
fetch('../shared/driver_images.json?t=' + new Date().getTime())
    .then(res => res.json())
    .then(images => {
        drivers.forEach(d => {
            if (images[d.name]) {
                d.image = images[d.name];
            }
        });
        startDaily();
    })
    .catch(err => {
        console.error("Error loading images:", err);
        startDaily();
    });
