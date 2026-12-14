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

// Clone of map_2.js state scoped to the single route
let agencies = [];
let masterStops = [];
let stopToTripsMap = {};

const tripData = {
    ids: [], routes: [], headsigns: [], days: [],
    stopIds: [], stopTimes: []
};

let map;
let allFeatures = [];
let currentIndex = 0;
let bounds = new maplibregl.LngLatBounds();
let dayValue = "0";
const CHUNK_SIZE = 1000;

var result = "no data";
var agency = "no data";

function funct() {
  var parsedUrl = new URL(document.URL);
  console.log(parsedUrl);

  var paramName = 'route';
  result = parsedUrl.searchParams.get(paramName);
  var paramName2 = 'agency';
  agency = parsedUrl.searchParams.get(paramName2);
  agencies = agency ? [agency] : [];

  const daySelect = document.getElementById("dayDrop");
  if (daySelect) {
    daySelect.addEventListener("change", handleSelectChange);
  } else {
    console.error("Could not find dayDrop dropdown element.");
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

function initRouteMapData(routeTripEntries) {
  tripData.ids = [];
  tripData.routes = [];
  tripData.headsigns = [];
  tripData.days = [];
  tripData.stopIds = [];
  tripData.stopTimes = [];
  masterStops = [];
  stopToTripsMap = {};

  const seenStopIds = new Set();

  for (const entry of routeTripEntries) {
    const l = entry.tripIdx;
    tripData.ids.push(tripIds[l]);
    tripData.routes.push(result);
    tripData.headsigns.push(tripHeadsigns[l]);
    tripData.days.push(entry.days);

    const sIds = fullTripStopIds[l] || [];
    const sTimes = fullTripStopTimes[l] || [];

    tripData.stopIds.push(sIds.map(id => `${agency}_${id}`));
    tripData.stopTimes.push(sTimes);

    for (const sId of sIds) {
      if (!sId || seenStopIds.has(sId)) continue;
      const sInfo = allStopsMap[sId];
      if (!sInfo) continue;

      seenStopIds.add(sId);
      masterStops.push({
        fullId: `${agency}_${sId}`,
        shortId: sId,
        name: sInfo.name,
        lat: sInfo.lat,
        lon: sInfo.lon,
        agency: agency
      });
    }
  }

  createMasterIndex();
  mapFunct();
}

function createMasterIndex() {
  for (let l = 0; l < tripData.ids.length; l++) {
    for (let k = 0; k < tripData.stopIds[l].length; k++) {
      let sId = tripData.stopIds[l][k];
      if (!stopToTripsMap[sId]) stopToTripsMap[sId] = [];
      stopToTripsMap[sId].push({ tripIdx: l, stopPos: k });
    }
  }
}

function mapFunct() {
  map = new maplibregl.Map({
    container: 'map',
    style: 'https://tiles.openfreemap.org/styles/positron'
  });

  map.on('load', () => {
    map.addSource('bus-stops', {
      'type': 'geojson',
      'data': { 'type': 'FeatureCollection', 'features': [] }
    });

    map.addLayer({
      'id': 'stops-layer',
      'type': 'circle',
      'source': 'bus-stops',
      'layout': {
        'circle-sort-key': ['case', ['==', ['get', 'freq'], 0], -1, ['-', 1000, ['get', 'freq']]]
      },
      'paint': {
        'circle-radius': 4,
        'circle-stroke-width': 1,
        'circle-stroke-color': '#000000',
        'circle-color': [
          'step', ['get', 'freq'],
          '#cfcfcf', 0.5, '#ae00c3', 7.5, '#00fff7', 15.5, '#56ff34', 30.5, '#fcff00', 60.5, '#ff0725', 120.5, '#8d6726'
        ]
      }
    });
    processChunks();
  });

  map.on('click', 'stops-layer', (e) => {
    const p = e.features[0].properties;
    const routeLinks = p.routes.split(' / ').map(r =>
      `<a class="map route" href="route.html?agency=${p.agency}&route=${r}">${r}</a>`
    ).join(' / ');

    new maplibregl.Popup()
      .setLngLat(e.lngLat)
      .setHTML(`
        <div class="stop-popup">
          <a class="map stop-name" href="stop.html?agency=${p.agency}&stop=${p.id}">
            <strong>${p.name}</strong>
          </a>
          <div style="font-size: 12px">${p.agency}</div>
          <div class="route-list">${routeLinks}</div>
        </div>
      `).addTo(map);
  });
}

function processChunks() {
  const end = Math.min(currentIndex + CHUNK_SIZE, masterStops.length);

  for (let i = currentIndex; i < end; i++) {
    const s = masterStops[i];
    if (isNaN(s.lon) || isNaN(s.lat)) continue;

    const freqData = findTrips(s.fullId);

    allFeatures.push({
      'type': 'Feature',
      'properties': {
        'id': s.shortId,
        'agency': s.agency,
        'name': s.name,
        'freq': freqData.trips,
        'routes': freqData.routes.join(' / ')
      },
      'geometry': {
        'type': 'Point',
        'coordinates': [s.lon, s.lat]
      }
    });
    bounds.extend([s.lon, s.lat]);
  }

  currentIndex = end;
  map.getSource('bus-stops').setData({
    'type': 'FeatureCollection',
    'features': allFeatures
  });

  if (currentIndex < masterStops.length) {
    requestAnimationFrame(processChunks);
  } else {
    allFeatures.sort((a, b) => (b.properties.freq || 9999) - (a.properties.freq || 9999));
    map.getSource('bus-stops').setData({ 'type': 'FeatureCollection', 'features': allFeatures });
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: 40, duration: 2000 });
    }
  }
}

