/* =========================================================
   HomeTurf — নেত্রকোণা ২ডি স্ট্রিট রেন্ডারার ও মিনিম্যাপ (ধাপ ৪)
   জিরো-ল্যাগ HTML5 Canvas • ২.৫ডি ছায়াসহ ভবন • GTA রাডার ও ফুল ম্যাপ
   ========================================================= */

(function (global) {
  'use strict';

  const MAX_DPR = 2;
  const MAX_SKID_MARKS = 160;
  const CACHE_WIDTH = 1400; // পুরো নেত্রকোণার অফস্ক্রিন ম্যাপ ক্যাশ রেজোলিউশন

  const HomeTurfRenderer = {
    data: null,
    themeId: 'night',
    theme: null,

    // ক্যানভাস ও কনটেক্সট
    mainCanvas: null,
    mainCtx: null,
    miniCanvas: null,
    miniCtx: null,
    fullCanvas: null,
    fullCtx: null,

    // অফস্ক্রিন স্ট্যাটিক ম্যাপ ক্যাশ (৬০ FPS মিনিম্যাপ ও ফুল ম্যাপের জন্য)
    mapCacheCanvas: null,
    mapCacheScale: 1,

    // ভিউপোর্ট মাপ (CSS পিক্সেলে)
    viewW: 800,
    viewH: 400,
    dpr: 1,

    // স্মার্ট GTA ক্যামেরা স্টেট (Look-Ahead + Dynamic Zoom + Shake)
    cam: {
      x: 0,
      y: 0,
      zoom: 6.2, // পিক্সেল প্রতি মিটার (ক্লোজ-আপ স্ট্রিট ভিউ)
      initialized: false,
      shakeTime: 0,
      shakeIntensity: 0
    },

    // ফুল ম্যাপ ট্রান্সফর্ম (ট্যাপ -> ওয়ার্ল্ড কোঅর্ডিনেট রূপান্তরের জন্য)
    fullMapTransform: {
      scale: 0.2,
      offsetX: 0,
      offsetY: 0,
      cssW: 400,
      cssH: 300
    },

    // হোম, GPS লাইন ও ভিজ্যুয়াল ইফেক্টস
    homeLocation: null,
    gpsActive: false,
    gpsRoutePts: null,
    skidMarks: [],
    hornPulses: [],
    _miniFrameCounter: 0,
    _resizeBound: false,

    /* =========================================================
       ১. ইনিশিয়ালাইজেশন ও ক্যানভাস রিসাইজ
       ========================================================= */
    init: function (options) {
      const opts = options || {};
      this.data = global.HomeTurfData;
      if (!this.data) return false;

      this.mainCanvas = document.getElementById(opts.mainCanvasId || 'game-canvas');
      this.miniCanvas = document.getElementById(opts.miniCanvasId || 'minimap-canvas');
      this.fullCanvas = document.getElementById(opts.fullCanvasId || 'fullmap-canvas');

      if (!this.mainCanvas) return false;
      this.mainCtx = this.mainCanvas.getContext('2d', { alpha: false });
      this.miniCtx = this.miniCanvas ? this.miniCanvas.getContext('2d') : null;
      this.fullCtx = this.fullCanvas ? this.fullCanvas.getContext('2d') : null;

      this.setTheme(opts.themeId || 'night', true);
      this.resize();

      if (!this._resizeBound) {
        this._resizeBound = true;
        const self = this;
        global.addEventListener('resize', function () {
          self.resize();
        });
        global.addEventListener('orientationchange', function () {
          setTimeout(function () { self.resize(); }, 180);
        });
      }

      return true;
    },

    resize: function () {
      this.dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);

      if (this.mainCanvas) {
        const w = Math.max(300, global.innerWidth || 800);
        const h = Math.max(240, global.innerHeight || 400);
        this.viewW = w;
        this.viewH = h;
        this.mainCanvas.width = Math.round(w * this.dpr);
        this.mainCanvas.height = Math.round(h * this.dpr);
      }

      if (this.miniCanvas) {
        const rect = this.miniCanvas.getBoundingClientRect();
        const mw = Math.max(84, Math.round(rect.width || 118));
        const mh = Math.max(84, Math.round(rect.height || 118));
        this.miniCanvas.width = Math.round(mw * this.dpr);
        this.miniCanvas.height = Math.round(mh * this.dpr);
      }

      this.resizeFullMap();
    },

    resizeFullMap: function () {
      if (!this.fullCanvas) return;
      const rect = this.fullCanvas.getBoundingClientRect();
      if (rect.width < 40 || rect.height < 40) return;
      const dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
      this.fullCanvas.width = Math.round(rect.width * dpr);
      this.fullCanvas.height = Math.round(rect.height * dpr);
      this.fullMapTransform.cssW = rect.width;
      this.fullMapTransform.cssH = rect.height;
    },

    /* =========================================================
       ২. থিম, হোম, GPS ও ইফেক্টস কন্ট্রোল
       ========================================================= */
    setTheme: function (themeId, skipCache) {
      if (!this.data) return 'night';
      const target = themeId === 'day' ? 'day' : 'night';
      this.themeId = target;
      this.theme = this.data.THEMES[target] || this.data.THEMES.night;

      if (document.body) {
        document.body.classList.remove('theme-night', 'theme-day');
        document.body.classList.add(target === 'day' ? 'theme-day' : 'theme-night');
      }

      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', target === 'day' ? '#cfd9e4' : '#0b101b');
      }

      if (!skipCache && this.data.world) {
        this.rebuildMapCache();
      }
      return target;
    },

    getTheme: function () {
      return this.themeId;
    },

    setHomeLocation: function (homeObj) {
      this.homeLocation = homeObj || null;
    },

    setGpsRoute: function (worldPts, active) {
      this.gpsRoutePts = Array.isArray(worldPts) && worldPts.length >= 2 ? worldPts : null;
      this.gpsActive = Boolean(active);
    },

    snapCameraTo: function (x, y) {
      this.cam.x = x;
      this.cam.y = y;
      this.cam.initialized = true;
    },

    addShake: function (intensity) {
      this.cam.shakeIntensity = Math.min(12, Math.max(this.cam.shakeIntensity, intensity || 4));
      this.cam.shakeTime = Math.max(this.cam.shakeTime, 0.24);
    },

    addSkidMark: function (x1, y1, x2, y2) {
      this.skidMarks.push({ x1: x1, y1: y1, x2: x2, y2: y2, alpha: 0.45 });
      if (this.skidMarks.length > MAX_SKID_MARKS) {
        this.skidMarks.shift();
      }
    },

    triggerHornPulse: function (x, y) {
      this.hornPulses.push({ x: x, y: y, r: 3, maxR: 28, alpha: 0.9 });
      if (this.hornPulses.length > 6) {
        this.hornPulses.shift();
      }
    },

    getCameraState: function () {
      return { x: this.cam.x, y: this.cam.y, zoom: this.cam.zoom };
    },

    /* =========================================================
       ৩. অফস্ক্রিন সিটি ম্যাপ ক্যাশ (একবার তৈরি হলেই মিনিম্যাপ ৬০ FPS)
       ========================================================= */
    rebuildMapCache: function () {
      if (!this.data || !this.data.world) return;
      const world = this.data.world;
      const b = this.data.BOUNDS;
      const t = this.theme || this.data.THEMES.night;

      const scale = CACHE_WIDTH / b.width;
      const cacheW = Math.round(b.width * scale);
      const cacheH = Math.round(b.height * scale);

      if (!this.mapCacheCanvas) {
        this.mapCacheCanvas = document.createElement('canvas');
      }
      this.mapCacheCanvas.width = cacheW;
      this.mapCacheCanvas.height = cacheH;
      this.mapCacheScale = scale;

      const ctx = this.mapCacheCanvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.fillStyle = t.outsideBorder;
      ctx.fillRect(0, 0, cacheW, cacheH);

      ctx.scale(scale, scale);

      // খেলার মূল নেত্রকোণা এলাকা
      ctx.fillStyle = t.minimapBg;
      ctx.fillRect(b.playMinX, b.playMinY, b.playMaxX - b.playMinX, b.playMaxY - b.playMinY);

      // ১. পার্ক ও স্টেডিয়াম
      ctx.fillStyle = t.park;
      for (let i = 0; i < world.parks.length; i++) {
        this._tracePath(ctx, world.parks[i].pts, true);
        ctx.fill();
      }

      // ২. মগড়া নদী ও পুকুর
      for (let i = 0; i < world.waters.length; i++) {
        const w = world.waters[i];
        if (w.isPolygon) {
          this._tracePath(ctx, w.pts, true);
          ctx.fillStyle = t.water;
          ctx.fill();
        } else {
          this._tracePath(ctx, w.pts, false);
          ctx.strokeStyle = t.water;
          ctx.lineWidth = Math.max(10, w.width || 24);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        }
      }

      // ৩. বাড়িঘর (হালকা ব্লক আকারে যাতে কুড়পাড় ও বাজারের ঘনত্ব বোঝা যায়)
      ctx.fillStyle = this.themeId === 'night' ? 'rgba(71, 95, 130, 0.36)' : 'rgba(120, 132, 148, 0.35)';
      for (let i = 0; i < world.buildings.length; i++) {
        const bld = world.buildings[i];
        this._tracePath(ctx, bld.pts, true);
        ctx.fill();
      }

      // ৪. রেললাইন
      ctx.strokeStyle = t.railTrack;
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 6]);
      for (let i = 0; i < world.rails.length; i++) {
        this._tracePath(ctx, world.rails[i].pts, false);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // ৫. রাস্তা ও ব্রিজ
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < world.roads.length; i++) {
        const r = world.roads[i];
        this._tracePath(ctx, r.pts, false);
        const isMajor = r.cls === 'primary' || r.cls === 'secondary';
        ctx.strokeStyle = isMajor ? t.roadLineMain : (this.themeId === 'night' ? '#475976' : '#64748b');
        ctx.lineWidth = Math.max(4.5, r.width * (isMajor ? 1.15 : 0.85));
        ctx.stroke();
      }

      // ৬. নেত্রকোণা শহরের সীমানা বর্ডার
      ctx.strokeStyle = t.borderStripeA;
      ctx.lineWidth = 8;
      ctx.setLineDash([28, 18]);
      ctx.strokeRect(b.playMinX, b.playMinY, b.playMaxX - b.playMinX, b.playMaxY - b.playMinY);
      ctx.setLineDash([]);

      ctx.restore();
    },

    /* =========================================================
       ৪. ৬০ FPS মূল গেম ফ্রেম রেন্ডারিং (ক্লোজ-আপ ২ডি স্ট্রিট ভিউ)
       ========================================================= */
    renderFrame: function (dt, playerState, timeMs) {
      if (!this.mainCtx || !this.data || !this.data.world || !playerState) return;

      const ctx = this.mainCtx;
      const t = this.theme || this.data.THEMES.night;
      const nowMs = timeMs || performance.now();

      // ১. স্মার্ট ক্যামেরা আপডেট (Look-Ahead + স্পিড অনুযায়ী জুম)
      this._updateCamera(dt, playerState);

      // ২. ক্যামেরা শেক (দেয়ালে ধাক্কা লাগলে)
      let shakeX = 0;
      let shakeY = 0;
      if (this.cam.shakeTime > 0) {
        this.cam.shakeTime = Math.max(0, this.cam.shakeTime - dt);
        const power = this.cam.shakeIntensity * (this.cam.shakeTime / 0.24);
        shakeX = (Math.random() - 0.5) * 2 * power;
        shakeY = (Math.random() - 0.5) * 2 * power;
        if (this.cam.shakeTime <= 0) this.cam.shakeIntensity = 0;
      }

      const dpr = this.dpr;
      const w = this.viewW;
      const h = this.viewH;
      const zoom = this.cam.zoom;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // ব্যাকগ্রাউন্ড গ্রাউন্ড
      ctx.fillStyle = t.ground;
      ctx.fillRect(0, 0, w, h);

      // ওয়ার্ল্ড স্পেসে প্রবেশ
      ctx.save();
      ctx.translate(w * 0.5 + shakeX, h * 0.5 + shakeY);
      ctx.scale(zoom, zoom);
      ctx.translate(-this.cam.x, -this.cam.y);

      // ভিউপোর্ট বাউন্ডিং বক্স (শুধু দৃশ্যমান অংশটুকুই রেন্ডার হবে)
      const halfW = (w * 0.5) / zoom + 36;
      const halfH = (h * 0.5) / zoom + 36;
      const minX = this.cam.x - halfW;
      const maxX = this.cam.x + halfW;
      const minY = this.cam.y - halfH;
      const maxY = this.cam.y + halfH;

      const visible = this.data.queryViewport(minX, minY, maxX, maxY);

      // ধাপ ক: শহরের সীমানার বাইরের অংশ ও ব্যারিকেড
      this._drawCityBorder(ctx, t, minX, minY, maxX, maxY);

      // ধাপ খ: পার্ক, মাঠ ও স্টেডিয়াম
      this._drawParks(ctx, t, visible.parks);

      // ধাপ গ: মগড়া নদী ও পুকুর (হালকা স্রোতের অ্যানিমেশনসহ)
      this._drawWaters(ctx, t, visible.waters, nowMs);

      // ধাপ ঘ: রেললাইন (সাতপাই ও কোর্ট স্টেশন)
      this._drawRails(ctx, t, visible.rails);

      // ধাপ ঙ: সাধারণ রাস্তা (নন-ব্রিজ)
      this._drawRoads(ctx, t, visible.roads, false);

      // ধাপ চ: ব্রিজ (মগড়া নদীর ওপরে ভাসমান দেখাবে)
      this._drawRoads(ctx, t, visible.roads, true);

      // ধাপ ছ: ড্রিফ্ট / ব্রেক টায়ারের দাগ
      this._drawSkidMarks(ctx, dt);

      // ধাপ জ: হোম GPS গাইড লাইন ও "আমার বাসা" মার্কার
      this._drawHomeAndGps(ctx, t, playerState, nowMs);

      // ধাপ ঝ: হর্ন সাউন্ড ওয়েভ রিং
      this._drawHornPulses(ctx, dt);

      // ধাপ ঞ: প্লেয়ারের যানবাহন (বাইক / অটো / কার + হেডলাইট)
      this._drawPlayerVehicle(ctx, playerState);

      // ধাপ ট: ২.৫ডি ছায়া ও উচ্চতাসহ নেত্রকোণার বাড়িঘর (রাস্তা ও গাড়ির পাশে স্পষ্ট ডেপথ)
      this._drawBuildings(ctx, t, visible.buildings);

      // ধাপ ঠ: চেনা এলাকার বাংলা লেবেল ও রাস্তার নাম
      this._drawWorldLabels(ctx, t, minX, minY, maxX, maxY, visible.roads);

      ctx.restore(); // ওয়ার্ল্ড স্পেস শেষ

      // হালকা রাতের সিনেম্যাটিক ভিনিয়েট
      if (this.themeId === 'night') {
        const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.25, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
        grad.addColorStop(0, 'rgba(6, 10, 20, 0)');
        grad.addColorStop(1, 'rgba(4, 8, 18, 0.42)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();

      // GTA রাডার মিনিম্যাপ আপডেট (প্রতি ২ ফ্রেমে একবার — ৩০ FPS মিনিম্যাপ, শূন্য ল্যাগ)
      this._miniFrameCounter = (this._miniFrameCounter + 1) % 2;
      if (this._miniFrameCounter === 0) {
        this._renderMinimap(playerState, nowMs);
      }
    },

    _updateCamera: function (dt, p) {
      // মোবাইল স্ক্রিনের মাপ অনুযায়ী আদর্শ স্ট্রিট জুম
      const baseScale = Math.min(this.viewW, this.viewH) < 430 ? 5.6 : 6.4;
      const absSpeed = Math.abs(p.speedKmh || 0);
      const speedFactor = Math.min(1, absSpeed / 95);

      // স্পিড বাড়লে GTA 2-এর মতো স্মুথ জুম-আউট
      const targetZoom = baseScale - speedFactor * 1.85;

      // গাড়ি যেদিকে যাচ্ছে ক্যামেরা সেদিকে একটু এগিয়ে থাকবে (Look-Ahead)
      const rad = ((p.headingDeg || 0) * Math.PI) / 180;
      const lookDist = (p.speedKmh >= -0.5 ? 1 : -0.45) * (6 + speedFactor * 20);
      const targetX = p.x + Math.sin(rad) * lookDist;
      const targetY = p.y - Math.cos(rad) * lookDist;

      if (!this.cam.initialized) {
        this.cam.x = targetX;
        this.cam.y = targetY;
        this.cam.zoom = targetZoom;
        this.cam.initialized = true;
        return;
      }

      const posSmooth = 1 - Math.exp(-7.5 * Math.min(dt, 0.055));
      const zoomSmooth = 1 - Math.exp(-3.2 * Math.min(dt, 0.055));

      this.cam.x += (targetX - this.cam.x) * posSmooth;
      this.cam.y += (targetY - this.cam.y) * posSmooth;
      this.cam.zoom += (targetZoom - this.cam.zoom) * zoomSmooth;
    },

    /* ---------- শহরের সীমানা ও লাল-সাদা ব্যারিকেড ---------- */
    _drawCityBorder: function (ctx, t, minX, minY, maxX, maxY) {
      const b = this.data.BOUNDS;

      // সীমানার বাইরের অন্ধকার অঞ্চল
      ctx.fillStyle = t.outsideBorder;
      if (minX < b.playMinX) ctx.fillRect(minX, minY, b.playMinX - minX, maxY - minY);
      if (maxX > b.playMaxX) ctx.fillRect(b.playMaxX, minY, maxX - b.playMaxX, maxY - minY);
      if (minY < b.playMinY) ctx.fillRect(b.playMinX, minY, b.playMaxX - b.playMinX, b.playMinY - minY);
      if (maxY > b.playMaxY) ctx.fillRect(b.playMinX, b.playMaxY, b.playMaxX - b.playMinX, maxY - b.playMaxY);

      // শুধু বর্ডার কাছে থাকলে লাল-সাদা ব্যারিকেড রেখা আঁকো
      const nearEdge =
        minX <= b.playMinX + 4 ||
        maxX >= b.playMaxX - 4 ||
        minY <= b.playMinY + 4 ||
        maxY >= b.playMaxY - 4;

      if (!nearEdge) return;

      ctx.save();
      ctx.lineWidth = 3.2;
      ctx.strokeStyle = t.borderStripeB;
      ctx.strokeRect(b.playMinX, b.playMinY, b.playMaxX - b.playMinX, b.playMaxY - b.playMinY);

      ctx.strokeStyle = t.borderStripeA;
      ctx.setLineDash([7, 7]);
      ctx.strokeRect(b.playMinX, b.playMinY, b.playMaxX - b.playMinX, b.playMaxY - b.playMinY);
      ctx.setLineDash([]);
      ctx.restore();
    },

    /* ---------- পার্ক, মাঠ ও স্টেডিয়াম ---------- */
    _drawParks: function (ctx, t, parks) {
      if (!parks || !parks.length) return;
      for (let i = 0; i < parks.length; i++) {
        const p = parks[i];
        this._tracePath(ctx, p.pts, true);
        ctx.fillStyle = p.kind === 'stadium' || p.kind === 'pitch' ? t.pitch : t.park;
        ctx.fill();
        ctx.strokeStyle = t.parkStroke;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    },

    /* ---------- মগড়া নদী ও পুকুর ---------- */
    _drawWaters: function (ctx, t, waters, nowMs) {
      if (!waters || !waters.length) return;
      const waveShift = (nowMs * 0.008) % 24;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (let i = 0; i < waters.length; i++) {
        const w = waters[i];
        if (w.isPolygon) {
          this._tracePath(ctx, w.pts, true);
          ctx.fillStyle = t.water;
          ctx.fill();
          ctx.strokeStyle = t.waterEdge;
          ctx.lineWidth = 2.2;
          ctx.stroke();
        } else {
          const rw = w.width || 24;
          // নদীর পাড়
          this._tracePath(ctx, w.pts, false);
          ctx.strokeStyle = t.waterEdge;
          ctx.lineWidth = rw + 5;
          ctx.stroke();

          // মূল পানি
          ctx.strokeStyle = t.water;
          ctx.lineWidth = rw;
          ctx.stroke();

          // হালকা স্রোতের ঢেউ
          ctx.strokeStyle = this.themeId === 'night' ? 'rgba(125, 211, 252, 0.14)' : 'rgba(255, 255, 255, 0.28)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([8, 16]);
          ctx.lineDashOffset = -waveShift;
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    },

    /* ---------- রেললাইন (সাতপাই ও কোর্ট স্টেশন) ---------- */
    _drawRails: function (ctx, t, rails) {
      if (!rails || !rails.length) return;
      ctx.save();
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';

      for (let i = 0; i < rails.length; i++) {
        const rl = rails[i];
        this._tracePath(ctx, rl.pts, false);

        // পাথরের বেড
        ctx.strokeStyle = t.railBed;
        ctx.lineWidth = 6.2;
        ctx.stroke();

        // কাঠের স্লিপার
        ctx.strokeStyle = t.railTie;
        ctx.lineWidth = 4.4;
        ctx.setLineDash([1.1, 2.2]);
        ctx.stroke();

        // লোহার ট্র্যাক
        ctx.setLineDash([]);
        ctx.strokeStyle = t.railTrack;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.restore();
    },

    /* ---------- রাস্তা ও ব্রিজ (ফুটপাত + পিচঢালা রোড + রোড মার্কিং) ---------- */
    _drawRoads: function (ctx, t, roads, bridgeOnly) {
      if (!roads || !roads.length) return;

      const filtered = [];
      for (let i = 0; i < roads.length; i++) {
        if (Boolean(roads[i].bridge) === Boolean(bridgeOnly)) {
          filtered.push(roads[i]);
        }
      }
      if (!filtered.length) return;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // পাস ১: ফুটপাত / ব্রিজ রেলিং বর্ডার
      for (let i = 0; i < filtered.length; i++) {
        const r = filtered[i];
        this._tracePath(ctx, r.pts, false);
        ctx.strokeStyle = bridgeOnly ? t.bridgeRail : t.sidewalk;
        ctx.lineWidth = r.width + (bridgeOnly ? 3.2 : 2.6);
        ctx.stroke();
      }

      // পাস ২: কালো পিচঢালা আসফল্ট
      for (let i = 0; i < filtered.length; i++) {
        const r = filtered[i];
        this._tracePath(ctx, r.pts, false);
        if (bridgeOnly) {
          ctx.strokeStyle = t.bridgeDeck;
        } else if (r.cls === 'primary' || r.cls === 'secondary') {
          ctx.strokeStyle = t.roadMajor;
        } else if (r.cls === 'alley') {
          ctx.strokeStyle = t.roadAlley;
        } else {
          ctx.strokeStyle = t.roadMinor;
        }
        ctx.lineWidth = r.width;
        ctx.stroke();
      }

      // পাস ৩: মাঝখানের রোড মার্কিং (প্রধান রাস্তায় হলুদ ডিভাইডার, আবাসিকে সাদা ড্যাশ)
      for (let i = 0; i < filtered.length; i++) {
        const r = filtered[i];
        if (r.cls === 'alley') continue;
        this._tracePath(ctx, r.pts, false);
        if (r.cls === 'primary' || r.cls === 'secondary') {
          ctx.strokeStyle = t.roadLineMain;
          ctx.lineWidth = 0.65;
          ctx.setLineDash([4.5, 4.5]);
          ctx.stroke();
        } else {
          ctx.strokeStyle = t.roadLineMinor;
          ctx.lineWidth = 0.45;
          ctx.setLineDash([3.5, 5.5]);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
      ctx.restore();
    },

    /* ---------- ২.৫ডি ছায়াসহ বাড়িঘর (GTA: Chinatown Wars ভাইব) ---------- */
    _drawBuildings: function (ctx, t, buildings) {
      if (!buildings || !buildings.length) return;
      const roofs = t.buildingRoofs;
      const isNight = this.themeId === 'night';

      ctx.save();
      ctx.lineJoin = 'round';

      // পাস ১: নরম ড্রপ শ্যাডো (সব বিল্ডিংয়ের নিচে)
      ctx.fillStyle = t.buildingShadow;
      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        const off = Math.min(4.8, (b.height || 8) * 0.24);
        ctx.beginPath();
        const pts = b.pts;
        ctx.moveTo(pts[0][0] + off, pts[0][1] + off);
        for (let k = 1; k < pts.length; k++) {
          ctx.lineTo(pts[k][0] + off, pts[k][1] + off);
        }
        ctx.closePath();
        ctx.fill();
      }

      // পাস ২: ছাদের বডি ও প্যারাপেট বর্ডার
      ctx.strokeStyle = t.buildingStroke;
      ctx.lineWidth = 0.7;

      for (let i = 0; i < buildings.length; i++) {
        const b = buildings[i];
        this._tracePath(ctx, b.pts, true);
        ctx.fillStyle = roofs[(b.colorIdx || 0) % roofs.length];
        ctx.fill();
        ctx.stroke();

        // বড় ছাদে হালকা ভেতরের ছাদ-বক্স (পানির ট্যাংক/ছাদের ডিটেইল)
        const bw = b.bbox[2] - b.bbox[0];
        const bh = b.bbox[3] - b.bbox[1];
        if (bw > 11 && bh > 11) {
          ctx.fillStyle = isNight ? 'rgba(255, 255, 255, 0.05)' : 'rgba(15, 23, 42, 0.08)';
          ctx.fillRect(b.cx - 2.2, b.cy - 2.2, 4.4, 4.4);
        }
      }

      ctx.restore();
    },

    /* ---------- ড্রিফ্ট টায়ারের দাগ ---------- */
    _drawSkidMarks: function (ctx, dt) {
      if (!this.skidMarks.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineWidth = 0.48;

      for (let i = this.skidMarks.length - 1; i >= 0; i--) {
        const m = this.skidMarks[i];
        m.alpha -= dt * 0.032;
        if (m.alpha <= 0.02) {
          this.skidMarks.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = 'rgba(12, 14, 18, ' + m.alpha.toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(m.x1, m.y1);
        ctx.lineTo(m.x2, m.y2);
        ctx.stroke();
      }
      ctx.restore();
    },

    /* ---------- হর্ন পালস রিং ---------- */
    _drawHornPulses: function (ctx, dt) {
      if (!this.hornPulses.length) return;
      ctx.save();
      for (let i = this.hornPulses.length - 1; i >= 0; i--) {
        const p = this.hornPulses[i];
        p.r += dt * 44;
        p.alpha -= dt * 1.7;
        if (p.alpha <= 0 || p.r >= p.maxR) {
          this.hornPulses.splice(i, 1);
          continue;
        }
        ctx.strokeStyle = 'rgba(251, 191, 36, ' + p.alpha.toFixed(3) + ')';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    },

    /* ---------- কুড়পাড়ে "আমার বাসা" ও হোম GPS গাইড লাইন ---------- */
    _drawHomeAndGps: function (ctx, t, playerState, nowMs) {
      if (!this.homeLocation) return;

      // ১. হোম GPS লাইন (চালু থাকলে)
      if (this.gpsActive) {
        const pts =
          this.gpsRoutePts && this.gpsRoutePts.length >= 2
            ? this.gpsRoutePts
            : [
                [playerState.x, playerState.y],
                [this.homeLocation.x, this.homeLocation.y]
              ];

        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // বাইরের গ্লো
        this._tracePath(ctx, pts, false);
        ctx.strokeStyle = t.gpsGlow;
        ctx.lineWidth = 4.6;
        ctx.stroke();

        // চলমান ড্যাশ লাইন
        ctx.strokeStyle = t.gpsLine;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4.2, 3.2]);
        ctx.lineDashOffset = -(nowMs * 0.015) % 20;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // ২. আমার বাসার পালসিং গ্রীন জোন ও ব্যাজ
      const hx = this.homeLocation.x;
      const hy = this.homeLocation.y;
      const pulse = ((nowMs * 0.0012) % 1);

      ctx.save();
      ctx.strokeStyle = 'rgba(16, 185, 129, ' + (1 - pulse).toFixed(2) + ')';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(hx, hy, 4 + pulse * 10, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
      ctx.beginPath();
      ctx.arc(hx, hy, 5.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#10b981';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.arc(hx, hy, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // "আমার বাসা" পিল
      ctx.font = '700 3.2px "Hind Siliguri", sans-serif';
      const label = 'আমার বাসা';
      const tw = ctx.measureText(label).width;
      const px = hx - tw * 0.5 - 2.2;
      const py = hy - 9.2;
      this._roundRect(ctx, px, py, tw + 4.4, 5.2, 2.4);
      ctx.fillStyle = '#10b981';
      ctx.fill();
      ctx.fillStyle = '#052e16';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, hx, py + 2.7);
      ctx.restore();
    },

    /* ---------- প্লেয়ারের যানবাহন রেন্ডার (বাইক / অটো / কার) ---------- */
    _drawPlayerVehicle: function (ctx, p) {
      const v = p.vehicle || this.data.VEHICLES[0];
      const rad = ((p.headingDeg || 0) * Math.PI) / 180;
      const L = v.lengthM || 3.4;
      const W = v.widthM || 1.7;
      const isNight = this.themeId === 'night';

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(rad);

      // ১. রাতের মোডে উজ্জ্বল হেডলাইট বিম
      if (isNight) {
        const beamLen = v.id === 'car' ? 28 : (v.id === 'bike' ? 23 : 20);
        const beamSpread = v.id === 'bike' ? 7 : 10;
        const grad = ctx.createLinearGradient(0, -L * 0.45, 0, -L * 0.45 - beamLen);
        grad.addColorStop(0, 'rgba(254, 243, 199, 0.44)');
        grad.addColorStop(0.55, 'rgba(254, 249, 195, 0.14)');
        grad.addColorStop(1, 'rgba(254, 249, 195, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(-W * 0.36, -L * 0.46);
        ctx.lineTo(-beamSpread, -L * 0.46 - beamLen);
        ctx.lineTo(beamSpread, -L * 0.46 - beamLen);
        ctx.lineTo(W * 0.36, -L * 0.46);
        ctx.closePath();
        ctx.fill();
      }

      // ২. মাটির ওপর গাড়ির ছায়া
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      this._roundRect(ctx, -W * 0.5 + 0.45, -L * 0.5 + 0.55, W, L, W * 0.32);
      ctx.fill();

      // ৩. যানবাহন অনুযায়ী বডি ডিজাইন
      if (v.id === 'bike') {
        // চাকা
        ctx.fillStyle = '#0f172a';
        this._roundRect(ctx, -0.22, -L * 0.52, 0.44, 0.85, 0.18);
        ctx.fill();
        this._roundRect(ctx, -0.26, L * 0.22, 0.52, 0.9, 0.2);
        ctx.fill();

        // হ্যান্ডেলবার
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 0.22;
        ctx.beginPath();
        ctx.moveTo(-W * 0.58, -L * 0.22);
        ctx.lineTo(W * 0.58, -L * 0.22);
        ctx.stroke();

        // ফ্রেম ও ফুয়েল ট্যাংক
        ctx.fillStyle = v.primaryColor;
        this._roundRect(ctx, -W * 0.34, -L * 0.34, W * 0.68, L * 0.68, 0.34);
        ctx.fill();

        // রাইডার ও হেলমেট
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.ellipse(0, 0.15, W * 0.44, 0.46, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 0.12;
        ctx.beginPath();
        ctx.arc(0, 0.05, 0.44, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // হেলমেট ভাইজর
        ctx.fillStyle = '#0ea5e9';
        ctx.beginPath();
        ctx.arc(0, -0.1, 0.32, Math.PI * 1.15, Math.PI * 1.85);
        ctx.fill();
      } else if (v.id === 'auto') {
        // দেশীয় ইজিবাইক / টমটম অটো
        ctx.fillStyle = v.primaryColor;
        ctx.strokeStyle = '#064e3b';
        ctx.lineWidth = 0.14;
        this._roundRect(ctx, -W * 0.5, -L * 0.5, W, L, 0.48);
        ctx.fill();
        ctx.stroke();

        // সামনের কাচ
        ctx.fillStyle = '#0f172a';
        this._roundRect(ctx, -W * 0.4, -L * 0.36, W * 0.8, L * 0.2, 0.2);
        ctx.fill();

        // হলুদ ক্যানোপি ছাদ
        ctx.fillStyle = v.secondaryColor;
        this._roundRect(ctx, -W * 0.38, -L * 0.12, W * 0.76, L * 0.54, 0.28);
        ctx.fill();

        // ছাদের স্ট্রাইপ
        ctx.strokeStyle = 'rgba(161, 98, 7, 0.55)';
        ctx.lineWidth = 0.1;
        ctx.beginPath();
        ctx.moveTo(-W * 0.34, L * 0.05);
        ctx.lineTo(W * 0.34, L * 0.05);
        ctx.moveTo(-W * 0.34, L * 0.24);
        ctx.lineTo(W * 0.34, L * 0.24);
        ctx.stroke();
      } else {
        // স্পোর্টস সেডান / কার
        ctx.fillStyle = v.primaryColor;
        ctx.strokeStyle = '#0c4a6e';
        ctx.lineWidth = 0.15;
        this._roundRect(ctx, -W * 0.5, -L * 0.5, W, L, 0.55);
        ctx.fill();
        ctx.stroke();

        // সামনের উইন্ডশিল্ড
        ctx.fillStyle = v.secondaryColor;
        this._roundRect(ctx, -W * 0.4, -L * 0.26, W * 0.8, L * 0.22, 0.22);
        ctx.fill();

        // ছাদ ও সানরুফ
        ctx.fillStyle = '#0284c7';
        this._roundRect(ctx, -W * 0.36, -L * 0.04, W * 0.72, L * 0.28, 0.2);
        ctx.fill();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        this._roundRect(ctx, -W * 0.24, 0, W * 0.48, L * 0.12, 0.12);
        ctx.fill();

        // পেছনের কাচ ও স্পয়লার
        ctx.fillStyle = v.secondaryColor;
        this._roundRect(ctx, -W * 0.36, L * 0.26, W * 0.72, L * 0.13, 0.16);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        this._roundRect(ctx, -W * 0.42, L * 0.42, W * 0.84, 0.24, 0.1);
        ctx.fill();
      }

      // ৪. হেডলাইট বাল্ব
      ctx.fillStyle = '#fef08a';
      if (v.id === 'bike') {
        ctx.beginPath();
        ctx.arc(0, -L * 0.4, 0.22, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-W * 0.4, -L * 0.49, W * 0.22, 0.18);
        ctx.fillRect(W * 0.18, -L * 0.49, W * 0.22, 0.18);
      }

      // ৫. ব্রেক ও টেইললাইট গ্লো
      const tailColor = p.isBraking ? '#ff1744' : '#e11d48';
      const tailAlpha = p.isBraking ? 1 : (isNight ? 0.82 : 0.4);
      ctx.fillStyle = tailColor;
      ctx.globalAlpha = tailAlpha;
      if (v.id === 'bike') {
        ctx.fillRect(-0.18, L * 0.38, 0.36, 0.18);
      } else {
        ctx.fillRect(-W * 0.4, L * 0.45, W * 0.24, 0.16);
        ctx.fillRect(W * 0.16, L * 0.45, W * 0.24, 0.16);
      }
      ctx.globalAlpha = 1;

      ctx.restore();
    },

    /* ---------- নেত্রকোণার ল্যান্ডমার্ক ও রাস্তার বাংলা নাম ---------- */
    _drawWorldLabels: function (ctx, t, minX, minY, maxX, maxY, visibleRoads) {
      const landmarks = this.data.LANDMARKS || [];
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // ১. চেনা এলাকার ল্যান্ডমার্ক পিল
      ctx.font = '700 3.4px "Hind Siliguri", sans-serif';
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        if (lm.x < minX - 20 || lm.x > maxX + 20 || lm.y < minY - 20 || lm.y > maxY + 20) continue;

        const tw = ctx.measureText(lm.name).width;
        const padX = 2.6;
        const boxW = tw + padX * 2;
        const boxH = 5.6;

        this._roundRect(ctx, lm.x - boxW * 0.5, lm.y - boxH * 0.5, boxW, boxH, 2.8);
        ctx.fillStyle = t.labelBg;
        ctx.fill();
        ctx.strokeStyle = lm.isKurpar ? '#f59e0b' : t.labelBorder;
        ctx.lineWidth = 0.45;
        ctx.stroke();

        ctx.fillStyle = lm.isKurpar ? '#fbbf24' : t.labelText;
        ctx.fillText(lm.name, lm.x, lm.y + 0.15);
      }

      // ২. দৃশ্যমান নামযুক্ত রাস্তার নাম (সর্বোচ্চ ৬টি যাতে হিজিবিজি না হয়)
      if (visibleRoads && visibleRoads.length) {
        ctx.font = '600 2.6px "Hind Siliguri", sans-serif';
        const shownNames = new Set();
        let count = 0;
        for (let i = 0; i < visibleRoads.length && count < 6; i++) {
          const r = visibleRoads[i];
          if (!r.name || shownNames.has(r.name)) continue;
          const mid = r.pts[Math.floor(r.pts.length * 0.5)];
          if (!mid || mid[0] < minX || mid[0] > maxX || mid[1] < minY || mid[1] > maxY) continue;
          shownNames.add(r.name);
          count++;

          ctx.fillStyle = this.themeId === 'night' ? 'rgba(226, 232, 240, 0.72)' : 'rgba(15, 23, 42, 0.72)';
          ctx.fillText(r.name, mid[0], mid[1]);
        }
      }

      ctx.restore();
    },

    /* =========================================================
       ৫. GTA রাডার মিনিম্যাপ (অফস্ক্রিন ক্যাশ থেকে জিরো-ল্যাগ)
       ========================================================= */
    _renderMinimap: function (p, nowMs) {
      if (!this.miniCtx || !this.miniCanvas || !this.mapCacheCanvas) return;

      const ctx = this.miniCtx;
      const cw = this.miniCanvas.width;
      const ch = this.miniCanvas.height;
      const t = this.theme || this.data.THEMES.night;
      const cacheScale = this.mapCacheScale;

      // মিনিম্যাপে প্লেয়ারের আশেপাশের ~৫০০ মিটার এলাকা দেখাবে (North-Up)
      const viewRadiusM = 280;
      const srcSize = viewRadiusM * 2 * cacheScale;
      const sx = p.x * cacheScale - srcSize * 0.5;
      const sy = p.y * cacheScale - srcSize * 0.5;
      const pxPerM = cw / (viewRadiusM * 2);

      ctx.save();
      ctx.fillStyle = t.outsideBorder;
      ctx.fillRect(0, 0, cw, ch);

      // ক্যাশড নেত্রকোণা ম্যাপ ড্র (একটি মাত্র GPU কল!)
      ctx.drawImage(this.mapCacheCanvas, sx, sy, srcSize, srcSize, 0, 0, cw, ch);

      const toMiniX = function (wx) { return cw * 0.5 + (wx - p.x) * pxPerM; };
      const toMiniY = function (wy) { return ch * 0.5 + (wy - p.y) * pxPerM; };

      // হোম GPS লাইন
      if (this.gpsActive && this.homeLocation) {
        const pts =
          this.gpsRoutePts && this.gpsRoutePts.length >= 2
            ? this.gpsRoutePts
            : [[p.x, p.y], [this.homeLocation.x, this.homeLocation.y]];

        ctx.strokeStyle = t.gpsLine;
        ctx.lineWidth = Math.max(2, 2.2 * this.dpr);
        ctx.beginPath();
        ctx.moveTo(toMiniX(pts[0][0]), toMiniY(pts[0][1]));
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(toMiniX(pts[i][0]), toMiniY(pts[i][1]));
        }
        ctx.stroke();
      }

      // আমার বাসা মার্কার (মিনিম্যাপের বাইরে থাকলে কিনারায় ইন্ডিকেটর দেখাবে)
      if (this.homeLocation) {
        let hx = toMiniX(this.homeLocation.x);
        let hy = toMiniY(this.homeLocation.y);
        const pad = 10 * this.dpr;
        hx = Math.max(pad, Math.min(cw - pad, hx));
        hy = Math.max(pad, Math.min(ch - pad, hy));

        ctx.fillStyle = '#10b981';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6 * this.dpr;
        ctx.beginPath();
        ctx.arc(hx, hy, 4.5 * this.dpr, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // প্লেয়ারের দিকনির্দেশক তীর (মাঝখানে)
      const rad = ((p.headingDeg || 0) * Math.PI) / 180;
      const sz = 7.2 * this.dpr;
      ctx.save();
      ctx.translate(cw * 0.5, ch * 0.5);
      ctx.rotate(rad);

      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5 * this.dpr;
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz * 0.72, sz * 0.8);
      ctx.lineTo(0, sz * 0.35);
      ctx.lineTo(-sz * 0.72, sz * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    },

    /* =========================================================
       ৬. ফুল ২ডি নেত্রকোণা ম্যাপ মডাল (টেলিপোর্ট ও বাসা পিনের জন্য)
       ========================================================= */
    renderFullMap: function (playerState, pinMode) {
      if (!this.fullCtx || !this.fullCanvas || !this.mapCacheCanvas || !this.data) return;
      this.resizeFullMap();

      const ctx = this.fullCtx;
      const dpr = Math.min(global.devicePixelRatio || 1, MAX_DPR);
      const cssW = this.fullMapTransform.cssW || 400;
      const cssH = this.fullMapTransform.cssH || 300;
      const b = this.data.BOUNDS;
      const t = this.theme || this.data.THEMES.night;

      const pad = 14;
      const availW = Math.max(100, cssW - pad * 2);
      const availH = Math.max(100, cssH - pad * 2);
      const scale = Math.min(availW / b.width, availH / b.height);
      const drawW = b.width * scale;
      const drawH = b.height * scale;
      const offsetX = (cssW - drawW) * 0.5;
      const offsetY = (cssH - drawH) * 0.5;

      this.fullMapTransform.scale = scale;
      this.fullMapTransform.offsetX = offsetX;
      this.fullMapTransform.offsetY = offsetY;

      const wxToX = function (wx) { return offsetX + wx * scale; };
      const wyToY = function (wy) { return offsetY + wy * scale; };

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ctx.fillStyle = t.outsideBorder;
      ctx.fillRect(0, 0, cssW, cssH);

      // ক্যাশড পুরো নেত্রকোণা ম্যাপ ড্র
      ctx.drawImage(this.mapCacheCanvas, offsetX, offsetY, drawW, drawH);

      // হোম GPS লাইন
      if (this.gpsActive && this.homeLocation && playerState) {
        const pts =
          this.gpsRoutePts && this.gpsRoutePts.length >= 2
            ? this.gpsRoutePts
            : [[playerState.x, playerState.y], [this.homeLocation.x, this.homeLocation.y]];

        ctx.strokeStyle = t.gpsLine;
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(wxToX(pts[0][0]), wyToY(pts[0][1]));
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(wxToX(pts[i][0]), wyToY(pts[i][1]));
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // নেত্রকোণার ল্যান্ডমার্ক লেবেলসমূহ
      const landmarks = this.data.LANDMARKS || [];
      ctx.font = '700 11px "Hind Siliguri", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        const sx = wxToX(lm.x);
        const sy = wyToY(lm.y);

        // বিন্দু
        ctx.fillStyle = lm.isKurpar ? '#f59e0b' : '#38bdf8';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(sx, sy, lm.isKurpar ? 4.8 : 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // সংক্ষিপ্ত নাম
        const shortName = lm.name.split(' ও ')[0];
        const tw = ctx.measureText(shortName).width;
        const bx = sx - tw * 0.5 - 5;
        const by = sy - 18;
        this._roundRect(ctx, bx, by, tw + 10, 15, 7);
        ctx.fillStyle = this.themeId === 'night' ? 'rgba(9, 13, 22, 0.84)' : 'rgba(255, 255, 255, 0.9)';
        ctx.fill();
        ctx.fillStyle = lm.isKurpar ? '#f59e0b' : t.labelText;
        ctx.fillText(shortName, sx, by + 8);
      }

      // আমার বাসার পিন
      if (this.homeLocation) {
        const hx = wxToX(this.homeLocation.x);
        const hy = wyToY(this.homeLocation.y);

        ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
        ctx.beginPath();
        ctx.arc(hx, hy, 12, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#10b981';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const hTxt = 'আমার বাসা';
        const htw = ctx.measureText(hTxt).width;
        this._roundRect(ctx, hx - htw * 0.5 - 6, hy + 8, htw + 12, 16, 8);
        ctx.fillStyle = '#10b981';
        ctx.fill();
        ctx.fillStyle = '#052e16';
        ctx.fillText(hTxt, hx, hy + 16.5);
      }

      // প্লেয়ারের বর্তমান অবস্থান
      if (playerState) {
        const px = wxToX(playerState.x);
        const py = wyToY(playerState.y);
        const rad = ((playerState.headingDeg || 0) * Math.PI) / 180;

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rad);
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(6.5, 7);
        ctx.lineTo(0, 3);
        ctx.lineTo(-6.5, 7);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // পিন মোডে বর্ডার হাইলাইট
      if (pinMode) {
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 3;
        ctx.strokeRect(1.5, 1.5, cssW - 3, cssH - 3);
      }

      ctx.restore();
    },

    fullMapClientToWorld: function (clientX, clientY) {
      if (!this.fullCanvas || !this.data) return null;
      const rect = this.fullCanvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const tr = this.fullMapTransform;
      if (!tr.scale) return null;

      const wx = (sx - tr.offsetX) / tr.scale;
      const wy = (sy - tr.offsetY) / tr.scale;
      return this.data.geo.clampToPlayBounds(wx, wy);
    },

    /* =========================================================
       ৭. ক্যানভাস ড্রয়িং হেল্পার
       ========================================================= */
    _tracePath: function (ctx, pts, close) {
      if (!pts || pts.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i][0], pts[i][1]);
      }
      if (close) ctx.closePath();
    },

    _roundRect: function (ctx, x, y, w, h, r) {
      const rr = Math.min(r, w * 0.5, h * 0.5);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
      ctx.lineTo(x + w, y + h - rr);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      ctx.lineTo(x + rr, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    }
  };

  global.HomeTurfRenderer = HomeTurfRenderer;
})(window);
