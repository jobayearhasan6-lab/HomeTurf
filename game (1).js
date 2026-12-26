/* =========================================================
   HomeTurf — নেত্রকোণা ২ডি মূল গেম ইঞ্জিন ও কন্ট্রোলার (ধাপ ৬)
   ৬০ FPS লুপ • ল্যান্ডস্কেপ + ফুলস্ক্রিন • ওয়েব অডিও ও হর্ন • ফুল ম্যাপ ও হোম GPS
   ========================================================= */

(function (global) {
  'use strict';

  const ICON_SUN_SVG =
    '<circle cx="12" cy="12" r="4"></circle>' +
    '<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>';

  const ICON_MOON_SVG =
    '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>';

  const ICON_SOUND_ON_SVG =
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
    '<path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>' +
    '<path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>';

  const ICON_SOUND_OFF_SVG =
    '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
    '<line x1="23" y1="9" x2="17" y2="15"></line>' +
    '<line x1="17" y1="9" x2="23" y2="15"></line>';

  const ICON_FS_ENTER_SVG =
    '<polyline points="15 3 21 3 21 9"></polyline>' +
    '<polyline points="9 21 3 21 3 15"></polyline>' +
    '<line x1="21" y1="3" x2="14" y2="10"></line>' +
    '<line x1="3" y1="21" x2="10" y2="14"></line>';

  const ICON_FS_EXIT_SVG =
    '<polyline points="4 14 10 14 10 20"></polyline>' +
    '<polyline points="20 10 14 10 14 4"></polyline>' +
    '<line x1="14" y1="10" x2="21" y2="3"></line>' +
    '<line x1="3" y1="21" x2="10" y2="14"></line>';

  /* =========================================================
     ১. হালকা ওয়েব-অডিও সিন্থেসাইজার (ইঞ্জিন + হর্ন + ক্র্যাশ + ভয়েস হুক)
     ========================================================= */
  const HomeTurfAudio2D = {
    ctx: null,
    engineOsc: null,
    engineFilter: null,
    engineGain: null,
    hornOscA: null,
    hornOscB: null,
    hornGain: null,
    hornActive: false,
    enabled: true,
    unlocked: false,

    init: function (enabled) {
      this.enabled = Boolean(enabled);
    },

    unlock: function () {
      if (!this.enabled) return;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;

      try {
        if (!this.ctx) {
          this.ctx = new AudioCtx();

          // ইঞ্জিন চ্যানেল
          this.engineOsc = this.ctx.createOscillator();
          this.engineFilter = this.ctx.createBiquadFilter();
          this.engineGain = this.ctx.createGain();

          this.engineOsc.type = 'sawtooth';
          this.engineOsc.frequency.value = 56;
          this.engineFilter.type = 'lowpass';
          this.engineFilter.frequency.value = 200;
          this.engineGain.gain.value = 0.0001;

          this.engineOsc.connect(this.engineFilter);
          this.engineFilter.connect(this.engineGain);
          this.engineGain.connect(this.ctx.destination);
          this.engineOsc.start();
        }
        if (this.ctx.state === 'suspended') {
          this.ctx.resume();
        }
        this.unlocked = true;
      } catch (_) {}
    },

    setEnabled: function (flag) {
      this.enabled = Boolean(flag);
      if (!this.enabled) {
        this.stopHorn();
        this._muteEngine();
      } else {
        this.unlock();
      }
    },

    updateEngine: function (absSpeedKmh, vehicleId, isDrifting, active) {
      if (!this.enabled || !this.unlocked || !this.ctx || !this.engineOsc || !this.engineGain) {
        return;
      }
      try {
        const now = this.ctx.currentTime;
        if (!active) {
          this.engineGain.gain.setTargetAtTime(0.0001, now, 0.08);
          return;
        }

        let baseFreq = 56;
        let maxFreq = 190;
        let wave = 'sawtooth';

        if (vehicleId === 'auto') {
          baseFreq = 86;
          maxFreq = 250;
          wave = 'triangle';
        } else if (vehicleId === 'car') {
          baseFreq = 44;
          maxFreq = 160;
          wave = 'sawtooth';
        }

        if (this.engineOsc.type !== wave) {
          this.engineOsc.type = wave;
        }

        const ratio = Math.min(1, Math.max(0, absSpeedKmh / 95));
        const driftBoost = isDrifting ? 18 : 0;
        const targetFreq = baseFreq + (maxFreq - baseFreq) * ratio + driftBoost;
        const targetGain = absSpeedKmh > 0.6 ? 0.017 + ratio * 0.025 : 0.0035;

        this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.06);
        this.engineFilter.frequency.setTargetAtTime(175 + ratio * 480 + (isDrifting ? 220 : 0), now, 0.06);
        this.engineGain.gain.setTargetAtTime(targetGain, now, 0.08);
      } catch (_) {}
    },

    startHorn: function (freqs) {
      if (!this.enabled) return;
      this.unlock();
      if (!this.ctx || this.hornActive) return;

      try {
        const pair = Array.isArray(freqs) && freqs.length >= 2 ? freqs : [440, 554];
        const now = this.ctx.currentTime;

        const gain = this.ctx.createGain();
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1400;

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.055, now + 0.03);

        const oscA = this.ctx.createOscillator();
        const oscB = this.ctx.createOscillator();
        oscA.type = 'sawtooth';
        oscB.type = 'triangle';
        oscA.frequency.setValueAtTime(pair[0], now);
        oscB.frequency.setValueAtTime(pair[1], now);

        oscA.connect(filter);
        oscB.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        oscA.start(now);
        oscB.start(now);

        this.hornOscA = oscA;
        this.hornOscB = oscB;
        this.hornGain = gain;
        this.hornActive = true;
      } catch (_) {}
    },

    stopHorn: function () {
      if (!this.hornActive) return;
      this.hornActive = false;
      try {
        if (this.ctx && this.hornGain) {
          const now = this.ctx.currentTime;
          this.hornGain.gain.cancelScheduledValues(now);
          this.hornGain.gain.setTargetAtTime(0.0001, now, 0.025);
        }
        const a = this.hornOscA;
        const b = this.hornOscB;
        this.hornOscA = null;
        this.hornOscB = null;
        this.hornGain = null;
        setTimeout(function () {
          try { if (a) a.stop(); } catch (_) {}
          try { if (b) b.stop(); } catch (_) {}
        }, 90);
      } catch (_) {}
    },

    playCrash: function (impactKmh) {
      if (!this.enabled) return;
      this.unlock();
      if (!this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const power = Math.min(1, Math.max(0.25, (impactKmh || 20) / 70));
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(115 + power * 45, now);
        osc.frequency.exponentialRampToValueAtTime(34, now + 0.14);

        gain.gain.setValueAtTime(0.08 * power, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.17);
      } catch (_) {}
    },

    playTap: function () {
      if (!this.enabled) return;
      this.unlock();
      if (!this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(760, now + 0.045);
        gain.gain.setValueAtTime(0.028, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.06);
      } catch (_) {}
    },

    playChime: function () {
      if (!this.enabled) return;
      this.unlock();
      if (!this.ctx) return;
      try {
        const now = this.ctx.currentTime;
        const notes = [523.25, 659.25, 783.99];
        for (let i = 0; i < notes.length; i++) {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          const t = now + i * 0.085;
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(notes[i], t);
          gain.gain.setValueAtTime(0.04, t);
          gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(t);
          osc.stop(t + 0.24);
        }
      } catch (_) {}
    },

    playZoneClip: function (clipUrl) {
      if (!this.enabled || !clipUrl || typeof Audio === 'undefined') return;
      try {
        const clip = new Audio(clipUrl);
        clip.volume = 0.85;
        clip.play().catch(function () {});
      } catch (_) {}
    },

    _muteEngine: function () {
      if (!this.ctx || !this.engineGain) return;
      try {
        this.engineGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
      } catch (_) {}
    }
  };

  /* =========================================================
     ২. মূল HomeTurf ২ডি গেম কন্ট্রোলার
     ========================================================= */
  const HomeTurfGame2D = {
    data: null,
    renderer: null,
    vehicle: null,
    audio: HomeTurfAudio2D,

    // ইনপুট স্টেট (টাচ ও কিবোর্ড আলাদা)
    touchInput: { gas: false, brake: false, left: false, right: false, handbrake: false },
    keyInput: { gas: false, brake: false, left: false, right: false, handbrake: false },

    // গেম স্টেট
    started: false,
    rafId: null,
    lastFrameTime: 0,
    lastHudSlowUpdate: 0,
    lastGpsUpdate: 0,
    lastRenderedSpeed: -1,
    lastRenderedGear: '',
    lastZoneName: '',

    // হোম, GPS ও মডাল স্টেট
    homeLocation: null,
    homeGpsActive: false,
    gpsRoutePts: null,
    routeFetchInProgress: false,
    lastRouteFetchTime: 0,
    homeArrivedNotified: false,

    fullMapOpen: false,
    fullMapPinMode: false,
    locationsModalOpen: false,
    soundEnabled: true,

    // টাইমার
    toastTimer: null,
    borderWarnTimer: null,
    lastHornPulseTime: 0,

    // DOM রেফারেন্স
    dom: {},

    /* =========================================================
       বুটস্ট্র্যাপ ও ডেটা লোড
       ========================================================= */
    start: function () {
      this.data = global.HomeTurfData;
      this.renderer = global.HomeTurfRenderer;
      this.vehicle = global.HomeTurfVehicle2D;

      this._cacheDom();

      if (!this.data || !this.renderer || !this.vehicle) {
        this._showError(
          'গেমের ফাইলগুলো (netrokona-data.js, renderer-2d.js, vehicle-2d.js) লোড হয়নি। GitHub রিপোজিটরি চেক করুন।'
        );
        return;
      }

      // সেভড থিম, সাউন্ড ও বাসা লোড
      const savedTheme = this._readStorage(this.data.STORAGE_KEYS.theme) === 'day' ? 'day' : 'night';
      const savedSound = this._readStorage(this.data.STORAGE_KEYS.sound);
      this.soundEnabled =
        savedSound === null
          ? Boolean(this.data.AUDIO_HOOKS.enabledByDefault)
          : savedSound === 'true';

      this.audio.init(this.soundEnabled);
      this.renderer.init({
        mainCanvasId: 'game-canvas',
        miniCanvasId: 'minimap-canvas',
        fullCanvasId: 'fullmap-canvas',
        themeId: savedTheme
      });

      this._syncThemeIcon(savedTheme);
      this._syncSoundIcon();
      this._syncFullscreenIcon();

      this._bindControls();
      this._bindUiEvents();

      this._loadNetrokonaWorld();
    },

    _loadNetrokonaWorld: async function () {
      const self = this;
      this._hideError();
      this._setLoadingProgress(15);
      this._setLoadingStatus('নেত্রকোণা ও কুড়পাড়ের বাস্তব ২ডি রাস্তা লোড হচ্ছে...');

      try {
        const world = await this.data.loadWorld({
          onStatus: function (msg) { self._setLoadingStatus(msg); },
          onProgress: function (pct) { self._setLoadingProgress(pct); }
        });
        this._beginPlay(world);
      } catch (err) {
        const msg =
          err && err.message
            ? err.message
            : 'নেত্রকোণার লাইভ ম্যাপ ডেটা লোড করা যায়নি। ইন্টারনেট সংযোগ চেক করুন।';
        this._showError(msg);
      }
    },

    _beginPlay: function (world) {
      const self = this;

      // ১. সেভ করা বাসা লোড করে রেন্ডারারে দেওয়া
      this.homeLocation = this._loadSavedHome();
      this.renderer.setHomeLocation(this.homeLocation);

      // ২. অফস্ক্রিন নেত্রকোণা সিটি ম্যাপ ক্যাশ বিল্ড
      this.renderer.rebuildMapCache();

      // ৩. যানবাহন ইঞ্জিন চালু করা
      this.vehicle.init({
        onVehicleChange: function (veh) {
          self._showToast('যানবাহন: ' + veh.name);
        },
        onSkidMark: function (x1, y1, x2, y2) {
          self.renderer.addSkidMark(x1, y1, x2, y2);
        },
        onCollision: function (info) {
          if (info.type === 'water') {
            self.audio.playCrash(info.impactSpeedKmh * 0.6);
            self._showToast('মগড়া নদীর পানিতে নামা যাবে না — ব্রিজ দিয়ে পার হও!', 2300);
          } else {
            self.renderer.addShake(Math.min(9, info.impactSpeedKmh * 0.14));
            self.audio.playCrash(info.impactSpeedKmh);
          }
        }
      });

      const st = this.vehicle.getState();
      this.renderer.snapCameraTo(st.x, st.y);

      // ৪. HUD ও জোন তালিকা আপডেট
      this._renderLocationsList();
      this._updateZoneHud(st, true);
      this._updateHomeHud(st);
      this._hideLoadingScreen();

      // প্রথমবার লোড মেসেজ
      const src = world && world.source;
      if (src === 'fallback') {
        this._showToast('বেসিক নেত্রকোণা ম্যাপে শুরু হয়েছে', 3000);
      } else if (!this.homeLocation) {
        this._showToast('স্বাগতম! কুড়পাড়ে তোমার বাসা সেট করতে "বাসা পিন" চাপো', 3600);
      } else if (src === 'overpass') {
        this._showToast('নেত্রকোণার বাস্তব রাস্তা ও বাড়িঘর লোড হয়েছে!', 2800);
      }

      // ৫. ৬০ FPS গেম লুপ শুরু
      this.started = true;
      if (!this.rafId) {
        this.lastFrameTime = performance.now();
        this._loop(this.lastFrameTime);
      }
    },

    /* =========================================================
       ৩. ৬০ FPS মূল গেম লুপ
       ========================================================= */
    _loop: function (now) {
      const self = this;
      this.rafId = global.requestAnimationFrame(function (ts) {
        self._loop(ts);
      });

      const dt = Math.min((now - this.lastFrameTime) / 1000, 0.055);
      this.lastFrameTime = now;

      if (!this.started) return;

      const paused = this.fullMapOpen || this.locationsModalOpen;
      const input = paused
        ? { gas: false, brake: false, left: false, right: false, handbrake: false }
        : this._getMergedInput();

      // ১. ২ডি যানবাহন ফিজিক্স ও কলিশন আপডেট
      const state = this.vehicle.update(dt, input);

      // ২. ২ডি ক্যানভাস + GTA রাডার মিনিম্যাপ রেন্ডার
      this.renderer.renderFrame(dt, state, now);

      // ৩. ইঞ্জিন অডিও আপডেট
      this.audio.updateEngine(
        state.absSpeedKmh,
        state.vehicle ? state.vehicle.id : 'bike',
        state.isDrifting,
        !paused
      );

      // ৪. শহরের সীমানায় ধাক্কা লাগলে সতর্কবার্তা
      if (state.hitBorder) {
        this._flashBorderWarning();
      }

      // ৫. স্পিড ও গিয়ার DOM আপডেট (শুধু বদলালেই)
      const displaySpeed = Math.round(state.absSpeedKmh);
      if (displaySpeed !== this.lastRenderedSpeed) {
        this.lastRenderedSpeed = displaySpeed;
        if (this.dom.speedValue) {
          this.dom.speedValue.textContent = String(displaySpeed);
        }
      }

      if (state.gear !== this.lastRenderedGear) {
        this.lastRenderedGear = state.gear;
        if (this.dom.gearBadge) {
          this.dom.gearBadge.textContent = state.gear;
        }
      }

      // ৬. জোন নাম ও হোম কম্পাস আপডেট (প্রতি ২80 মি.সে.)
      if (now - this.lastHudSlowUpdate >= 280) {
        this.lastHudSlowUpdate = now;
        this._updateZoneHud(state, false);
        this._updateHomeHud(state);
      }

      // ৭. হোম GPS লাইন আপডেট (প্রতি ৫০০ মি.সে.)
      if (this.homeGpsActive && this.homeLocation && now - this.lastGpsUpdate >= 500) {
        this.lastGpsUpdate = now;
        this._updateHomeGpsRoute(state.x, state.y, false);
      }
    },

    /* =========================================================
       ৪. HUD, হোম পিন ও হোম GPS রাউটিং
       ========================================================= */
    _updateZoneHud: function (state, silent) {
      const zone = this.data.geo.detectZoneName(state.x, state.y);
      const display = state.roadName ? zone.split(',')[0] + ' • ' + state.roadName : zone;

      if (display !== this.lastZoneName) {
        this.lastZoneName = display;
        if (this.dom.zoneName) {
          this.dom.zoneName.textContent = display;
        }

        // ভবিষ্যতে এলাকাভিত্তিক নিজের ভয়েস ক্লিপ হুক
        if (!silent && this.data.AUDIO_HOOKS && this.data.AUDIO_HOOKS.zoneAudioClips) {
          const landmarks = this.data.LANDMARKS || [];
          for (let i = 0; i < landmarks.length; i++) {
            if (landmarks[i].fullName === zone) {
              const clip = this.data.AUDIO_HOOKS.zoneAudioClips[landmarks[i].id];
              if (clip) this.audio.playZoneClip(clip);
              break;
            }
          }
        }
      }
    },

    _updateHomeHud: function (state) {
      if (!this.homeLocation) {
        if (this.dom.homeDistance) this.dom.homeDistance.textContent = 'বাসা সেট করুন';
        if (this.dom.homeArrow) this.dom.homeArrow.style.transform = 'rotate(0deg)';
        return;
      }

      const dist = this.data.geo.distanceMeters(state.x, state.y, this.homeLocation.x, this.homeLocation.y);
      const bearingToHome = this.data.geo.bearingDegrees(state.x, state.y, this.homeLocation.x, this.homeLocation.y);

      // নর্থ-আপ ২ডি ক্যামেরায় সরাসরি আসল দিক দেখাবে
      if (this.dom.homeArrow) {
        this.dom.homeArrow.style.transform = 'rotate(' + Math.round(bearingToHome) + 'deg)';
      }

      if (this.dom.homeDistance) {
        this.dom.homeDistance.textContent =
          dist <= 26 ? 'বাসায় আছেন' : this.data.geo.formatDistanceBn(dist);
      }

      if (dist <= 26 && !this.homeArrivedNotified && this.homeGpsActive) {
        this.homeArrivedNotified = true;
        this.audio.playChime();
        this._showToast('আপনি কুড়পাড়ে আপনার বাসায় পৌঁছে গেছেন!', 3400);
      } else if (dist > 60) {
        this.homeArrivedNotified = false;
      }
    },

    _setHomeLocation: function (wx, wy) {
      const clamped = this.data.geo.clampToPlayBounds(wx, wy);
      const ll = this.data.geo.worldToLngLat(clamped.x, clamped.y);
      this.homeLocation = {
        x: Math.round(clamped.x * 10) / 10,
        y: Math.round(clamped.y * 10) / 10,
        lng: Number(ll.lng.toFixed(6)),
        lat: Number(ll.lat.toFixed(6)),
        savedAt: Date.now()
      };

      this.gpsRoutePts = null;
      this.homeArrivedNotified = false;
      this._saveStorage(this.data.STORAGE_KEYS.home, JSON.stringify(this.homeLocation));
      this.renderer.setHomeLocation(this.homeLocation);
      this._renderLocationsList();

      const st = this.vehicle.getState();
      this._updateHomeHud(st);
      if (this.homeGpsActive) {
        this._updateHomeGpsRoute(st.x, st.y, true);
      }
    },

    _toggleHomeGps: function () {
      if (!this.homeLocation) {
        this._openFullMap(true);
        this._showToast('প্রথমে ম্যাপে কুড়পাড়ে তোমার বাসার জায়গায় ট্যাপ করে পিন করো!', 3400);
        return;
      }

      this.homeGpsActive = !this.homeGpsActive;
      this._syncHomeGpsButtons();

      if (!this.homeGpsActive) {
        this.gpsRoutePts = null;
        this.renderer.setGpsRoute(null, false);
        this._showToast('হোম GPS বন্ধ করা হয়েছে');
      } else {
        this.homeArrivedNotified = false;
        const st = this.vehicle.getState();
        this._updateHomeGpsRoute(st.x, st.y, true);
        this._showToast('বাসায় যাওয়ার হোম GPS লাইন চালু হয়েছে', 2600);
      }

      if (this.fullMapOpen) {
        this.renderer.renderFullMap(this.vehicle.getState(), this.fullMapPinMode);
      }
    },

    _syncHomeGpsButtons: function () {
      if (this.dom.btnGoHome) {
        this.dom.btnGoHome.classList.toggle('is-active', this.homeGpsActive);
      }
      if (this.dom.homeTracker) {
        this.dom.homeTracker.classList.toggle('is-active', this.homeGpsActive);
      }
    },

    _updateHomeGpsRoute: function (px, py, forceRefetch) {
      if (!this.homeGpsActive || !this.homeLocation) return;

      // তাৎক্ষণিক লাইভ লাইন আপডেট
      if (!this.gpsRoutePts || this.gpsRoutePts.length < 2) {
        this.renderer.setGpsRoute(
          [
            [px, py],
            [this.homeLocation.x, this.homeLocation.y]
          ],
          true
        );
      } else {
        const live = this.gpsRoutePts.slice();
        live[0] = [px, py];
        this.renderer.setGpsRoute(live, true);
      }

      // প্রতি ১২ সেকেন্ড পরপর (বা ফোর্স করলে) ফ্রি OSRM দিয়ে আসল রাস্তার পথ আনা
      const now = Date.now();
      if (!this.routeFetchInProgress && (forceRefetch || now - this.lastRouteFetchTime > 12000)) {
        this._fetchRoadRouteToHome(px, py);
      }
    },

    _fetchRoadRouteToHome: function (px, py) {
      const self = this;
      if (!this.homeLocation || typeof global.fetch !== 'function') return;

      this.routeFetchInProgress = true;
      this.lastRouteFetchTime = Date.now();

      const fromLL = this.data.geo.worldToLngLat(px, py);
      const toLL = this.data.geo.worldToLngLat(this.homeLocation.x, this.homeLocation.y);

      const url =
        'https://router.project-osrm.org/route/v1/driving/' +
        fromLL.lng.toFixed(6) + ',' + fromLL.lat.toFixed(6) + ';' +
        toLL.lng.toFixed(6) + ',' + toLL.lat.toFixed(6) +
        '?overview=full&geometries=geojson';

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = setTimeout(function () {
        if (controller) controller.abort();
      }, 4500);

      global
        .fetch(url, controller ? { signal: controller.signal } : undefined)
        .then(function (res) {
          if (!res.ok) throw new Error('OSRM ' + res.status);
          return res.json();
        })
        .then(function (json) {
          if (
            self.homeGpsActive &&
            json &&
            json.routes &&
            json.routes[0] &&
            json.routes[0].geometry &&
            Array.isArray(json.routes[0].geometry.coordinates)
          ) {
            const coords = json.routes[0].geometry.coordinates;
            const worldPts = [];
            for (let i = 0; i < coords.length; i++) {
              const wp = self.data.geo.lngLatToWorld(coords[i][0], coords[i][1]);
              worldPts.push([wp.x, wp.y]);
            }
            if (worldPts.length >= 2) {
              self.gpsRoutePts = worldPts;
              self.renderer.setGpsRoute(worldPts, true);
              if (self.fullMapOpen) {
                self.renderer.renderFullMap(self.vehicle.getState(), self.fullMapPinMode);
              }
            }
          }
        })
        .catch(function () {
          // OSRM ধীর হলে সরাসরি GPS গাইড লাইনই চলবে
        })
        .finally(function () {
          clearTimeout(timer);
          self.routeFetchInProgress = false;
        });
    },

    /* =========================================================
       ৫. ফুল ২ডি ম্যাপ মডাল ও জোন তালিকা
       ========================================================= */
    _openFullMap: function (pinMode) {
      this._toggleLocationsModal(false);
      this.fullMapOpen = true;
      this.fullMapPinMode = Boolean(pinMode);
      this._releaseAllInputs();

      if (this.dom.fullmapModal) {
        this.dom.fullmapModal.classList.remove('hidden');
      }
      this._syncFullMapPinUi();

      const self = this;
      global.requestAnimationFrame(function () {
        self.renderer.renderFullMap(self.vehicle.getState(), self.fullMapPinMode);
      });
    },

    _closeFullMap: function () {
      this.fullMapOpen = false;
      this.fullMapPinMode = false;
      if (this.dom.fullmapModal) {
        this.dom.fullmapModal.classList.add('hidden');
      }
      this._syncFullMapPinUi();
    },

    _syncFullMapPinUi: function () {
      if (this.dom.fullmapPinBanner) {
        this.dom.fullmapPinBanner.classList.toggle('hidden', !this.fullMapPinMode);
      }
      if (this.dom.btnFullmapPinHome) {
        this.dom.btnFullmapPinHome.classList.toggle('is-active', this.fullMapPinMode);
      }
      if (this.dom.btnPinHome) {
        this.dom.btnPinHome.classList.toggle('is-active', this.fullMapOpen && this.fullMapPinMode);
      }
      if (this.dom.fullmapHint) {
        this.dom.fullmapHint.textContent = this.fullMapPinMode
          ? 'কুড়পাড়ে বা শহরের যেকোনো জায়গায় তোমার বাসার ওপর ট্যাপ করো'
          : 'ম্যাপের যেকোনো রাস্তায় ট্যাপ করলে সরাসরি সেখানে চলে যাবে';
      }
    },

    _handleFullMapTap: function (clientX, clientY) {
      const worldPt = this.renderer.fullMapClientToWorld(clientX, clientY);
      if (!worldPt) return;

      if (this.fullMapPinMode) {
        this._setHomeLocation(worldPt.x, worldPt.y);
        this.fullMapPinMode = false;
        this._syncFullMapPinUi();
        this.audio.playChime();
        this.renderer.renderFullMap(this.vehicle.getState(), false);
        this._showToast('তোমার বাসা সেভ হয়েছে! এখন "হোম GPS" চাপলে রাস্তা দেখাবে।', 3400);
      } else {
        this.audio.playTap();
        this._closeFullMap();
        this._teleportTo(worldPt.x, worldPt.y, null, 'নির্বাচিত এলাকা');
      }
    },

    _teleportTo: function (x, y, headingDeg, label) {
      this.vehicle.setPosition(x, y, headingDeg, true);
      const st = this.vehicle.getState();
      this.renderer.snapCameraTo(st.x, st.y);
      this._updateZoneHud(st, true);
      this._updateHomeHud(st);
      if (this.homeGpsActive) {
        this._updateHomeGpsRoute(st.x, st.y, true);
      }
      if (label) {
        this._showToast(label + '-এ চলে এসেছ');
      }
    },

    _toggleLocationsModal: function (open) {
      if (open && this.fullMapOpen) {
        this._closeFullMap();
      }
      this.locationsModalOpen = Boolean(open);
      if (this.dom.locationsModal) {
        this.dom.locationsModal.classList.toggle('hidden', !this.locationsModalOpen);
      }
      if (this.locationsModalOpen) {
        this._releaseAllInputs();
        this._renderLocationsList();
      }
    },

    _renderLocationsList: function () {
      const self = this;
      const container = this.dom.locationsList;
      if (!container) return;

      container.innerHTML = '';

      // ১. পিন করা বাসা থাকলে সবার উপরে দেখাও
      if (this.homeLocation) {
        const homeBtn = this._createLocationItem({
          name: 'আমার বাসা (সেফ হাউস)',
          desc: 'তোমার পিন করা স্থায়ী বাসা — সরাসরি বাসায় চলে যাও',
          tag: 'সেফ হাউস',
          isHome: true,
          onClick: function () {
            self.audio.playTap();
            self._toggleLocationsModal(false);
            self._teleportTo(self.homeLocation.x, self.homeLocation.y, null, 'আমার বাসা');
          }
        });
        container.appendChild(homeBtn);
      }

      // ২. নেত্রকোণা ও কুড়পাড়ের সব ল্যান্ডমার্ক
      const landmarks = this.data.LANDMARKS || [];
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        const item = this._createLocationItem({
          name: lm.name,
          desc: lm.desc,
          tag: lm.tag,
          isHome: false,
          onClick: function () {
            self.audio.playTap();
            self._toggleLocationsModal(false);
            self._teleportTo(lm.spawnX || lm.x, lm.spawnY || lm.y, lm.spawnHeading, lm.name);
          }
        });
        container.appendChild(item);
      }
    },

    _createLocationItem: function (opts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'location-item' + (opts.isHome ? ' is-home' : '');

      const info = document.createElement('div');
      info.className = 'location-item-info';

      const nameEl = document.createElement('div');
      nameEl.className = 'location-item-name';
      nameEl.textContent = opts.name;

      const descEl = document.createElement('div');
      descEl.className = 'location-item-desc';
      descEl.textContent = opts.desc;

      info.appendChild(nameEl);
      info.appendChild(descEl);

      const tagEl = document.createElement('span');
      tagEl.className = 'location-item-tag';
      tagEl.textContent = opts.tag;

      btn.appendChild(info);
      btn.appendChild(tagEl);
      btn.addEventListener('click', opts.onClick);
      return btn;
    },

    /* =========================================================
       ৬. মাল্টি-টাচ ড্রাইভিং কন্ট্রোল, হর্ন ও কিবোর্ড
       ========================================================= */
    _bindControls: function () {
      const self = this;

      this._bindHoldButton(this.dom.btnGas, 'gas');
      this._bindHoldButton(this.dom.btnBrake, 'brake');
      this._bindHoldButton(this.dom.btnLeft, 'left');
      this._bindHoldButton(this.dom.btnRight, 'right');
      this._bindHoldButton(this.dom.btnHandbrake, 'handbrake');

      // হর্ন বাটন (চাপলে হর্ন ও ভিজ্যুয়াল সাউন্ড ওয়েভ)
      if (this.dom.btnHorn) {
        const hornEl = this.dom.btnHorn;
        const hornPointers = new Set();

        hornEl.addEventListener('pointerdown', function (ev) {
          ev.preventDefault();
          hornPointers.add(ev.pointerId);
          try { hornEl.setPointerCapture(ev.pointerId); } catch (_) {}
          hornEl.classList.add('is-pressed');
          self._pressHorn();
        });

        const releaseHorn = function (ev) {
          if (hornPointers.has(ev.pointerId)) {
            hornPointers.delete(ev.pointerId);
            if (hornPointers.size === 0) {
              hornEl.classList.remove('is-pressed');
              self.audio.stopHorn();
            }
          }
        };

        hornEl.addEventListener('pointerup', releaseHorn);
        hornEl.addEventListener('pointercancel', releaseHorn);
        hornEl.addEventListener('lostpointercapture', releaseHorn);
        hornEl.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
      }

      // ডেস্কটপ কিবোর্ড কন্ট্রোল
      global.addEventListener('keydown', function (e) {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const code = e.code || '';
        const key = (e.key || '').toLowerCase();

        if (code === 'ArrowUp' || key === 'w') {
          e.preventDefault();
          self.audio.unlock();
          self._setKeyState('gas', true, self.dom.btnGas);
        } else if (code === 'ArrowDown' || key === 's') {
          e.preventDefault();
          self.audio.unlock();
          self._setKeyState('brake', true, self.dom.btnBrake);
        } else if (code === 'ArrowLeft' || key === 'a') {
          e.preventDefault();
          self._setKeyState('left', true, self.dom.btnLeft);
        } else if (code === 'ArrowRight' || key === 'd') {
          e.preventDefault();
          self._setKeyState('right', true, self.dom.btnRight);
        } else if (code === 'Space') {
          e.preventDefault();
          self._setKeyState('handbrake', true, self.dom.btnHandbrake);
        } else if (key === 'h') {
          if (!e.repeat) {
            if (self.dom.btnHorn) self.dom.btnHorn.classList.add('is-pressed');
            self._pressHorn();
          }
        } else if (!e.repeat) {
          if (key === 'v') {
            self.audio.playTap();
            self.vehicle.cycleVehicle();
          } else if (key === 't') {
            self.audio.playTap();
            self._toggleTheme();
          } else if (key === 'm') {
            if (self.fullMapOpen) self._closeFullMap();
            else self._openFullMap(false);
          } else if (key === 'l') {
            self._toggleLocationsModal(!self.locationsModalOpen);
          } else if (key === 'g') {
            self._toggleHomeGps();
          } else if (code === 'Escape') {
            if (self.fullMapOpen) self._closeFullMap();
            else if (self.locationsModalOpen) self._toggleLocationsModal(false);
          }
        }
      });

      global.addEventListener('keyup', function (e) {
        const code = e.code || '';
        const key = (e.key || '').toLowerCase();
        if (code === 'ArrowUp' || key === 'w') self._setKeyState('gas', false, self.dom.btnGas);
        else if (code === 'ArrowDown' || key === 's') self._setKeyState('brake', false, self.dom.btnBrake);
        else if (code === 'ArrowLeft' || key === 'a') self._setKeyState('left', false, self.dom.btnLeft);
        else if (code === 'ArrowRight' || key === 'd') self._setKeyState('right', false, self.dom.btnRight);
        else if (code === 'Space') self._setKeyState('handbrake', false, self.dom.btnHandbrake);
        else if (key === 'h') {
          if (self.dom.btnHorn) self.dom.btnHorn.classList.remove('is-pressed');
          self.audio.stopHorn();
        }
      });

      const resetAll = function () { self._releaseAllInputs(); };
      global.addEventListener('blur', resetAll);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) resetAll();
      });
    },

    _pressHorn: function () {
      const veh = this.vehicle.getVehicle();
      this.audio.startHorn(veh ? veh.hornFreq : [440, 554]);
      const now = Date.now();
      if (now - this.lastHornPulseTime > 260) {
        this.lastHornPulseTime = now;
        const st = this.vehicle.getState();
        this.renderer.triggerHornPulse(st.x, st.y);
      }
    },

    _bindHoldButton: function (el, action) {
      const self = this;
      if (!el) return;
      const activePointers = new Set();

      const updateState = function () {
        const pressed = activePointers.size > 0;
        self.touchInput[action] = pressed;
        el.classList.toggle('is-pressed', pressed || self.keyInput[action]);
      };

      el.addEventListener('pointerdown', function (ev) {
        ev.preventDefault();
        self.audio.unlock();
        activePointers.add(ev.pointerId);
        try { el.setPointerCapture(ev.pointerId); } catch (_) {}
        updateState();
      });

      const release = function (ev) {
        if (activePointers.has(ev.pointerId)) {
          activePointers.delete(ev.pointerId);
          updateState();
        }
      };

      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
      el.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    },

    _setKeyState: function (action, pressed, el) {
      this.keyInput[action] = pressed;
      if (el) {
        el.classList.toggle('is-pressed', pressed || this.touchInput[action]);
      }
    },

    _getMergedInput: function () {
      return {
        gas: this.touchInput.gas || this.keyInput.gas,
        brake: this.touchInput.brake || this.keyInput.brake,
        left: this.touchInput.left || this.keyInput.left,
        right: this.touchInput.right || this.keyInput.right,
        handbrake: this.touchInput.handbrake || this.keyInput.handbrake
      };
    },

    _releaseAllInputs: function () {
      const actions = ['gas', 'brake', 'left', 'right', 'handbrake'];
      for (let i = 0; i < actions.length; i++) {
        this.touchInput[actions[i]] = false;
        this.keyInput[actions[i]] = false;
      }
      const btns = [
        this.dom.btnGas,
        this.dom.btnBrake,
        this.dom.btnLeft,
        this.dom.btnRight,
        this.dom.btnHandbrake,
        this.dom.btnHorn
      ];
      for (let j = 0; j < btns.length; j++) {
        if (btns[j]) btns[j].classList.remove('is-pressed');
      }
      this.audio.stopHorn();
      this.audio.updateEngine(0, 'bike', false, false);
    },

    /* =========================================================
       ৭. UI বাটন, ফুলস্ক্রিন ও রোটেট ওভারলে ইভেন্ট
       ========================================================= */
    _bindUiEvents: function () {
      const self = this;

      // রোটেট ওভারলে বাটন
      if (this.dom.btnEnterLandscape) {
        this.dom.btnEnterLandscape.addEventListener('click', function () {
          self._enterFullscreenLandscape();
        });
      }

      if (this.dom.btnDismissRotate) {
        this.dom.btnDismissRotate.addEventListener('click', function () {
          if (self.dom.rotateOverlay) {
            self.dom.rotateOverlay.classList.add('is-dismissed');
          }
          self.renderer.resize();
        });
      }

      // লোডিং এরর বাটন
      if (this.dom.btnRetry) {
        this.dom.btnRetry.addEventListener('click', function () {
          self._loadNetrokonaWorld();
        });
      }

      if (this.dom.btnOfflineFallback) {
        this.dom.btnOfflineFallback.addEventListener('click', function () {
          self._hideError();
          const world = self.data.loadFallbackWorld();
          self._beginPlay(world);
        });
      }

      // উপরের HUD বাটন
      if (this.dom.btnOpenFullmap) {
        this.dom.btnOpenFullmap.addEventListener('click', function () {
          self.audio.playTap();
          self._openFullMap(false);
        });
      }

      if (this.dom.btnOpenMapPill) {
        this.dom.btnOpenMapPill.addEventListener('click', function () {
          self.audio.playTap();
          self._openFullMap(false);
        });
      }

      if (this.dom.btnVehicle) {
        this.dom.btnVehicle.addEventListener('click', function () {
          self.audio.playTap();
          self.vehicle.cycleVehicle();
        });
      }

      if (this.dom.btnTheme) {
        this.dom.btnTheme.addEventListener('click', function () {
          self.audio.playTap();
          self._toggleTheme();
        });
      }

      if (this.dom.btnSound) {
        this.dom.btnSound.addEventListener('click', function () {
          self.soundEnabled = !self.soundEnabled;
          self._saveStorage(self.data.STORAGE_KEYS.sound, String(self.soundEnabled));
          self.audio.setEnabled(self.soundEnabled);
          self._syncSoundIcon();
          if (self.soundEnabled) {
            self.audio.playTap();
            self._showToast('সাউন্ড চালু হয়েছে');
          } else {
            self._showToast('সাউন্ড বন্ধ করা হয়েছে');
          }
        });
      }

      if (this.dom.btnFullscreen) {
        this.dom.btnFullscreen.addEventListener('click', function () {
          self.audio.playTap();
          self._toggleFullscreen();
        });
      }

      if (this.dom.btnLocations) {
        this.dom.btnLocations.addEventListener('click', function () {
          self.audio.playTap();
          self._toggleLocationsModal(true);
        });
      }

      if (this.dom.btnCloseModal) {
        this.dom.btnCloseModal.addEventListener('click', function () {
          self.audio.playTap();
          self._toggleLocationsModal(false);
        });
      }

      if (this.dom.locationsModal) {
        this.dom.locationsModal.addEventListener('click', function (ev) {
          if (ev.target === self.dom.locationsModal) {
            self._toggleLocationsModal(false);
          }
        });
      }

      // হোম GPS ও বাসা পিন বাটন
      if (this.dom.btnGoHome) {
        this.dom.btnGoHome.addEventListener('click', function () {
          self.audio.playTap();
          self._toggleHomeGps();
        });
      }

      if (this.dom.homeTracker) {
        this.dom.homeTracker.addEventListener('click', function () {
          self.audio.playTap();
          self._toggleHomeGps();
        });
      }

      if (this.dom.btnPinHome) {
        this.dom.btnPinHome.addEventListener('click', function () {
          self.audio.playTap();
          self._openFullMap(true);
        });
      }

      // ফুল ২ডি ম্যাপ মডাল বাটন ও ক্যানভাস ট্যাপ
      if (this.dom.btnCloseFullmap) {
        this.dom.btnCloseFullmap.addEventListener('click', function () {
          self.audio.playTap();
          self._closeFullMap();
        });
      }

      if (this.dom.fullmapModal) {
        this.dom.fullmapModal.addEventListener('click', function (ev) {
          if (ev.target === self.dom.fullmapModal) {
            self._closeFullMap();
          }
        });
      }

      if (this.dom.fullmapCanvas) {
        this.dom.fullmapCanvas.addEventListener('pointerup', function (ev) {
          ev.preventDefault();
          self._handleFullMapTap(ev.clientX, ev.clientY);
        });
      }

      if (this.dom.btnFullmapPinHome) {
        this.dom.btnFullmapPinHome.addEventListener('click', function () {
          self.audio.playTap();
          self.fullMapPinMode = !self.fullMapPinMode;
          self._syncFullMapPinUi();
          self.renderer.renderFullMap(self.vehicle.getState(), self.fullMapPinMode);
        });
      }

      if (this.dom.btnFullmapClearGps) {
        this.dom.btnFullmapClearGps.addEventListener('click', function () {
          self.audio.playTap();
          self._toggleHomeGps();
        });
      }

      if (this.dom.btnExportMapdata) {
        this.dom.btnExportMapdata.addEventListener('click', function () {
          self.audio.playTap();
          const ok = self.data.exportMapJson();
          if (ok) {
            self._showToast('netrokona-map.json ডাউনলোড হয়েছে! এটি GitHub-এ তুললে ১ সেকেন্ডে লোড হবে।', 4000);
          } else {
            self._showToast('ম্যাপ ফাইল সেভ করা যায়নি।');
          }
        });
      }

      // ফুলস্ক্রিন ও রিসাইজ লিসেনার
      document.addEventListener('fullscreenchange', function () {
        self._syncFullscreenIcon();
        self.renderer.resize();
        if (self.fullMapOpen) {
          self.renderer.renderFullMap(self.vehicle.getState(), self.fullMapPinMode);
        }
      });

      global.addEventListener('resize', function () {
        if (self.fullMapOpen && self.started) {
          self.renderer.renderFullMap(self.vehicle.getState(), self.fullMapPinMode);
        }
      });
    },

    _toggleTheme: function () {
      const next = this.renderer.getTheme() === 'night' ? 'day' : 'night';
      this.renderer.setTheme(next, false);
      this._saveStorage(this.data.STORAGE_KEYS.theme, next);
      this._syncThemeIcon(next);
      if (this.fullMapOpen) {
        this.renderer.renderFullMap(this.vehicle.getState(), this.fullMapPinMode);
      }
      this._showToast(next === 'day' ? 'দিনের নেত্রকোণা' : 'রাতের নেত্রকোণা');
    },

    _enterFullscreenLandscape: async function () {
      if (this.dom.rotateOverlay) {
        this.dom.rotateOverlay.classList.add('is-dismissed');
      }
      try {
        const el = document.documentElement;
        if (!document.fullscreenElement && el.requestFullscreen) {
          await el.requestFullscreen();
        }
      } catch (_) {}
      try {
        if (screen.orientation && screen.orientation.lock) {
          await screen.orientation.lock('landscape');
        }
      } catch (_) {}
      this._syncFullscreenIcon();
      this.renderer.resize();
    },

    _toggleFullscreen: async function () {
      try {
        if (document.fullscreenElement) {
          if (document.exitFullscreen) await document.exitFullscreen();
        } else if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
          if (screen.orientation && screen.orientation.lock) {
            screen.orientation.lock('landscape').catch(function () {});
          }
        }
      } catch (_) {
        this._showToast('এই ব্রাউজারে ফুলস্ক্রিন সাপোর্ট সীমিত।');
      }
      this._syncFullscreenIcon();
    },

    /* =========================================================
       ৮. স্ট্যাটাস, আইকন ও স্টোরেজ হেল্পার
       ========================================================= */
    _flashBorderWarning: function () {
      const self = this;
      if (!this.dom.borderWarning) return;
      this.dom.borderWarning.classList.remove('hidden');
      if (this.borderWarnTimer) clearTimeout(this.borderWarnTimer);
      this.borderWarnTimer = setTimeout(function () {
        if (self.dom.borderWarning) {
          self.dom.borderWarning.classList.add('hidden');
        }
      }, 1700);
    },

    _syncThemeIcon: function (themeId) {
      if (!this.dom.iconTheme) return;
      this.dom.iconTheme.innerHTML = themeId === 'day' ? ICON_MOON_SVG : ICON_SUN_SVG;
    },

    _syncSoundIcon: function () {
      if (this.dom.iconSound) {
        this.dom.iconSound.innerHTML = this.soundEnabled ? ICON_SOUND_ON_SVG : ICON_SOUND_OFF_SVG;
      }
      if (this.dom.btnSound) {
        this.dom.btnSound.classList.toggle('is-muted', !this.soundEnabled);
      }
    },

    _syncFullscreenIcon: function () {
      const active = Boolean(document.fullscreenElement);
      if (this.dom.iconFullscreen) {
        this.dom.iconFullscreen.innerHTML = active ? ICON_FS_EXIT_SVG : ICON_FS_ENTER_SVG;
      }
      if (this.dom.btnFullscreen) {
        this.dom.btnFullscreen.classList.toggle('is-active', active);
      }
    },

    _showToast: function (msg, durationMs) {
      const self = this;
      if (!this.dom.toast) return;
      this.dom.toast.textContent = msg;
      this.dom.toast.classList.remove('hidden');
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(function () {
        if (self.dom.toast) self.dom.toast.classList.add('hidden');
      }, durationMs || 2200);
    },

    _setLoadingStatus: function (msg) {
      if (this.dom.loadingStatus) this.dom.loadingStatus.textContent = msg;
    },

    _setLoadingProgress: function (pct) {
      if (this.dom.loadingProgressBar) {
        this.dom.loadingProgressBar.style.width = Math.max(8, Math.min(100, pct)) + '%';
      }
    },

    _hideLoadingScreen: function () {
      if (this.dom.loadingScreen) {
        this.dom.loadingScreen.classList.add('fade-out');
      }
    },

    _showError: function (msg) {
      if (this.dom.loadingScreen) this.dom.loadingScreen.classList.remove('fade-out');
      if (this.dom.loaderSpinner) this.dom.loaderSpinner.classList.add('hidden');
      if (this.dom.loadingProgressWrap) this.dom.loadingProgressWrap.classList.add('hidden');
      if (this.dom.errorMessage) this.dom.errorMessage.textContent = msg;
      if (this.dom.errorBox) this.dom.errorBox.classList.remove('hidden');
    },

    _hideError: function () {
      if (this.dom.loaderSpinner) this.dom.loaderSpinner.classList.remove('hidden');
      if (this.dom.loadingProgressWrap) this.dom.loadingProgressWrap.classList.remove('hidden');
      if (this.dom.errorBox) this.dom.errorBox.classList.add('hidden');
    },

    _loadSavedHome: function () {
      const raw = this._readStorage(this.data.STORAGE_KEYS.home);
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) {
          return parsed;
        }
        if (parsed && Number.isFinite(parsed.lng) && Number.isFinite(parsed.lat)) {
          const w = this.data.geo.lngLatToWorld(parsed.lng, parsed.lat);
          return { x: w.x, y: w.y, lng: parsed.lng, lat: parsed.lat };
        }
      } catch (_) {}
      return null;
    },

    _cacheDom: function () {
      const ids = {
        rotateOverlay: 'rotate-overlay',
        btnEnterLandscape: 'btn-enter-landscape',
        btnDismissRotate: 'btn-dismiss-rotate',
        loadingScreen: 'loading-screen',
        loaderSpinner: 'loader-spinner',
        loadingStatus: 'loading-status',
        loadingProgressWrap: 'loading-progress-wrap',
        loadingProgressBar: 'loading-progress-bar',
        errorBox: 'error-box',
        errorMessage: 'error-message',
        btnRetry: 'btn-retry',
        btnOfflineFallback: 'btn-offline-fallback',
        btnOpenFullmap: 'btn-open-fullmap',
        zoneName: 'zone-name',
        homeTracker: 'home-tracker',
        homeArrow: 'home-arrow',
        homeDistance: 'home-distance',
        speedValue: 'speed-value',
        gearBadge: 'gear-badge',
        btnVehicle: 'btn-vehicle',
        btnTheme: 'btn-theme',
        iconTheme: 'icon-theme',
        btnSound: 'btn-sound',
        iconSound: 'icon-sound',
        btnFullscreen: 'btn-fullscreen',
        iconFullscreen: 'icon-fullscreen',
        btnLocations: 'btn-locations',
        borderWarning: 'border-warning',
        toast: 'toast',
        btnLeft: 'btn-left',
        btnRight: 'btn-right',
        btnGoHome: 'btn-go-home',
        btnPinHome: 'btn-pin-home',
        btnOpenMapPill: 'btn-open-map-pill',
        btnHorn: 'btn-horn',
        btnHandbrake: 'btn-handbrake',
        btnBrake: 'btn-brake',
        btnGas: 'btn-gas',
        fullmapModal: 'fullmap-modal',
        fullmapHint: 'fullmap-hint',
        btnCloseFullmap: 'btn-close-fullmap',
        fullmapPinBanner: 'fullmap-pin-banner',
        fullmapCanvas: 'fullmap-canvas',
        btnFullmapPinHome: 'btn-fullmap-pin-home',
        btnFullmapClearGps: 'btn-fullmap-clear-gps',
        btnExportMapdata: 'btn-export-mapdata',
        locationsModal: 'locations-modal',
        btnCloseModal: 'btn-close-modal',
        locationsList: 'locations-list'
      };

      this.dom = {};
      for (const k in ids) {
        if (Object.prototype.hasOwnProperty.call(ids, k)) {
          this.dom[k] = document.getElementById(ids[k]);
        }
      }
    },

    _readStorage: function (key) {
      try {
        return global.localStorage.getItem(key);
      } catch (_) {
        return null;
      }
    },

    _saveStorage: function (key, val) {
      try {
        global.localStorage.setItem(key, String(val));
      } catch (_) {}
    }
  };

  global.HomeTurfGame2D = HomeTurfGame2D;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      HomeTurfGame2D.start();
    });
  } else {
    HomeTurfGame2D.start();
  }
})(window);
