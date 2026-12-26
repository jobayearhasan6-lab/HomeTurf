/* =========================================================
   HomeTurf — নেত্রকোণা ৩ডি ম্যাপ ইঞ্জিন (ধাপ ৪)
   MapLibre GL JS • ৩ডি বিল্ডিং • দিন/রাত GTA থিম • কুড়পাড় বাসা পিন ও GPS
   ========================================================= */

(function (global) {
  'use strict';

  const HomeTurfMapEngine = {
    map: null,
    config: null,
    ready: false,
    isRasterFallback: false,
    styleAttemptIndex: 0,
    loadTimer: null,

    currentTheme: 'night',
    currentCameraIndex: 0,
    pinMode: false,
    homeLocation: null,
    homeGpsActive: false,

    // মার্কার ও রাউট স্টেট
    landmarkMarkers: [],
    homeMarker: null,
    parkedVehicleMarker: null,
    lastPlayerPos: null,
    routeCoords: null,
    routeFetchInProgress: false,
    lastRouteFetchTime: 0,

    // কলব্যাক ও অপশন
    options: {},

    /* =========================================================
       ১. ম্যাপ ইনিশিয়ালাইজেশন ও ৩-স্তরের ফ্রি ফলব্যাক
       ========================================================= */
    init: function (options) {
      this.options = options || {};
      this.config = global.HomeTurfConfig;

      if (!this.config) {
        this._emitError('map-config.js পাওয়া যায়নি। ফাইলগুলো ঠিকভাবে আপলোড হয়েছে কিনা চেক করুন।');
        return;
      }

      if (typeof global.maplibregl === 'undefined') {
        this._emitError('ম্যাপ লাইব্রেরি (MapLibre GL) লোড হয়নি। ইন্টারনেট সংযোগ চেক করে আবার চেষ্টা করুন।');
        return;
      }

      // সেভ করা থিম, ক্যামেরা ও বাসার পজিশন লোড
      this.currentTheme = this._loadSavedTheme(this.options.initialTheme);
      this.currentCameraIndex = this._resolveCameraIndex(this.options.initialCameraId);
      this.homeLocation = this._loadSavedHome();

      this._applyBodyThemeClass(this.currentTheme);
      this.styleAttemptIndex = 0;
      this.isRasterFallback = false;
      this.ready = false;

      const spawn = this.options.initialPos || this.config.MAP.defaultSpawn;
      this.lastPlayerPos = {
        lng: spawn.lng,
        lat: spawn.lat,
        bearing: spawn.bearing || 0
      };

      this._mountMap(0);
    },

    retry: function () {
      this._clearLoadTimer();
      this._destroyMap();
      this.ready = false;
      this.styleAttemptIndex = 0;
      this.isRasterFallback = false;
      this._emitStatus('আবার চেষ্টা করা হচ্ছে...');
      this._mountMap(0);
    },

    _getStyleByAttempt: function (attemptIndex) {
      const styles = this.config.MAP_STYLES;
      if (attemptIndex === 0) return { style: styles.primary, isRaster: false, label: 'বাস্তব ৩ডি ম্যাপ লোড হচ্ছে...' };
      if (attemptIndex === 1) return { style: styles.secondary, isRaster: false, label: 'ব্যাকআপ ভেক্টর ম্যাপ লোড হচ্ছে...' };
      return { style: styles.rasterFallback, isRaster: true, label: 'ওপেনস্ট্রিটম্যাপ লোড হচ্ছে...' };
    },

    _mountMap: function (attemptIndex) {
      const self = this;
      this._clearLoadTimer();
      this._destroyMap();

      const chosen = this._getStyleByAttempt(attemptIndex);
      this.styleAttemptIndex = attemptIndex;
      this.isRasterFallback = chosen.isRaster;
      this._emitStatus(chosen.label);

      const cam = this.getCameraMode();
      const pos = this.lastPlayerPos || this.config.MAP.defaultSpawn;
      const offsetY = this._computeEffectiveOffsetY(cam);

      try {
        this.map = new global.maplibregl.Map({
          container: this.options.container || 'map',
          style: chosen.style,
          center: [pos.lng, pos.lat],
          zoom: cam.zoom,
          pitch: chosen.isRaster ? Math.min(cam.pitch, 45) : cam.pitch,
          bearing: pos.bearing || 0,
          minZoom: this.config.MAP.minZoom,
          maxZoom: this.config.MAP.maxZoom,
          antialias: true,
          attributionControl: true,
          pitchWithRotate: true,
          dragRotate: true,
          touchPitch: true
        });
      } catch (err) {
        this._handleStyleFailure(err && err.message ? err.message : 'WebGL ম্যাপ শুরু করা যায়নি।');
        return;
      }

      // ভেইকেল সেন্টারিংয়ের সাথে ম্যাপ প্যাডিং ম্যাচ করা
      try {
        this.map.setPadding({ top: offsetY * 2, bottom: 0, left: 0, right: 0 });
      } catch (_) {}

      // লোড টাইমআউট ওয়াচডগ
      this.loadTimer = setTimeout(function () {
        if (!self.ready) {
          self._handleStyleFailure('ম্যাপ সার্ভার থেকে সাড়া পেতে বেশি সময় লাগছে।');
        }
      }, this.config.MAP.loadTimeoutMs || 14000);

      let styleLoadedOnce = false;

      this.map.on('load', function () {
        if (styleLoadedOnce) return;
        styleLoadedOnce = true;
        self._clearLoadTimer();
        self._onMapLoaded();
      });

      this.map.on('error', function (e) {
        // ম্যাপ একবার চালু হয়ে গেলে ছোটখাটো টাইল এররে পুরো ম্যাপ ভাঙবে না
        if (self.ready) return;
        const status = e && e.error && e.error.status;
        // শুধু স্টাইল বা মেজর নেটওয়ার্ক ফেইলিউরে ফলব্যাক ট্রিগার করো
        if (!styleLoadedOnce && (status === 404 || status === 403 || status === 500 || status === 0 || !status)) {
          self._handleStyleFailure('প্রাইমারি ম্যাপ স্টাইল পাওয়া যায়নি।');
        }
      });

      // ম্যাপে ক্লিক করলে (যখন "বাসা পিন" মোড চালু থাকে)
      this.map.on('click', function (ev) {
        if (!self.pinMode || !ev || !ev.lngLat) return;
        self.setHomeLocation(ev.lngLat.lng, ev.lngLat.lat);
        self.setPinMode(false);
        if (typeof self.options.onHomePinned === 'function') {
          self.options.onHomePinned(self.homeLocation);
        }
      });

      // উইন্ডো রিসাইজ বা ফোন কাত করলে (Portrait <-> Landscape) অফসেট রিক্যালকুলেট
      if (!this._resizeBound) {
        this._resizeBound = true;
        global.addEventListener('resize', function () {
          self.resize();
        });
      }
    },

    _handleStyleFailure: function (reason) {
      this._clearLoadTimer();
      if (this.styleAttemptIndex < 2) {
        this._mountMap(this.styleAttemptIndex + 1);
      } else {
        this._emitError(reason || 'ম্যাপ লোড করা যায়নি। ইন্টারনেট সংযোগ চেক করুন।');
      }
    },

    _onMapLoaded: function () {
      this.ready = true;

      // ১. GTA থিম ও ৩ডি বিল্ডিং লেয়ার যুক্ত করা
      this._applyMapVisualTheme(this.currentTheme);

      // ২. হোম GPS রাউট সোর্স ও লেয়ার তৈরি
      this._ensureHomeRouteLayers();

      // ৩. নেত্রকোণার ল্যান্ডমার্ক মার্কার ও বাসার পিন বসানো
      this._renderLandmarkMarkers();
      this._renderHomeMarker();

      // ৪. ক্যামেরা মোড ও ইন্টার‍্যাক্টিভিটি সেট করা
      this._applyCameraModeVisuals(false);

      if (typeof this.options.onReady === 'function') {
        this.options.onReady({
          isRasterFallback: this.isRasterFallback,
          theme: this.currentTheme,
          cameraMode: this.getCameraMode(),
          homeLocation: this.homeLocation
        });
      }
    },

    _destroyMap: function () {
      this._clearLandmarkMarkers();
      if (this.homeMarker) {
        try { this.homeMarker.remove(); } catch (_) {}
        this.homeMarker = null;
      }
      if (this.parkedVehicleMarker) {
        try { this.parkedVehicleMarker.remove(); } catch (_) {}
        this.parkedVehicleMarker = null;
      }
      if (this.map) {
        try { this.map.remove(); } catch (_) {}
        this.map = null;
      }
    },

    _clearLoadTimer: function () {
      if (this.loadTimer) {
        clearTimeout(this.loadTimer);
        this.loadTimer = null;
      }
    },

    /* =========================================================
       ২. GTA স্টাইল দিন/রাত থিম ও আসল ৩ডি বিল্ডিং এক্সট্রুশন
       ========================================================= */
    setTheme: function (themeId) {
      const target = themeId === 'day' ? 'day' : 'night';
      this.currentTheme = target;
      this._saveStorage(this.config.STORAGE_KEYS.theme, target);
      this._applyBodyThemeClass(target);

      if (this.ready && this.map) {
        this._applyMapVisualTheme(target);
      }

      if (typeof this.options.onThemeChange === 'function') {
        this.options.onThemeChange(target);
      }
      return target;
    },

    toggleTheme: function () {
      return this.setTheme(this.currentTheme === 'night' ? 'day' : 'night');
    },

    getTheme: function () {
      return this.currentTheme;
    },

    _applyBodyThemeClass: function (themeId) {
      const body = document.body;
      if (!body) return;
      body.classList.remove('theme-night', 'theme-day');
      body.classList.add(themeId === 'day' ? 'theme-day' : 'theme-night');

      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', themeId === 'day' ? '#dce5ef' : '#090d16');
      }
    },

    _applyMapVisualTheme: function (themeId) {
      if (!this.map) return;
      const theme = this.config.THEMES[themeId] || this.config.THEMES.night;
      const canvas = this.map.getCanvas();

      // রাস্টার ফলব্যাক হলে CSS ফিল্টার দিয়ে দিন/রাত মোড
      if (this.isRasterFallback) {
        if (canvas) {
          canvas.style.filter =
            themeId === 'night'
              ? 'invert(92%) hue-rotate(180deg) brightness(0.88) contrast(1.06) saturate(0.85)'
              : 'contrast(1.04) saturate(1.08)';
        }
        this._updateRouteThemeColors(theme);
        return;
      }

      if (canvas) {
        canvas.style.filter = 'none';
      }

      const style = this.map.getStyle();
      if (!style || !Array.isArray(style.layers)) return;

      // ডিরেকশনাল ৩ডি লাইট সেট করা
      try {
        if (theme.light) {
          this.map.setLight(theme.light);
        }
      } catch (_) {}

      let buildingSource = null;
      let buildingSourceLayer = 'building';
      let firstSymbolLayerId = null;

      for (let i = 0; i < style.layers.length; i++) {
        const layer = style.layers[i];
        const id = (layer.id || '').toLowerCase();
        const srcLayer = (layer['source-layer'] || '').toLowerCase();

        if (!firstSymbolLayerId && layer.type === 'symbol') {
          firstSymbolLayerId = layer.id;
        }

        // ভেক্টর সোর্স থেকে বিল্ডিং সোর্স খুঁজে বের করা
        if (!buildingSource && (srcLayer === 'building' || id.indexOf('building') !== -1) && layer.source) {
          buildingSource = layer.source;
          if (layer['source-layer']) {
            buildingSourceLayer = layer['source-layer'];
          }
        }

        // আমাদের নিজস্ব কাস্টম লেয়ারগুলো বাদ দাও
        if (id.indexOf('hometurf-') === 0) continue;

        try {
          if (layer.type === 'background') {
            this.map.setPaintProperty(layer.id, 'background-color', theme.background);
          } else if (layer.type === 'fill') {
            if (srcLayer === 'water' || id.indexOf('water') !== -1) {
              this.map.setPaintProperty(layer.id, 'fill-color', theme.water);
            } else if (
              id.indexOf('park') !== -1 ||
              id.indexOf('grass') !== -1 ||
              id.indexOf('wood') !== -1 ||
              id.indexOf('forest') !== -1 ||
              id.indexOf('green') !== -1 ||
              srcLayer === 'park' ||
              srcLayer === 'landcover'
            ) {
              this.map.setPaintProperty(layer.id, 'fill-color', theme.park);
            } else if (srcLayer === 'building' || id.indexOf('building') !== -1) {
              this.map.setPaintProperty(layer.id, 'fill-color', theme.buildingBase);
              this.map.setPaintProperty(layer.id, 'fill-opacity', 0.85);
            } else if (srcLayer === 'landuse' || id.indexOf('land') !== -1 || id.indexOf('residential') !== -1) {
              this.map.setPaintProperty(layer.id, 'fill-color', theme.land);
            }
          } else if (layer.type === 'fill-extrusion') {
            // স্টাইলের ডিফল্ট 3D বিল্ডিং থাকলে সেটি আমাদের কাস্টম থিমে রাঙিয়ে দাও
            if (srcLayer === 'building' || id.indexOf('building') !== -1) {
              this._styleBuildingExtrusionLayer(layer.id, theme);
            }
          } else if (layer.type === 'line') {
            if (srcLayer === 'waterway' || id.indexOf('waterway') !== -1 || id.indexOf('river') !== -1) {
              this.map.setPaintProperty(layer.id, 'line-color', theme.waterway);
            } else if (id.indexOf('rail') !== -1) {
              this.map.setPaintProperty(layer.id, 'line-color', theme.railway);
            } else if (
              srcLayer === 'transportation' ||
              id.indexOf('road') !== -1 ||
              id.indexOf('highway') !== -1 ||
              id.indexOf('street') !== -1 ||
              id.indexOf('bridge') !== -1 ||
              id.indexOf('tunnel') !== -1
            ) {
              const isCasing = id.indexOf('casing') !== -1 || id.indexOf('outline') !== -1;
              const isMajor =
                id.indexOf('motorway') !== -1 ||
                id.indexOf('trunk') !== -1 ||
                id.indexOf('primary') !== -1 ||
                id.indexOf('secondary') !== -1;
              const isPath =
                id.indexOf('path') !== -1 ||
                id.indexOf('footway') !== -1 ||
                id.indexOf('track') !== -1 ||
                id.indexOf('pedestrian') !== -1;

              if (isPath) {
                this.map.setPaintProperty(layer.id, 'line-color', theme.roadPath);
              } else if (isMajor) {
                this.map.setPaintProperty(
                  layer.id,
                  'line-color',
                  isCasing ? theme.roadMajorCasing : theme.roadMajor
                );
              } else {
                this.map.setPaintProperty(
                  layer.id,
                  'line-color',
                  isCasing ? theme.roadMinorCasing : theme.roadMinor
                );
              }
            }
          } else if (layer.type === 'symbol') {
            if (layer.layout && layer.layout['text-field']) {
              this.map.setPaintProperty(layer.id, 'text-color', theme.labelText);
              this.map.setPaintProperty(layer.id, 'text-halo-color', theme.labelHalo);
              this.map.setPaintProperty(layer.id, 'text-halo-width', 1.4);
            }
          }
        } catch (_) {
          // কোনো লেয়ারে নির্দিষ্ট প্রপার্টি সাপোর্ট না করলে নিরাপদে স্কিপ করবে
        }
      }

      // আমাদের নিজস্ব ৩ডি বিল্ডিং লেয়ার যুক্ত বা আপডেট করা
      this._ensure3DBuildingsLayer(buildingSource, buildingSourceLayer, firstSymbolLayerId, theme);

      // GPS রাউটের রং আপডেট করা
      this._updateRouteThemeColors(theme);
    },

    _ensure3DBuildingsLayer: function (sourceId, sourceLayer, beforeLayerId, theme) {
      if (!this.map || !sourceId) return;
      const bCfg = this.config.BUILDINGS_3D;
      const existing = this.map.getLayer(bCfg.layerId);

      if (existing) {
        this._styleBuildingExtrusionLayer(bCfg.layerId, theme);
        return;
      }

      const defaultH = bCfg.defaultHeightMeters || 10;
      const mult = bCfg.heightMultiplier || 1.15;

      try {
        this.map.addLayer(
          {
            id: bCfg.layerId,
            source: sourceId,
            'source-layer': sourceLayer || 'building',
            type: 'fill-extrusion',
            minzoom: bCfg.minZoom || 14.2,
            paint: {
              'fill-extrusion-color': [
                'interpolate',
                ['linear'],
                ['coalesce', ['get', 'render_height'], ['get', 'height'], defaultH],
                0,
                theme.buildingBase,
                14,
                theme.buildingMid,
                32,
                theme.buildingTall
              ],
              'fill-extrusion-height': [
                'interpolate',
                ['linear'],
                ['zoom'],
                14.2,
                0,
                15.0,
                ['*', ['coalesce', ['get', 'render_height'], ['get', 'height'], defaultH], mult]
              ],
              'fill-extrusion-base': [
                'coalesce',
                ['get', 'render_min_height'],
                ['get', 'min_height'],
                0
              ],
              'fill-extrusion-opacity': bCfg.opacity || 0.92,
              'fill-extrusion-vertical-gradient': true
            }
          },
          beforeLayerId || undefined
        );
      } catch (_) {
        // যদি স্টাইলে ইতিমধ্যেই বিল্ডিং এক্সট্রুশন থাকে তবে সেটাই কাজ করবে
      }
    },

    _styleBuildingExtrusionLayer: function (layerId, theme) {
      const defaultH = this.config.BUILDINGS_3D.defaultHeightMeters || 10;
      try {
        this.map.setPaintProperty(layerId, 'fill-extrusion-color', [
          'interpolate',
          ['linear'],
          ['coalesce', ['get', 'render_height'], ['get', 'height'], defaultH],
          0,
          theme.buildingBase,
          14,
          theme.buildingMid,
          32,
          theme.buildingTall
        ]);
        this.map.setPaintProperty(layerId, 'fill-extrusion-opacity', this.config.BUILDINGS_3D.opacity || 0.92);
      } catch (_) {}
    },

    /* =========================================================
       ৩. ক্যামেরা মোড ও GTA Chase Camera আপডেট
       ========================================================= */
    getCameraMode: function () {
      const modes = this.config.CAMERA_MODES;
      return modes[this.currentCameraIndex] || modes[0];
    },

    isExploreMode: function () {
      const mode = this.getCameraMode();
      return Boolean(mode && mode.id === 'explore');
    },

    setCameraMode: function (modeId) {
      const idx = this._resolveCameraIndex(modeId);
      this.currentCameraIndex = idx;
      const mode = this.getCameraMode();
      this._saveStorage(this.config.STORAGE_KEYS.camera, mode.id);
      this._applyCameraModeVisuals(true);

      if (typeof this.options.onCameraChange === 'function') {
        this.options.onCameraChange(mode);
      }
      return mode;
    },

    cycleCameraMode: function () {
      const modes = this.config.CAMERA_MODES;
      const nextIdx = (this.currentCameraIndex + 1) % modes.length;
      return this.setCameraMode(modes[nextIdx].id);
    },

    _computeEffectiveOffsetY: function (mode) {
      if (!mode || !mode.vehicleOffsetY) return 0;
      const vh = global.innerHeight || 700;
      // ছোট বা ল্যান্ডস্কেপ স্ক্রিনে যানবাহন যাতে নিচের HUD-এ ধাক্কা না খায়
      const maxSafeOffset = Math.max(40, Math.floor(vh * 0.14));
      return Math.min(mode.vehicleOffsetY, maxSafeOffset);
    },

    _applyCameraModeVisuals: function (animate) {
      const mode = this.getCameraMode();
      const offsetY = this._computeEffectiveOffsetY(mode);

      // CSS ভেরিয়েবল ও ভেইকেল ওভারলে ভিজিবিলিটি
      document.documentElement.style.setProperty('--vehicle-offset-y', offsetY + 'px');

      const vehicleStage = document.getElementById('vehicle-stage');
      const showCenterVehicle = !mode.interactive && !this.pinMode;
      if (vehicleStage) {
        vehicleStage.classList.toggle('is-hidden', !showCenterVehicle);
      }

      // এক্সপ্লোর বা পিন মোডে ম্যাপে পার্ক করা গাড়ির চিহ্ন দেখাও
      this._syncParkedVehicleMarker(!showCenterVehicle);

      if (!this.map) return;

      // পিন মোড অথবা এক্সপ্লোর মোডে ম্যাপ ড্র্যাগ/জুম চালু থাকবে
      const allowInteract = Boolean(mode.interactive || this.pinMode);
      this._setMapInteractivity(allowInteract);

      const targetPitch = this.isRasterFallback ? Math.min(mode.pitch, 45) : mode.pitch;
      const pos = this.lastPlayerPos || this.config.MAP.defaultSpawn;

      if (animate) {
        this.map.easeTo({
          center: [pos.lng, pos.lat],
          zoom: mode.zoom,
          pitch: this.pinMode ? 12 : targetPitch,
          bearing: mode.followBearing && !this.pinMode ? pos.bearing : 0,
          padding: { top: showCenterVehicle ? offsetY * 2 : 0, bottom: 0, left: 0, right: 0 },
          duration: 550
        });
      } else {
        try {
          this.map.setPadding({ top: showCenterVehicle ? offsetY * 2 : 0, bottom: 0, left: 0, right: 0 });
        } catch (_) {}
      }
    },

    _setMapInteractivity: function (enabled) {
      if (!this.map) return;
      const handlers = ['dragPan', 'scrollZoom', 'boxZoom', 'dragRotate', 'doubleClickZoom', 'touchZoomRotate', 'touchPitch'];
      for (let i = 0; i < handlers.length; i++) {
        const h = this.map[handlers[i]];
        if (!h) continue;
        try {
          if (enabled) h.enable();
          else h.disable();
        } catch (_) {}
      }
    },

    updateCamera: function (lng, lat, bearing, speedKmh) {
      this.lastPlayerPos = { lng: lng, lat: lat, bearing: bearing };

      if (!this.ready || !this.map) return;

      // এক্সপ্লোর বা পিন মোডে ইউজারের ক্যামেরা দখল করব না—শুধু পার্ক করা মার্কার আপডেট করব
      if (this.pinMode || this.isExploreMode()) {
        if (this.parkedVehicleMarker) {
          this.parkedVehicleMarker.setLngLat([lng, lat]);
        }
        return;
      }

      const mode = this.getCameraMode();
      const offsetY = this._computeEffectiveOffsetY(mode);
      const absSpeed = Math.abs(speedKmh || 0);

      // স্পিড বাড়লে GTA-র মতো হালকা জুম-আউট ইফেক্ট
      const speedZoomDrop = Math.min(0.85, (absSpeed / 100) * 0.78);
      const targetZoom = Math.max(this.config.MAP.minZoom, mode.zoom - speedZoomDrop);
      const targetPitch = this.isRasterFallback ? Math.min(mode.pitch, 45) : mode.pitch;

      this.map.jumpTo({
        center: [lng, lat],
        bearing: mode.followBearing ? bearing : 0,
        pitch: targetPitch,
        zoom: targetZoom,
        padding: { top: offsetY * 2, bottom: 0, left: 0, right: 0 }
      });
    },

    flyToLocation: function (lng, lat, bearing, customZoom) {
      this.lastPlayerPos = {
        lng: lng,
        lat: lat,
        bearing: typeof bearing === 'number' ? bearing : (this.lastPlayerPos ? this.lastPlayerPos.bearing : 0)
      };

      if (!this.ready || !this.map) return;
      const mode = this.getCameraMode();
      const offsetY = this._computeEffectiveOffsetY(mode);
      const showCenterVehicle = !mode.interactive && !this.pinMode;
      const targetPitch = this.isRasterFallback ? Math.min(mode.pitch, 45) : mode.pitch;

      if (this.parkedVehicleMarker) {
        this.parkedVehicleMarker.setLngLat([lng, lat]);
      }

      this.map.flyTo({
        center: [lng, lat],
        zoom: typeof customZoom === 'number' ? customZoom : mode.zoom,
        pitch: this.pinMode ? 12 : targetPitch,
        bearing: mode.followBearing && !this.pinMode ? this.lastPlayerPos.bearing : 0,
        padding: { top: showCenterVehicle ? offsetY * 2 : 0, bottom: 0, left: 0, right: 0 },
        speed: 1.8,
        curve: 1.2,
        essential: true
      });
    },

    resize: function () {
      if (!this.map) return;
      try {
        this.map.resize();
        if (this.ready) {
          this._applyCameraModeVisuals(false);
        }
      } catch (_) {}
    },

    /* =========================================================
       ৪. নেত্রকোণা ল্যান্ডমার্ক ও কুড়পাড়ে "আমার বাসা" সেফ হাউস পিন
       ========================================================= */
    _renderLandmarkMarkers: function () {
      const self = this;
      this._clearLandmarkMarkers();
      if (!this.map) return;

      const list = this.config.LANDMARKS || [];
      for (let i = 0; i < list.length; i++) {
        const lm = list[i];
        const el = document.createElement('div');
        el.className = 'ht-landmark-marker' + (lm.isKurpar ? ' is-kurpar' : '');
        el.innerHTML =
          '<span class="ht-landmark-label">' + lm.name + '</span>' +
          '<span class="ht-landmark-dot"></span>';

        el.addEventListener('click', function (ev) {
          if (self.pinMode) return; // পিন মোডে ম্যাপ ক্লিক কাজ করতে দাও
          ev.stopPropagation();
          if (typeof self.options.onLandmarkClick === 'function') {
            self.options.onLandmarkClick(lm);
          }
        });

        const marker = new global.maplibregl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([lm.lng, lm.lat])
          .addTo(this.map);

        this.landmarkMarkers.push(marker);
      }
    },

    _clearLandmarkMarkers: function () {
      for (let i = 0; i < this.landmarkMarkers.length; i++) {
        try { this.landmarkMarkers[i].remove(); } catch (_) {}
      }
      this.landmarkMarkers = [];
    },

    _renderHomeMarker: function () {
      if (this.homeMarker) {
        try { this.homeMarker.remove(); } catch (_) {}
        this.homeMarker = null;
      }

      if (!this.map || !this.homeLocation) return;

      const el = document.createElement('div');
      el.className = 'ht-home-marker';
      el.innerHTML =
        '<span class="ht-home-badge">আমার বাসা</span>' +
        '<span class="ht-home-pin"></span>';

      this.homeMarker = new global.maplibregl.Marker({ element: el, anchor: 'bottom' })
        .setLngLat([this.homeLocation.lng, this.homeLocation.lat])
        .addTo(this.map);
    },

    _syncParkedVehicleMarker: function (visible) {
      if (!this.map) return;
      if (!visible) {
        if (this.parkedVehicleMarker) {
          try { this.parkedVehicleMarker.remove(); } catch (_) {}
          this.parkedVehicleMarker = null;
        }
        return;
      }

      const pos = this.lastPlayerPos || this.config.MAP.defaultSpawn;
      if (!this.parkedVehicleMarker) {
        const el = document.createElement('div');
        el.style.width = '18px';
        el.style.height = '18px';
        el.style.borderRadius = '50%';
        el.style.background = '#f59e0b';
        el.style.border = '3px solid #ffffff';
        el.style.boxShadow = '0 0 14px rgba(245, 158, 11, 0.9)';

        this.parkedVehicleMarker = new global.maplibregl.Marker({ element: el, anchor: 'center' })
          .setLngLat([pos.lng, pos.lat])
          .addTo(this.map);
      } else {
        this.parkedVehicleMarker.setLngLat([pos.lng, pos.lat]);
      }
    },

    setPinMode: function (active) {
      this.pinMode = Boolean(active);

      const mapEl = this.map ? this.map.getCanvasContainer() : null;
      if (mapEl) {
        mapEl.style.cursor = this.pinMode ? 'crosshair' : '';
      }

      const banner = document.getElementById('pin-mode-banner');
      if (banner) {
        banner.classList.toggle('hidden', !this.pinMode);
      }

      const pinBtn = document.getElementById('btn-pin-home');
      if (pinBtn) {
        pinBtn.classList.toggle('is-active', this.pinMode);
      }

      if (this.ready && this.map) {
        this._applyCameraModeVisuals(true);
        // পিন মোডে গেলে কুড়পাড়ের দিকে একটু টপ-ডাউন জুম করে দাও যাতে নিজের বাসা সহজে চেনা যায়
        if (this.pinMode) {
          const target = this.homeLocation || this.config.MAP.defaultSpawn;
          this.map.easeTo({
            center: [target.lng, target.lat],
            zoom: 17.8,
            pitch: 10,
            bearing: 0,
            padding: { top: 0, bottom: 0, left: 0, right: 0 },
            duration: 600
          });
        }
      }

      return this.pinMode;
    },

    isPinMode: function () {
      return this.pinMode;
    },

    getHomeLocation: function () {
      return this.homeLocation;
    },

    setHomeLocation: function (lng, lat) {
      this.homeLocation = {
        lng: Number(lng),
        lat: Number(lat),
        savedAt: Date.now()
      };
      this.routeCoords = null;
      this._saveStorage(this.config.STORAGE_KEYS.home, JSON.stringify(this.homeLocation));
      this._renderHomeMarker();

      if (this.homeGpsActive && this.lastPlayerPos) {
        this.updateHomeGps(this.lastPlayerPos.lng, this.lastPlayerPos.lat, true);
      }
      return this.homeLocation;
    },

    /* =========================================================
       ৫. হোম GPS গাইড লাইন (রাস্তা-ভিত্তিক OSRM + তাৎক্ষণিক ফলব্যাক)
       ========================================================= */
    _ensureHomeRouteLayers: function () {
      if (!this.map) return;
      const theme = this.config.THEMES[this.currentTheme] || this.config.THEMES.night;

      if (!this.map.getSource('hometurf-home-route')) {
        this.map.addSource('hometurf-home-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: [] }
          }
        });
      }

      if (!this.map.getLayer('hometurf-home-route-glow')) {
        this.map.addLayer({
          id: 'hometurf-home-route-glow',
          type: 'line',
          source: 'hometurf-home-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': theme.gpsLine,
            'line-width': 12,
            'line-opacity': 0.25,
            'line-blur': 4
          }
        });
      }

      if (!this.map.getLayer('hometurf-home-route-line')) {
        this.map.addLayer({
          id: 'hometurf-home-route-line',
          type: 'line',
          source: 'hometurf-home-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': theme.gpsLine,
            'line-width': 4.5,
            'line-dasharray': [1.6, 1.2],
            'line-opacity': 0.95
          }
        });
      }
    },

    _updateRouteThemeColors: function (theme) {
      if (!this.map || !theme) return;
      try {
        if (this.map.getLayer('hometurf-home-route-glow')) {
          this.map.setPaintProperty('hometurf-home-route-glow', 'line-color', theme.gpsLine);
        }
        if (this.map.getLayer('hometurf-home-route-line')) {
          this.map.setPaintProperty('hometurf-home-route-line', 'line-color', theme.gpsLine);
        }
      } catch (_) {}
    },

    toggleHomeGps: function (forceState) {
      const next = typeof forceState === 'boolean' ? forceState : !this.homeGpsActive;

      if (next && !this.homeLocation) {
        return false;
      }

      this.homeGpsActive = next;
      const btn = document.getElementById('btn-go-home');
      if (btn) {
        btn.classList.toggle('is-active', this.homeGpsActive);
      }

      if (!this.homeGpsActive) {
        this.routeCoords = null;
        this._setRouteGeoJSON([]);
      } else if (this.lastPlayerPos) {
        this.updateHomeGps(this.lastPlayerPos.lng, this.lastPlayerPos.lat, true);
      }

      return this.homeGpsActive;
    },

    isHomeGpsActive: function () {
      return this.homeGpsActive;
    },

    updateHomeGps: function (playerLng, playerLat, forceRefetch) {
      if (!this.ready || !this.map || !this.homeGpsActive || !this.homeLocation) return;

      // তাৎক্ষণিক লাইন আপডেট (রাস্তার রাউট লোড না হওয়া পর্যন্ত বা আপডেটের ফাঁকে)
      if (!this.routeCoords || this.routeCoords.length < 2) {
        this._setRouteGeoJSON([
          [playerLng, playerLat],
          [this.homeLocation.lng, this.homeLocation.lat]
        ]);
      } else {
        // বিদ্যমান রাস্তা-রাউটের শুরুটা প্লেয়ারের বর্তমান পজিশনের সাথে জুড়ে রাখা
        const liveCoords = this.routeCoords.slice();
        liveCoords[0] = [playerLng, playerLat];
        this._setRouteGeoJSON(liveCoords);
      }

      // প্রতি ১২ সেকেন্ড পরপর (বা ফোর্স করলে) ফ্রি OSRM থেকে বাস্তব রাস্তার রাউট আনা
      const now = Date.now();
      if (!this.routeFetchInProgress && (forceRefetch || now - this.lastRouteFetchTime > 12000)) {
        this._fetchRoadRouteToHome(playerLng, playerLat);
      }
    },

    _fetchRoadRouteToHome: function (fromLng, fromLat) {
      const self = this;
      if (!this.homeLocation || typeof global.fetch !== 'function') return;

      this.routeFetchInProgress = true;
      this.lastRouteFetchTime = Date.now();

      const url =
        'https://router.project-osrm.org/route/v1/driving/' +
        fromLng.toFixed(6) + ',' + fromLat.toFixed(6) + ';' +
        this.homeLocation.lng.toFixed(6) + ',' + this.homeLocation.lat.toFixed(6) +
        '?overview=full&geometries=geojson';

      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = setTimeout(function () {
        if (controller) controller.abort();
      }, 4500);

      global
        .fetch(url, controller ? { signal: controller.signal } : undefined)
        .then(function (res) {
          if (!res.ok) throw new Error('OSRM status ' + res.status);
          return res.json();
        })
        .then(function (data) {
          if (
            self.homeGpsActive &&
            data &&
            data.routes &&
            data.routes[0] &&
            data.routes[0].geometry &&
            Array.isArray(data.routes[0].geometry.coordinates)
          ) {
            self.routeCoords = data.routes[0].geometry.coordinates;
            self._setRouteGeoJSON(self.routeCoords);
          }
        })
        .catch(function () {
          // নেটওয়ার্ক বা OSRM ধীর হলে সরাসরি GPS লাইনই নিরাপদে চলতে থাকবে
        })
        .finally(function () {
          clearTimeout(timer);
          self.routeFetchInProgress = false;
        });
    },

    _setRouteGeoJSON: function (coords) {
      if (!this.map) return;
      const src = this.map.getSource('hometurf-home-route');
      if (!src) return;
      try {
        src.setData({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: coords
          }
        });
      } catch (_) {}
    },

    /* =========================================================
       ৬. অভ্যন্তরীণ হেল্পার ও স্টোরেজ ফাংশন
       ========================================================= */
    getMap: function () {
      return this.map;
    },

    isReady: function () {
      return this.ready;
    },

    _resolveCameraIndex: function (cameraId) {
      const saved = cameraId || this._readStorage(this.config.STORAGE_KEYS.camera);
      const modes = this.config.CAMERA_MODES || [];
      for (let i = 0; i < modes.length; i++) {
        if (modes[i].id === saved) return i;
      }
      return 0;
    },

    _loadSavedTheme: function (overrideTheme) {
      const t = overrideTheme || this._readStorage(this.config.STORAGE_KEYS.theme);
      return t === 'day' ? 'day' : 'night';
    },

    _loadSavedHome: function () {
      const raw = this._readStorage(this.config.STORAGE_KEYS.home);
      if (!raw) return null;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && Number.isFinite(parsed.lng) && Number.isFinite(parsed.lat)) {
          return parsed;
        }
      } catch (_) {}
      return null;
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
    },

    _emitStatus: function (msg) {
      if (typeof this.options.onStatus === 'function') {
        this.options.onStatus(msg);
      }
    },

    _emitError: function (msg) {
      if (typeof this.options.onError === 'function') {
        this.options.onError(msg);
      }
    }
  };

  global.HomeTurfMapEngine = HomeTurfMapEngine;
})(window);
