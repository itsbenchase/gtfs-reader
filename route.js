const routeID = [];
const routeName = [];
const routeDays = [];
const routeTrips = [];
const routeTimes = [];
const tripHeadsigns = [];
const tripIds = [];
const allStopsMap = {};
const fullTripStopIds = [];
const fullTripStopTimes = [];

// Route-map state
let routeMap = null;
let routeMapLoaded = false;
let currentMapDay = "0";
let activeRouteTripIndices = []; // Indices into tripIds / fullTripStopIds / fullTripStopTimes for this route
let activeRouteStopIds = new Set();

var result = "no data";
var agency = "no data";

function funct() {
  var parsedUrl = new URL(document.URL);
  console.log(parsedUrl);

  result = parsedUrl.searchParams.get('route');
  agency = parsedUrl.searchParams.get('agency');

  const dayDrop = document.getElementById("dayDrop");
  if (dayDrop) {
    dayDrop.addEventListener("change", (e) => {
      currentMapDay = e.target.value;
      updateRouteMapStops(currentMapDay);
    });
  }

  const testAgencyUrl = ("routes/" + agency + "_routes.txt");
  fetch(testAgencyUrl)
    .then(r => r.text())
    .then((text) => {
      const agencyUrlFile = text.split("\n");
      agencyUrlFile.pop();

      for (let i = 0; i < agencyUrlFile.length; i++) {
        var data = agencyUrlFile[i];
        routeID.push(data.substring(0, data.indexOf(";")));
        data = data.substr(data.indexOf(";") + 1);

        routeName.push(data.substring(0, data.indexOf(";")));
        data = data.substr(data.indexOf(";") + 1);

        var dataTrips = data.substr(1, data.indexOf("]") - 1);
        routeTrips.push(dataTrips.split(", "));
        data = data.substr(data.indexOf(";") + 1);

        var dataTimes = data.substr(1, data.indexOf("]") - 1);
        routeTimes.push(dataTimes.split(", "));
        data = data.substr(data.indexOf(";") + 2);
        data = data.substr(1, data.length - 3);
        routeDays.push(data.split("], ["));
      }

      getTrips(result);
    });
}

function getStops() {
  const stopUrl = `stops/${agency}_stops.txt`;
  fetch(stopUrl).then(r => r.text()).then(text => {
    text.split("\n").forEach(line => {
      const parts = line.split(",");
      if (parts.length > 3) {
        allStopsMap[parts[0]] = {
          name: parts[1],
          lat: parseFloat(parts[2]),
          lon: parseFloat(parts[3])
        };
      }
    });
    findRoute(result);
  });
}

function getTrips(result) {
  const testAgencyUrl = ("trips/" + agency + "_trips.txt");

  fetch(testAgencyUrl)
    .then(r => r.text())
    .then((text) => {
      const agencyUrlFile = text.split("\n");
      agencyUrlFile.pop();

      for (let i = 0; i < agencyUrlFile.length; i++) {
        let data = agencyUrlFile[i];

        tripIds.push(data.substring(0, data.indexOf(";")));
        data = data.substr(data.indexOf(";") + 1);

        // Skip Route ID
        data = data.substr(data.indexOf(";") + 1);

        tripHeadsigns.push(data.substring(0, data.indexOf(";")));
        data = data.substr(data.indexOf(";") + 1);

        // Skip Days block
        data = data.substr(data.indexOf(";") + 1);

        let dataIds = data.substr(1, data.indexOf("]") - 1);
        fullTripStopIds.push(dataIds.split(", "));
        data = data.substr(data.indexOf(";") + 2);

        let dataTimes = data.substr(0, data.length - 1);
        fullTripStopTimes.push(dataTimes.split(", "));
      }

      getStops(result);
    });
}

function parseTimeToMinutes(timeStr) {
  if (!timeStr) return NaN;
  const parts = timeStr.trim().split(":").map(Number);
  if (parts.length < 2 || parts.some(isNaN)) return NaN;
  return (parts[0] * 60) + parts[1];
}

function computeHeadwayFromTimes(timeSet) {
  const sortedTimes = Array.from(timeSet).sort((a, b) => a - b);
  const count = sortedTimes.length;

  if (count > 1) {
    const span = sortedTimes[count - 1] - sortedTimes[0];
    return Math.max(1, Math.round(span / (count - 1)));
  } else if (count === 1) {
    return 999;
  }
  return 0;
}

