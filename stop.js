const tripIds = [];
const tripRoute = [];
const tripHeadsign = [];
const tripDays = [];
const tripStopIds = [];
const tripStopTimes = [];

const stopId = [];
const stopName = [];
const stopLat = [];
const stopLon = [];

const cumLats = [];
const cumLons = [];

const currentStopIds = [];
const allStopsMap = {};
const fullTripStopIds = [];
const fullTripStopTimes = [];

// Stop destinations map state
let map;
let allFeatures = [];
let bounds = new maplibregl.LngLatBounds();
let dayValue = "0";
let originStopInfo = null;
let reachableDestinationsMap = {}; // destStopId -> { stopId, name, lat, lon, routes: Set, departuresByDay: { 0..6: Set } }

var result = "no data";
var agency = "no data";
var route = "no data";

function funct()
{
  var parsedUrl = new URL(document.URL);
  console.log(parsedUrl);

  var paramName = 'stop';
  result = parsedUrl.searchParams.get(paramName);
  var paramName2 = 'agency';
  agency = parsedUrl.searchParams.get(paramName2);
  var paramName3 = 'route';
  route = parsedUrl.searchParams.get(paramName3);

  const daySelect = document.getElementById("dayDrop");
  if (daySelect) {
    daySelect.addEventListener("change", handleSelectChange);
  }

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

        tripRoute.push(data.substring(0, data.indexOf(";")));
        data = data.substr(data.indexOf(";") + 1);

        tripHeadsign.push(data.substring(0, data.indexOf(";")));
        data = data.substr(data.indexOf(";") + 1);

        var dataDays = data.substr(1, data.indexOf("]") - 1);
        tripDays.push(dataDays.split(", "));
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

function getStops(result) {
  const stopUrl = ("stops/" + agency + "_stops.txt");
  fetch(stopUrl)
    .then(r => r.text())
    .then((text) => {
      const stopUrlFile = text.split("\n");
      stopUrlFile.pop();

      for (let i = 0; i < stopUrlFile.length; i++) {
        var data = stopUrlFile[i].split(",");
        stopId.push(data[0]);
        stopName.push(data[1]);
        stopLat.push(data[2]);
        stopLon.push(data[3]);
        
        allStopsMap[data[0]] = {
          name: data[1],
          lat: parseFloat(data[2]),
          lon: parseFloat(data[3])
        };
      }
      findTrips(result);
    });
}

function parseMinutes(timeStr) {
  if (!timeStr) return NaN;
  const parts = timeStr.trim().split(":").map(Number);
  if (parts.length < 2 || parts.some(isNaN)) return NaN;
  return (parts[0] * 60) + parts[1];
}

function buildReachableDestinations(originId) {
  reachableDestinationsMap = {};
  originStopInfo = null;

  const oIdx = stopId.indexOf(originId);
  if (oIdx !== -1 && !isNaN(parseFloat(stopLat[oIdx])) && !isNaN(parseFloat(stopLon[oIdx]))) {
    originStopInfo = {
      id: stopId[oIdx],
      name: stopName[oIdx],
      lat: parseFloat(stopLat[oIdx]),
      lon: parseFloat(stopLon[oIdx])
    };
  }

  for (let l = 0; l < tripIds.length; l++) {
    if (route !== null && route !== tripRoute[l]) {
      continue;
    }

    const sIds = fullTripStopIds[l] || [];
    const sTimes = fullTripStopTimes[l] || [];

    for (let k = 0; k < sIds.length; k++) {
      if (sIds[k] !== originId) continue;

      const originMins = parseMinutes(sTimes[k]);
      const isDaytimeOriginDep = !isNaN(originMins) && originMins >= 360 && originMins <= 1200;

      for (let m = k + 1; m < sIds.length; m++) {
        const destId = sIds[m];
        if (!destId || destId === originId) continue;

        const destInfo = allStopsMap[destId];
        if (!destInfo || isNaN(destInfo.lat) || isNaN(destInfo.lon)) continue;

        if (!reachableDestinationsMap[destId]) {
          reachableDestinationsMap[destId] = {
            id: destId,
            name: destInfo.name || destId,
            lat: destInfo.lat,
            lon: destInfo.lon,
            routes: new Set(),
            departuresByDay: { 0: new Set(), 1: new Set(), 2: new Set(), 3: new Set(), 4: new Set(), 5: new Set(), 6: new Set() }
          };
        }

        const entry = reachableDestinationsMap[destId];
        entry.routes.add(tripRoute[l]);

        if (isDaytimeOriginDep) {
          for (let j = 0; j < 7; j++) {
            if (tripDays[l].toString().includes(j.toString())) {
              entry.departuresByDay[j].add(originMins);
            }
          }
        }
      }
    }
  }
}

function computeDestinationFreq(destEntry, dayStr) {
  const dayKey = Number(dayStr);
  const depSet = destEntry.departuresByDay[dayKey] || new Set();
  const sortedTimes = Array.from(depSet).sort((a, b) => a - b);
  const tripCount = sortedTimes.length;

  if (tripCount > 1) {
    const firstBus = sortedTimes[0];
    const lastBus = sortedTimes[tripCount - 1];
    const span = lastBus - firstBus;
    const gaps = tripCount - 1;
    return Math.max(1, Math.round(span / gaps));
  } else if (tripCount === 1) {
    return 999;
  }
  return 0;
}

function renderDestinationFeatures() {
  allFeatures = [];
  bounds = new maplibregl.LngLatBounds();

  const destEntries = Object.values(reachableDestinationsMap);
  for (let i = 0; i < destEntries.length; i++) {
    const d = destEntries[i];
    const freq = computeDestinationFreq(d, dayValue);

    allFeatures.push({
      'type': 'Feature',
      'properties': {
        'id': d.id,
        'agency': agency,
        'name': d.name,
        'freq': freq,
        'isOrigin': 0,
        'routes': Array.from(d.routes).join(' / ')
      },
      'geometry': {
        'type': 'Point',
        'coordinates': [d.lon, d.lat]
      }
    });
    bounds.extend([d.lon, d.lat]);
  }

  if (originStopInfo && !isNaN(originStopInfo.lon) && !isNaN(originStopInfo.lat)) {
    allFeatures.push({
      'type': 'Feature',
      'properties': {
        'id': originStopInfo.id,
        'agency': agency,
        'name': originStopInfo.name,
        'freq': -1,
        'isOrigin': 1,
        'routes': ''
      },
      'geometry': {
        'type': 'Point',
        'coordinates': [originStopInfo.lon, originStopInfo.lat]
      }
    });
    bounds.extend([originStopInfo.lon, originStopInfo.lat]);
  }

  allFeatures.sort((a, b) => {
    if (a.properties.isOrigin) return 1;
    if (b.properties.isOrigin) return -1;
    return (b.properties.freq || 9999) - (a.properties.freq || 9999);
  });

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
        'circle-sort-key': [
          'case',
          ['==', ['get', 'isOrigin'], 1], 2000,
          ['==', ['get', 'freq'], 0], -1,
          ['-', 1000, ['get', 'freq']]
        ]
      },
      'paint': {
        'circle-radius': 4,
        'circle-stroke-width': 1,
        'circle-stroke-color': '#000000',
        'circle-color': [
          'case',
          ['==', ['get', 'isOrigin'], 1], '#000000',
          [
            'step', ['get', 'freq'],
            '#cfcfcf', 0.5, '#ae00c3', 7.5, '#00fff7', 15.5, '#56ff34', 30.5, '#fcff00', 60.5, '#ff0725', 120.5, '#8d6726'
          ]
        ]
      }
    });

    renderDestinationFeatures();
  });

  map.on('click', 'stops-layer', (e) => {
    const p = e.features[0].properties;
    const routeLinks = p.routes
      ? p.routes.split(' / ').map(r =>
          `<a class="map route" href="route.html?agency=${p.agency}&route=${r}">${r}</a>`
        ).join(' / ')
      : '';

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

function handleSelectChange(event) {
  dayValue = event.target.value;
  if (map && map.getSource('bus-stops')) {
    map.getSource('bus-stops').setData({
      'type': 'FeatureCollection',
      'features': []
    });
    renderDestinationFeatures();
  }
}

function findTrips(result) {
  let dayCounts = [0, 0, 0, 0, 0, 0, 0];
  let dayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  let timeBins = {};
  let stopRoutes = [];
  
  let tripsByDay = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };

  for (let j = 0; j < 7; j++) {
    document.getElementById("summary").innerHTML += `<br><span id="trip-count-${j}">${dayNames[j]} Trips: 0</span><span id="stats-${j}"></span><br>`;
    timeBins[j] = {};
  }
  
  for (let i = 0; i < stopId.length; i++) {
    if (stopId[i] == result) {
      document.getElementById("stop").innerHTML += `${stopName[i]} (${stopId[i]})`;

      for (let l = 0; l < tripIds.length; l++) {
        for (let k = 0; k < fullTripStopIds[l].length; k++) {
          if (stopId[i] == fullTripStopIds[l][k]) {

            if (route !== null)
            {
              if (route === tripRoute[l])
              {
                const tripDetails = calculateTripStats(fullTripStopIds[l], fullTripStopTimes[l], allStopsMap);
                let timeStr = fullTripStopTimes[l][k]; 
                let [hrs, mins] = timeStr.split(':').map(Number);
                let totalMins = (hrs * 60) + mins;
                let headsign = tripHeadsign[l];
                
                if (!stopRoutes.includes(tripRoute[l]))
                {
                  stopRoutes.push(tripRoute[l]);
                }

                const tripObj = {
                  timeMins: totalMins,
                  html: `<td><a href="trip.html?agency=${agency}&trip=${tripIds[l]}&from=${stopId[i]}">${timeStr}</a></td>
                        <td><a class=route href="route.html?agency=${agency}&route=${tripRoute[l]}">${tripRoute[l]}</a></td>
                        <td>${headsign}</td>
                        <td>${tripDetails.duration} min</td><td>${tripDetails.distance} mi</td><td>${tripDetails.speed} mph</td>`
                };

                for (let j = 0; j < 7; j++) {
                  if (tripDays[l].toString().includes(j.toString())) {
                    tripsByDay[j].push(tripObj);
                    
                    if (totalMins >= 360 && totalMins <= 1200) {
                      if (!timeBins[j][headsign]) timeBins[j][headsign] = [];
                      timeBins[j][headsign].push(totalMins);
                    }
                  }
                }
              }
            }
            else
            {
              const tripDetails = calculateTripStats(fullTripStopIds[l], fullTripStopTimes[l], allStopsMap);
              let timeStr = fullTripStopTimes[l][k]; 
              let [hrs, mins] = timeStr.split(':').map(Number);
              let totalMins = (hrs * 60) + mins;
              let headsign = tripHeadsign[l];
              
              if (!stopRoutes.includes(tripRoute[l]))
              {
                stopRoutes.push(tripRoute[l]);
              }

              const tripObj = {
                timeMins: totalMins,
                html: `<td><a href="trip.html?agency=${agency}&trip=${tripIds[l]}&from=${stopId[i]}">${timeStr}</a></td>
                      <td><a class=route href="route.html?agency=${agency}&route=${tripRoute[l]}">${tripRoute[l]}</a></td>
                      <td>${headsign}</td>
                      <td>${tripDetails.duration} min</td><td>${tripDetails.distance} mi</td><td>${tripDetails.speed} mph</td>`
              };

              for (let j = 0; j < 7; j++) {
                if (tripDays[l].toString().includes(j.toString())) {
                  tripsByDay[j].push(tripObj);
                  
                  if (totalMins >= 360 && totalMins <= 1200) {
                    if (!timeBins[j][headsign]) timeBins[j][headsign] = [];
                    timeBins[j][headsign].push(totalMins);
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  for (let j = 0; j < 7; j++) {
    tripsByDay[j].sort((a, b) => a.timeMins - b.timeMins);
    document.getElementById("trip-count-" + j).innerText = `${dayNames[j]} Trips: ${tripsByDay[j].length}`;
    let tableRows = tripsByDay[j].map(t => `<tr>${t.html}</tr>`).join('');
    document.getElementById("day" + j).innerHTML = tableRows;
  }

  for (let j = 0; j < 7; j++) {
    let statsHtml = "";
    let combinedTimes = [];

    for (let headsign in timeBins[j]) {
      combinedTimes.push(...timeBins[j][headsign]);
    }

    if (combinedTimes.length > 0) {
      let allTimesSorted = combinedTimes.sort((a, b) => a - b);
      let totalCount = allTimesSorted.length;
      let overallDisplay = "";

      if (totalCount >= 10) {
        let span = allTimesSorted[totalCount - 1] - allTimesSorted[0];
        let avgHeadway = Math.round(span / (totalCount - 1));
        overallDisplay = `${avgHeadway} mins`;
      } else {
        overallDisplay = (totalCount === 1) ? `1 trip` : `${totalCount} trips`;
      }
      
      statsHtml += `<br>Overall: ${overallDisplay}`;
    }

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
    document.getElementById("trip-count-" + j).innerText = `${dayNames[j]} Trips: ${tripsByDay[j].length}`;
  }

  for (let x = 0; x < stopRoutes.length; x++)
  {
    document.getElementById("routes").innerHTML += `<a class='route' href='route.html?agency=${agency}&route=${stopRoutes[x]}'>${stopRoutes[x]}</a>`;
    if (stopRoutes.length > (x + 1))
    {
      document.getElementById("routes").innerHTML += (" / ");
    }
  }  

  buildReachableDestinations(result);
  mapFunct();
  findNearby(result);
}

function findNearby(result)
{
  var refIdx = stopId.indexOf(result);
  var refLat = stopLat[refIdx];
  var refLon = stopLon[refIdx];
  var nearby = [];

  for (let i = 0; i < stopId.length; i++)
  {
    if (i === refIdx) { continue; }

    var dist = calculateDistance(refLat, refLon, stopLat[i], stopLon[i]);
    dist = Math.round(dist * 100) / 100;

    if (dist <= 0.25)
    {
      nearby.push({
        id: stopId[i],
        name: stopName[i],
        distance: dist
      });
    }
  }
  
  nearby.sort((a, b) => a.distance - b.distance);
  for (let i = 0; i < nearby.length; i++)
  {
    document.getElementById("nearby").innerHTML += ("<td><a class=stop href=stop.html?agency=" + agency + "&stop=" + nearby[i].id + ">" + nearby[i].id + "</a></td><td>" + nearby[i].name + "</td><td>" + nearby[i].distance + " mi.</td>");
  }
}
