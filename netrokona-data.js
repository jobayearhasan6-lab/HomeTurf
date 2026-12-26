/* =========================================================
   HomeTurf — নেত্রকোণা ২ডি বাস্তব ম্যাপ ডেটা ও স্পেশাল ইনডেক্স (ধাপ ৩)
   শুধু নেত্রকোণা শহরের লকড সীমানা • বাস্তব OSM ডেটা লোডার • ৬০ FPS গ্রিড
   ========================================================= */

(function (global) {
  'use strict';

  const METERS_PER_DEG_LAT = 111320;
  const GRID_CELL_SIZE = 180; // মিটার (Viewport Culling ও দ্রুত কলিশনের জন্য)
  const IDB_NAME = 'HomeTurfNetrokonaDB';
  const IDB_STORE = 'mapCache';
  const IDB_KEY = 'netrokona_v2';

  // শুধু নেত্রকোণা পৌরসভা ও আশেপাশের শহরের কঠোর সীমানা (প্রায় ৩.৬ কিমি × ৩.০ কিমি)
  const BOUNDS = {
    minLng: 90.7080, // পশ্চিম: রাজুর বাজার প্রবেশপথ
    maxLng: 90.7440, // পূর্ব: নেত্রকোণা সরকারি কলেজ ও সাতপাই
    minLat: 24.8670, // দক্ষিণ: নাগড়া ও কাইলাটির মোড়
    maxLat: 24.8940, // উত্তর: মগড়া নদী ও মোক্তারপাড়া ব্রিজের ওপার
    playMargin: 65   // সীমানার ভেতর লাল-সাদা ব্যারিকেড মার্জিন (মিটার)
  };

  const CENTER_LAT = (BOUNDS.minLat + BOUNDS.maxLat) * 0.5;
  const METERS_PER_DEG_LNG = METERS_PER_DEG_LAT * Math.cos((CENTER_LAT * Math.PI) / 180);
  const WORLD_WIDTH = (BOUNDS.maxLng - BOUNDS.minLng) * METERS_PER_DEG_LNG;
  const WORLD_HEIGHT = (BOUNDS.maxLat - BOUNDS.minLat) * METERS_PER_DEG_LAT;

  const OVERPASS_ENDPOINTS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://lz4.overpass-api.de/api/interpreter'
  ];

  /* ---------- সাহায্যকারী জিও-কনভার্সন ---------- */
  function lngLatToWorld(lng, lat) {
    return {
      x: (lng - BOUNDS.minLng) * METERS_PER_DEG_LNG,
      y: (BOUNDS.maxLat - lat) * METERS_PER_DEG_LAT
    };
  }

  function worldToLngLat(x, y) {
    return {
      lng: BOUNDS.minLng + x / METERS_PER_DEG_LNG,
      lat: BOUNDS.maxLat - y / METERS_PER_DEG_LAT
    };
  }

  function computeBBox(pts, pad) {
    const p = pad || 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const x = pts[i][0];
      const y = pts[i][1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return [minX - p, minY - p, maxX + p, maxY + p];
  }

  function distPointToSegmentSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0.00001) {
      t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
    }
    const cx = ax + t * dx;
    const cy = ay + t * dy;
    const ex = px - cx;
    const ey = py - cy;
    return { distSq: ex * ex + ey * ey, cx: cx, cy: cy, dx: dx, dy: dy };
  }

  function pointInPolygon(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1];
      const xj = pts[j][0], yj = pts[j][1];
      const intersect =
        yi > y !== yj > y &&
        x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  /* ---------- IndexedDB লোকাল ক্যাশ হেল্পার ---------- */
  function openCacheDB() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = function (ev) {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error || new Error('DB open error')); };
      } catch (err) {
        reject(err);
      }
    });
  }

  function readCachedWorld() {
    return openCacheDB()
      .then(function (db) {
        return new Promise(function (resolve) {
          try {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const store = tx.objectStore(IDB_STORE);
            const req = store.get(IDB_KEY);
            req.onsuccess = function () { resolve(req.result || null); };
            req.onerror = function () { resolve(null); };
          } catch (_) {
            resolve(null);
          }
        });
      })
      .catch(function () { return null; });
  }

  function writeCachedWorld(worldObj) {
    return openCacheDB()
      .then(function (db) {
        return new Promise(function (resolve) {
          try {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put(worldObj, IDB_KEY);
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { resolve(false); };
          } catch (_) {
            resolve(false);
          }
        });
      })
      .catch(function () { return false; });
  }

  /* =========================================================
     মূল HomeTurfData মডিউল
     ========================================================= */
  const HomeTurfData = {
    appName: 'HomeTurf',
    cityNameBn: 'নেত্রকোণা',
    version: '2.0.0',

    STORAGE_KEYS: {
      home: 'hometurf2d_home_v1',
      theme: 'hometurf2d_theme_v1',
      vehicle: 'hometurf2d_vehicle_v1',
      sound: 'hometurf2d_sound_v1',
      lastPos: 'hometurf2d_last_pos_v1'
    },

    BOUNDS: {
      minLng: BOUNDS.minLng,
      maxLng: BOUNDS.maxLng,
      minLat: BOUNDS.minLat,
      maxLat: BOUNDS.maxLat,
      width: WORLD_WIDTH,
      height: WORLD_HEIGHT,
      playMargin: BOUNDS.playMargin,
      playMinX: BOUNDS.playMargin,
      playMaxX: WORLD_WIDTH - BOUNDS.playMargin,
      playMinY: BOUNDS.playMargin,
      playMaxY: WORLD_HEIGHT - BOUNDS.playMargin
    },

    /* ---------- ২ডি GTA দিন ও রাতের রঙের প্যালেট ---------- */
    THEMES: {
      night: {
        id: 'night',
        label: 'রাতের নেত্রকোণা',
        ground: '#121a29',
        outsideBorder: '#080c15',
        park: '#153129',
        parkStroke: '#1e4a3d',
        pitch: '#174032',
        water: '#0f3654',
        waterEdge: '#1b557e',
        sidewalk: '#273449',
        roadMajor: '#1e2636',
        roadMinor: '#232e42',
        roadAlley: '#293548',
        roadLineMain: '#f59e0b',
        roadLineMinor: 'rgba(226, 232, 240, 0.34)',
        bridgeDeck: '#2d3b52',
        bridgeRail: '#94a3b8',
        railBed: '#282320',
        railTie: '#473c35',
        railTrack: '#94a3b8',
        buildingShadow: 'rgba(0, 0, 0, 0.42)',
        buildingRoofs: ['#25334a', '#2c3a52', '#223047', '#323f54', '#29384e', '#344157'],
        buildingStroke: '#425573',
        labelText: '#f1f5f9',
        labelBg: 'rgba(10, 15, 28, 0.78)',
        labelBorder: 'rgba(255, 255, 255, 0.16)',
        gpsLine: '#10b981',
        gpsGlow: 'rgba(16, 185, 129, 0.36)',
        borderStripeA: '#ef4444',
        borderStripeB: '#f8fafc',
        minimapBg: '#0b1220',
        ambientNightAlpha: 0.24
      },
      day: {
        id: 'day',
        label: 'দিনের নেত্রকোণা',
        ground: '#cfd8cc',
        outsideBorder: '#a8b5a6',
        park: '#9dd1a8',
        parkStroke: '#7bb98a',
        pitch: '#7ec48c',
        water: '#469cd6',
        waterEdge: '#2e7cb3',
        sidewalk: '#cbd5e1',
        roadMajor: '#39414f',
        roadMinor: '#4b5565',
        roadAlley: '#647082',
        roadLineMain: '#fbbf24',
        roadLineMinor: 'rgba(255, 255, 255, 0.5)',
        bridgeDeck: '#526074',
        bridgeRail: '#e2e8f0',
        railBed: '#786b60',
        railTie: '#574a40',
        railTrack: '#d1d5db',
        buildingShadow: 'rgba(15, 23, 42, 0.24)',
        buildingRoofs: ['#d7c8b8', '#c8d1db', '#dfb9a4', '#bfc9d4', '#d4d0c5', '#c5b8b0'],
        buildingStroke: '#7c8899',
        labelText: '#0f172a',
        labelBg: 'rgba(255, 255, 255, 0.88)',
        labelBorder: 'rgba(15, 23, 42, 0.16)',
        gpsLine: '#059669',
        gpsGlow: 'rgba(5, 150, 105, 0.32)',
        borderStripeA: '#dc2626',
        borderStripeB: '#ffffff',
        minimapBg: '#dce5d9',
        ambientNightAlpha: 0
      }
    },

    /* ---------- যানবাহন স্পেসিফিকেশন (২ডি ফিজিক্স + আসল মাপ মিটারে) ---------- */
    VEHICLES: [
      {
        id: 'bike',
        name: 'বাইক',
        lengthM: 2.8,
        widthM: 1.3,
        radiusM: 1.15,
        maxSpeedKmh: 76,
        maxReverseKmh: 14,
        accel: 34,
        brake: 58,
        drag: 10.5,
        offroadDrag: 22,
        turnRate: 148,
        driftTurnBonus: 1.38,
        primaryColor: '#f59e0b',
        secondaryColor: '#1e293b',
        hornFreq: [520, 660]
      },
      {
        id: 'auto',
        name: 'অটো',
        lengthM: 3.9,
        widthM: 2.0,
        radiusM: 1.55,
        maxSpeedKmh: 48,
        maxReverseKmh: 12,
        accel: 24,
        brake: 48,
        drag: 12.5,
        offroadDrag: 26,
        turnRate: 126,
        driftTurnBonus: 1.32,
        primaryColor: '#10b981',
        secondaryColor: '#fde047',
        hornFreq: [410, 515]
      },
      {
        id: 'car',
        name: 'কার',
        lengthM: 4.9,
        widthM: 2.25,
        radiusM: 1.8,
        maxSpeedKmh: 106,
        maxReverseKmh: 24,
        accel: 38,
        brake: 64,
        drag: 9.0,
        offroadDrag: 24,
        turnRate: 104,
        driftTurnBonus: 1.48,
        primaryColor: '#38bdf8',
        secondaryColor: '#0f172a',
        hornFreq: [330, 415]
      }
    ],

    /* ---------- নেত্রকোণার বাস্তব ল্যান্ডমার্কসমূহ (সঠিক ভূগোল অনুযায়ী) ---------- */
    LANDMARKS: [
      {
        id: 'kurpar',
        name: 'কুড়পাড়',
        fullName: 'কুড়পাড়, নেত্রকোণা',
        desc: 'জনবহুল শহুরে পাড়া, ঘন বাড়িঘর, পাকা গলি ও হোম জোন',
        tag: 'হোম জোন',
        lng: 90.7224,
        lat: 24.8816,
        headingDeg: 75,
        radiusMeters: 420,
        isKurpar: true
      },
      {
        id: 'moktarpara',
        name: 'মোক্তারপাড়া ও শহীদ মিনার',
        fullName: 'মোক্তারপাড়া, নেত্রকোণা',
        desc: 'শহীদ মিনার, মাঠ/স্টেডিয়াম ও শহরের মূল সাংস্কৃতিক প্রাণকেন্দ্র',
        tag: 'ঐতিহ্য',
        lng: 90.7262,
        lat: 24.8842,
        headingDeg: 25,
        radiusMeters: 340,
        isKurpar: false
      },
      {
        id: 'moktarpara-bridge',
        name: 'মোক্তারপাড়া ব্রিজ',
        fullName: 'মোক্তারপাড়া ব্রিজ (মগড়া নদী)',
        desc: 'মগড়া নদীর ওপর শহরের আইকনিক সেতু',
        tag: 'নদী ও ব্রিজ',
        lng: 90.7252,
        lat: 24.8878,
        headingDeg: 0,
        radiusMeters: 280,
        isKurpar: false
      },
      {
        id: 'choto-bazar',
        name: 'ছোট বাজার ও দত্ত মার্কেট',
        fullName: 'ছোট বাজার, নেত্রকোণা',
        desc: 'কুড়পাড়ের পূর্বে ব্যস্ত মোড় ও শহরের মধ্যমণি বাজার',
        tag: 'বাজার',
        lng: 90.7278,
        lat: 24.8820,
        headingDeg: 85,
        radiusMeters: 300,
        isKurpar: false
      },
      {
        id: 'boro-bazar',
        name: 'বড় বাজার ও তেরি বাজার',
        fullName: 'বড় বাজার ও তেরি বাজার',
        desc: 'মগড়া নদীর বাঁক ঘেঁষে পুরোনো ও সবচেয়ে ব্যস্ত বাণিজ্যিক এলাকা',
        tag: 'বাজার',
        lng: 90.7296,
        lat: 24.8844,
        headingDeg: 110,
        radiusMeters: 340,
        isKurpar: false
      },
      {
        id: 'sadar-hospital',
        name: 'আধুনিক সদর হাসপাতাল',
        fullName: 'সদর হাসপাতাল রোড, নেত্রকোণা',
        desc: 'কুড়পাড়ের দক্ষিণে সদর হাসপাতাল ও মেইন রোড সংযোগ',
        tag: 'সেবা',
        lng: 90.7234,
        lat: 24.8794,
        headingDeg: 40,
        radiusMeters: 270,
        isKurpar: false
      },
      {
        id: 'court-station',
        name: 'কোর্ট স্টেশন ও কালেক্টরেট',
        fullName: 'কোর্ট স্টেশন, নেত্রকোণা',
        desc: 'কোর্ট রেলস্টেশন ও পূর্ব-দক্ষিণ প্রশাসনিক এলাকা',
        tag: 'স্টেশন',
        lng: 90.7314,
        lat: 24.8774,
        headingDeg: 95,
        radiusMeters: 320,
        isKurpar: false
      },
      {
        id: 'satpai-rail',
        name: 'সাতপাই রেলক্রসিং',
        fullName: 'সাতপাই রেলক্রসিং, নেত্রকোণা',
        desc: 'নদী পার হয়ে সাতপাইয়ের রেললাইন ও কলেজ রোড সংযোগ',
        tag: 'রেললাইন',
        lng: 90.7342,
        lat: 24.8784,
        headingDeg: 105,
        radiusMeters: 320,
        isKurpar: false
      },
      {
        id: 'govt-college',
        name: 'নেত্রকোণা সরকারি কলেজ',
        fullName: 'সরকারি কলেজ রোড, সাতপাই',
        desc: 'সাতপাইয়ের পূর্বে কলেজ ক্যাম্পাস ও প্রশস্ত সোজা রাস্তা',
        tag: 'কলেজ',
        lng: 90.7376,
        lat: 24.8772,
        headingDeg: 90,
        radiusMeters: 380,
        isKurpar: false
      },
      {
        id: 'nagra',
        name: 'নাগড়া ও কাইলাটির মোড়',
        fullName: 'নাগড়া, নেত্রকোণা',
        desc: 'পশ্চিম-দক্ষিণ সংযোগ সড়ক ও ব্যস্ত চৌরাস্তা',
        tag: 'মোড়',
        lng: 90.7210,
        lat: 24.8742,
        headingDeg: 215,
        radiusMeters: 380,
        isKurpar: false
      },
      {
        id: 'rajur-bazar',
        name: 'রাজুর বাজার বাস স্ট্যান্ড',
        fullName: 'রাজুর বাজার (ময়মনসিংহ রোড)',
        desc: 'শহরের পশ্চিম প্রবেশপথ ও ময়মনসিংহ মহাসড়ক',
        tag: 'প্রবেশপথ',
        lng: 90.7145,
        lat: 24.8724,
        headingDeg: 65,
        radiusMeters: 440,
        isKurpar: false
      }
    ],

    /* ---------- ভবিষ্যতে নিজের ভয়েস / আঞ্চলিক সাউন্ডের হুক ---------- */
    AUDIO_HOOKS: {
      enabledByDefault: true,
      zoneAudioClips: {
        kurpar: null,
        moktarpara: null,
        'boro-bazar': null,
        'satpai-rail': null
      }
    },

    // লোড হওয়া ২ডি ওয়ার্ল্ড ও স্পেশাল গ্রিড
    world: null,
    grid: null,

    /* =========================================================
       ১. নেত্রকোণা বাস্তব ডেটা লোড পাইপলাইন
          ধাপ ক: ./netrokona-map.json (থাকলে ১ সেকেন্ডে অফলাইন লোড)
          ধাপ খ: ব্রাউজার IndexedDB ক্যাশ (দ্বিতীয়বার থেকে তাৎক্ষণিক)
          ধাপ গ: Overpass API (শুধু নেত্রকোণা BBOX থেকে আসল OSM ডেটা)
       ========================================================= */
    loadWorld: async function (callbacks) {
      const cb = callbacks || {};
      const onStatus = typeof cb.onStatus === 'function' ? cb.onStatus : function () {};
      const onProgress = typeof cb.onProgress === 'function' ? cb.onProgress : function () {};

      // ল্যান্ডমার্কগুলোর ২ডি ওয়ার্ল্ড কোঅর্ডিনেট প্রি-ক্যালকুলেট
      this._prepareLandmarks();

      // ধাপ ক: রিপোজিটরিতে আগে থেকে সেভ করা netrokona-map.json চেক
      onStatus('নেত্রকোণার লোকাল ম্যাপ ফাইল খোঁজা হচ্ছে...');
      onProgress(20);
      const localJson = await this._tryFetchLocalJson();
      if (localJson && localJson.roads && localJson.roads.length > 10) {
        onProgress(85);
        this._activateWorld(localJson, 'local-json');
        onProgress(100);
        return this.world;
      }

      // ধাপ খ: ব্রাউজারের IndexedDB ক্যাশ চেক
      onStatus('ক্যাশ করা নেত্রকোণা ম্যাপ চেক হচ্ছে...');
      onProgress(35);
      const cached = await readCachedWorld();
      if (cached && cached.roads && cached.roads.length > 10) {
        onProgress(88);
        this._activateWorld(cached, 'cache');
        onProgress(100);
        return this.world;
      }

      // ধাপ গ: Overpass API থেকে শুধু নেত্রকোণা শহরের আসল OSM ডেটা আনা
      onStatus('নেত্রকোণা ও কুড়পাড়ের আসল রাস্তা, নদী ও বাড়িঘর ডাউনলোড হচ্ছে...');
      onProgress(52);
      const osmRaw = await this._fetchNetrokonaFromOverpass(onStatus, onProgress);

      if (osmRaw && Array.isArray(osmRaw.elements) && osmRaw.elements.length > 20) {
        onStatus('নেত্রকোণার ২ডি স্ট্রিট ওয়ার্ল্ড সাজানো হচ্ছে...');
        onProgress(82);
        const compiled = this._compileOverpassData(osmRaw);
        if (compiled.roads.length > 8) {
          this._activateWorld(compiled, 'overpass');
          writeCachedWorld(compiled); // পরের বারের জন্য ব্যাকগ্রাউন্ডে সেভ
          onProgress(100);
          return this.world;
        }
      }

      throw new Error('নেত্রকোণার লাইভ ওপেনস্ট্রিটম্যাপ সার্ভার এখন ব্যস্ত। আবার চেষ্টা করুন অথবা বেসিক ম্যাপে শুরু করুন।');
    },

    // যদি সার্ভার ডাউন থাকে বা ইউজার অফলাইনে খেলতে চান
    loadFallbackWorld: function () {
      this._prepareLandmarks();
      const fallback = this._buildAccurateFallbackWorld();
      this._activateWorld(fallback, 'fallback');
      return this.world;
    },

    _tryFetchLocalJson: async function () {
      if (typeof global.fetch !== 'function') return null;
      try {
        const res = await global.fetch('./netrokona-map.json', { cache: 'default' });
        if (!res.ok) return null;
        const data = await res.json();
        if (data && data.version === 2 && Array.isArray(data.roads)) {
          return data;
        }
      } catch (_) {}
      return null;
    },

    _fetchNetrokonaFromOverpass: async function (onStatus, onProgress) {
      if (typeof global.fetch !== 'function') return null;

      const bbox =
        BOUNDS.minLat.toFixed(4) + ',' +
        BOUNDS.minLng.toFixed(4) + ',' +
        BOUNDS.maxLat.toFixed(4) + ',' +
        BOUNDS.maxLng.toFixed(4);

      const query =
        '[out:json][timeout:18];(' +
        'way["highway"]["highway"!~"steps|elevator|proposed|construction"](' + bbox + ');' +
        'way["building"](' + bbox + ');' +
        'way["waterway"~"river|canal|stream|riverbank"](' + bbox + ');' +
        'way["natural"="water"](' + bbox + ');' +
        'way["leisure"~"park|pitch|stadium|playground|garden"](' + bbox + ');' +
        'way["landuse"~"grass|recreation_ground|meadow|village_green"](' + bbox + ');' +
        'way["railway"~"rail|narrow_gauge"](' + bbox + ');' +
        'node["name"]["amenity"~"hospital|school|college|mosque|marketplace|bus_station|university"](' + bbox + ');' +
        'node["name"]["place"~"neighbourhood|suburb|quarter|locality|town"](' + bbox + ');' +
        ');out body;>;out skel qt;';

      for (let i = 0; i < OVERPASS_ENDPOINTS.length; i++) {
        const url = OVERPASS_ENDPOINTS[i];
        onStatus('আসল নেত্রকোণা ম্যাপ লোড হচ্ছে (সার্ভার ' + (i + 1) + '/' + OVERPASS_ENDPOINTS.length + ')...');
        onProgress(52 + i * 10);

        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = setTimeout(function () {
          if (controller) controller.abort();
        }, 16000);

        try {
          const res = await global.fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            body: 'data=' + encodeURIComponent(query),
            signal: controller ? controller.signal : undefined
          });
          clearTimeout(timer);
          if (res.ok) {
            const json = await res.json();
            if (json && Array.isArray(json.elements) && json.elements.length > 20) {
              return json;
            }
          }
        } catch (_) {
          clearTimeout(timer);
        }
      }
      return null;
    },

    /* =========================================================
       ২. Overpass OSM ডেটা -> হালকা ২ডি ক্যানভাস ওয়ার্ল্ড কম্পাইলার
       ========================================================= */
    _compileOverpassData: function (osm) {
      const nodes = new Map();
      const elements = osm.elements || [];

      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (el.type === 'node') {
          const pt = lngLatToWorld(el.lon, el.lat);
          nodes.set(el.id, [
            Math.round(pt.x * 10) / 10,
            Math.round(pt.y * 10) / 10,
            el.tags || null
          ]);
        }
      }

      const roads = [];
      const rails = [];
      const waters = [];
      const parks = [];
      const buildings = [];
      const pois = [];

      // POI নোড সংগ্রহ
      nodes.forEach(function (val) {
        const tags = val[2];
        if (!tags || !tags.name) return;
        const x = val[0], y = val[1];
        if (x < 0 || x > WORLD_WIDTH || y < 0 || y > WORLD_HEIGHT) return;
        const name = tags['name:bn'] || tags.name;
        pois.push({
          name: name,
          x: x,
          y: y,
          kind: tags.place || tags.amenity || 'poi'
        });
      });

      let bCounter = 0;

      for (let i = 0; i < elements.length; i++) {
        const el = elements[i];
        if (el.type !== 'way' || !Array.isArray(el.nodes) || el.nodes.length < 2) continue;
        const tags = el.tags || {};

        // নোড আইডি থেকে ২ডি পয়েন্ট অ্যারে তৈরি (অতিরিক্ত কাছাকাছি পয়েন্ট বাদ দিয়ে)
        const pts = [];
        for (let k = 0; k < el.nodes.length; k++) {
          const n = nodes.get(el.nodes[k]);
          if (!n) continue;
          if (pts.length > 0) {
            const prev = pts[pts.length - 1];
            const dx = n[0] - prev[0];
            const dy = n[1] - prev[1];
            if (dx * dx + dy * dy < 1.2 && k < el.nodes.length - 1) continue;
          }
          pts.push([n[0], n[1]]);
        }
        if (pts.length < 2) continue;

        const isClosed =
          pts.length >= 4 &&
          Math.abs(pts[0][0] - pts[pts.length - 1][0]) < 1.5 &&
          Math.abs(pts[0][1] - pts[pts.length - 1][1]) < 1.5;

        // ১. রাস্তা (Highway)
        if (tags.highway) {
          const hw = tags.highway;
          let cls = 'residential';
          let width = 8.4;

          if (hw === 'trunk' || hw === 'primary' || hw === 'trunk_link' || hw === 'primary_link') {
            cls = 'primary';
            width = 14.5;
          } else if (hw === 'secondary' || hw === 'secondary_link') {
            cls = 'secondary';
            width = 12.2;
          } else if (hw === 'tertiary' || hw === 'tertiary_link') {
            cls = 'tertiary';
            width = 10.4;
          } else if (hw === 'residential' || hw === 'unclassified' || hw === 'living_street') {
            cls = 'residential';
            width = 8.2;
          } else {
            cls = 'alley';
            width = 5.6;
          }

          const isBridge = Boolean(tags.bridge && tags.bridge !== 'no');
          const name = tags['name:bn'] || tags.name || '';
          roads.push({
            id: el.id,
            cls: cls,
            width: width,
            bridge: isBridge,
            name: name,
            pts: pts,
            bbox: computeBBox(pts, width * 0.65)
          });
          continue;
        }

        // ২. রেললাইন (সাতপাই ও কোর্ট স্টেশন ট্র্যাক)
        if (tags.railway) {
          rails.push({
            id: el.id,
            pts: pts,
            bbox: computeBBox(pts, 6)
          });
          continue;
        }

        // ৩. মগড়া নদী ও পুকুর (Water)
        if (tags.natural === 'water' || tags.waterway) {
          const isRiver = tags.waterway === 'river' || tags.waterway === 'riverbank' || tags.water === 'river';
          const isCanal = tags.waterway === 'canal';
          const wWidth = isRiver ? 34 : (isCanal ? 14 : 9);
          const poly = isClosed || tags.natural === 'water' || tags.waterway === 'riverbank';
          waters.push({
            id: el.id,
            isPolygon: poly && pts.length >= 3,
            width: wWidth,
            name: tags['name:bn'] || tags.name || '',
            pts: pts,
            bbox: computeBBox(pts, poly ? 4 : wWidth * 0.6)
          });
          continue;
        }

        // ৪. মাঠ, স্টেডিয়াম ও পার্ক
        if (tags.leisure || tags.landuse) {
          if (pts.length >= 3) {
            parks.push({
              id: el.id,
              kind: tags.leisure || tags.landuse,
              name: tags['name:bn'] || tags.name || '',
              pts: pts,
              bbox: computeBBox(pts, 2)
            });
          }
          continue;
        }

        // ৫. বাড়িঘর ও দোকানপাট (Buildings)
        if (tags.building && pts.length >= 3) {
          const bbox = computeBBox(pts, 0);
          const bw = bbox[2] - bbox[0];
          const bh = bbox[3] - bbox[1];
          // অতি-ক্ষুদ্র নয়েজ বা পুরো শহরের ভুল পলিগন বাদ দেওয়া
          if (bw < 2.2 || bh < 2.2 || bw > 220 || bh > 220) continue;

          const levels = parseFloat(tags['building:levels']) || 0;
          const hVal = parseFloat(tags.height) || (levels > 0 ? levels * 3.4 : 0);
          const height = hVal > 0 ? Math.min(28, Math.max(4, hVal)) : (5 + (bCounter % 5) * 1.8);

          buildings.push({
            id: el.id,
            pts: pts,
            bbox: bbox,
            cx: Math.round((bbox[0] + bbox[2]) * 5) / 10,
            cy: Math.round((bbox[1] + bbox[3]) * 5) / 10,
            height: Math.round(height * 10) / 10,
            colorIdx: bCounter % 6
          });
          bCounter++;
        }
      }

      // বড় রাস্তাগুলো সবার উপরে আঁকার জন্য সর্ট (alley -> residential -> tertiary -> secondary -> primary -> bridge)
      const orderMap = { alley: 1, residential: 2, tertiary: 3, secondary: 4, primary: 5 };
      roads.sort(function (a, b) {
        const ba = a.bridge ? 10 : 0;
        const bb = b.bridge ? 10 : 0;
        return (ba + (orderMap[a.cls] || 2)) - (bb + (orderMap[b.cls] || 2));
      });

      return {
        version: 2,
        createdAt: Date.now(),
        bounds: this.BOUNDS,
        roads: roads,
        rails: rails,
        waters: waters,
        parks: parks,
        buildings: buildings,
        pois: pois
      };
    },

    /* =========================================================
       ৩. স্পেশাল গ্রিড ইনডেক্স ও স্মার্ট রোড স্ন্যাপিং
       ========================================================= */
    _activateWorld: function (worldObj, sourceName) {
      worldObj.source = sourceName;
      this.world = worldObj;
      this._buildSpatialGrid(worldObj);
      this._snapLandmarksToNearestRoad();
    },

    _buildSpatialGrid: function (world) {
      const cols = Math.ceil(WORLD_WIDTH / GRID_CELL_SIZE) + 1;
      const rows = Math.ceil(WORLD_HEIGHT / GRID_CELL_SIZE) + 1;
      const cells = new Array(cols * rows);

      function getCell(cx, cy) {
        const idx = cy * cols + cx;
        if (!cells[idx]) {
          cells[idx] = { roads: [], buildings: [], waters: [], parks: [], rails: [] };
        }
        return cells[idx];
      }

      function insertList(list, bucketName) {
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          const b = item.bbox || computeBBox(item.pts, 4);
          item.bbox = b;
          const x0 = Math.max(0, Math.floor(b[0] / GRID_CELL_SIZE));
          const x1 = Math.min(cols - 1, Math.floor(b[2] / GRID_CELL_SIZE));
          const y0 = Math.max(0, Math.floor(b[1] / GRID_CELL_SIZE));
          const y1 = Math.min(rows - 1, Math.floor(b[3] / GRID_CELL_SIZE));
          for (let cy = y0; cy <= y1; cy++) {
            for (let cx = x0; cx <= x1; cx++) {
              getCell(cx, cy)[bucketName].push(item);
            }
          }
        }
      }

      insertList(world.roads || [], 'roads');
      insertList(world.buildings || [], 'buildings');
      insertList(world.waters || [], 'waters');
      insertList(world.parks || [], 'parks');
      insertList(world.rails || [], 'rails');

      this.grid = { cols: cols, rows: rows, cellSize: GRID_CELL_SIZE, cells: cells };
    },

    queryViewport: function (minX, minY, maxX, maxY) {
      const result = { roads: [], buildings: [], waters: [], parks: [], rails: [] };
      if (!this.grid) return result;

      const g = this.grid;
      const x0 = Math.max(0, Math.floor(minX / g.cellSize));
      const x1 = Math.min(g.cols - 1, Math.floor(maxX / g.cellSize));
      const y0 = Math.max(0, Math.floor(minY / g.cellSize));
      const y1 = Math.min(g.rows - 1, Math.floor(maxY / g.cellSize));

      const seenRoad = new Set();
      const seenBld = new Set();
      const seenWat = new Set();
      const seenPark = new Set();
      const seenRail = new Set();

      for (let cy = y0; cy <= y1; cy++) {
        const rowOff = cy * g.cols;
        for (let cx = x0; cx <= x1; cx++) {
          const cell = g.cells[rowOff + cx];
          if (!cell) continue;

          for (let i = 0; i < cell.waters.length; i++) {
            const w = cell.waters[i];
            if (!seenWat.has(w)) { seenWat.add(w); result.waters.push(w); }
          }
          for (let i = 0; i < cell.parks.length; i++) {
            const p = cell.parks[i];
            if (!seenPark.has(p)) { seenPark.add(p); result.parks.push(p); }
          }
          for (let i = 0; i < cell.rails.length; i++) {
            const rl = cell.rails[i];
            if (!seenRail.has(rl)) { seenRail.add(rl); result.rails.push(rl); }
          }
          for (let i = 0; i < cell.roads.length; i++) {
            const r = cell.roads[i];
            if (!seenRoad.has(r)) { seenRoad.add(r); result.roads.push(r); }
          }
          for (let i = 0; i < cell.buildings.length; i++) {
            const b = cell.buildings[i];
            if (!seenBld.has(b)) { seenBld.add(b); result.buildings.push(b); }
          }
        }
      }

      // রেন্ডারিং লেয়ার অর্ডার বজায় রাখা (সরু গলি নিচে, বড় রাস্তা ও ব্রিজ উপরে)
      const orderMap = { alley: 1, residential: 2, tertiary: 3, secondary: 4, primary: 5 };
      result.roads.sort(function (a, b) {
        return ((a.bridge ? 10 : 0) + (orderMap[a.cls] || 2)) - ((b.bridge ? 10 : 0) + (orderMap[b.cls] || 2));
      });

      return result;
    },

    queryNearPoint: function (x, y, radius) {
      const r = radius || 25;
      return this.queryViewport(x - r, y - r, x + r, y + r);
    },

    /* ---------- রাস্তা, ব্রিজ ও পানির সারফেস চেক (ফিজিক্সের জন্য) ---------- */
    sampleSurface: function (x, y) {
      const near = this.queryNearPoint(x, y, 22);
      let onRoad = false;
      let onBridge = false;
      let roadName = '';
      let bestDistSq = Infinity;

      for (let i = 0; i < near.roads.length; i++) {
        const road = near.roads[i];
        const b = road.bbox;
        if (x < b[0] - 8 || x > b[2] + 8 || y < b[1] - 8 || y > b[3] + 8) continue;
        const halfW = road.width * 0.58 + 1.5;
        const halfWSq = halfW * halfW;
        const pts = road.pts;
        for (let k = 0; k < pts.length - 1; k++) {
          const hit = distPointToSegmentSq(x, y, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
          if (hit.distSq <= halfWSq && hit.distSq < bestDistSq) {
            bestDistSq = hit.distSq;
            onRoad = true;
            if (road.bridge) onBridge = true;
            if (road.name) roadName = road.name;
          }
        }
      }

      // ব্রিজের ওপর থাকলে নদীর পানিতে পড়বে না
      let inWater = false;
      if (!onBridge) {
        for (let i = 0; i < near.waters.length; i++) {
          const wat = near.waters[i];
          const b = wat.bbox;
          if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
          if (wat.isPolygon) {
            if (pointInPolygon(x, y, wat.pts)) {
              inWater = true;
              break;
            }
          } else {
            const halfW = (wat.width || 16) * 0.44;
            const halfWSq = halfW * halfW;
            const pts = wat.pts;
            for (let k = 0; k < pts.length - 1; k++) {
              const hit = distPointToSegmentSq(x, y, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
              if (hit.distSq <= halfWSq) {
                inWater = true;
                break;
              }
            }
            if (inWater) break;
          }
        }
      }

      return {
        onRoad: onRoad,
        onBridge: onBridge,
        inWater: inWater,
        roadName: roadName,
        nearbyBuildings: near.buildings
      };
    },

    findNearestRoadPoint: function (x, y, maxRadius) {
      const lim = maxRadius || 160;
      const near = this.queryNearPoint(x, y, lim);
      let best = null;
      let bestDistSq = lim * lim;

      for (let i = 0; i < near.roads.length; i++) {
        const road = near.roads[i];
        const pts = road.pts;
        for (let k = 0; k < pts.length - 1; k++) {
          const hit = distPointToSegmentSq(x, y, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]);
          // বড় বা আবাসিক রাস্তাকে সরু চিপাগলির চেয়ে একটু অগ্রাধিকার
          const penalty = road.cls === 'alley' ? 1.45 : 1.0;
          const score = hit.distSq * penalty;
          if (score < bestDistSq) {
            bestDistSq = score;
            const angleRad = Math.atan2(hit.dx, -hit.dy); // 0 = উত্তর, 90 = পূর্ব
            const headingDeg = ((angleRad * 180) / Math.PI + 360) % 360;
            best = { x: hit.cx, y: hit.cy, headingDeg: headingDeg, road: road };
          }
        }
      }
      return best;
    },

    _prepareLandmarks: function () {
      for (let i = 0; i < this.LANDMARKS.length; i++) {
        const lm = this.LANDMARKS[i];
        const pt = lngLatToWorld(lm.lng, lm.lat);
        lm.x = pt.x;
        lm.y = pt.y;
        lm.spawnX = pt.x;
        lm.spawnY = pt.y;
        lm.spawnHeading = lm.headingDeg || 0;
      }
    },

    _snapLandmarksToNearestRoad: function () {
      for (let i = 0; i < this.LANDMARKS.length; i++) {
        const lm = this.LANDMARKS[i];
        const snap = this.findNearestRoadPoint(lm.x, lm.y, 180);
        if (snap) {
          lm.spawnX = snap.x;
          lm.spawnY = snap.y;
          lm.spawnHeading = snap.headingDeg;
        }
      }
    },

    getDefaultSpawn: function () {
      const kurpar = this.LANDMARKS[0];
      return {
        x: kurpar.spawnX || kurpar.x,
        y: kurpar.spawnY || kurpar.y,
        headingDeg: kurpar.spawnHeading || kurpar.headingDeg || 75
      };
    },

    /* ---------- ম্যাপ ডেটা JSON হিসেবে ডাউনলোড (গিটহাবে অফলাইন লোডের জন্য) ---------- */
    exportMapJson: function () {
      if (!this.world) return false;
      try {
        const payload = {
          version: 2,
          createdAt: this.world.createdAt || Date.now(),
          bounds: this.BOUNDS,
          roads: this.world.roads,
          rails: this.world.rails,
          waters: this.world.waters,
          parks: this.world.parks,
          buildings: this.world.buildings,
          pois: this.world.pois
        };
        const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'netrokona-map.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
        return true;
      } catch (_) {
        return false;
      }
    },

    /* =========================================================
       ৪. জিও-ইউটিলিটি (জোন ডিটেকশন, সীমানা লক, দূরত্ব ও দিক)
       ========================================================= */
    geo: {
      lngLatToWorld: lngLatToWorld,
      worldToLngLat: worldToLngLat,
      pointInPolygon: pointInPolygon,
      distPointToSegmentSq: distPointToSegmentSq,

      distanceMeters: function (x1, y1, x2, y2) {
        return Math.hypot(x2 - x1, y2 - y1);
      },

      // ০ = উত্তর, ৯০ = পূর্ব, ১৮০ = দক্ষিণ, ২৭০ = পশ্চিম
      bearingDegrees: function (x1, y1, x2, y2) {
        const rad = Math.atan2(x2 - x1, -(y2 - y1));
        return ((rad * 180) / Math.PI + 360) % 360;
      },

      formatDistanceBn: function (meters) {
        if (!Number.isFinite(meters)) return '—';
        if (meters < 1000) return Math.round(meters) + ' মি.';
        return (meters / 1000).toFixed(1) + ' কিমি';
      },

      clampToPlayBounds: function (x, y) {
        const b = HomeTurfData.BOUNDS;
        let hitBorder = false;
        let cx = x, cy = y;
        if (cx < b.playMinX) { cx = b.playMinX; hitBorder = true; }
        else if (cx > b.playMaxX) { cx = b.playMaxX; hitBorder = true; }
        if (cy < b.playMinY) { cy = b.playMinY; hitBorder = true; }
        else if (cy > b.playMaxY) { cy = b.playMaxY; hitBorder = true; }
        return { x: cx, y: cy, hitBorder: hitBorder };
      },

      detectZoneName: function (x, y) {
        let closest = null;
        let minDist = Infinity;
        const list = HomeTurfData.LANDMARKS;
        for (let i = 0; i < list.length; i++) {
          const lm = list[i];
          const d = Math.hypot(x - lm.x, y - lm.y);
          if (d < minDist) {
            minDist = d;
            closest = lm;
          }
        }
        if (closest && minDist <= Math.max(closest.radiusMeters, 500)) {
          return closest.fullName;
        }
        if (closest) {
          return closest.name + ' সংলগ্ন, নেত্রকোণা';
        }
        return 'নেত্রকোণা শহর';
      }
    },

    /* =========================================================
       ৫. ভৌগোলিকভাবে নির্ভুল বেসিক ফলব্যাক নেত্রকোণা ম্যাপ
          (শুধুমাত্র ইন্টারনেট বা Overpass API একদম বন্ধ থাকলে ব্যবহৃত হবে)
       ========================================================= */
    _buildAccurateFallbackWorld: function () {
      const toPts = function (pairs) {
        return pairs.map(function (p) {
          const w = lngLatToWorld(p[0], p[1]);
          return [Math.round(w.x * 10) / 10, Math.round(w.y * 10) / 10];
        });
      };

      const roads = [];
      let rid = 1;
      const addRoad = function (cls, width, name, bridge, coords) {
        const pts = toPts(coords);
        roads.push({
          id: rid++,
          cls: cls,
          width: width,
          bridge: Boolean(bridge),
          name: name,
          pts: pts,
          bbox: computeBBox(pts, width * 0.7)
        });
      };

      // ১. প্রধান সড়ক: রাজুর বাজার -> নাগড়া -> সদর হাসপাতাল -> ছোট বাজার -> বড় বাজার
      addRoad('primary', 15, 'ময়মনসিংহ–নেত্রকোণা রোড', false, [
        [90.7095, 24.8712], [90.7145, 24.8724], [90.7182, 24.8733],
        [90.7210, 24.8742], [90.7224, 24.8768], [90.7234, 24.8794],
        [90.7254, 24.8808], [90.7278, 24.8820], [90.7296, 24.8844]
      ]);

      // ২. মোক্তারপাড়া ব্রিজ রোড (ছোট বাজার -> মোক্তারপাড়া -> মগড়া ব্রিজ -> উত্তর)
      addRoad('primary', 14, 'মোক্তারপাড়া ব্রিজ রোড', false, [
        [90.7278, 24.8820], [90.7262, 24.8842], [90.7255, 24.8866]
      ]);
      addRoad('primary', 14, 'মোক্তারপাড়া ব্রিজ', true, [
        [90.7255, 24.8866], [90.7252, 24.8878], [90.7248, 24.8891]
      ]);
      addRoad('secondary', 12, 'উত্তর সংযোগ সড়ক', false, [
        [90.7248, 24.8891], [90.7242, 24.8925]
      ]);

      // ৩. ছোট বাজার -> কোর্ট স্টেশন -> সাতপাই রেলক্রসিং -> নেত্রকোণা সরকারি কলেজ
      addRoad('secondary', 12.5, 'সাতপাই কলেজ রোড', false, [
        [90.7278, 24.8820], [90.7294, 24.8796], [90.7314, 24.8774]
      ]);
      addRoad('secondary', 12.5, 'সাতপাই ব্রিজ', true, [
        [90.7314, 24.8774], [90.7328, 24.8780]
      ]);
      addRoad('secondary', 12.5, 'সরকারি কলেজ রোড', false, [
        [90.7328, 24.8780], [90.7342, 24.8784], [90.7376, 24.8772], [90.7420, 24.8766]
      ]);

      // ৪. কুড়পাড় মূল রোড ও ঘনবসতিপূর্ণ শহুরে গলি নেটওয়ার্ক
      addRoad('secondary', 11.2, 'কুড়পাড় রোড', false, [
        [90.7165, 24.8826], [90.7198, 24.8820], [90.7224, 24.8816],
        [90.7248, 24.8818], [90.7278, 24.8820]
      ]);
      addRoad('tertiary', 9.4, 'কুড়পাড়–মোক্তারপাড়া লিংক', false, [
        [90.7224, 24.8816], [90.7232, 24.8840], [90.7262, 24.8842]
      ]);
      addRoad('tertiary', 9.2, 'কুড়পাড়–হাসপাতাল রোড', false, [
        [90.7224, 24.8816], [90.7234, 24.8794]
      ]);
      addRoad('residential', 8.0, 'কুড়পাড় উত্তর গলি', false, [
        [90.7192, 24.8842], [90.7214, 24.8840], [90.7232, 24.8840]
      ]);
      addRoad('residential', 7.8, 'কুড়পাড় পশ্চিম গলি', false, [
        [90.7198, 24.8820], [90.7195, 24.8798], [90.7216, 24.8794], [90.7234, 24.8794]
      ]);
      addRoad('residential', 7.8, 'কুড়পাড় ভেতরের গলি', false, [
        [90.7210, 24.8818], [90.7210, 24.8838]
      ]);
      addRoad('residential', 8.2, 'তেরি বাজার রোড', false, [
        [90.7262, 24.8842], [90.7282, 24.8844], [90.7296, 24.8844], [90.7302, 24.8815], [90.7278, 24.8820]
      ]);
      addRoad('residential', 8.4, 'নাগড়া–কোর্ট স্টেশন রোড', false, [
        [90.7210, 24.8742], [90.7265, 24.8752], [90.7314, 24.8774]
      ]);

      // ৫. মগড়া নদী (উত্তর-পশ্চিম থেকে মোক্তারপাড়া ব্রিজ ও বড় বাজার হয়ে দক্ষিণ-পূর্বে বাঁক)
      const moghraPts = toPts([
        [90.7115, 24.8895], [90.7165, 24.8884], [90.7215, 24.8878],
        [90.7252, 24.8878], [90.7290, 24.8872], [90.7318, 24.8852],
        [90.7322, 24.8816], [90.7320, 24.8778], [90.7332, 24.8732],
        [90.7365, 24.8690]
      ]);
      const waters = [
        {
          id: 9001,
          isPolygon: false,
          width: 40,
          name: 'মগড়া নদী',
          pts: moghraPts,
          bbox: computeBBox(moghraPts, 24)
        }
      ];

      // ৬. সাতপাই ও কোর্ট স্টেশন রেললাইন
      const railPts = toPts([
        [90.7355, 24.8925], [90.7348, 24.8845], [90.7342, 24.8784],
        [90.7335, 24.8730], [90.7328, 24.8682]
      ]);
      const rails = [{ id: 8001, pts: railPts, bbox: computeBBox(railPts, 6) }];

      // ৭. স্টেডিয়াম ও মাঠ (মোক্তারপাড়া সংলগ্ন)
      const stadiumPts = toPts([
        [90.7244, 24.8852], [90.7262, 24.8852],
        [90.7262, 24.8838], [90.7244, 24.8838], [90.7244, 24.8852]
      ]);
      const parks = [
        { id: 7001, kind: 'stadium', name: 'নেত্রকোণা স্টেডিয়াম', pts: stadiumPts, bbox: computeBBox(stadiumPts, 2) }
      ];

      // ৮. কুড়পাড়, বড় বাজার, ছোট বাজার ও সাতপাইয়ের পাশে নিরাপদ দূরত্বে শহুরে বাড়িঘর
      const buildings = [];
      let bid = 5000;
      const urbanHubs = [
        [90.7218, 24.8828], [90.7204, 24.8830], [90.7235, 24.8829],
        [90.7206, 24.8806], [90.7222, 24.8804], [90.7245, 24.8802],
        [90.7270, 24.8830], [90.7286, 24.8831], [90.7289, 24.8853],
        [90.7266, 24.8806], [90.7284, 24.8805], [90.7362, 24.8784],
        [90.7376, 24.8762], [90.7218, 24.8756], [90.7158, 24.8736]
      ];
      for (let h = 0; h < urbanHubs.length; h++) {
        const c = lngLatToWorld(urbanHubs[h][0], urbanHubs[h][1]);
        for (let r = 0; r < 2; r++) {
          for (let col = 0; col < 3; col++) {
            const bx = c.x + (col - 1) * 26;
            const by = c.y + (r - 0.5) * 24;
            const w = 15 + ((h + col) % 3) * 3;
            const d = 12 + ((h + r) % 2) * 4;
            const pts = [
              [bx - w / 2, by - d / 2],
              [bx + w / 2, by - d / 2],
              [bx + w / 2, by + d / 2],
              [bx - w / 2, by + d / 2],
              [bx - w / 2, by - d / 2]
            ];
            buildings.push({
              id: bid++,
              pts: pts,
              bbox: [bx - w / 2, by - d / 2, bx + w / 2, by + d / 2],
              cx: bx,
              cy: by,
              height: 6 + ((h + col + r) % 4) * 3,
              colorIdx: (h + col + r) % 6
            });
          }
        }
      }

      return {
        version: 2,
        createdAt: Date.now(),
        bounds: this.BOUNDS,
        roads: roads,
        rails: rails,
        waters: waters,
        parks: parks,
        buildings: buildings,
        pois: []
      };
    }
  };

  global.HomeTurfData = HomeTurfData;
})(window);
