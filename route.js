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

// Route stop map state (matching map_2.js)
let map;
let routeStopList = [];
let routeStopToTripsMap = {};
let allFeatures = [];
let bounds = new maplibregl.LngLatBounds();
let dayValue = "0";

var result = "no data";
var agency = "no data";

function funct() {
  var parsedUrl = new URL(document.URL);
  console.log(parsedUrl);

  result = parsedUrl.searchParams.get('route');
  agency = parsedUrl.searchParams.get('agency');

  const daySelect = document.getElementById("dayDrop");
  if (daySelect) {
    daySelect.addEventListener("change", handleSelectChange);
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

function buildRouteStopIndex(routeTripEntries) {
  routeStopToTripsMap = {};
  const seenStopIds = new Set();
  routeStopList = [];

  for (const entry of routeTripEntries) {
    const l = entry.tripIdx;
    const sIds = fullTripStopIds[l] || [];

    for (let k = 0; k < sIds.length; k++) {
      const sId = sIds[k];
      if (!sId) continue;

      if (!routeStopToTripsMap[sId]) {
        routeStopToTripsMap[sId] = [];
      }
      routeStopToTripsMap[sId].push({
        tripIdx: l,
        stopPos: k,
        days: entry.days
      });

      if (!seenStopIds.has(sId) && allStopsMap[sId]) {
        seenStopIds.add(sId);
        routeStopList.push({
          id: sId,
          name: allStopsMap[sId].name,
          lat: allStopsMap[sId].lat,
          lon: allStopsMap[sId].lon,
          agency: agency
        });
      }
    }
  }
}

function findRouteStopTrips(stopId) {
  let uniqueTimes = new Set();
  const refs = routeStopToTripsMap[stopId] || [];

  for (const ref of refs) {
    const l = ref.tripIdx;
    const k = ref.stopPos;

    if (ref.days && ref.days.toString().includes(dayValue.toString())) {
      const timeStr = fullTripStopTimes[l] && fullTripStopTimes[l][k];
      if (!timeStr) continue;

      const [hrs, mins] = timeStr.split(':').map(Number);
      const totalMins = (hrs * 60) + mins;

      if (totalMins >= 360 && totalMins <= 1200) {
        uniqueTimes.add(totalMins);
      }
    }
  }

  let finalFreq = 0;
  const sortedTimes = Array.from(uniqueTimes).sort((a, b) => a - b);
  const tripCount = sortedTimes.length;

  if (tripCount > 1) {
    const firstBus = sortedTimes[0];
    const lastBus = sortedTimes[tripCount - 1];
    const span = lastBus - firstBus;
    const gaps = tripCount - 1;
    finalFreq = Math.max(1, Math.round(span / gaps));
  } else if (tripCount === 1) {
    finalFreq = 999;
  }

  return { trips: finalFreq, routes: [result] };
}

function renderRouteStopFeatures() {
  allFeatures = [];
  bounds = new maplibregl.LngLatBounds();

  for (let i = 0; i < routeStopList.length; i++) {
    const s = routeStopList[i];
    if (isNaN(s.lon) || isNaN(s.lat)) continue;

    const freqData = findRouteStopTrips(s.id);

    allFeatures.push({
      'type': 'Feature',
      'properties': {
        'id': s.id,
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

  allFeatures.sort((a, b) => (b.properties.freq || 9999) - (a.properties.freq || 9999));

  if (map && map.getSource('bus-stops')) {
    map.getSource('bus-stops').setData({
      'type': 'FeatureCollection',
      'features': allFeatures
    });
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: 40, duration: 2000 });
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

    renderRouteStopFeatures();
  });

  map.on('click', 'stops-layer', (e) => {
    const p = e.features[0].properties;
    const routeLinks = p.routes.split(' / ').map(r =>
      `<a class="route" href="route.html?agency=${p.agency}&route=${r}">${r}</a>`
    ).join(' / ');

    new maplibregl.Popup()
      .setLngLat(e.lngLat)
      .setHTML(`
        <div class="stop-popup">
          <a class="stop-name" href="stop.html?agency=${p.agency}&stop=${p.id}">
            <strong>${p.name}</strong>
          </a>
          <div style="font-size: 12px">${p.agency}</div>
          <div class="route-list">${routeLinks}</div>
        </div>
      `).addTo(map);
  });
}

function handleSelectChange(event) {
  dayValue = event.target.value;
  if (map && map.getSource('bus-stops')) {
    map.getSource('bus-stops').setData({
      'type': 'FeatureCollection',
      'features': []
    });
    renderRouteStopFeatures();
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

  buildRouteStopIndex(routeTripEntries);
  mapFunct();
}

function getMedian(arr) {
  if (arr.length === 0) return undefined;

  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);

  return sorted.length % 2 !== 0
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}