function buildRouteStopGeoJSON(dayStr) {
  const stopTimesMap = {}; // stopId -> Set of daytime minutes
  activeRouteStopIds.forEach(stopId => {
    stopTimesMap[stopId] = new Set();
  });

  // Collect daytime stop times for trips on this route that run on dayStr
  for (let i = 0; i < routeID.length; i++) {
    if (routeID[i] != result) continue;

    for (let k = 0; k < routeTrips[i].length; k++) {
      const runsOnDay = routeDays[i][k] && routeDays[i][k].toString().includes(dayStr.toString());
      if (!runsOnDay) continue;

      const tripId = routeTrips[i][k];
      const tripIdx = tripIds.indexOf(tripId);
      if (tripIdx === -1) continue;

      const sIds = fullTripStopIds[tripIdx] || [];
      const sTimes = fullTripStopTimes[tripIdx] || [];

      for (let pos = 0; pos < sIds.length; pos++) {
        const sId = sIds[pos];
        if (!stopTimesMap[sId]) continue;

        const mins = parseTimeToMinutes(sTimes[pos]);
        if (!isNaN(mins) && mins >= 360 && mins <= 1200) {
          stopTimesMap[sId].add(mins);
        }
      }
    }
  }

  const features = [];
  const bounds = new maplibregl.LngLatBounds();

  activeRouteStopIds.forEach(stopId => {
    const stopInfo = allStopsMap[stopId];
    if (!stopInfo || isNaN(stopInfo.lat) || isNaN(stopInfo.lon)) return;

    const freq = computeHeadwayFromTimes(stopTimesMap[stopId] || new Set());
    features.push({
      type: "Feature",
      properties: {
        id: stopId,
        name: stopInfo.name || stopId,
        freq: freq
      },
      geometry: {
        type: "Point",
        coordinates: [stopInfo.lon, stopInfo.lat]
      }
    });
    bounds.extend([stopInfo.lon, stopInfo.lat]);
  });

  return {
    collection: {
      type: "FeatureCollection",
      features: features
    },
    bounds: bounds,
    hasPoints: features.length > 0
  };
}

function updateRouteMapStops(dayStr) {
  if (!routeMap || !routeMapLoaded) return;

  const source = routeMap.getSource("route-stops");
  if (!source) return;

  const { collection, bounds, hasPoints } = buildRouteStopGeoJSON(dayStr);
  source.setData(collection);

  if (hasPoints && !bounds.isEmpty()) {
    routeMap.fitBounds(bounds, { padding: 35, maxZoom: 15, duration: 800 });
  }
}

function renderRouteMap() {
  const mapContainer = document.getElementById("route-map");
  if (!mapContainer || typeof maplibregl === "undefined") return;

  routeMap = new maplibregl.Map({
    container: "route-map",
    style: "https://tiles.openfreemap.org/styles/positron"
  });

  routeMap.on("load", () => {
    routeMapLoaded = true;

    routeMap.addSource("route-stops", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] }
    });

    routeMap.addLayer({
      id: "route-stops-layer",
      type: "circle",
      source: "route-stops",
      layout: {
        "circle-sort-key": ["case", ["==", ["get", "freq"], 0], -1, ["-", 1000, ["get", "freq"]]]
      },
      paint: {
        "circle-radius": 5,
        "circle-stroke-width": 1.2,
        "circle-stroke-color": "#000000",
        "circle-color": [
          "step", ["get", "freq"],
          "#cfcfcf", 0.5, "#ae00c3", 7.5, "#00fff7", 15.5, "#56ff34", 30.5, "#fcff00", 60.5, "#ff0725", 120.5, "#8d6726"
        ]
      }
    });

    routeMap.on("click", "route-stops-layer", (e) => {
      const p = e.features[0].properties;
      const freqLabel = p.freq === 0
        ? "No daytime trips"
        : p.freq === 999
          ? "1 daytime trip"
          : `~${p.freq} min headway`;

      new maplibregl.Popup()
        .setLngLat(e.lngLat)
        .setHTML(`
          <div>
            <a href="stop.html?agency=${agency}&stop=${p.id}"><strong>${p.name}</strong></a>
            <div style="font-size: 12px;">Route ${result} &bull; ${freqLabel}</div>
          </div>
        `)
        .addTo(routeMap);
    });

    updateRouteMapStops(currentMapDay);
  });
}

