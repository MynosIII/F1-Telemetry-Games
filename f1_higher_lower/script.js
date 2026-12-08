let drivers = [];
let currentLeft = null;
let currentRight = null;
let score = 0;
let highScore = 0;
let isAnimating = false;
let replaceLeftNext = false; // Alternates every round
let keptSide = null; // Track which driver was kept
let currentMode = 'wins'; // 'wins' or 'gps'
let seenDrivers = []; // Track recently seen drivers
let daily = false; // Today's challenge: the same pairs for everyone, by race wins
let rand = Math.random;

// Load drivers data
async function loadData() {
    try {
        seenDrivers = []; // Clear seen drivers when loading new mode
        const file = currentMode === 'wins' ? '../f1_wins.json' : '../f1_gps.json';
        const rawResponse = await fetch(file + '?t=' + new Date().getTime());
        if (!rawResponse.ok) throw new Error('Driver data unavailable');
        drivers = await rawResponse.json();
        if (!Array.isArray(drivers) || drivers.length < 2) throw new Error('Not enough drivers');
        
        let images = {};
        try {
            const imgResponse = await fetch('../shared/driver_images.json?t=' + new Date().getTime());
            if (imgResponse.ok) {
                images = await imgResponse.json();
            }
        } catch (e) {
            console.error("Failed to load images map", e);
        }
        
        // Merge images into drivers
        drivers.forEach(d => {
            if (images[d.driver]) {
                d.image_url = images[d.driver];
            }
        });
        
        // Remove drivers with 0 to keep it interesting
        if (currentMode === 'wins') {
            drivers = drivers.filter(d => d.wins > 0);
        } else {
            drivers = drivers.filter(d => d.gps > 0);
        }
        
        initGame();
    } catch (e) {
        console.error("Failed to load data", e);
        let error = document.getElementById('data-error');
        if (!error) { error = document.createElement('section'); error.id = 'data-error'; error.setAttribute('role','alert'); document.body.append(error); }
        error.innerHTML = '<p>Failed to load driver data.</p><button type="button">Try again</button>';
        error.querySelector('button').onclick = () => { error.remove(); loadData(); };
    }
}

function getRandomDriver() {
    let limit = Math.floor(drivers.length * 0.75);
    let candidate;
    let attempts = 0;
    do {
        const index = Math.floor(rand() * drivers.length);
        candidate = drivers[index];
        attempts++;
        if (attempts > 1000) break; // Safety fallback
    } while (seenDrivers.includes(candidate.driver));
    
    seenDrivers.push(candidate.driver);
    if (seenDrivers.length > limit) {
        seenDrivers.shift();
    }
    
    return candidate;
}

function initGame() {
    score = 0;
    rand = daily ? GameDaily.rng('higher-lower') : Math.random;
    seenDrivers = [];
    GameDaily.modeLabel(document.getElementById('daily-mode'), daily);
    document.getElementById('daily-card').classList.add('hidden');
    document.getElementById('game-over-normal').classList.remove('hidden');
    if (daily) GameDaily.save('higher-lower', { score: 0, done: false });
    document.getElementById('score').innerText = score;
    document.getElementById('game-over').classList.add('hidden');
    
    // Update labels and top bar
    const labelText = currentMode === 'wins' ? 'race wins' : 'raced GPs';
    const topBarText = currentMode === 'wins' ? 'Click the one with more wins' : 'Click the one with more raced GPs';
    document.getElementById('left-label').innerText = labelText;
    document.getElementById('right-label').innerText = labelText;
    document.getElementById('top-bar-text').innerText = topBarText;

    isAnimating = false;
    replaceLeftNext = false; // Start by replacing right, keeping left
    keptSide = null; // Initially no side is kept (both are new)
    
    currentLeft = getRandomDriver();
    currentRight = getRandomDriver();
    
    updateUI();
}

function advanceRound() {
    if (replaceLeftNext) {
        currentLeft = getRandomDriver();
        keptSide = 'right';
    } else {
        currentRight = getRandomDriver();
        keptSide = 'left';
    }
    replaceLeftNext = !replaceLeftNext;
    updateUI();
}

