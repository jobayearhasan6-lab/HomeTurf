/* =========================================================
   HomeTurf — মূল গেম ইঞ্জিন ও কন্ট্রোলার (ধাপ ৬)
   ৬০ FPS লুপ • মাল্টি-টাচ + কিবোর্ড • ওয়েব অডিও • লাইভ GPS • জোন মডাল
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

  /* =========================================================
     হালকা ওয়েব-অডিও সিন্থেসাইজার (কোনো ভারী MP3 ছাড়াই ইঞ্জিন সাউন্ড)
     ভবিষ্যতে নিজের ভয়েস / আঞ্চলিক অডিও যুক্ত করার হুকসহ
     ========================================================= */
  const HomeTurfAudio = {
    ctx: null,
    engineOsc: null,
    engineGain: null,
    filter: null,
    enabled: true,
    unlocked: false,

    init: function (enabled) {
      this.enabled = Boolean(enabled);
    },

    unlock: function () {
      if (this.unlocked || !this.enabled) return;
      const AudioCtx = global.AudioContext || global.webkitAudioContext;
      if (!AudioCtx) return;

      try {
        if (!this.ctx) {
          this.ctx = new AudioCtx();
          this.engineOsc = this.ctx.createOscillator();
          this.filter = this.ctx.createBiquadFilter();
          this.engineGain = this.ctx.createGain();

          this.engineOsc.type = 'sawtooth';
          this.engineOsc.frequency.value = 58;

          this.filter.type = 'lowpass';
          this.filter.frequency.value = 210;

          this.engineGain.gain.value = 0.0001;

          this.engineOsc.connect(this.filter);
          this.filter.connect(this.engineGain);
          this.engineGain.connect(this.ctx.destination);
          this.engineOsc.start();
        }
        if (this.ctx.state === 'suspended') {
          this.ctx.resume();
        }
        this.unlocked = true;
      } catch (_) {
        // ব্রাউজার অডিও ব্লক করলে নিরাপদে ইগনোর করবে
      }
    },

    setEnabled: function (flag) {
      this.enabled = Boolean(flag);
      if (!this.enabled) {
        this._muteEngine();
      } else {
        this.unlock();
      }
    },

    updateEngine: function (absSpeedKmh, vehicleId, active) {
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
        let maxFreq = 185;
        let wave = 'sawtooth';

        if (vehicleId === 'auto') {
          baseFreq = 82;
          maxFreq = 240;
          wave = 'triangle';
        } else if (vehicleId === 'car') {
          baseFreq = 44;
          maxFreq = 155;
          wave = 'sawtooth';
        }

        if (this.engineOsc.type !== wave) {
          this.engineOsc.type = wave;
        }

        const ratio = Math.min(1, Math.max(0, absSpeedKmh / 95));
        const targetFreq = baseFreq + (maxFreq - baseFreq) * ratio;
        const targetGain = absSpeedKmh > 0.6 ? 0.018 + ratio * 0.026 : 0.004;

        this.engineOsc.frequency.setTargetAtTime(targetFreq, now, 0.06);
        this.filter.frequency.setTargetAtTime(180 + ratio * 460, now, 0.06);
        this.engineGain.gain.setTargetAtTime(targetGain, now, 0.08);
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
        gain.gain.setValueAtTime(0.03, now);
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
          const t = now + i * 0.09;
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

    // ভবিষ্যতে এলাকাভিত্তিক নিজের ভয়েস বা আঞ্চলিক অডিও ক্লিপ চালানোর হুক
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
     মূল HomeTurf গেম কন্ট্রোলার
     ========================================================= */
  const HomeTurfGame = {
    config: null,
    mapEngine: null,
    vehicle: null,
    audio: HomeTurfAudio,

    // ইনপুট স্টেট (টাচ + কিবোর্ড আলাদা ট্র্যাক যাতে কনফ্লিক্ট না হয়)
    touchInput: { gas: false, brake: false, left: false, right: false },
    keyInput: { gas: false, brake: false, left: false, right: false },

    // লুপ ও HUD থ্রটল স্টেট
    rafId: null,
    lastFrameTime: 0,
    lastHudSlowUpdate: 0,
    lastGpsUpdate: 0,
    lastRenderedSpeed: -1,
    lastRenderedGear: '',
    lastZoneName: '',
    homeArrivedNotified: false,
    toastTimer: null,
    modalOpen: false,
    soundEnabled: true,

    // ক্যাশড DOM এলিমেন্ট
    dom: {},

    /* =========================================================
       ১. বুটস্ট্র্যাপ ও মডিউল সংযোগ
       ========================================================= */
    start: function () {
      const self = this;
      this.config = global.HomeTurfConfig;
      this.mapEngine = global.HomeTurfMapEngine;
      this.vehicle = global.HomeTurfVehicle;

      this._cacheDom();

      if (!this.config || !this.mapEngine || !this.vehicle) {
        this._showError(
          'গেমের সব ফাইল (map-config.js, map-engine.js, vehicle.js) ঠিকভাবে লোড হয়নি। GitHub ফোল্ডার চেক করুন।'
        );
        return;
      }

      // সাউন্ড প্রিফারেন্স লোড
      const savedSound = this._readStorage(this.config.STORAGE_KEYS.sound);
      this.soundEnabled =
        savedSound === null
          ? Boolean(this.config.AUDIO_HOOKS.enabledByDefault)
          : savedSound === 'true';
      this.audio.init(this.soundEnabled);
      this._syncSoundIcon();

      // ১. যানবাহন ইঞ্জিন ইনিশিয়ালাইজ (সেভড পজিশন বা কুড়পাড় ডিফল্ট)
      this.vehicle.init({
        onVehicleChange: function (veh) {
          self._showToast('যানবাহন: ' + veh.name);
        }
      });

      const startState = this.vehicle.getState();

      // ২. UI বাটন, মাল্টি-টাচ ও কিবোর্ড বাইন্ড করা
      this._bindControls();
      this._bindUiEvents();

      // ৩. ম্যাপ ইঞ্জিন ইনিশিয়ালাইজ
      this.mapEngine.init({
        container: 'map',
        initialPos: {
          lng: startState.lng,
          lat: startState.lat,
          bearing: startState.bearing
        },
        onStatus: function (msg) {
          self._setLoadingStatus(msg);
        },
        onError: function (errMsg) {
          self._showError(errMsg);
        },
        onReady: function (info) {
          self._onMapReady(info);
        },
        onThemeChange: function (themeId) {
          self._syncThemeIcon(themeId);
        },
        onCameraChange: function (mode) {
          self._syncCameraButton(mode);
        },
        onHomePinned: function () {
          self.homeArrivedNotified = false;
          self.audio.playChime();
          self._renderLocationsList();
          self._updateHomeHud(self.vehicle.getState());
          self._showToast('তোমার বাসা সেভ হয়েছে! এখন "হোম GPS" চাপলে রাস্তা দেখাবে।', 3400);
        },
        onLandmarkClick: function (lm) {
          self._teleportTo(lm.lng, lm.lat, lm.bearing, lm.name);
        }
      });
    },

    _onMapReady: function (info) {
      this._syncThemeIcon(info.theme);
      this._syncCameraButton(info.cameraMode);
      this._renderLocationsList();

      const st = this.vehicle.getState();
      this._updateZoneHud(st, true);
      this._updateHomeHud(st);
      this._hideLoadingScreen();

      if (info.isRasterFallback) {
        this._showToast('ব্যাকআপ ম্যাপ মোডে চালু হয়েছে', 3000);
      } else if (!info.homeLocation) {
        this._showToast('স্বাগতম! কুড়পাড়ে তোমার বাসা সেট করতে "বাসা পিন" চাপো', 3600);
      }

      // ৬০ FPS গেম লুপ শুরু
      if (!this.rafId) {
        this.lastFrameTime = performance.now();
        this._loop(this.lastFrameTime);
      }
    },

    /* =========================================================
       ২. ৬০ FPS মূল গেম লুপ
       ========================================================= */
    _loop: function (now) {
      const self = this;
      this.rafId = global.requestAnimationFrame(function (ts) {
        self._loop(ts);
      });

      const dt = Math.min((now - this.lastFrameTime) / 1000, 0.055);
      this.lastFrameTime = now;

      if (!this.mapEngine.isReady()) return;

      const input = this._getMergedInput();
      const anyDriveKey = input.gas || input.brake || input.left || input.right;
      const inPin = this.mapEngine.isPinMode();

      // ফ্রি এক্সপ্লোর মোডে থাকা অবস্থায় গ্যাস বা ব্রেক চাপলে অটোমেটিক ড্রাইভিং ভিউতে ফিরে আসবে
      if (!inPin && !this.modalOpen && this.mapEngine.isExploreMode() && (input.gas || input.brake)) {
        this.mapEngine.setCameraMode('chase');
        this._showToast('৩ডি ড্রাইভিং ভিউ চালু হয়েছে');
      }

      // পিন মোড বা মডাল খোলা থাকলে গাড়ি থামিয়ে রাখো
      const effectiveInput =
        inPin || this.modalOpen
          ? { gas: false, brake: false, left: false, right: false }
          : input;

      const state = this.vehicle.update(dt, effectiveInput);

      // ক্যামেরা আপডেট (চলন্ত অবস্থায় বা স্টিয়ারিং করলে)
      if (!inPin && !this.mapEngine.isExploreMode()) {
        if (state.absSpeedKmh > 0.05 || anyDriveKey) {
          this.mapEngine.updateCamera(state.lng, state.lat, state.bearing, state.speedKmh);
        }
      } else {
        this.mapEngine.updateCamera(state.lng, state.lat, state.bearing, state.speedKmh);
      }

      // ইঞ্জিন অডিও আপডেট
      this.audio.updateEngine(
        state.absSpeedKmh,
        state.vehicle ? state.vehicle.id : 'bike',
        !inPin && !this.modalOpen
      );

      // স্পিড ও গিয়ার (প্রতি ফ্রেমে শুধু বদলালেই DOM আপডেট)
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

      // এলাকার নাম ও বাসার দূরত্ব/দিক (প্রতি ৩০০ মি.সে.)
      if (now - this.lastHudSlowUpdate >= 300) {
        this.lastHudSlowUpdate = now;
        this._updateZoneHud(state, false);
        this._updateHomeHud(state);
      }

      // হোম GPS লাইন লাইভ আপডেট (প্রতি ৫০০ মি.সে.)
      if (this.mapEngine.isHomeGpsActive() && now - this.lastGpsUpdate >= 500) {
        this.lastGpsUpdate = now;
        this.mapEngine.updateHomeGps(state.lng, state.lat, false);
      }
    },

    /* =========================================================
       ৩. HUD আপডেট (বর্তমান জোন, হোম কম্পাস ও অ্যারাইভাল)
       ========================================================= */
    _updateZoneHud: function (state, silent) {
      const zone = this.config.geo.detectZoneName(state.lng, state.lat);
      if (zone !== this.lastZoneName) {
        this.lastZoneName = zone;
        if (this.dom.zoneName) {
          this.dom.zoneName.textContent = zone;
        }

        // ভবিষ্যতে এলাকাভিত্তিক নিজের ভয়েস ক্লিপ থাকলে স্বয়ংক্রিয়ভাবে বাজবে
        if (!silent && this.config.AUDIO_HOOKS && this.config.AUDIO_HOOKS.zoneAudioClips) {
          const landmarks = this.config.LANDMARKS || [];
          for (let i = 0; i < landmarks.length; i++) {
            if (landmarks[i].fullName === zone) {
              const clip = this.config.AUDIO_HOOKS.zoneAudioClips[landmarks[i].id];
              if (clip) this.audio.playZoneClip(clip);
              break;
            }
          }
        }
      }
    },

    _updateHomeHud: function (state) {
      const home = this.mapEngine.getHomeLocation();
      if (!home) {
        if (this.dom.homeDistance) {
          this.dom.homeDistance.textContent = 'বাসা সেট করুন';
        }
        if (this.dom.homeArrow) {
          this.dom.homeArrow.style.transform = 'rotate(0deg)';
        }
        return;
      }

      const dist = this.config.geo.distanceMeters(state.lng, state.lat, home.lng, home.lat);
      const bearingToHome = this.config.geo.bearingDegrees(state.lng, state.lat, home.lng, home.lat);
      const cam = this.mapEngine.getCameraMode();
      const referenceBearing = cam && cam.followBearing ? state.bearing : 0;
      const relativeAngle = (bearingToHome - referenceBearing + 360) % 360;

      if (this.dom.homeArrow) {
        this.dom.homeArrow.style.transform = 'rotate(' + Math.round(relativeAngle) + 'deg)';
      }

      if (this.dom.homeDistance) {
        if (dist <= 28) {
          this.dom.homeDistance.textContent = 'বাসায় আছেন';
        } else {
          this.dom.homeDistance.textContent = this.config.geo.formatDistanceBn(dist);
        }
      }

      // বাসায় পৌঁছালে একবার অভিনন্দন জানানো
      if (dist <= 28 && !this.homeArrivedNotified && this.mapEngine.isHomeGpsActive()) {
        this.homeArrivedNotified = true;
        this.audio.playChime();
        this._showToast('আপনি কুড়পাড়ে আপনার বাসায় পৌঁছে গেছেন!', 3500);
      } else if (dist > 60) {
        this.homeArrivedNotified = false;
      }
    },

    /* =========================================================
       ৪. মাল্টি-টাচ মোবাইল বাটন ও কিবোর্ড কন্ট্রোল
       ========================================================= */
    _bindControls: function () {
      const self = this;

      this._bindHoldButton(this.dom.btnGas, 'gas');
      this._bindHoldButton(this.dom.btnBrake, 'brake');
      this._bindHoldButton(this.dom.btnLeft, 'left');
      this._bindHoldButton(this.dom.btnRight, 'right');

      // ডেস্কটপ কিবোর্ড (WASD + Arrow Keys + শর্টকাট)
      global.addEventListener('keydown', function (e) {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        const code = e.code || '';
        const key = (e.key || '').toLowerCase();

        if (code === 'ArrowUp' || key === 'w') {
          e.preventDefault();
          self.audio.unlock();
          self._setKeyState('gas', true, self.dom.btnGas);
        } else if (code === 'ArrowDown' || key === 's' || code === 'Space') {
          e.preventDefault();
          self.audio.unlock();
          self._setKeyState('brake', true, self.dom.btnBrake);
        } else if (code === 'ArrowLeft' || key === 'a') {
          e.preventDefault();
          self._setKeyState('left', true, self.dom.btnLeft);
        } else if (code === 'ArrowRight' || key === 'd') {
          e.preventDefault();
          self._setKeyState('right', true, self.dom.btnRight);
        } else if (!e.repeat) {
          if (key === 'v') {
            self.audio.playTap();
            self.vehicle.cycleVehicle();
          } else if (key === 'c') {
            self.audio.playTap();
            const mode = self.mapEngine.cycleCameraMode();
            self._showToast('ক্যামেরা: ' + mode.label);
          } else if (key === 't') {
            self.audio.playTap();
            const t = self.mapEngine.toggleTheme();
            self._showToast(t === 'day' ? 'দিনের নেত্রকোণা' : 'রাতের নেত্রকোণা');
          } else if (key === 'm') {
            self._toggleModal(!self.modalOpen);
          } else if (key === 'h') {
            self._handleHomeGpsClick();
          } else if (code === 'Escape') {
            if (self.modalOpen) self._toggleModal(false);
            else if (self.mapEngine.isPinMode()) self.mapEngine.setPinMode(false);
          }
        }
      });

      global.addEventListener('keyup', function (e) {
        const code = e.code || '';
        const key = (e.key || '').toLowerCase();
        if (code === 'ArrowUp' || key === 'w') self._setKeyState('gas', false, self.dom.btnGas);
        else if (code === 'ArrowDown' || key === 's' || code === 'Space') self._setKeyState('brake', false, self.dom.btnBrake);
        else if (code === 'ArrowLeft' || key === 'a') self._setKeyState('left', false, self.dom.btnLeft);
        else if (code === 'ArrowRight' || key === 'd') self._setKeyState('right', false, self.dom.btnRight);
      });

      // ব্রাউজার মিনিমাইজ বা ফোকাস হারালে সব ইনপুট রিলিজ
      const resetAll = function () {
        self._releaseAllInputs();
      };
      global.addEventListener('blur', resetAll);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) resetAll();
      });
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
        try {
          el.setPointerCapture(ev.pointerId);
        } catch (_) {}
        updateState();
      });

      const releasePointer = function (ev) {
        if (activePointers.has(ev.pointerId)) {
          activePointers.delete(ev.pointerId);
          updateState();
        }
      };

      el.addEventListener('pointerup', releasePointer);
      el.addEventListener('pointercancel', releasePointer);
      el.addEventListener('lostpointercapture', releasePointer);
      el.addEventListener('contextmenu', function (ev) {
        ev.preventDefault();
      });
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
        right: this.touchInput.right || this.keyInput.right
      };
    },

    _releaseAllInputs: function () {
      const actions = ['gas', 'brake', 'left', 'right'];
      for (let i = 0; i < actions.length; i++) {
        this.touchInput[actions[i]] = false;
        this.keyInput[actions[i]] = false;
      }
      const btns = [this.dom.btnGas, this.dom.btnBrake, this.dom.btnLeft, this.dom.btnRight];
      for (let j = 0; j < btns.length; j++) {
        if (btns[j]) btns[j].classList.remove('is-pressed');
      }
      this.audio.updateEngine(0, 'bike', false);
    },

    /* =========================================================
       ৫. বাটন, মডাল ও রিয়েল-টাইম GPS ইভেন্ট
       ========================================================= */
    _bindUiEvents: function () {
      const self = this;

      if (this.dom.btnRetry) {
        this.dom.btnRetry.addEventListener('click', function () {
          self._hideError();
          self.mapEngine.retry();
        });
      }

      if (this.dom.btnTheme) {
        this.dom.btnTheme.addEventListener('click', function () {
          self.audio.playTap();
          const next = self.mapEngine.toggleTheme();
          self._showToast(next === 'day' ? 'দিনের নেত্রকোণা' : 'রাতের নেত্রকোণা');
        });
      }

      if (this.dom.btnCamera) {
        this.dom.btnCamera.addEventListener('click', function () {
          self.audio.playTap();
          if (self.mapEngine.isPinMode()) {
            self.mapEngine.setPinMode(false);
          }
          const mode = self.mapEngine.cycleCameraMode();
          self._showToast('ক্যামেরা: ' + mode.label);
        });
      }

      if (this.dom.btnLocations) {
        this.dom.btnLocations.addEventListener('click', function () {
          self.audio.playTap();
          self._renderLocationsList();
          self._toggleModal(true);
        });
      }

      if (this.dom.btnCloseModal) {
        this.dom.btnCloseModal.addEventListener('click', function () {
          self.audio.playTap();
          self._toggleModal(false);
        });
      }

      if (this.dom.locationsModal) {
        this.dom.locationsModal.addEventListener('click', function (ev) {
          if (ev.target === self.dom.locationsModal) {
            self._toggleModal(false);
          }
        });
      }

      if (this.dom.btnSound) {
        this.dom.btnSound.addEventListener('click', function () {
          self.soundEnabled = !self.soundEnabled;
          self._saveStorage(self.config.STORAGE_KEYS.sound, String(self.soundEnabled));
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

      if (this.dom.btnVehicle) {
        this.dom.btnVehicle.addEventListener('click', function () {
          self.audio.playTap();
          self.vehicle.cycleVehicle();
        });
      }

      if (this.dom.btnGoHome) {
        this.dom.btnGoHome.addEventListener('click', function () {
          self.audio.playTap();
          self._handleHomeGpsClick();
        });
      }

      if (this.dom.homeTracker) {
        this.dom.homeTracker.style.cursor = 'pointer';
        this.dom.homeTracker.addEventListener('click', function () {
          self.audio.playTap();
          self._handleHomeGpsClick();
        });
      }

      if (this.dom.btnPinHome) {
        this.dom.btnPinHome.addEventListener('click', function () {
          self.audio.playTap();
          const next = !self.mapEngine.isPinMode();
          self.mapEngine.setPinMode(next);
          if (next) {
            self._showToast('ম্যাপে কুড়পাড়ে তোমার বাসার জায়গায় ট্যাপ করো', 3200);
          }
        });
      }

      if (this.dom.btnCancelPin) {
        this.dom.btnCancelPin.addEventListener('click', function () {
          self.audio.playTap();
          self.mapEngine.setPinMode(false);
          self._showToast('বাসা সেট মোড বাতিল করা হয়েছে');
        });
      }

      if (this.dom.btnMyGps) {
        this.dom.btnMyGps.addEventListener('click', function () {
          self.audio.playTap();
          self._jumpToRealGps();
        });
      }
    },

    _handleHomeGpsClick: function () {
      const home = this.mapEngine.getHomeLocation();
      if (!home) {
        this.mapEngine.setPinMode(true);
        this._showToast('প্রথমে ম্যাপে কুড়পাড়ে তোমার বাসা ট্যাপ করে পিন করো!', 3400);
        return;
      }

      const active = this.mapEngine.toggleHomeGps();
      if (active) {
        this.homeArrivedNotified = false;
        const st = this.vehicle.getState();
        this.mapEngine.updateHomeGps(st.lng, st.lat, true);
        this._showToast('বাসায় যাওয়ার হোম GPS লাইন চালু হয়েছে', 2600);
      } else {
        this._showToast('হোম GPS বন্ধ করা হয়েছে');
      }
    },

    _jumpToRealGps: function () {
      const self = this;
      if (!navigator.geolocation) {
        this._showToast('তোমার ব্রাউজার লাইভ GPS সাপোর্ট করে না।', 3000);
        return;
      }

      this._showToast('তোমার আসল GPS লোকেশন খোঁজা হচ্ছে...', 2800);

      navigator.geolocation.getCurrentPosition(
        function (pos) {
          const lng = pos.coords.longitude;
          const lat = pos.coords.latitude;
          self._toggleModal(false);
          self._teleportTo(lng, lat, 0, 'তোমার আসল GPS লোকেশন');
        },
        function (err) {
          let msg = 'GPS লোকেশন পাওয়া যায়নি। ফোনের লোকেশন চালু আছে কিনা চেক করো।';
          if (err && err.code === 1) {
            msg = 'লোকেশন পারমিশন দেওয়া হয়নি। ব্রাউজার সেটিংস থেকে Allow করো।';
          }
          self._showToast(msg, 3600);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
      );
    },

    _teleportTo: function (lng, lat, bearing, label) {
      if (this.mapEngine.isPinMode()) {
        this.mapEngine.setPinMode(false);
      }
      this.vehicle.setPosition(lng, lat, typeof bearing === 'number' ? bearing : 0);
      this.mapEngine.flyToLocation(lng, lat, typeof bearing === 'number' ? bearing : 0);

      const st = this.vehicle.getState();
      this._updateZoneHud(st, true);
      this._updateHomeHud(st);
      if (this.mapEngine.isHomeGpsActive()) {
        this.mapEngine.updateHomeGps(st.lng, st.lat, true);
      }
      if (label) {
        this._showToast(label + '-এ চলে এসেছ');
      }
    },

    _renderLocationsList: function () {
      const self = this;
      const container = this.dom.locationsList;
      if (!container) return;

      container.innerHTML = '';

      // ১. পিন করা বাসা থাকলে সবার উপরে দেখাও
      const home = this.mapEngine.getHomeLocation();
      if (home) {
        const homeBtn = this._createLocationItem({
          name: 'আমার বাসা (সেফ হাউস)',
          desc: 'তোমার পিন করা স্থায়ী বাসা — সরাসরি বাসায় চলে যাও',
          tag: 'সেফ হাউস',
          isHome: true,
          onClick: function () {
            self._toggleModal(false);
            self._teleportTo(home.lng, home.lat, 0, 'আমার বাসা');
          }
        });
        container.appendChild(homeBtn);
      }

      // ২. নেত্রকোণা ও কুড়পাড়ের সব জোন
      const landmarks = this.config.LANDMARKS || [];
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        const item = this._createLocationItem({
          name: lm.name,
          desc: lm.desc,
          tag: lm.tag,
          isHome: false,
          onClick: function () {
            self._toggleModal(false);
            self._teleportTo(lm.lng, lm.lat, lm.bearing, lm.name);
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

    _toggleModal: function (open) {
      this.modalOpen = Boolean(open);
      if (this.dom.locationsModal) {
        this.dom.locationsModal.classList.toggle('hidden', !this.modalOpen);
      }
      if (this.modalOpen) {
        this._releaseAllInputs();
      }
    },

    /* =========================================================
       ৬. আইকন, টোস্ট, লোডিং ও এরর স্টেট হেল্পার
       ========================================================= */
    _syncThemeIcon: function (themeId) {
      if (!this.dom.iconTheme) return;
      this.dom.iconTheme.innerHTML = themeId === 'day' ? ICON_MOON_SVG : ICON_SUN_SVG;
    },

    _syncCameraButton: function (mode) {
      if (!this.dom.btnCamera || !mode) return;
      this.dom.btnCamera.classList.toggle('is-active', mode.id === 'explore');
      this.dom.btnCamera.setAttribute('title', 'ক্যামেরা: ' + mode.label);
    },

    _syncSoundIcon: function () {
      if (this.dom.iconSound) {
        this.dom.iconSound.innerHTML = this.soundEnabled ? ICON_SOUND_ON_SVG : ICON_SOUND_OFF_SVG;
      }
      if (this.dom.btnSound) {
        this.dom.btnSound.classList.toggle('is-muted', !this.soundEnabled);
      }
    },

    _showToast: function (msg, durationMs) {
      const self = this;
      if (!this.dom.toast) return;
      this.dom.toast.textContent = msg;
      this.dom.toast.classList.remove('hidden');

      if (this.toastTimer) {
        clearTimeout(this.toastTimer);
      }
      this.toastTimer = setTimeout(function () {
        if (self.dom.toast) {
          self.dom.toast.classList.add('hidden');
        }
      }, durationMs || 2200);
    },

    _setLoadingStatus: function (msg) {
      if (this.dom.loadingStatus) {
        this.dom.loadingStatus.textContent = msg;
      }
    },

    _hideLoadingScreen: function () {
      if (!this.dom.loadingScreen) return;
      this.dom.loadingScreen.classList.add('fade-out');
    },

    _showError: function (msg) {
      if (this.dom.loadingScreen) {
        this.dom.loadingScreen.classList.remove('fade-out');
      }
      if (this.dom.loaderSpinner) {
        this.dom.loaderSpinner.classList.add('hidden');
      }
      if (this.dom.errorMessage) {
        this.dom.errorMessage.textContent = msg;
      }
      if (this.dom.errorBox) {
        this.dom.errorBox.classList.remove('hidden');
      }
    },

    _hideError: function () {
      if (this.dom.loaderSpinner) {
        this.dom.loaderSpinner.classList.remove('hidden');
      }
      if (this.dom.errorBox) {
        this.dom.errorBox.classList.add('hidden');
      }
    },

    _cacheDom: function () {
      const ids = {
        loadingScreen: 'loading-screen',
        loaderSpinner: 'loader-spinner',
        loadingStatus: 'loading-status',
        errorBox: 'error-box',
        errorMessage: 'error-message',
        btnRetry: 'btn-retry',
        zoneName: 'zone-name',
        homeTracker: 'home-tracker',
        homeArrow: 'home-arrow',
        homeDistance: 'home-distance',
        btnTheme: 'btn-theme',
        iconTheme: 'icon-theme',
        btnCamera: 'btn-camera',
        btnLocations: 'btn-locations',
        btnSound: 'btn-sound',
        iconSound: 'icon-sound',
        btnCancelPin: 'btn-cancel-pin',
        toast: 'toast',
        btnLeft: 'btn-left',
        btnRight: 'btn-right',
        btnBrake: 'btn-brake',
        btnGas: 'btn-gas',
        speedValue: 'speed-value',
        gearBadge: 'gear-badge',
        btnVehicle: 'btn-vehicle',
        btnGoHome: 'btn-go-home',
        btnPinHome: 'btn-pin-home',
        locationsModal: 'locations-modal',
        btnCloseModal: 'btn-close-modal',
        btnMyGps: 'btn-my-gps',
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

  global.HomeTurfGame = HomeTurfGame;

  // DOM প্রস্তুত হলেই গেম চালু করো
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      HomeTurfGame.start();
    });
  } else {
    HomeTurfGame.start();
  }
})(window);
