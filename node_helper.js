const NodeHelper = require("node_helper");
const https = require("https");

const BASE_URL = "https://www.7eleven.com.au/storelocator-retail/mulesoft";
const STORE_CACHE_MS = 6 * 60 * 60 * 1000; // re-fetch store list every 6 hours

const EAN_NAMES = {
  "57": "E10",
  "52": "U91",
  "55": "U95",
  "56": "U98",
  "53": "Diesel",
  "54": "LPG"
};

module.exports = NodeHelper.create({
  start() {
    console.log("MMM-7ElevenFuel helper started");
    this.storesCache = null;
    this.storesCacheTime = 0;
  },

  socketNotificationReceived(notification, payload) {
    if (notification === "FETCH_FUEL") {
      this.fetchFuelPrices(payload);
    }
  },

  haversineDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  get(url) {
    return new Promise((resolve, reject) => {
      https.get(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" }
      }, (res) => {
        let data = "";
        res.on("data", (chunk) => (data += chunk));
        res.on("end", () => {
          try { resolve(JSON.parse(data)); }
          catch (e) { reject(new Error("Invalid JSON from " + url)); }
        });
      }).on("error", reject);
    });
  },

  async fetchFuelPrices(config) {
    try {
      // Cache the full store list — it changes rarely
      const now = Date.now();
      if (!this.storesCache || (now - this.storesCacheTime) > STORE_CACHE_MS) {
        const data = await this.get(`${BASE_URL}/stores`);
        this.storesCache = data.stores || [];
        this.storesCacheTime = now;
        console.log(`MMM-7ElevenFuel: loaded ${this.storesCache.length} stores`);
      }

      // Find fuel stores within radius, sorted by distance
      const nearby = this.storesCache
        .filter(s => s.isFuelStore && s.isActive && Array.isArray(s.location))
        .map(s => ({
          ...s,
          distance: this.haversineDistance(config.lat, config.lon, s.location[0], s.location[1])
        }))
        .filter(s => s.distance <= config.radiusKm)
        .sort((a, b) => a.distance - b.distance)
        .slice(0, config.maxStations);

      console.log(`MMM-7ElevenFuel: ${nearby.length} stores within ${config.radiusKm}km`);

      // Fetch prices for each nearby store in parallel
      const priceResults = await Promise.all(
        nearby.map(store =>
          this.get(`${BASE_URL}/fuelPrices?storeNo=${store.storeId}`)
            .then(data => ({ store, prices: data.data || [] }))
            .catch(err => {
              console.warn(`MMM-7ElevenFuel: failed to fetch prices for store ${store.storeId}:`, err.message);
              return { store, prices: [] };
            })
        )
      );

      // Build rows: one per store+fuelType combo, filtering by requested fuel types
      const rows = [];
      priceResults.forEach(({ store, prices }) => {
        prices.forEach(p => {
          const fuelName = EAN_NAMES[String(p.ean)];
          if (!fuelName) return;
          if (config.fuelTypes.length > 0 && !config.fuelTypes.includes(fuelName)) return;
          rows.push({
            storeId: store.storeId,
            name: store.name,
            suburb: store.address.suburb,
            distance: Math.round(store.distance * 10) / 10,
            type: fuelName,
            price: p.price / 10,  // tenths of cents → cents per litre (e.g. 2119 → 211.9)
            priceDate: p.priceDate
          });
        });
      });

      // Sort: fuel type alphabetically, then cheapest first within type
      rows.sort((a, b) => {
        if (a.type < b.type) return -1;
        if (a.type > b.type) return 1;
        return a.price - b.price;
      });

      this.sendSocketNotification("FUEL_DATA", { prices: rows, fallback: false });
    } catch (err) {
      console.error("MMM-7ElevenFuel fetch error:", err.message);
      this.sendSocketNotification("FUEL_ERROR", err.message);
    }
  }
});
