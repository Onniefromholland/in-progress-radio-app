// =====================================================================
//  Automatische overschakeling hoofdstream <-> reservestream (live radio)
//
//  - Hoofdstream faalt (fout, server weigert/vol, >15 s bufferen)?
//    Eerst 1x opnieuw proberen, daarna naar de reserve.
//  - Op de reserve: hoofdstream wordt op de achtergrond licht gecontroleerd
//    (alleen een paar KB per controle, geen tweede speler).
//    Pas als hij 2 minuten aan één stuk goed is, terug naar de hoofdstream.
//  - Viel de hoofdstream kort na terugkeer weer weg, dan wordt de wachttijd
//    steeds langer (2 -> 4 -> 8 -> max 16 min): geen eindeloos wisselen.
//  - Korte haperingen (< 15 s bufferen) veroorzaken geen overschakeling.
// =====================================================================

import { CONFIG } from './config';

export type Target = 'main' | 'backup';

const STALL_MS = 15_000; // zo lang mag bufferen/hangen duren
const RETRY_DELAY_MS = 2_000; // pauze voor de herkansing op de hoofdstream
const BACKUP_FAIL_DELAY_MS = 5_000; // beide weg: rustig blijven proberen (5 -> 10 -> 20 -> max 30 s)
const MAX_BOTH_DOWN_DELAY_MS = 30_000;
const MAIN_OK_RESET_MS = 30_000; // hoofdstream zo lang goed -> herkansing weer beschikbaar
const STABLE_MS = 120_000; // hoofdstream 2 min aan één stuk goed -> terug
const MIN_ON_BACKUP_MS = 60_000; // eerste controle pas na 1 min op de reserve
const PROBE_EVERY_MS = 30_000;
const PROBE_SUSTAIN_MS = 6_000; // zo lang moet er doorlopend data komen
const PROBE_TIMEOUT_MS = 12_000;
const EARLY_END_MS = 30_000; // na automatisch herladen binnen 30 s weer stil = nog steeds stuk
const BOUNCE_WINDOW_MS = 5 * 60_000; // terugval binnen 5 min = "stuiteren"
const MAX_STABLE_MS = 16 * 60_000;

export const urlFor = (t: Target) => (t === 'main' ? CONFIG.streamUrl : CONFIG.backupStreamUrl);

/**
 * Controleert of een stream echt live is: antwoord 200 én minstens `sustainMs` lang
 * doorlopend nieuwe audio-data. Alleen een kort stukje buffer (wat Streampakket stuurt
 * als de bron weg is) telt dus NIET als werkend. Breekt daarna meteen af.
 */
export function probeStream(url: string, sustainMs = PROBE_SUSTAIN_MS, timeoutMs = PROBE_TIMEOUT_MS): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    let firstDataAt = 0;
    let lastLoaded = 0;
    let lastDataAt = 0;
    const xhr = new XMLHttpRequest();
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(watch);
      try {
        xhr.abort();
      } catch {}
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    // data moet blijven komen: 3 s niets nieuws = buffer op = niet live
    const watch = setInterval(() => {
      if (lastDataAt && Date.now() - lastDataAt > 3000) finish(false);
    }, 500);
    const onData = (loaded: number) => {
      if (xhr.status !== 200 || loaded <= lastLoaded) return;
      lastLoaded = loaded;
      const now = Date.now();
      lastDataAt = now;
      if (!firstDataAt) firstDataAt = now;
      else if (now - firstDataAt >= sustainMs) finish(true);
    };
    xhr.onreadystatechange = () => {
      if (xhr.readyState >= 2 && xhr.status !== 0 && xhr.status !== 200) finish(false); // bv. vol / fout
      if (xhr.readyState === 4) finish(false); // een live stream eindigt nooit vanzelf
    };
    xhr.onprogress = (e) => onData(e.loaded);
    xhr.onerror = () => finish(false);
    try {
      xhr.open('GET', url);
      // binair ophalen: dan meldt iOS per binnengekomen stukje hoeveel data er is (tekst-modus slaat MP3-data over)
      xhr.responseType = 'arraybuffer';
      xhr.setRequestHeader('Cache-Control', 'no-cache');
      xhr.send();
    } catch {
      finish(false);
    }
  });
}

