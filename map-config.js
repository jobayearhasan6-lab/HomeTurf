/* =========================================================
   HomeTurf — নেত্রকোণা ও কুড়পাড় ম্যাপ কনফিগারেশন (ধাপ ৩)
   বাস্তব GPS কোঅর্ডিনেট • ফ্রি ভেক্টর ম্যাপ • GTA দিন/রাত থিম
   ========================================================= */

(function (global) {
  'use strict';

  const HomeTurfConfig = {
    appName: 'HomeTurf',
    cityNameBn: 'নেত্রকোণা',
    version: '1.0.0',

    /* ---------- ব্রাউজার লোকাল স্টোরেজ কী ---------- */
    STORAGE_KEYS: {
      home: 'hometurf_home_v1',
      theme: 'hometurf_theme_v1',
      vehicle: 'hometurf_vehicle_v1',
      camera: 'hometurf_camera_v1',
      sound: 'hometurf_sound_v1',
      lastPos: 'hometurf_last_pos_v1'
    },

    /* ---------- ফ্রি ওপেন-সোর্স ম্যাপ স্টাইল (কোনো API Key লাগবে না) ---------- */
    MAP_STYLES: {
      // প্রাইমারি: OpenFreeMap Liberty (সম্পূর্ণ ফ্রি ভেক্টর ম্যাপ + ৩ডি বিল্ডিং সাপোর্ট)
      primary: 'https://tiles.openfreemap.org/styles/liberty',
      // ব্যাকআপ ১: OpenFreeMap Bright
      secondary: 'https://tiles.openfreemap.org/styles/bright',
      // ব্যাকআপ ২: OpenStreetMap রাস্টার ফলব্যাক (যদি ভেক্টর সার্ভার ধীর হয়)
      rasterFallback: {
        version: 8,
        name: 'HomeTurf OSM Fallback',
        sources: {
          osm: {
            type: 'raster',
            tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
            tileSize: 256,
            attribution: '&copy; OpenStreetMap contributors'
          }
        },
        layers: [
          {
            id: 'osm-raster-layer',
            type: 'raster',
            source: 'osm',
            minzoom: 0,
            maxzoom: 19
          }
        ]
      }
    },

    /* ---------- নেত্রকোণা শহর ও কুড়পাড় স্টার্টিং পজিশন ---------- */
    MAP: {
      // MapLibre ফরম্যাট: [longitude, latitude]
      cityCenter: [90.7272, 24.8822],

      // গেম শুরু হলেই কুড়পাড়ে (নেত্রকোণা) স্পন হবে
      defaultSpawn: {
        lng: 90.7228,
        lat: 24.8812,
        bearing: 45,
        zoneName: 'কুড়পাড়, নেত্রকোণা'
      },

      minZoom: 13.0,
      maxZoom: 20.2,
      defaultZoom: 18.1,
      defaultPitch: 62,

      // ম্যাপ লোড টাইমআউট (মিলিসেকেন্ড)
      loadTimeoutMs: 14000
    },

    /* ---------- ক্যামেরা মোডসমূহ ---------- */
    CAMERA_MODES: [
      {
        id: 'chase',
        label: '৩ডি চেজ ভিউ',
        pitch: 62,
        zoom: 18.2,
        vehicleOffsetY: 110,
        followBearing: true,
        interactive: false
      },
      {
        id: 'top',
        label: 'টপ-ডাউন ভিউ',
        pitch: 16,
        zoom: 17.6,
        vehicleOffsetY: 0,
        followBearing: true,
        interactive: false
      },
      {
        id: 'explore',
        label: 'ফ্রি ম্যাপ এক্সপ্লোর',
        pitch: 46,
        zoom: 16.4,
        vehicleOffsetY: 0,
        followBearing: false,
        interactive: true
      }
    ],

    /* ---------- যানবাহনের তালিকা ও ফিজিক্স প্যারামিটার ---------- */
    VEHICLES: [
      {
        id: 'bike',
        name: 'বাইক',
        cssClass: 'vehicle-bike',
        maxSpeedKmh: 78,
        maxReverseKmh: 14,
        accel: 36,
        brake: 62,
        drag: 11.5,
        turnRate: 132,
        minTurnSpeed: 1.5,
        primaryColor: '#f59e0b',
        accentColor: '#1e293b'
      },
      {
        id: 'auto',
        name: 'অটো',
        cssClass: 'vehicle-auto',
        maxSpeedKmh: 48,
        maxReverseKmh: 12,
        accel: 25,
        brake: 52,
        drag: 13.5,
        turnRate: 116,
        minTurnSpeed: 1.2,
        primaryColor: '#10b981',
        accentColor: '#fef08a'
      },
      {
        id: 'car',
        name: 'কার',
        cssClass: 'vehicle-car',
        maxSpeedKmh: 108,
        maxReverseKmh: 24,
        accel: 40,
        brake: 68,
        drag: 9.5,
        turnRate: 96,
        minTurnSpeed: 2.0,
        primaryColor: '#38bdf8',
        accentColor: '#0f172a'
      }
    ],

    /* ---------- নেত্রকোণা শহরের বাস্তব এলাকা ও ল্যান্ডমার্ক ---------- */
    LANDMARKS: [
      {
        id: 'kurpar',
        name: 'কুড়পাড়',
        fullName: 'কুড়পাড়, নেত্রকোণা',
        desc: 'জনবহুল শহুরে পাড়া, ঘন বাড়িঘর, পাকা গলি ও হোম জোন',
        tag: 'হোম জোন',
        lng: 90.7228,
        lat: 24.8812,
        bearing: 45,
        radiusMeters: 420,
        isKurpar: true
      },
      {
        id: 'moktarpara',
        name: 'মোক্তারপাড়া ও শহীদ মিনার',
        fullName: 'মোক্তারপাড়া, নেত্রকোণা',
        desc: 'নেত্রকোণা শহীদ মিনার, স্টেডিয়াম ও শহরের প্রাণবন্ত কেন্দ্র',
        tag: 'ঐতিহ্য',
        lng: 90.7254,
        lat: 24.8842,
        bearing: 20,
        radiusMeters: 350,
        isKurpar: false
      },
      {
        id: 'moktarpara-bridge',
        name: 'মোক্তারপাড়া ব্রিজ',
        fullName: 'মোক্তারপাড়া ব্রিজ (মগড়া নদী)',
        desc: 'মগড়া নদীর ওপর শহরের আইকনিক সেতু ও উত্তর সংযোগ',
        tag: 'নদী ও ব্রিজ',
        lng: 90.7248,
        lat: 24.8872,
        bearing: 0,
        radiusMeters: 280,
        isKurpar: false
      },
      {
        id: 'choto-bazar',
        name: 'ছোট বাজার ও দত্ত মার্কেট',
        fullName: 'ছোট বাজার, নেত্রকোণা',
        desc: 'ব্যস্ত দোকানপাট, রিকশার ভিড় ও শহরের মধ্যমণি মোড়',
        tag: 'বাজার',
        lng: 90.7276,
        lat: 24.8816,
        bearing: 90,
        radiusMeters: 310,
        isKurpar: false
      },
      {
        id: 'boro-bazar',
        name: 'বড় বাজার ও তেরি বাজার',
        fullName: 'বড় বাজার ও তেরি বাজার',
        desc: 'মগড়া পাড়ের পুরোনো ও সবচেয়ে জমজমাট বাণিজ্যিক এলাকা',
        tag: 'বাজার',
        lng: 90.7294,
        lat: 24.8840,
        bearing: 120,
        radiusMeters: 350,
        isKurpar: false
      },
      {
        id: 'sadar-hospital',
        name: 'আধুনিক সদর হাসপাতাল',
        fullName: 'সদর হাসপাতাল রোড, নেত্রকোণা',
        desc: 'নেত্রকোণা আধুনিক সদর হাসপাতাল ও আশেপাশের সংযোগ সড়ক',
        tag: 'সেবা',
        lng: 90.7236,
        lat: 24.8794,
        bearing: 160,
        radiusMeters: 260,
        isKurpar: false
      },
      {
        id: 'satpai-rail',
        name: 'সাতপাই রেলক্রসিং',
        fullName: 'সাতপাই রেলক্রসিং, নেত্রকোণা',
        desc: 'রেললাইন, ক্রসিং ও সাতপাই কলেজ রোডের মূল সংযোগ',
        tag: 'রেললাইন',
        lng: 90.7336,
        lat: 24.8780,
        bearing: 110,
        radiusMeters: 330,
        isKurpar: false
      },
      {
        id: 'govt-college',
        name: 'নেত্রকোণা সরকারি কলেজ',
        fullName: 'সরকারি কলেজ রোড, সাতপাই',
        desc: 'কলেজ ক্যাম্পাস ও সাতপাইয়ের প্রশস্ত সোজা রাস্তা',
        tag: 'কলেজ',
        lng: 90.7368,
        lat: 24.8768,
        bearing: 130,
        radiusMeters: 390,
        isKurpar: false
      },
      {
        id: 'court-station',
        name: 'কোর্ট স্টেশন ও কালেক্টরেট',
        fullName: 'কোর্ট স্টেশন, নেত্রকোণা',
        desc: 'নেত্রকোণা কোর্ট রেলস্টেশন ও প্রশাসনিক এলাকা',
        tag: 'স্টেশন',
        lng: 90.7312,
        lat: 24.8772,
        bearing: 80,
        radiusMeters: 320,
        isKurpar: false
      },
      {
        id: 'nagra',
        name: 'নাগড়া ও কাইলাটির মোড়',
        fullName: 'নাগড়া, নেত্রকোণা',
        desc: 'দক্ষিণ-পশ্চিম সংযোগ সড়ক ও ব্যস্ত চৌরাস্তা',
        tag: 'মোড়',
        lng: 90.7218,
        lat: 24.8742,
        bearing: 210,
        radiusMeters: 380,
        isKurpar: false
      },
      {
        id: 'rajur-bazar',
        name: 'রাজুর বাজার বাস স্ট্যান্ড',
        fullName: 'রাজুর বাজার (ময়মনসিংহ রোড)',
        desc: 'নেত্রকোণা বাস স্ট্যান্ড ও ময়মনসিংহ মহাসড়কের প্রবেশপথ',
        tag: 'হাইওয়ে',
        lng: 90.7155,
        lat: 24.8726,
        bearing: 240,
        radiusMeters: 440,
        isKurpar: false
      }
    ],

    /* ---------- GTA স্টাইল দিন ও রাতের ম্যাপ থিম ---------- */
    THEMES: {
      night: {
        id: 'night',
        label: 'রাতের নেত্রকোণা',
        background: '#0a101d',
        land: '#0f172a',
        park: '#102622',
        water: '#0c2d48',
        waterway: '#113a5c',
        roadMajor: '#243146',
        roadMajorCasing: '#f59e0b',
        roadMinor: '#1b2638',
        roadMinorCasing: '#334155',
        roadPath: '#1e293b',
        railway: '#64748b',
        buildingBase: '#182338',
        buildingMid: '#21304d',
        buildingTall: '#2d4166',
        buildingOutline: '#38bdf8',
        labelText: '#e2e8f0',
        labelHalo: '#090d16',
        gpsLine: '#10b981',
        gpsGlow: 'rgba(16, 185, 129, 0.35)',
        light: {
          anchor: 'viewport',
          color: '#a5c8ff',
          intensity: 0.45,
          position: [1.2, 210, 35]
        }
      },
      day: {
        id: 'day',
        label: 'দিনের নেত্রকোণা',
        background: '#dfe6ee',
        land: '#e8edf2',
        park: '#b8dfc2',
        water: '#4ea8de',
        waterway: '#4895ef',
        roadMajor: '#3b4656',
        roadMajorCasing: '#f59e0b',
        roadMinor: '#556274',
        roadMinorCasing: '#cbd5e1',
        roadPath: '#94a3b8',
        railway: '#475569',
        buildingBase: '#cbd5e1',
        buildingMid: '#b8c4d4',
        buildingTall: '#9aa9be',
        buildingOutline: '#64748b',
        labelText: '#0f172a',
        labelHalo: '#ffffff',
        gpsLine: '#059669',
        gpsGlow: 'rgba(5, 150, 105, 0.3)',
        light: {
          anchor: 'viewport',
          color: '#fff8e7',
          intensity: 0.55,
          position: [1.5, 145, 55]
        }
      }
    },

    /* ---------- ৩ডি বিল্ডিং এক্সট্রুশন সেটিংস ---------- */
    BUILDINGS_3D: {
      layerId: 'hometurf-3d-buildings',
      minZoom: 14.2,
      // কুড়পাড় ও নেত্রকোণার যেসব বাড়ির উচ্চতা OSM-এ নেই, সেগুলোকে বাস্তব ২-৩ তলা (১০ মিটার) দেখাবে
      defaultHeightMeters: 10,
      heightMultiplier: 1.15,
      opacity: 0.92
    },

    /* ---------- ভবিষ্যতে নিজের ভয়েস, আঞ্চলিক ভাষা ও সাউন্ডের হুক ---------- */
    AUDIO_HOOKS: {
      enabledByDefault: true,
      customVoicePackUrl: null,
      // পরবর্তীতে প্রতিটি এলাকায় ঢুকলে নিজের ভয়েস বা আঞ্চলিক ডায়ালগ বাজানো যাবে
      zoneAudioClips: {
        kurpar: null,
        moktarpara: null,
        'boro-bazar': null,
        'satpai-rail': null
      }
    },

    /* ---------- সাহায্যকারী জিও-ফাংশন (দূরত্ব ও দিক নির্ণয়) ---------- */
    geo: {
      toRad: function (deg) {
        return (deg * Math.PI) / 180;
      },
      toDeg: function (rad) {
        return (rad * 180) / Math.PI;
      },
      // দুটি GPS পয়েন্টের দূরত্ব (মিটারে)
      distanceMeters: function (lng1, lat1, lng2, lat2) {
        const R = 6371000;
        const dLat = this.toRad(lat2 - lat1);
        const dLng = this.toRad(lng2 - lng1);
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(this.toRad(lat1)) *
            Math.cos(this.toRad(lat2)) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
      },
      // প্রথম পয়েন্ট থেকে দ্বিতীয় পয়েন্টের দিক (0-360 ডিগ্রি)
      bearingDegrees: function (lng1, lat1, lng2, lat2) {
        const phi1 = this.toRad(lat1);
        const phi2 = this.toRad(lat2);
        const dLam = this.toRad(lng2 - lng1);
        const y = Math.sin(dLam) * Math.cos(phi2);
        const x =
          Math.cos(phi1) * Math.sin(phi2) -
          Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLam);
        return (this.toDeg(Math.atan2(y, x)) + 360) % 360;
      },
      // দূরত্ব সুন্দর বাংলায় ফরম্যাট করা (যেমন: ৪৫০ মি. বা ১.২ কিমি)
      formatDistanceBn: function (meters) {
        if (!Number.isFinite(meters)) return '—';
        if (meters < 1000) {
          return Math.round(meters) + ' মি.';
        }
        return (meters / 1000).toFixed(1) + ' কিমি';
      },
      // বর্তমান পজিশন অনুযায়ী নিকটতম নেত্রকোণা জোন খুঁজে বের করা
      detectZoneName: function (lng, lat) {
        let closest = null;
        let minDist = Infinity;
        for (let i = 0; i < HomeTurfConfig.LANDMARKS.length; i++) {
          const lm = HomeTurfConfig.LANDMARKS[i];
          const d = this.distanceMeters(lng, lat, lm.lng, lm.lat);
          if (d < minDist) {
            minDist = d;
            closest = lm;
          }
        }
        if (closest && minDist <= Math.max(closest.radiusMeters, 650)) {
          return closest.fullName;
        }
        if (closest && minDist <= 3500) {
          return closest.name + ' সংলগ্ন, নেত্রকোণা';
        }
        return 'নেত্রকোণা ও আশেপাশের অঞ্চল';
      }
    }
  };

  global.HomeTurfConfig = HomeTurfConfig;
})(window);
