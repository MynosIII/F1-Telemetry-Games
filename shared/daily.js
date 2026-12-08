/*
 * Daily challenge shared by the quizzes: everyone gets the same puzzle each day (Argentina's calendar, like
 * FormulaRare on telemetry-one.com). The result is kept in this browser, sent to telemetry-one.com for the day's
 * record, and shown as a card with a Wordle-style grid; after that the player keeps going with random games.
 */
(() => {
  'use strict';
  const API_SITE = 'https://telemetry-one.com';
  const KNOWN_HOSTS = /^(telemetry-one\.com|www\.telemetry-one\.com|telemetry-1\.vercel\.app)$/;
  const EPOCH = Date.UTC(2026, 11, 8);
  const STORE = 'telemetry-one:quiz';

  const lang = () => (window.GameI18n && GameI18n.language === 'en' ? 'en' : 'es');
  const t = (es, en) => (lang() === 'en' ? en : es);

  /** Today's date in Argentina (UTC−3, no daylight saving) as YYYY-MM-DD. */
  function todayKey(now = Date.now()) {
    return new Date(now - 3 * 3600000).toISOString().slice(0, 10);
  }
  const day = todayKey();
  const number = Math.round((Date.parse(day + 'T00:00:00Z') - EPOCH) / 86400000) + 1;

  function msToNext() {
    const local = Date.now() - 3 * 3600000;
    return 86400000 - (((local % 86400000) + 86400000) % 86400000);
  }

  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /** Seeded random numbers in [0, 1), the same for everyone on the same day. */
  function rng(game) {
    let a = hash(`${game}:${day}`);
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = a;
      x = Math.imul(x ^ (x >>> 15), x | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  }

  function playerId() {
    let id = read(`${STORE}:jugador`);
    if (typeof id !== 'string' || !/^[a-z0-9]{12,32}$/.test(id)) {
      const bytes = (window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint8Array(16)) : Array.from({ length: 16 }, () => Math.random() * 256);
      id = Array.from(bytes, b => (b % 36).toString(36)).join('');
      write(`${STORE}:jugador`, id);
    }
    return id;
  }

  /** The site embedding the game, whose API keeps the scores; telemetry-one.com otherwise. */
  function apiOrigin() {
    const candidates = [];
    try { if (location.ancestorOrigins && location.ancestorOrigins.length) candidates.push(location.ancestorOrigins[location.ancestorOrigins.length - 1]); } catch {}
    if (document.referrer) candidates.push(document.referrer);
    for (const value of candidates) {
      try { const url = new URL(value); if (KNOWN_HOSTS.test(url.hostname)) return url.origin; } catch {}
    }
    return API_SITE;
  }

  const saved = game => read(`${STORE}:${game}:${day}`);

  function save(game, result) {
    write(`${STORE}:${game}:${day}`, result);
  }

  /** Sends the day's score once and returns { best, players, rank }; falls back to the last known board. */
  async function submit(game, score) {
    const key = `${STORE}:${game}:${day}:tabla`;
    try {
      const response = await fetch(`${apiOrigin()}/api/quizzes/diario`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ juego: game, dia: day, jugador: playerId(), puntaje: score })
      });
      if (!response.ok) throw new Error(String(response.status));
      const board = await response.json();
      write(key, board);
      return board;
    } catch {
      return read(key);
    }
  }

  async function board(game) {
    try {
      const response = await fetch(`${apiOrigin()}/api/quizzes/diario?juego=${encodeURIComponent(game)}&dia=${day}`);
      if (!response.ok) throw new Error(String(response.status));
      return await response.json();
    } catch {
      return read(`${STORE}:${game}:${day}:tabla`);
    }
  }

  function dateLabel() {
    return new Intl.DateTimeFormat(lang() === 'en' ? 'en-GB' : 'es-AR', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
  }

  /**
   * Result card. opts: { game, headline(): string, grid: string (emoji rows), unit(n): string for the record,
   * share(): {es, en}, onRandom() }. Text follows the language toggle, so the card is left out of translation.
   */
  function renderCard(container, opts) {
    container.replaceChildren();
    container.classList.remove('hidden');
    container.classList.add('daily-card');
    const parts = {};
    for (const name of ['eyebrow', 'headline', 'grid', 'record', 'share', 'clock', 'actions']) {
      parts[name] = document.createElement(name === 'grid' ? 'pre' : 'div');
      parts[name].className = `daily-${name}`;
      if (name !== 'share') parts[name].dataset.noTranslate = '';
      container.append(parts[name]);
    }
    const random = document.createElement('button');
    random.type = 'button';
    random.className = 'daily-random';
    random.addEventListener('click', () => { stop(); opts.onRandom(); });
    parts.actions.append(random);
    parts.grid.textContent = opts.grid;
    let data;

    function paint() {
      parts.eyebrow.textContent = t(`Desafío diario Nº ${number} · ${dateLabel()}`, `Daily challenge No. ${number} · ${dateLabel()}`);
      parts.headline.textContent = opts.headline();
      if (data === undefined) parts.record.textContent = t('Cargando el récord del día…', 'Loading today\'s record…');
      else if (!data || data.best === null || data.best === undefined) parts.record.textContent = t('Todavía no hay récord del día.', 'No record for today yet.');
      else {
        const players = data.players || 1;
        const place = data.rank ? t(` · Quedaste ${data.rank}º de ${players}`, ` · You finished ${data.rank} of ${players}`) : t(` · ${players} ${players === 1 ? 'jugador' : 'jugadores'}`, ` · ${players} ${players === 1 ? 'player' : 'players'}`);
        parts.record.textContent = t('Récord del día: ', 'Today\'s record: ') + opts.unit(data.best) + place;
      }
      random.textContent = t('Seguir jugando en aleatorio', 'Keep playing at random');
      const left = msToNext();
      const clock = `${Math.floor(left / 3600000)}:${String(Math.floor(left % 3600000 / 60000)).padStart(2, '0')}:${String(Math.floor(left % 60000 / 1000)).padStart(2, '0')}`;
      parts.clock.textContent = t(`Nuevo desafío en ${clock}`, `New challenge in ${clock}`);
    }

    if (window.GameShare) {
      GameShare.render(parts.share, () => {
        const message = opts.share();
        return { es: `${message.es}\n\n${opts.grid}\n`, en: `${message.en}\n\n${opts.grid}\n` };
      });
    }
    const timer = setInterval(paint, 1000);
    const onLanguage = () => paint();
    function stop() {
      clearInterval(timer);
      document.removeEventListener('telemetry-language-change', onLanguage);
    }
    document.addEventListener('telemetry-language-change', onLanguage);
    paint();
    (opts.board || board(opts.game)).then(value => { data = value || null; paint(); });
    return { stop };
  }

  /** Small label saying which mode is on, placed by each game. */
  function modeLabel(element, daily) {
    if (!element) return;
    element.dataset.noTranslate = '';
    element.className = 'daily-mode' + (daily ? ' is-daily' : '');
    const paint = () => {
      element.textContent = daily ? t(`Desafío diario Nº ${number}`, `Daily challenge No. ${number}`) : t('Modo aleatorio', 'Random mode');
    };
    paint();
    if (element._dailyListener) document.removeEventListener('telemetry-language-change', element._dailyListener);
    element._dailyListener = paint;
    document.addEventListener('telemetry-language-change', paint);
  }

  window.GameDaily = { day, number, rng, saved, save, submit, board, renderCard, modeLabel, todayKey };
})();
