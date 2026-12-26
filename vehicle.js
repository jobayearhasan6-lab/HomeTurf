/* =========================================================
   HomeTurf — যানবাহন ফিজিক্স ও রেন্ডার ইঞ্জিন (ধাপ ৫)
   বাইক • অটো (টমটম) • কার — আসল GPS মুভমেন্ট ও GTA হ্যান্ডলিং
   ========================================================= */

(function (global) {
  'use strict';

  const METERS_PER_DEG_LAT = 111320;

  const HomeTurfVehicle = {
    config: null,
    initialized: false,

    // পজিশন ও গতি স্টেট
    lng: 90.7228,
    lat: 24.8812,
    bearing: 45,
    speedKmh: 0,
    steerDir: 0,
    isBraking: false,
    totalDistanceMeters: 0,

    // বর্তমান যানবাহন
    vehicleIndex: 0,
    currentVehicle: null,

    // DOM রেফারেন্স
    elVehicle: null,
    elBody: null,
    elLabel: null,

    // অপটিমাইজেশন ও স্টোরেজ ট্র্যাকার
    _lastAppliedSteer: 0,
    _lastAppliedBrake: false,
    _lastSaveTime: 0,
    _lastSavedLng: null,
    _lastSavedLat: null,
    options: {},

    /* =========================================================
       ১. ইনিশিয়ালাইজেশন ও সেভ করা ডেটা লোড
       ========================================================= */
    init: function (options) {
      this.options = options || {};
      this.config = global.HomeTurfConfig;

      if (!this.config || !Array.isArray(this.config.VEHICLES) || !this.config.VEHICLES.length) {
        return false;
      }

      this.elVehicle = document.getElementById('player-vehicle');
      this.elBody = document.getElementById('vehicle-body');
      this.elLabel = document.getElementById('vehicle-label');

      // স্টার্টিং পজিশন (অপশন -> সেভ করা পজিশন -> কুড়পাড় ডিফল্ট)
      const spawn = this._resolveInitialPosition(this.options.initialPos);
      this.lng = spawn.lng;
      this.lat = spawn.lat;
      this.bearing = this._normalizeBearing(spawn.bearing || 0);
      this.speedKmh = 0;
      this.steerDir = 0;
      this.isBraking = false;
      this._lastSavedLng = this.lng;
      this._lastSavedLat = this.lat;

      // সেভ করা যানবাহন সিলেক্ট ও SVG রেন্ডার
      const savedVehId =
        this.options.initialVehicleId ||
        this._readStorage(this.config.STORAGE_KEYS.vehicle) ||
        this.config.VEHICLES[0].id;

      this.setVehicle(savedVehId, true);
      this.initialized = true;
      return true;
    },

    /* =========================================================
       ২. যানবাহন পরিবর্তন (বাইক / অটো / কার) ও টপ-ডাউন SVG গ্রাফিক্স
       ========================================================= */
    setVehicle: function (idOrIndex, silent) {
      if (!this.config) return null;
      const list = this.config.VEHICLES;
      let idx = 0;

      if (typeof idOrIndex === 'number' && idOrIndex >= 0 && idOrIndex < list.length) {
        idx = idOrIndex;
      } else {
        for (let i = 0; i < list.length; i++) {
          if (list[i].id === idOrIndex) {
            idx = i;
            break;
          }
        }
      }

      this.vehicleIndex = idx;
      this.currentVehicle = list[idx];

      // নতুন যানবাহনের সর্বোচ্চ স্পিড অনুযায়ী বর্তমান স্পিড ক্ল্যাম্প করা
      if (this.speedKmh > this.currentVehicle.maxSpeedKmh) {
        this.speedKmh = this.currentVehicle.maxSpeedKmh;
      } else if (this.speedKmh < -this.currentVehicle.maxReverseKmh) {
        this.speedKmh = -this.currentVehicle.maxReverseKmh;
      }

      this._saveStorage(this.config.STORAGE_KEYS.vehicle, this.currentVehicle.id);
      this._renderVehicleVisual();

      if (!silent && typeof this.options.onVehicleChange === 'function') {
        this.options.onVehicleChange(this.currentVehicle);
      }
      return this.currentVehicle;
    },

    cycleVehicle: function () {
      if (!this.config) return null;
      const nextIdx = (this.vehicleIndex + 1) % this.config.VEHICLES.length;
      return this.setVehicle(nextIdx, false);
    },

    getVehicle: function () {
      return this.currentVehicle;
    },

    _renderVehicleVisual: function () {
      const v = this.currentVehicle;
      if (!v) return;

      if (this.elVehicle) {
        const list = this.config.VEHICLES;
        for (let i = 0; i < list.length; i++) {
          this.elVehicle.classList.remove(list[i].cssClass);
        }
        this.elVehicle.classList.add(v.cssClass);
      }

      if (this.elLabel) {
        this.elLabel.textContent = v.name;
      }

      if (this.elBody) {
        this.elBody.innerHTML = this._getVehicleSvg(v);
      }
    },

    _getVehicleSvg: function (v) {
      const primary = v.primaryColor || '#f59e0b';
      const accent = v.accentColor || '#1e293b';

      if (v.id === 'bike') {
        // স্পোর্টস মোটরবাইক + রাইডার হেলমেট (টপ-ডাউন ভিউ)
        return (
          '<svg viewBox="0 0 36 68" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
            // সামনের ও পেছনের চাকা
            '<rect x="14" y="2" width="8" height="14" rx="4" fill="#0f172a" stroke="#334155" stroke-width="1"/>' +
            '<rect x="13" y="51" width="10" height="15" rx="4" fill="#0f172a" stroke="#334155" stroke-width="1"/>' +
            // সাইলেন্সার পাইপ
            '<rect x="23" y="42" width="3.5" height="16" rx="1.8" fill="#94a3b8"/>' +
            // ফ্রেম ও ফুয়েল ট্যাংক
            '<path d="M12 16 C12 11 24 11 24 16 L25 34 C25 41 23 48 21 53 L15 53 C13 48 11 41 11 34 Z" fill="' + primary + '" stroke="#0f172a" stroke-width="1.4"/>' +
            // হেডলাইট ও ভাইজর
            '<ellipse cx="18" cy="11.5" rx="4.2" ry="2.2" fill="#fef08a"/>' +
            '<path d="M13 15 Q18 11 23 15 L22 19 Q18 17 14 19 Z" fill="' + accent + '"/>' +
            // হ্যান্ডেলবার ও সাইড মিরর
            '<rect x="4" y="16.5" width="28" height="3.2" rx="1.6" fill="#cbd5e1"/>' +
            '<rect x="3" y="16" width="5.5" height="4.2" rx="2" fill="#0f172a"/>' +
            '<rect x="27.5" y="16" width="5.5" height="4.2" rx="2" fill="#0f172a"/>' +
            // সিট
            '<rect x="13.5" y="34" width="9" height="16" rx="4" fill="#1e293b"/>' +
            // রাইডারের কাঁধ ও হেলমেট
            '<ellipse cx="18" cy="31" rx="9" ry="5.5" fill="#1e293b" stroke="#475569" stroke-width="1"/>' +
            '<circle cx="18" cy="29" r="6.2" fill="#f8fafc" stroke="#0f172a" stroke-width="1.3"/>' +
            '<path d="M13.5 26 Q18 23.5 22.5 26 L21.5 28.5 Q18 27 14.5 28.5 Z" fill="#0ea5e9"/>' +
          '</svg>'
        );
      }

      if (v.id === 'auto') {
        // দেশীয় ইজিবাইক / টমটম অটো (সবুজ-হলুদ ক্যানোপি ও উইন্ডশিল্ড)
        return (
          '<svg viewBox="0 0 48 78" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
            // সামনের নোজ ও বাম্পার
            '<rect x="11" y="2" width="26" height="6" rx="3" fill="#cbd5e1"/>' +
            // মূল বডি
            '<rect x="5" y="6" width="38" height="67" rx="10" fill="' + primary + '" stroke="#064e3b" stroke-width="1.6"/>' +
            // হেডলাইট
            '<rect x="9" y="5" width="7" height="3.5" rx="1.5" fill="#fef08a"/>' +
            '<rect x="32" y="5" width="7" height="3.5" rx="1.5" fill="#fef08a"/>' +
            // সামনের কাচ (উইন্ডশিল্ড)
            '<path d="M9 14 Q24 10 39 14 L37 24 Q24 21 11 24 Z" fill="#0f172a" stroke="#38bdf8" stroke-width="1"/>' +
            // ছাদ / ক্যানোপি (দেশীয় অটোর হলুদ স্ট্রাইপসহ)
            '<rect x="7.5" y="24" width="33" height="42" rx="7" fill="#059669" stroke="#065f46" stroke-width="1.2"/>' +
            '<rect x="10.5" y="27" width="27" height="36" rx="5" fill="' + accent + '" fill-opacity="0.92"/>' +
            // ছাদের রিব লাইন
            '<line x1="12" y1="36" x2="36" y2="36" stroke="#ca8a04" stroke-width="1.2" stroke-opacity="0.6"/>' +
            '<line x1="12" y1="45" x2="36" y2="45" stroke="#ca8a04" stroke-width="1.2" stroke-opacity="0.6"/>' +
            '<line x1="12" y1="54" x2="36" y2="54" stroke="#ca8a04" stroke-width="1.2" stroke-opacity="0.6"/>' +
            // পেছনের বাম্পার
            '<rect x="10" y="70" width="28" height="4" rx="2" fill="#1e293b"/>' +
          '</svg>'
        );
      }

      // আধুনিক স্পোর্টস সেডান / কার (টপ-ডাউন ভিউ)
      return (
        '<svg viewBox="0 0 52 90" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
          // সাইড মিরর
          '<rect x="1" y="27" width="6" height="5" rx="2" fill="' + primary + '" stroke="#0f172a" stroke-width="1"/>' +
          '<rect x="45" y="27" width="6" height="5" rx="2" fill="' + primary + '" stroke="#0f172a" stroke-width="1"/>' +
          // মূল গাড়ির বডি
          '<rect x="6" y="3" width="40" height="84" rx="12" fill="' + primary + '" stroke="#0c4a6e" stroke-width="1.6"/>' +
          // বনেট স্টাইলিং লাইন
          '<path d="M14 9 L16 25 M38 9 L36 25" stroke="#e0f2fe" stroke-width="1.2" stroke-opacity="0.55"/>' +
          // এলইডি হেডলাইট
          '<path d="M9 6 Q13 4 17 6 L16 9 L9 9 Z" fill="#fef08a"/>' +
          '<path d="M35 6 Q39 4 43 6 L43 9 L36 9 Z" fill="#fef08a"/>' +
          // সামনের উইন্ডশিল্ড
          '<path d="M11 26 Q26 21 41 26 L38 39 Q26 36 14 39 Z" fill="' + accent + '" stroke="#38bdf8" stroke-width="1"/>' +
          // ছাদ ও সানরুফ
          '<rect x="13" y="39" width="26" height="24" rx="5" fill="#0284c7" stroke="#0c4a6e" stroke-width="1"/>' +
          '<rect x="17" y="43" width="18" height="11" rx="3" fill="#0f172a" fill-opacity="0.82"/>' +
          // পেছনের কাচ
          '<path d="M14 63 Q26 65 38 63 L40 73 Q26 76 12 73 Z" fill="' + accent + '" stroke="#38bdf8" stroke-width="0.9"/>' +
          // রেসিং স্পয়লার
          '<rect x="9" y="79" width="34" height="4.5" rx="2" fill="#0f172a"/>' +
        '</svg>'
      );
    },

    /* =========================================================
       ৩. ৬০ FPS ড্রাইভিং ফিজিক্স ও আসল GPS কোঅর্ডিনেট আপডেট
       ========================================================= */
    update: function (dtSeconds, input) {
      if (!this.initialized || !this.currentVehicle) return this.getState();

      // ট্যাব বদলালে বা ফ্রেম ড্রপ হলে বড় জাম্প আটকানো
      const dt = Math.min(Math.max(dtSeconds || 0, 0), 0.055);
      if (dt <= 0) return this.getState();

      const inp = input || {};
      const gas = Boolean(inp.gas);
      const brake = Boolean(inp.brake);
      const left = Boolean(inp.left);
      const right = Boolean(inp.right);

      const v = this.currentVehicle;
      const steerInput = (right ? 1 : 0) - (left ? 1 : 0);
      this.steerDir = steerInput;

      // ১. গতিবেগ (Acceleration, Braking, Reverse & Natural Drag)
      let brakingLightOn = false;

      if (gas && !brake) {
        if (this.speedKmh < -0.5) {
          // রিভার্স থেকে সামনে যেতে চাইলে দ্রুত ব্রেক করে থামবে
          this.speedKmh = Math.min(0, this.speedKmh + v.brake * dt);
          brakingLightOn = true;
        } else {
          // টপ স্পিডের কাছাকাছি এলে অ্যাক্সিলারেশন হালকা মসৃণ হবে
          const speedRatio = Math.max(0, this.speedKmh / v.maxSpeedKmh);
          const torqueFactor = 1 - 0.35 * speedRatio * speedRatio;
          this.speedKmh = Math.min(v.maxSpeedKmh, this.speedKmh + v.accel * torqueFactor * dt);
        }
      } else if (brake && !gas) {
        brakingLightOn = true;
        if (this.speedKmh > 0.6) {
          // সামনে চলার সময় ব্রেক
          this.speedKmh = Math.max(0, this.speedKmh - v.brake * dt);
        } else {
          // থেমে গেলে রিভার্স গিয়ারে পেছনে যাবে
          this.speedKmh = Math.max(-v.maxReverseKmh, this.speedKmh - v.accel * 0.62 * dt);
        }
      } else if (gas && brake) {
        // গ্যাস + ব্রেক একসাথে চাপলে হ্যান্ডব্রেক (দ্রুত থামবে)
        brakingLightOn = true;
        const decel = v.brake * 1.15 * dt;
        if (this.speedKmh > 0) this.speedKmh = Math.max(0, this.speedKmh - decel);
        else if (this.speedKmh < 0) this.speedKmh = Math.min(0, this.speedKmh + decel);
      } else {
        // স্বাভাবিক ঘর্ষণ ও বাতাসের বাধা (Coasting)
        const dragForce = (v.drag + Math.abs(this.speedKmh) * 0.14) * dt;
        if (this.speedKmh > 0) {
          this.speedKmh = Math.max(0, this.speedKmh - dragForce);
        } else if (this.speedKmh < 0) {
          this.speedKmh = Math.min(0, this.speedKmh + dragForce);
        }
        if (Math.abs(this.speedKmh) < 0.25) {
          this.speedKmh = 0;
        }
      }

      this.isBraking = brakingLightOn;

      // ২. স্টিয়ারিং ও মোড় ঘোরা (কুড়পাড়ের সরু গলি + হাইওয়ে ব্যালেন্স)
      const absSpeed = Math.abs(this.speedKmh);
      if (steerInput !== 0) {
        if (absSpeed >= 0.4) {
          // কম স্পিডে (গলিতে) সহজে ঘোরানো যাবে, হাই স্পিডে বেশি স্থির থাকবে
          const speedFactor = Math.min(1, absSpeed / 14);
          const highSpeedDamp = 1 - Math.min(0.42, (absSpeed / v.maxSpeedKmh) * 0.42);
          const reverseSign = this.speedKmh < -0.4 ? -1 : 1;
          const deltaDeg = steerInput * reverseSign * v.turnRate * (0.45 + 0.55 * speedFactor) * highSpeedDamp * dt;
          this.bearing = this._normalizeBearing(this.bearing + deltaDeg);
        } else if (v.id === 'bike' || v.id === 'auto') {
          // বাইক ও অটো দাঁড়ানো অবস্থাতেও হালকা ঘোরানো যাবে (সরু গলিতে ইউ-টার্নের জন্য)
          const pivotDeg = steerInput * (v.turnRate * 0.36) * dt;
          this.bearing = this._normalizeBearing(this.bearing + pivotDeg);
        }
      }

      // ৩. আসল পৃথিবীর GPS কোঅর্ডিনেট অনুযায়ী স্থানান্তর
      if (absSpeed > 0.05) {
        const metersPerSec = this.speedKmh / 3.6;
        const distMeters = metersPerSec * dt;
        const rad = (this.bearing * Math.PI) / 180;
        const latRad = (this.lat * Math.PI) / 180;
        const cosLat = Math.max(0.2, Math.cos(latRad));

        const dLat = (distMeters * Math.cos(rad)) / METERS_PER_DEG_LAT;
        const dLng = (distMeters * Math.sin(rad)) / (METERS_PER_DEG_LAT * cosLat);

        this.lat = Math.max(-85, Math.min(85, this.lat + dLat));
        this.lng = this._normalizeLng(this.lng + dLng);
        this.totalDistanceMeters += Math.abs(distMeters);
      }

      // ৪. যানবাহনের ভিজ্যুয়াল ক্লাস আপডেট (হালকা টিল্ট ও ব্রেক লাইট)
      this._syncVisualClasses(steerInput, brakingLightOn);

      // ৫. থ্রটলড অটো-সেভ (যাতে রিফ্রেশ করলেও শেষ লোকেশন মনে থাকে)
      this._maybeSavePosition();

      return this.getState();
    },

    _syncVisualClasses: function (steerInput, brakingOn) {
      if (!this.elVehicle) return;

      if (steerInput !== this._lastAppliedSteer) {
        this._lastAppliedSteer = steerInput;
        this.elVehicle.classList.toggle('steer-left', steerInput < 0);
        this.elVehicle.classList.toggle('steer-right', steerInput > 0);
      }

      if (brakingOn !== this._lastAppliedBrake) {
        this._lastAppliedBrake = brakingOn;
        this.elVehicle.classList.toggle('is-braking', brakingOn);
      }
    },

    /* =========================================================
       ৪. টেলিপোর্ট, স্টপ, গিয়ার ও স্টেট হেল্পার
       ========================================================= */
    setPosition: function (lng, lat, bearing) {
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
      this.lng = this._normalizeLng(lng);
      this.lat = Math.max(-85, Math.min(85, lat));
      if (typeof bearing === 'number' && Number.isFinite(bearing)) {
        this.bearing = this._normalizeBearing(bearing);
      }
      this.stop();
      this._savePositionNow();
    },

    stop: function () {
      this.speedKmh = 0;
      this.steerDir = 0;
      this.isBraking = false;
      this._syncVisualClasses(0, false);
    },

    getGear: function () {
      if (this.speedKmh < -0.6) return 'R';
      if (Math.abs(this.speedKmh) < 0.8) return 'N';
      const maxS = this.currentVehicle ? this.currentVehicle.maxSpeedKmh : 80;
      const ratio = this.speedKmh / maxS;
      if (ratio < 0.2) return '1';
      if (ratio < 0.4) return '2';
      if (ratio < 0.62) return '3';
      if (ratio < 0.84) return '4';
      return '5';
    },

    getState: function () {
      return {
        lng: this.lng,
        lat: this.lat,
        bearing: this.bearing,
        speedKmh: this.speedKmh,
        absSpeedKmh: Math.abs(this.speedKmh),
        gear: this.getGear(),
        vehicle: this.currentVehicle,
        isBraking: this.isBraking,
        steerDir: this.steerDir,
        totalDistanceMeters: this.totalDistanceMeters
      };
    },

    /* =========================================================
       ৫. অভ্যন্তরীণ গণনা ও স্টোরেজ
       ========================================================= */
    _resolveInitialPosition: function (overridePos) {
      if (overridePos && Number.isFinite(overridePos.lng) && Number.isFinite(overridePos.lat)) {
        return overridePos;
      }

      const raw = this._readStorage(this.config.STORAGE_KEYS.lastPos);
      if (raw) {
        try {
          const saved = JSON.parse(raw);
          if (saved && Number.isFinite(saved.lng) && Number.isFinite(saved.lat)) {
            return saved;
          }
        } catch (_) {}
      }

      return this.config.MAP.defaultSpawn;
    },

    _maybeSavePosition: function () {
      const now = Date.now();
      if (now - this._lastSaveTime < 2500) return;

      const movedEnough =
        this._lastSavedLng === null ||
        Math.abs(this.lng - this._lastSavedLng) > 0.00005 ||
        Math.abs(this.lat - this._lastSavedLat) > 0.00005;

      if (movedEnough) {
        this._savePositionNow();
      }
    },

    _savePositionNow: function () {
      if (!this.config) return;
      this._lastSaveTime = Date.now();
      this._lastSavedLng = this.lng;
      this._lastSavedLat = this.lat;
      this._saveStorage(
        this.config.STORAGE_KEYS.lastPos,
        JSON.stringify({
          lng: Number(this.lng.toFixed(6)),
          lat: Number(this.lat.toFixed(6)),
          bearing: Math.round(this.bearing)
        })
      );
    },

    _normalizeBearing: function (deg) {
      return ((deg % 360) + 360) % 360;
    },

    _normalizeLng: function (lng) {
      if (lng > 180) return lng - 360;
      if (lng < -180) return lng + 360;
      return lng;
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

  global.HomeTurfVehicle = HomeTurfVehicle;
})(window);