type Status = { playing: boolean; playbackState: string; error?: string | null; timeControlStatus: string };

const PAUSE_CHECK_MS = 3_000; // onverklaarde pauze: na 3 s controleren of de stream nog leeft

/**
 * Bewaakt de live-speler. `reload(url)` laadt een stream opnieuw in dezelfde speler
 * (vergrendelscherm-knoppen en nu-spelend-info blijven daardoor gewoon werken).
 *
 * Let op: iOS meldt een weggevallen stream vaak gewoon als "pauze", net als wanneer
 * iemand op het vergrendelscherm of in CarPlay op pauze drukt. Daarom wordt bij een
 * pauze die niet uit de app zelf komt eerst gecontroleerd of de stream nog bereikbaar is:
 * bereikbaar = echte pauze (niets doen), niet bereikbaar = storing (overschakelen).
 */
export class LiveFailover {
  target: Target = 'main';
  /** true zolang de speler op pauze staat door de luisteraar zelf */
  userPaused = false;
  private mainRetried = false;
  private handled = false; // fout van deze laadpoging al afgehandeld
  private errored = false; // speler meldde een fout bij deze laadpoging
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private okTimer: ReturnType<typeof setTimeout> | null = null;
  private probeTimer: ReturnType<typeof setInterval> | null = null;
  private onBackupSince = 0;
  private okSince = 0;
  private stableMs = STABLE_MS;
  private backToMainAt = 0;
  private active = false;
  private bothDownDelay = BACKUP_FAIL_DELAY_MS;
  private loadId = 0;
  private autoLoad = false; // laatste laadactie kwam van de bewaking, niet van de luisteraar
  private loadedAt = 0;
  private playedSinceLoad = false;

  constructor(private reload: (url: string) => void, private onChange?: (t: Target) => void) {}

  /** Gebruiker start live: begin op het huidige doel (reserve blijft als de hoofdstream nog niet terug is). */
  start() {
    this.active = true;
    this.userPaused = false;
    this.load(this.target, false);
  }

  /** Gebruiker stopt in de app: niets meer bewaken. */
  stop() {
    this.active = false;
    this.clearTimers();
    this.stopProbing();
  }

  /** Aanroepen bij elke statuswijziging van de speler zolang live actief is. */
  update(st: Status) {
    if (!this.active) return;

    if (st.error || st.playbackState === 'failed') {
      this.errored = true;
      this.fail();
      return;
    }

    if (st.playing) {
      this.playedSinceLoad = true;
      this.userPaused = false;
      this.clearStall();
      this.clearPauseCheck();
      this.bothDownDelay = BACKUP_FAIL_DELAY_MS;
      // lang genoeg stabiel op de hoofdstream: wachttijd voor terugkeer weer normaal
      if (this.target === 'main' && this.backToMainAt && Date.now() - this.backToMainAt > BOUNCE_WINDOW_MS) {
        this.stableMs = STABLE_MS;
        this.backToMainAt = 0;
      }
      if (this.target === 'main' && !this.okTimer && this.mainRetried) {
        this.okTimer = setTimeout(() => {
          this.mainRetried = false;
          this.okTimer = null;
        }, MAIN_OK_RESET_MS);
      }
      return;
    }

    if (this.okTimer) {
      clearTimeout(this.okTimer);
      this.okTimer = null;
    }

    const paused = st.timeControlStatus === 'paused';
    if (paused) this.clearStall(); // pauze telt niet als hangen
    else if (!this.stallTimer && !this.handled && !this.userPaused) {
      // wacht/buffert: na 15 s is het sowieso een storing
      this.stallTimer = setTimeout(() => {
        this.stallTimer = null;
        this.fail();
      }, STALL_MS);
    }
    if (this.errored || this.userPaused || this.pauseTimer || this.handled) return;

    // na automatisch herladen meteen weer stil (alleen buffer gekregen): direct als storing behandelen
    if (this.autoLoad && this.playedSinceLoad && Date.now() - this.loadedAt < EARLY_END_MS) {
      this.fail(true);
      return;
    }

    // speelt niet meer: na 3 s met een eigen verbinding controleren of de stream nog echt doorloopt.
    // Streampakket stuurt zonder bron nog ~10 s buffer en daarna niets: dat wordt hier herkend.
    const id = this.loadId;
    this.pauseTimer = setTimeout(async () => {
      this.pauseTimer = null;
      const alive = await probeStream(urlFor(this.target));
      if (!this.active || id !== this.loadId || this.handled) return;
      if (!alive) this.fail(true); // stream echt weg (telt als de herkansing)
      else if (paused) {
        this.userPaused = true; // stream werkt: de luisteraar heeft zelf gepauzeerd
        this.onChange?.(this.target);
      }
      // werkt de stream wel maar hapert de speler: dan beslist de 15 s-regel
    }, PAUSE_CHECK_MS);
  }