function updateUI() {
    // Left side
    document.getElementById('left-name').innerText = currentLeft.driver;
    document.getElementById('left-stat').innerText = currentMode === 'wins' ? currentLeft.wins : currentLeft.gps;
    GameImages.portrait(document.getElementById("left-bg"), currentLeft.image_url, currentLeft.driver);
    
    // Right side
    document.getElementById('right-name').innerText = currentRight.driver;
    document.getElementById('right-stat').innerText = currentMode === 'wins' ? currentRight.wins : currentRight.gps;
    GameImages.portrait(document.getElementById("right-bg"), currentRight.image_url, currentRight.driver);
    
    // Hide stats initially
    document.getElementById('left-stat').classList.add('hidden');
    document.getElementById('right-stat').classList.add('hidden');
    document.getElementById('left-label').classList.add('hidden');
    document.getElementById('right-label').classList.add('hidden');
    
    // Reveal stat for the driver that was kept from the previous round
    if (keptSide === 'left') {
        document.getElementById('left-stat').classList.remove('hidden');
        document.getElementById('left-label').classList.remove('hidden');
    } else if (keptSide === 'right') {
        document.getElementById('right-stat').classList.remove('hidden');
        document.getElementById('right-label').classList.remove('hidden');
    }
}

function guess(choice) {
    if (isAnimating) return;
    isAnimating = true;
    
    document.getElementById('left-stat').classList.remove('hidden');
    document.getElementById('right-stat').classList.remove('hidden');
    document.getElementById('left-label').classList.remove('hidden');
    document.getElementById('right-label').classList.remove('hidden');
    
    let isCorrect = false;
    const leftVal = currentMode === 'wins' ? currentLeft.wins : currentLeft.gps;
    const rightVal = currentMode === 'wins' ? currentRight.wins : currentRight.gps;

    if (choice === 'left') {
        isCorrect = leftVal >= rightVal;
    } else {
        isCorrect = rightVal >= leftVal;
    }
    
    const chosenScreen = choice === 'left' ? document.getElementById('left-screen') : document.getElementById('right-screen');
    
    if (isCorrect) {
        score++;
        document.getElementById('score').innerText = score;
        if (daily) GameDaily.save('higher-lower', { score, done: false });
        if (score > highScore) {
            highScore = score;
            document.getElementById('high-score').innerText = highScore;
        }
        
        chosenScreen.classList.add('correct-guess');
        
        setTimeout(() => {
            chosenScreen.classList.remove('correct-guess');
            advanceRound();
            isAnimating = false;
        }, 1500);
        
    } else {
        chosenScreen.classList.add('incorrect-guess');
        setTimeout(() => {
            chosenScreen.classList.remove('incorrect-guess');
            gameOver();
        }, 1500);
    }
}

function renderShare() {
    if (!window.GameShare) return;
    const finalScore = score;
    GameShare.render(document.getElementById('share-container'), {
        es: `Hice una racha de ${finalScore} en F1 Higher or Lower. ¿Me superás?`,
        en: `I got a streak of ${finalScore} on F1 Higher or Lower. Can you beat it?`
    });
}

function gameOver() {
    if (daily) return finishDaily(score, true);
    document.getElementById('final-score').innerText = score;
    document.getElementById('game-over').classList.remove('hidden');
    renderShare();
}

function finishDaily(finalScore, send) {
    GameDaily.save('higher-lower', { score: finalScore, done: true });
    document.getElementById('main-menu').classList.add('hidden');
    document.getElementById('game-over').classList.remove('hidden');
    document.getElementById('game-over-normal').classList.add('hidden');
    const rows = [];
    for (let i = 0; i < finalScore; i += 10) rows.push('🟩'.repeat(Math.min(10, finalScore - i)));
    rows.push('🟥');
    const en = () => GameI18n.language === 'en';
    const unit = n => en() ? `a streak of ${n}` : `racha de ${n}`;
    GameDaily.renderCard(document.getElementById('daily-card'), {
        game: 'higher-lower',
        board: send ? GameDaily.submit('higher-lower', finalScore) : undefined,
        grid: rows.join('\n'),
        unit,
        headline: () => en() ? `Streak of ${finalScore}` : `Racha de ${finalScore}`,
        share: () => ({
            es: `Hice una racha de ${finalScore} en el Higher or Lower del día Nº ${GameDaily.number}.`,
            en: `I got a streak of ${finalScore} on Higher or Lower of the day No. ${GameDaily.number}.`
        }),
        onRandom: () => { daily = false; backToMenu(); }
    });
}

/** Opens with today's challenge; a finished (or abandoned) day shows its result instead. */
function startDaily() {
    const saved = GameDaily.saved('higher-lower');
    daily = true;
    if (saved) return finishDaily(saved.score || 0, !saved.done);
    startGame('wins');
}

function startRandom(mode) {
    daily = false;
    startGame(mode);
}

function startGame(mode) {
    currentMode = mode;
    document.getElementById('main-menu').classList.add('hidden');
    loadData();
}

function backToMenu() {
    document.getElementById('game-over').classList.add('hidden');
    document.getElementById('daily-card').classList.add('hidden');
    GameDaily.modeLabel(document.getElementById('daily-mode'), false);
    document.getElementById('main-menu').classList.remove('hidden');
}

startDaily();