function findTrips(fullId) {
  let stopRoutes = [];
  let uniqueTimes = new Set();
  const refs = stopToTripsMap[fullId] || [];

  for (let ref of refs) {
    const l = ref.tripIdx;
    const k = ref.stopPos;

    if (!stopRoutes.includes(tripData.routes[l])) {
      stopRoutes.push(tripData.routes[l]);
    }

    if (tripData.days[l].includes(dayValue)) {
      let timeStr = tripData.stopTimes[l][k];
      let [hrs, mins] = timeStr.split(':').map(Number);
      let totalMins = (hrs * 60) + mins;

      if (totalMins >= 360 && totalMins <= 1200) {
        uniqueTimes.add(totalMins);
      }
    }
  }

  let finalFreq = 0;
  let sortedTimes = Array.from(uniqueTimes).sort((a, b) => a - b);
  let tripCount = sortedTimes.length;

  if (tripCount > 1) {
    let firstBus = sortedTimes[0];
    let lastBus = sortedTimes[tripCount - 1];
    let span = lastBus - firstBus;

    let gaps = tripCount - 1;
    finalFreq = Math.max(1, Math.round(span / gaps));
  } else if (tripCount === 1) {
    finalFreq = 999;
  }

  return { trips: finalFreq, routes: stopRoutes };
}

function resetGlobalState() {
  allFeatures = [];
  currentIndex = 0;
  bounds = new maplibregl.LngLatBounds();
}

function handleSelectChange(event) {
  dayValue = event.target.value;

  resetGlobalState();

  if (map && map.getSource('bus-stops')) {
    map.getSource('bus-stops').setData({
      'type': 'FeatureCollection',
      'features': []
    });

    processChunks();
  }
}

function findRoute(result) {
  let dayCounts = [0, 0, 0, 0, 0, 0, 0];
  let dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

  let timeBins = {};
  let routeTripEntries = [];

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
            routeTripEntries.push({
              tripIdx: l,
              days: routeDays[i][k]
            });

            const tripDetails = calculateTripStats(fullTripStopIds[l], fullTripStopTimes[l], allStopsMap);
            const statsString = `${tripDetails.duration} min</td><td>${tripDetails.distance} mi</td><td>${tripDetails.speed} mph`;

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

  initRouteMapData(routeTripEntries);
}

function getMedian(arr) {
  if (arr.length === 0) return undefined;

  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}