function findRoute(result) {
  let dayCounts = [0, 0, 0, 0, 0, 0, 0];
  let dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

  let timeBins = {};
  activeRouteTripIndices = [];
  activeRouteStopIds = new Set();

  for (let j = 0; j < 7; j++) {
    document.getElementById("summary").innerHTML += ("<br><span id=trip-count-" + j + ">" + dayNames[j] + " Trips: 0</span><span id=stats-" + j + "></span><br>");
    timeBins[j] = {};
  }

  var maxDist = Number.MIN_VALUE;
  var minDist = Number.MAX_VALUE;
  var maxTime = Number.MIN_VALUE;
  var minTime = Number.MAX_VALUE;
  var maxSpeed = Number.MIN_VALUE;
  var minSpeed = Number.MAX_VALUE;

  let dists = [];
  let times = [];
  let speeds = [];

  for (let i = 0; i < routeID.length; i++) {
    if (routeID[i] == result) {
      document.getElementById("route").innerHTML += (routeID[i] + ": " + routeName[i]);

      for (let k = 0; k < routeTrips[i].length; k++) {
        for (let l = 0; l < tripIds.length; l++) {
          if (tripIds[l] == routeTrips[i][k]) {
            activeRouteTripIndices.push(l);
            (fullTripStopIds[l] || []).forEach(sId => {
              if (sId) activeRouteStopIds.add(sId);
            });

            const tripDetails = calculateTripStats(fullTripStopIds[l], fullTripStopTimes[l], allStopsMap);
            const statsString = `${tripDetails.duration} min</td><td>${tripDetails.distance} mi</td><td>${tripDetails.speed} mph</td>`;

            let timeStr = routeTimes[i][k];
            let [hrs, mins] = timeStr.split(':').map(Number);
            let totalMins = (hrs * 60) + mins;
            let headsign = tripHeadsigns[l];

            if (totalMins >= 360 && totalMins <= 1200) {
              if (tripDetails.distance > maxDist) { maxDist = tripDetails.distance; }
              if (tripDetails.distance < minDist) { minDist = tripDetails.distance; }
              if (tripDetails.duration > maxTime) { maxTime = tripDetails.duration; }
              if (tripDetails.duration < minTime) { minTime = tripDetails.duration; }
              if (tripDetails.speed > maxSpeed) { maxSpeed = tripDetails.speed; }
              if (tripDetails.speed < minSpeed) { minSpeed = tripDetails.speed; }

              dists.push(tripDetails.distance);
              times.push(tripDetails.duration);
              speeds.push(tripDetails.speed);
            }

            for (let j = 0; j < 7; j++) {
              if (routeDays[i][k].toString().includes(j.toString())) {
                if (totalMins >= 360 && totalMins <= 1200) {
                  if (!timeBins[j][headsign]) timeBins[j][headsign] = [];
                  timeBins[j][headsign].push(totalMins);
                }

                const tripLink = `trip.html?agency=${agency}&trip=${routeTrips[i][k]}`;
                document.getElementById("day" + j).innerHTML += `<td><a href="${tripLink}">${routeTimes[i][k]}</a></td><td>${tripHeadsigns[l]}</td><td>${statsString}</td>`;

                dayCounts[j]++;
              }
            }
          }
        }
      }
    }
  }

  for (let j = 0; j < 7; j++) {
    let statsHtml = "";
    for (let headsign in timeBins[j]) {
      let times = timeBins[j][headsign].sort((a, b) => a - b);
      let count = times.length;
      let displayValue = "";

      if (count >= 10) {
        let span = times[times.length - 1] - times[0];
        let avgHeadway = Math.round(span / (count - 1));
        displayValue = `${avgHeadway} mins`;
      } else {
        displayValue = (count === 1) ? `1 trip` : `${count} trips`;
      }

      statsHtml += ("<br>- " + headsign + ": " + displayValue);
    }
    document.getElementById("stats-" + j).innerHTML = statsHtml;
    document.getElementById("trip-count-" + j).innerHTML = (dayNames[j] + " Trips: " + dayCounts[j]);
  }

  var medDist = Math.round(getMedian(dists) * 100) / 100;
  var medTime = Math.round(getMedian(times) * 100) / 100;
  var medSpeed = Math.round(getMedian(speeds) * 100) / 100;

  document.getElementById("stats").innerHTML += `<br>Distance: ${minDist} - ${maxDist} mi (Median: ${medDist} mi)<br>Time: ${minTime} - ${maxTime} min (Median: ${medTime} min)<br>Speed: ${minSpeed} - ${maxSpeed} mph (Median: ${medSpeed} mph)`;

  renderRouteMap();
}

function getMedian(arr) {
  if (arr.length === 0) return undefined;

  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}