  /** confirmedDead: een losse controle-verbinding bevestigde al dat de stream weg is (telt als herkansing). */
  private fail(confirmedDead = false) {
    if (this.handled || !this.active) return;
    this.handled = true;
    this.clearStall();
    this.clearPauseCheck();
    if (this.target === 'main') {
      if (this.backToMainAt && Date.now() - this.backToMainAt < BOUNCE_WINDOW_MS) {
        // net terug en meteen weer mis: langer wachten voor de volgende terugkeer
        this.stableMs = Math.min(this.stableMs * 2, MAX_STABLE_MS);
        this.mainRetried = true; // geen herkansing, direct naar reserve
      }
      if (confirmedDead) this.mainRetried = true;
      if (!this.mainRetried) {
        this.mainRetried = true;
        this.later(() => this.load('main'), RETRY_DELAY_MS);
      } else if (this.bothDownDelay > BACKUP_FAIL_DELAY_MS) {
        this.later(() => this.switchTo('backup'), this.bothDownDelay);
      } else {
        this.switchTo('backup');
      }
    } else {
      // reserve faalt ook: probeer de hoofdstream weer (met herkansing), rustig aan
      this.mainRetried = true; // hoofdstream was al mislukt: 1 poging, dan weer reserve
      this.later(() => this.switchTo('main', false), this.bothDownDelay);
      this.bothDownDelay = Math.min(this.bothDownDelay * 2, MAX_BOTH_DOWN_DELAY_MS);
    }
  }

  private switchTo(t: Target, afterStableCheck = true) {
    if (t === 'main') this.backToMainAt = afterStableCheck ? Date.now() : 0;
    this.target = t;
    this.onChange?.(t);
    if (t === 'backup') {
      this.onBackupSince = Date.now();
      this.startProbing();
    } else {
      this.stopProbing();
    }
    this.load(t);
  }

  private load(t: Target, auto = true) {
    if (!this.active) return;
    this.autoLoad = auto;
    this.loadedAt = Date.now();
    this.playedSinceLoad = false;
    this.clearStall();
    this.clearPauseCheck();
    this.handled = false;
    this.errored = false;
    this.userPaused = false;
    this.loadId++;
    if (t === 'backup' && !this.probeTimer) {
      this.onBackupSince = this.onBackupSince || Date.now();
      this.startProbing();
    }
    this.reload(urlFor(t));
  }

  // ---------- hoofdstream op de achtergrond controleren ----------
  private startProbing() {
    this.stopProbing();
    this.okSince = 0;
    this.probeTimer = setInterval(async () => {
      if (!this.active || this.target !== 'backup') return;
      if (Date.now() - this.onBackupSince < MIN_ON_BACKUP_MS) return;
      const ok = await probeStream(CONFIG.streamUrl);
      if (!this.active || this.target !== 'backup') return;
      if (!ok) {
        this.okSince = 0;
        return;
      }
      if (!this.okSince) this.okSince = Date.now();
      else if (Date.now() - this.okSince >= this.stableMs) {
        this.mainRetried = false;
        this.switchTo('main', true);
      }
    }, PROBE_EVERY_MS);
  }

  private stopProbing() {
    if (this.probeTimer) clearInterval(this.probeTimer);
    this.probeTimer = null;
    this.okSince = 0;
    this.onBackupSince = 0;
  }

  private later(fn: () => void, ms: number) {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      fn();
    }, ms);
  }

  private clearStall() {
    if (this.stallTimer) clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }

  private clearPauseCheck() {
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
  }

  private clearTimers() {
    this.clearStall();
    this.clearPauseCheck();
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    if (this.okTimer) clearTimeout(this.okTimer);
    this.pendingTimer = this.okTimer = null;
  }
}
