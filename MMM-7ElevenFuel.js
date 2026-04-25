Module.register("MMM-7ElevenFuel", {
  defaults: {
    fuelTypes: ["U98"],
    updateInterval: 30 * 60 * 1000, // 30 minutes
    showStation: true,
    showSuburb: true,
    showDistance: true,
    lat: -37.763575,
    lon: 145.3176977,
    radiusKm: 15,
    maxStations: 5
  },

  start() {
    this.prices = [];
    this.loaded = false;
    this.fetchPrices();
    setInterval(() => this.fetchPrices(), this.config.updateInterval);
  },

  fetchPrices() {
    this.sendSocketNotification("FETCH_FUEL", {
      fuelTypes: this.config.fuelTypes,
      lat: this.config.lat,
      lon: this.config.lon,
      radiusKm: this.config.radiusKm,
      maxStations: this.config.maxStations
    });
  },

  socketNotificationReceived(notification, payload) {
    if (notification === "FUEL_DATA") {
      this.prices = payload.prices;
      this.fallback = payload.fallback;
      this.loaded = true;
      this.updateDom();
    }
    if (notification === "FUEL_ERROR") {
      console.error("MMM-7ElevenFuel error:", payload);
    }
  },

  getDom() {
    const wrapper = document.createElement("div");
    wrapper.className = "MMM-7ElevenFuel";

    if (!this.loaded) {
      wrapper.innerHTML = "<span class='dimmed'>Loading fuel prices...</span>";
      return wrapper;
    }

    if (this.prices.length === 0) {
      wrapper.innerHTML = "<span class='dimmed'>No fuel data available</span>";
      return wrapper;
    }

    const table = document.createElement("table");
    table.className = "small";

    this.prices.forEach((p) => {
      const row = document.createElement("tr");

      const typeCell = document.createElement("td");
      typeCell.className = "fuel-type bright";
      typeCell.innerHTML = p.type;

      const priceCell = document.createElement("td");
      priceCell.className = "fuel-price bright";
      priceCell.innerHTML = `${Number(p.price).toFixed(1)}`;

      const unitCell = document.createElement("td");
      unitCell.className = "fuel-unit dimmed";
      unitCell.innerHTML = "c";

      const stationCell = document.createElement("td");
      stationCell.className = "fuel-station dimmed";
      let stationText = "";
      if (this.config.showStation) stationText += p.name;
      if (this.config.showSuburb && p.suburb && p.suburb !== p.name) stationText += ` (${p.suburb})`;
      if (this.config.showDistance && p.distance != null) stationText += ` <span class='xsmall'>${p.distance}km</span>`;
      stationCell.innerHTML = stationText;

      row.appendChild(typeCell);
      row.appendChild(priceCell);
      row.appendChild(unitCell);
      row.appendChild(stationCell);
      table.appendChild(row);
    });

    wrapper.appendChild(table);
    return wrapper;
  }
});
