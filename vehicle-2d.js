/* =========================================================
   HomeTurf — নেত্রকোণা ২ডি যানবাহন ফিজিক্স ও কলিশন ইঞ্জিন (ধাপ ৫)
   বাইক • অটো • কার • ড্রিফ্ট • বিল্ডিং ও নদী কলিশন • সীমানা লক
   ========================================================= */

(function (global) {
  'use strict';

  const HomeTurfVehicle2D = {
    data: null,
    initialized: false,

    // ওয়ার্ল্ড পজিশন (মিটার) ও ডিরেকশন (০ = উত্তর, ৯০ = পূর্ব)
    x: 0,
    y: 0,
    headingDeg: 75,

    // বেগ ও ফিজিক্স স্টেট (মিটার/সেকেন্ড ও কিমি/ঘণ্টা)
    vx: 0,
    vy: 0,
    speedKmh: 0,
    steerDir: 0,
    isBraking: false,
    isDrifting: false,

    // সারফেস ও কলিশন ফ্ল্যাগ
    onRoad: true,
    onBridge: false,
    roadName: '',
    hitBorder: false,
    hitBuilding: false,
    hitWater: false,

    // দূরত্ব ও যানবাহন
    totalDistanceMeters: 0,
    vehicleIndex: 0,
    currentVehicle: null,

    // ড্রিফ্ট স্কিড মার্ক ও কলিশন কুলডাউন ট্র্যাকার
    _prevRearLeft: null,
    _prevRearRight: null,
    _lastCollisionSoundTime: 0,
    _lastWaterNoticeTime: 0,
    _lastSaveTime: 0,
    _lastSavedX: null,
    _lastSavedY: null,

    // কলব্যাক ও DOM রেফারেন্স
    elVehicleLabel: null,
    options: {},

    /* =========================================================
       ১. ইনিশিয়ালাইজেশন ও সেভ করা ডেটা রিস্টোর
       ========================================================= */
    init: function (options) {
      this.options = options || {};
      this.data = global.HomeTurfData;

      if (!this.data || !Array.isArray(this.data.VEHICLES) || !this.data.VEHICLES.length) {
        return false;
      }

      this.elVehicleLabel = document.getElementById('vehicle-label');

      // সেভ করা যানবাহন সেট করা
      const savedVeh =
        this.options.initialVehicleId ||
        this._readStorage(this.data.STORAGE_KEYS.vehicle) ||
        this.data.VEHICLES[0].id;
      this.setVehicle(savedVeh, true);

      // স্টার্টিং পজিশন: অপশন -> সেভ করা পজিশন -> কুড়পাড় ডিফল্ট স্পন
      const start = this._resolveInitialSpawn(this.options.initialPos);
      this.setPosition(start.x, start.y, start.headingDeg, true);

      this.initialized = true;
      return true;
    },

    /* =========================================================
       ২. যানবাহন পরিবর্তন (বাইক / অটো / কার)
       ========================================================= */
    setVehicle: function (idOrIndex, silent) {
      if (!this.data) return null;
      const list = this.data.VEHICLES;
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

      // স্পিড নতুন যানবাহনের সীমায় রাখা
      if (this.speedKmh > this.currentVehicle.maxSpeedKmh) {
        this._scaleVelocityToSpeed(this.currentVehicle.maxSpeedKmh);
      } else if (this.speedKmh < -this.currentVehicle.maxReverseKmh) {
        this._scaleVelocityToSpeed(-this.currentVehicle.maxReverseKmh);
      }

      if (this.elVehicleLabel) {
        this.elVehicleLabel.textContent = this.currentVehicle.name;
      }

      this._saveStorage(this.data.STORAGE_KEYS.vehicle, this.currentVehicle.id);

      if (!silent && typeof this.options.onVehicleChange === 'function') {
        this.options.onVehicleChange(this.currentVehicle);
      }
      return this.currentVehicle;
    },

    cycleVehicle: function () {
      if (!this.data) return null;
      const next = (this.vehicleIndex + 1) % this.data.VEHICLES.length;
      return this.setVehicle(next, false);
    },

    getVehicle: function () {
      return this.currentVehicle;
    },

    /* =========================================================
       ৩. ৬০ FPS ২ডি ড্রাইভিং ফিজিক্স, ড্রিফ্ট ও আসল কলিশন
       ========================================================= */
    update: function (dtSeconds, input) {
      if (!this.initialized || !this.currentVehicle || !this.data) {
        return this.getState();
      }

      const dt = Math.min(Math.max(dtSeconds || 0, 0), 0.055);
      if (dt <= 0) return this.getState();

      const inp = input || {};
      const gas = Boolean(inp.gas);
      const brake = Boolean(inp.brake);
      const left = Boolean(inp.left);
      const right = Boolean(inp.right);
      const handbrake = Boolean(inp.handbrake);

      const v = this.currentVehicle;
      const steerInput = (right ? 1 : 0) - (left ? 1 : 0);
      this.steerDir = steerInput;

      // ১. বর্তমান পজিশনের সারফেস চেক (রাস্তা, ব্রিজ নাকি অফ-রোড)
      const surface = this.data.sampleSurface(this.x, this.y);
      this.onRoad = surface.onRoad;
      this.onBridge = surface.onBridge;
      this.roadName = surface.roadName || '';

      // গাড়ির সামনের ও ডান দিকের ইউনিট ভেক্টর (heading 0 = উত্তর -> (0, -1))
      let rad = (this.headingDeg * Math.PI) / 180;
      let fwdX = Math.sin(rad);
      let fwdY = -Math.cos(rad);
      let rightX = Math.cos(rad);
      let rightY = Math.sin(rad);

      // বর্তমান ভেলোসিটিকে ফরওয়ার্ড ও ল্যাটারাল (পাশের) অংশে ভাগ করা
      let forwardMs = this.vx * fwdX + this.vy * fwdY;
      let lateralMs = this.vx * rightX + this.vy * rightY;
      let forwardKmh = forwardMs * 3.6;

      // রাস্তার বাইরে (অফ-রোড) গেলে সর্বোচ্চ স্পিড কিছুটা কমে ও ঘর্ষণ বাড়ে
      const surfaceMaxSpeed = this.onRoad ? v.maxSpeedKmh : v.maxSpeedKmh * 0.64;
      const activeDrag = this.onRoad ? v.drag : (v.offroadDrag || v.drag * 1.9);

      // ২. অ্যাক্সিলারেশন, ব্রেক, রিভার্স ও হ্যান্ডব্রেক ড্রিফ্ট
      let brakingOn = false;
      let driftingNow = false;

      if (handbrake && Math.abs(forwardKmh) > 10) {
        driftingNow = true;
        brakingOn = true;
        // ড্রিফ্টের সময় ধীরে স্পিড কমবে যাতে সুন্দর পাওয়ার-স্লাইড হয়
        const driftDecel = v.brake * 0.42 * dt;
        if (forwardKmh > 0) forwardKmh = Math.max(0, forwardKmh - driftDecel);
        else forwardKmh = Math.min(0, forwardKmh + driftDecel);
      } else if (gas && !brake) {
        if (forwardKmh < -0.8) {
          forwardKmh = Math.min(0, forwardKmh + v.brake * dt);
          brakingOn = true;
        } else {
          const ratio = Math.max(0, forwardKmh / Math.max(1, surfaceMaxSpeed));
          const torque = Math.max(0.22, 1 - 0.4 * ratio * ratio);
          forwardKmh += v.accel * torque * dt;
          if (forwardKmh > surfaceMaxSpeed) {
            // অফ-রোডে নামলে হঠাৎ ঝাঁকি না খেয়ে মসৃণভাবে স্পিড নেমে আসবে
            forwardKmh = Math.max(surfaceMaxSpeed, forwardKmh - activeDrag * 1.4 * dt);
          }
        }
      } else if (brake && !gas) {
        brakingOn = true;
        if (forwardKmh > 0.9) {
          forwardKmh = Math.max(0, forwardKmh - v.brake * dt);
        } else {
          forwardKmh = Math.max(-v.maxReverseKmh, forwardKmh - v.accel * 0.62 * dt);
        }
      } else if (gas && brake) {
        brakingOn = true;
        const hardStop = v.brake * 1.15 * dt;
        if (forwardKmh > 0) forwardKmh = Math.max(0, forwardKmh - hardStop);
        else forwardKmh = Math.min(0, forwardKmh + hardStop);
      } else {
        // স্বাভাবিক কোস্টিং (বাতাস ও টায়ারের ঘর্ষণ)
        const dragForce = (activeDrag + Math.abs(forwardKmh) * 0.12) * dt;
        if (forwardKmh > 0) forwardKmh = Math.max(0, forwardKmh - dragForce);
        else if (forwardKmh < 0) forwardKmh = Math.min(0, forwardKmh + dragForce);
        if (Math.abs(forwardKmh) < 0.25) forwardKmh = 0;
      }

      // হ্যান্ডব্রেক দাঁড়ানো অবস্থায় চাপলে দ্রুত থামাবে
      if (handbrake && !driftingNow) {
        brakingOn = true;
        const stopForce = v.brake * 1.1 * dt;
        if (forwardKmh > 0) forwardKmh = Math.max(0, forwardKmh - stopForce);
        else forwardKmh = Math.min(0, forwardKmh + stopForce);
      }

      this.isBraking = brakingOn;

      // ৩. স্টিয়ারিং ও মোড় ঘোরা
      const absKmh = Math.abs(forwardKmh);
      if (steerInput !== 0) {
        if (absKmh >= 0.45) {
          const lowBoost = Math.min(1, absKmh / 14);
          const highDamp = 1 - Math.min(0.42, (absKmh / v.maxSpeedKmh) * 0.42);
          const driftBonus = driftingNow ? (v.driftTurnBonus || 1.35) : 1.0;
          const revSign = forwardKmh < -0.4 ? -1 : 1;
          const turnDeg =
            steerInput * revSign * v.turnRate * driftBonus * (0.48 + 0.52 * lowBoost) * highDamp * dt;
          this.headingDeg = this._normalizeDeg(this.headingDeg + turnDeg);
        } else if (v.id === 'bike' || v.id === 'auto') {
          // বাইক ও অটো দাঁড়ানো অবস্থাতেও কুড়পাড়ের সরু গলিতে সহজে ঘোরানো যাবে
          this.headingDeg = this._normalizeDeg(this.headingDeg + steerInput * v.turnRate * 0.4 * dt);
        }
      }

      // নতুন হেডিং অনুযায়ী ভেক্টর আপডেট এবং ল্যাটারাল গ্রিপ (ড্রিফ্ট ফিজিক্স)
      rad = (this.headingDeg * Math.PI) / 180;
      fwdX = Math.sin(rad);
      fwdY = -Math.cos(rad);
      rightX = Math.cos(rad);
      rightY = Math.sin(rad);

      // ড্রিফ্ট করলে পাশে স্লাইড থাকবে, না করলে টায়ার রাস্তা আঁকড়ে ধরবে
      const lateralGrip = driftingNow ? 2.4 : (this.onRoad ? 11.5 : 6.5);
      const newForwardMs = forwardKmh / 3.6;

      // বর্তমান ভেলোসিটি থেকে নতুন হেডিংয়ে প্রজেকশন (ড্রিফ্টের অনুভূতির জন্য)
      const oldLateralMs = this.vx * rightX + this.vy * rightY;
      const lateralDecay = Math.exp(-lateralGrip * dt);
      lateralMs = oldLateralMs * lateralDecay;

      if (Math.abs(lateralMs) < 0.04) lateralMs = 0;
      if (Math.abs(lateralMs) > 2.2 && absKmh > 16) {
        driftingNow = true;
      }
      this.isDrifting = driftingNow;

      this.vx = fwdX * newForwardMs + rightX * lateralMs;
      this.vy = fwdY * newForwardMs + rightY * lateralMs;

      // ৪. সাব-স্টেপড পজিশন আপডেট + বিল্ডিং, নদী ও সীমানা কলিশন
      this.hitBorder = false;
      this.hitBuilding = false;
      this.hitWater = false;

      const stepSpeedMs = Math.hypot(this.vx, this.vy);
      const subSteps = stepSpeedMs * dt > 1.2 ? 2 : 1;
      const subDt = dt / subSteps;

      for (let s = 0; s < subSteps; s++) {
        const prevX = this.x;
        const prevY = this.y;
        let nx = prevX + this.vx * subDt;
        let ny = prevY + this.vy * subDt;

        // ক. নেত্রকোণা শহরের কঠোর সীমানা লক
        const clamped = this.data.geo.clampToPlayBounds(nx, ny);
        if (clamped.hitBorder) {
          this.hitBorder = true;
          if (clamped.x !== nx) this.vx *= -0.18;
          if (clamped.y !== ny) this.vy *= -0.18;
          nx = clamped.x;
          ny = clamped.y;
        }

        // খ. আসল বাড়িঘরের দেয়ালে ধাক্কা লাগা (Circle vs Polygon + Smooth Wall Slide)
        const bRes = this._resolveBuildingCollisions(nx, ny, v.radiusM || 1.4, surface.nearbyBuildings);
        if (bRes.collided) {
          this.hitBuilding = true;
          nx = bRes.x;
          ny = bRes.y;

          // দেয়ালের ভেতরের দিকের গতি কেটে দিয়ে পাশ দিয়ে স্লাইড করানো
          const vn = this.vx * bRes.nx + this.vy * bRes.ny;
          if (vn < 0) {
            const impactKmh = Math.abs(vn) * 3.6;
            this.vx -= (1.15 * vn) * bRes.nx;
            this.vy -= (1.15 * vn) * bRes.ny;
            this.vx *= 0.84;
            this.vy *= 0.84;
            if (impactKmh > 14) {
              this._emitCollision('building', impactKmh);
            }
          }
        }

        // গ. মগড়া নদী ও পুকুরে গাড়ি নামা আটকানো (শুধু ব্রিজ দিয়ে পার হওয়া যাবে)
        const nextSurf = this.data.sampleSurface(nx, ny);
        if (nextSurf.inWater) {
          this.hitWater = true;
          const impactKmh = Math.hypot(this.vx, this.vy) * 3.6;
          // শুধু X অথবা শুধু Y মুভ করে পাড় বরাবর স্লাইড করার চেষ্টা
          const tryX = this.data.sampleSurface(nx, prevY);
          const tryY = this.data.sampleSurface(prevX, ny);
          if (!tryX.inWater) {
            ny = prevY;
            this.vy *= -0.2;
            this.vx *= 0.68;
          } else if (!tryY.inWater) {
            nx = prevX;
            this.vx *= -0.2;
            this.vy *= 0.68;
          } else {
            nx = prevX;
            ny = prevY;
            this.vx *= -0.25;
            this.vy *= -0.25;
          }
          if (impactKmh > 10) {
            this._emitCollision('water', impactKmh);
          }
        }

        // ফাইনাল বর্ডার ক্ল্যাম্প (কলিশন পুশ যেন সীমানার বাইরে না পাঠায়)
        const finalPos = this.data.geo.clampToPlayBounds(nx, ny);
        const movedDist = Math.hypot(finalPos.x - prevX, finalPos.y - prevY);
        this.x = finalPos.x;
        this.y = finalPos.y;
        this.totalDistanceMeters += movedDist;
      }

      // আপডেটেড ফরওয়ার্ড স্পিড হিসাব
      this.speedKmh = (this.vx * fwdX + this.vy * fwdY) * 3.6;
      if (Math.abs(this.speedKmh) < 0.2 && !gas && !brake) {
        this.speedKmh = 0;
        if (Math.hypot(this.vx, this.vy) < 0.08) {
          this.vx = 0;
          this.vy = 0;
        }
      }

      // ৫. ড্রিফ্ট বা হার্ড ব্রেকের সময় রাস্তায় টায়ারের দাগ (Skid Marks)
      this._updateSkidMarks(rad, v, driftingNow || (brakingOn && Math.abs(this.speedKmh) > 36));

      // ৬. থ্রটলড পজিশন অটো-সেভ
      this._maybeSavePosition();

      return this.getState();
    },

    /* ---------- বিল্ডিং কলিশন রিজলভার (Smooth Wall Sliding) ---------- */
    _resolveBuildingCollisions: function (px, py, radius, nearbyBuildings) {
      let x = px;
      let y = py;
      let collided = false;
      let totalNx = 0;
      let totalNy = 0;

      // প্রয়োজনে কাছাকাছি বিল্ডিং না থাকলে গ্রিড থেকে রি-কোয়েরি
      const list =
        nearbyBuildings && nearbyBuildings.length
          ? nearbyBuildings
          : this.data.queryNearPoint(x, y, radius + 14).buildings;

      if (!list || !list.length) {
        return { collided: false, x: x, y: y, nx: 0, ny: 0 };
      }

      const geo = this.data.geo;
      const rSq = radius * radius;

      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        const bb = b.bbox;
        if (!bb) continue;
        if (x + radius < bb[0] || x - radius > bb[2] || y + radius < bb[1] || y - radius > bb[3]) {
          continue;
        }

        const pts = b.pts;
        if (!pts || pts.length < 3) continue;

        const inside = geo.pointInPolygon(x, y, pts);
        let minEdgeDistSq = Infinity;
        let closestX = x;
        let closestY = y;

        for (let k = 0; k < pts.length; k++) {
          const a = pts[k];
          const c = pts[(k + 1) % pts.length];
          if (a[0] === c[0] && a[1] === c[1]) continue;
          const hit = geo.distPointToSegmentSq(x, y, a[0], a[1], c[0], c[1]);
          if (hit.distSq < minEdgeDistSq) {
            minEdgeDistSq = hit.distSq;
            closestX = hit.cx;
            closestY = hit.cy;
          }
        }

        if (inside || minEdgeDistSq < rSq) {
          collided = true;
          const dist = Math.sqrt(minEdgeDistSq);
          let nx = 0;
          let ny = 0;
          let push = 0;

          if (inside) {
            // ভেতরে ঢুকে পড়লে নিকটতম দেয়ালের বাইরের দিকে ঠেলে বের করা
            if (dist > 0.001) {
              nx = (closestX - x) / dist;
              ny = (closestY - y) / dist;
              push = dist + radius + 0.15;
            } else {
              // একদম কেন্দ্রে থাকলে সেন্টার থেকে বাইরের দিকে
              const dx = x - (b.cx || closestX);
              const dy = y - (b.cy || closestY);
              const len = Math.hypot(dx, dy) || 1;
              nx = dx / len;
              ny = dy / len;
              push = radius + 0.8;
            }
          } else {
            // দেয়ালের গায়ে ধাক্কা লাগলে বাইরের দিকে সরিয়ে দেওয়া
            if (dist > 0.001) {
              nx = (x - closestX) / dist;
              ny = (y - closestY) / dist;
              push = radius - dist + 0.04;
            } else {
              nx = 0;
              ny = -1;
              push = radius;
            }
          }

          x += nx * push;
          y += ny * push;
          totalNx += nx;
          totalNy += ny;
        }
      }

      if (collided) {
        const nLen = Math.hypot(totalNx, totalNy) || 1;
        return { collided: true, x: x, y: y, nx: totalNx / nLen, ny: totalNy / nLen };
      }
      return { collided: false, x: x, y: y, nx: 0, ny: 0 };
    },

    _emitCollision: function (type, impactSpeedKmh) {
      const now = Date.now();
      if (type === 'water') {
        if (now - this._lastWaterNoticeTime < 900) return;
        this._lastWaterNoticeTime = now;
      } else {
        if (now - this._lastCollisionSoundTime < 220) return;
        this._lastCollisionSoundTime = now;
      }

      if (typeof this.options.onCollision === 'function') {
        this.options.onCollision({ type: type, impactSpeedKmh: impactSpeedKmh });
      }
    },

    _updateSkidMarks: function (rad, v, active) {
      if (!active || typeof this.options.onSkidMark !== 'function') {
        this._prevRearLeft = null;
        this._prevRearRight = null;
        return;
      }

      const fwdX = Math.sin(rad);
      const fwdY = -Math.cos(rad);
      const rightX = Math.cos(rad);
      const rightY = Math.sin(rad);

      const rearOff = (v.lengthM || 3.4) * 0.36;
      const halfTrack = v.id === 'bike' ? 0 : (v.widthM || 1.8) * 0.34;

      const rlx = this.x - fwdX * rearOff - rightX * halfTrack;
      const rly = this.y - fwdY * rearOff - rightY * halfTrack;
      const rrx = this.x - fwdX * rearOff + rightX * halfTrack;
      const rry = this.y - fwdY * rearOff + rightY * halfTrack;

      if (this._prevRearLeft) {
        const jumpSq = (rlx - this._prevRearLeft[0]) * (rlx - this._prevRearLeft[0]) +
                       (rly - this._prevRearLeft[1]) * (rly - this._prevRearLeft[1]);
        if (jumpSq > 0.08 && jumpSq < 36) {
          this.options.onSkidMark(this._prevRearLeft[0], this._prevRearLeft[1], rlx, rly);
          if (halfTrack > 0 && this._prevRearRight) {
            this.options.onSkidMark(this._prevRearRight[0], this._prevRearRight[1], rrx, rry);
          }
        }
      }

      this._prevRearLeft = [rlx, rly];
      this._prevRearRight = [rrx, rry];
    },

    /* =========================================================
       ৪. নিরাপদ পজিশন সেট (টেলিপোর্ট), স্টপ ও স্টেট রিডআউট
       ========================================================= */
    setPosition: function (x, y, headingDeg, snapToRoad) {
      if (!this.data || !Number.isFinite(x) || !Number.isFinite(y)) return;

      let tx = x;
      let ty = y;
      let th = typeof headingDeg === 'number' && Number.isFinite(headingDeg) ? headingDeg : this.headingDeg;

      // শহরের সীমানার ভেতর রাখা
      const clamped = this.data.geo.clampToPlayBounds(tx, ty);
      tx = clamped.x;
      ty = clamped.y;

      // নিরাপদ রাস্তায় স্ন্যাপ (যাতে টেলিপোর্ট করলে বাড়ি বা মগড়া নদীতে না পড়ে)
      if (snapToRoad) {
        const surf = this.data.sampleSurface(tx, ty);
        const insideBld = this._isInsideAnyBuilding(tx, ty, surf.nearbyBuildings);
        if (surf.inWater || insideBld || !surf.onRoad) {
          const snap = this.data.findNearestRoadPoint(tx, ty, 180);
          if (snap) {
            tx = snap.x;
            ty = snap.y;
            if (typeof headingDeg !== 'number') {
              th = snap.headingDeg;
            }
          }
        }
      }

      this.x = tx;
      this.y = ty;
      this.headingDeg = this._normalizeDeg(th);
      this.stop();
      this._savePositionNow();
    },

    _isInsideAnyBuilding: function (x, y, buildings) {
      if (!buildings || !buildings.length) return false;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const bb = b.bbox;
        if (!bb || x < bb[0] || x > bb[2] || y < bb[1] || y > bb[3]) continue;
        if (this.data.geo.pointInPolygon(x, y, b.pts)) return true;
      }
      return false;
    },

    stop: function () {
      this.vx = 0;
      this.vy = 0;
      this.speedKmh = 0;
      this.steerDir = 0;
      this.isBraking = false;
      this.isDrifting = false;
      this._prevRearLeft = null;
      this._prevRearRight = null;
    },

    getGear: function () {
      if (this.speedKmh < -0.7) return 'R';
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
        x: this.x,
        y: this.y,
        headingDeg: this.headingDeg,
        speedKmh: this.speedKmh,
        absSpeedKmh: Math.abs(this.speedKmh),
        gear: this.getGear(),
        vehicle: this.currentVehicle,
        isBraking: this.isBraking,
        isDrifting: this.isDrifting,
        steerDir: this.steerDir,
        onRoad: this.onRoad,
        onBridge: this.onBridge,
        roadName: this.roadName,
        hitBorder: this.hitBorder,
        hitBuilding: this.hitBuilding,
        hitWater: this.hitWater,
        totalDistanceMeters: this.totalDistanceMeters
      };
    },

    /* =========================================================
       ৫. অভ্যন্তরীণ হেল্পার ও স্টোরেজ
       ========================================================= */
    _resolveInitialSpawn: function (overridePos) {
      if (overridePos && Number.isFinite(overridePos.x) && Number.isFinite(overridePos.y)) {
        return overridePos;
      }

      const raw = this._readStorage(this.data.STORAGE_KEYS.lastPos);
      if (raw) {
        try {
          const saved = JSON.parse(raw);
          const b = this.data.BOUNDS;
          if (
            saved &&
            Number.isFinite(saved.x) &&
            Number.isFinite(saved.y) &&
            saved.x >= b.playMinX &&
            saved.x <= b.playMaxX &&
            saved.y >= b.playMinY &&
            saved.y <= b.playMaxY
          ) {
            return saved;
          }
        } catch (_) {}
      }

      return this.data.getDefaultSpawn();
    },

    _scaleVelocityToSpeed: function (targetKmh) {
      const rad = (this.headingDeg * Math.PI) / 180;
      const ms = targetKmh / 3.6;
      this.vx = Math.sin(rad) * ms;
      this.vy = -Math.cos(rad) * ms;
      this.speedKmh = targetKmh;
    },

    _maybeSavePosition: function () {
      const now = Date.now();
      if (now - this._lastSaveTime < 2500) return;
      if (
        this._lastSavedX === null ||
        Math.hypot(this.x - this._lastSavedX, this.y - this._lastSavedY) > 6
      ) {
        this._savePositionNow();
      }
    },

    _savePositionNow: function () {
      if (!this.data) return;
      this._lastSaveTime = Date.now();
      this._lastSavedX = this.x;
      this._lastSavedY = this.y;
      this._saveStorage(
        this.data.STORAGE_KEYS.lastPos,
        JSON.stringify({
          x: Math.round(this.x * 10) / 10,
          y: Math.round(this.y * 10) / 10,
          headingDeg: Math.round(this.headingDeg)
        })
      );
    },

    _normalizeDeg: function (deg) {
      return ((deg % 360) + 360) % 360;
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

  global.HomeTurfVehicle2D = HomeTurfVehicle2D;
})(window);
