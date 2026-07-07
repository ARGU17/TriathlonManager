const { DISTANCES, TERRAIN_PRESETS, TEAMS, ATHLETES, STAT_LABELS } = window.TRI_DATA;

let lastRace = null;

window.addEventListener("DOMContentLoaded", () => {
  bindUI();
  renderDistanceInfo();
  renderAthleteGrid();
  renderInitialSummary();
  ["distanceSelect", "profileSelect", "heatSelect", "draftingToggle"].forEach((id) => {
    document.getElementById(id).addEventListener("change", renderDistanceInfo);
  });
});

function bindUI() {
  document.getElementById("simulateBtn").addEventListener("click", simulateRace);
  document.getElementById("resetBtn").addEventListener("click", resetRace);
  document.getElementById("importIntervalsBtn").addEventListener("click", importAthleteFromIntervals);
  document.getElementById("loadDemoIntervalsBtn").addEventListener("click", loadIntervalsDemoAthlete);
}

function resetRace() {
  lastRace = null;
  setStatus("Listo");
  document.getElementById("resultsBody").innerHTML = `<tr><td colspan="20" class="empty-cell">Pulsa “Simular carrera completa”.</td></tr>`;
  document.getElementById("raceLog").innerHTML = `<p class="muted">Aquí aparecerán los eventos importantes de la carrera.</p>`;
  document.getElementById("raceMeta").textContent = "Sin carrera simulada";
  renderInitialSummary();
}

function getRaceConfig() {
  const distanceKey = document.getElementById("distanceSelect").value;
  const profileKey = document.getElementById("profileSelect").value;
  return {
    distanceKey,
    profileKey,
    heatLevel: Number(document.getElementById("heatSelect").value),
    drafting: document.getElementById("draftingToggle").checked,
    distance: DISTANCES[distanceKey],
    profile: TERRAIN_PRESETS[profileKey]
  };
}

function simulateRace() {
  const config = getRaceConfig();
  const race = {
    config,
    log: [],
    results: ATHLETES.map((athlete) => ({
      athlete,
      team: getTeam(athlete.teamId),
      times: { swim: 0, t1: 0, bike: 0, t2: 0, run: 0, total: 0 },
      metrics: { swimPace100: 0, bikeAvgSpeed: 0, bikeAvgWatts: 0, bikeWattsKg: 0, runPaceKm: 0, hrSwim: 0, hrBike: 0, hrRun: 0, hrAvg: 0 },
      powerSamples: [],
      hrWeighted: { swim: 0, bike: 0, run: 0 },
      energy: 100,
      flags: []
    }))
  };

  logRace(race, `🏁 Salida: ${config.distance.label} · ${config.distance.description}`);
  logRace(race, `⚙️ Perfil ${config.profile.label} · calor ${heatLabel(config.heatLevel)} · drafting ${config.drafting ? "PERMITIDO" : "PROHIBIDO"}.`);

  simulateSwim(race);
  simulateTransition(race, "t1");
  simulateBike(race);
  simulateTransition(race, "t2");
  simulateRun(race);
  finalizeRace(race);

  lastRace = race;
  renderResults(race);
  renderLog(race);
  renderRaceSummary(race);
  setStatus("Carrera simulada");
}

function simulateSwim(race) {
  const { distance, heatLevel } = race.config;
  race.results.forEach((res) => {
    const s = res.athlete.stats;
    const basePace100 = 132 - s.swim * 0.27 - s.openWater * 0.17 - s.mental * 0.04;
    const longPenalty = distance.swimKm >= 3.8 ? 8 + (100 - s.endurance) * 0.08 : distance.swimKm >= 1.9 ? 3 + (100 - s.endurance) * 0.04 : distance.swimKm >= 1.5 ? 1.5 : 0;
    const chaos = random(-4, 6) - s.openWater * 0.015;
    const heatPenalty = heatLevel > 1 ? Math.max(0, (heatLevel - 1) * (100 - s.heat) * 0.015) : 0;
    const pace100 = clamp(basePace100 + longPenalty + chaos + heatPenalty, 70, 135);
    const time = distance.swimKm * 10 * pace100;
    res.times.swim = time;
    res.metrics.swimPace100 = pace100;
    const intensity = distance.id === "sprint" ? 0.88 : distance.id === "olympic" ? 0.84 : distance.id === "half" ? 0.79 : 0.74;
    res.metrics.hrSwim = estimateHr(res, intensity, "swim", race.config, res.energy);
    res.hrWeighted.swim = res.metrics.hrSwim * time;
    const energyLoss = distance.swimKm * 2.4 * (1 + Math.max(0, 82 - s.endurance) / 120) * (1 + heatLevel * 0.03);
    res.energy = clamp(res.energy - energyLoss, 0, 100);
  });
  sortByRaceTime(race.results);
  const leader = race.results[0];
  logRace(race, `🏊 Natación: ${leader.athlete.name} sale primero en ${formatTime(leader.times.swim)}, ritmo ${formatPace100(leader.metrics.swimPace100)}/100 m. Top 5: ${topList(race.results, "swim")}.`);
}

function simulateTransition(race, key) {
  const { distance, heatLevel } = race.config;
  race.results.forEach((res) => {
    const s = res.athlete.stats;
    const base = key === "t1" ? distance.t1Base : distance.t2Base;
    const longExtra = distance.id === "ironman" ? random(20, 80) : distance.id === "half" ? random(10, 35) : random(0, 15);
    const heatExtra = heatLevel >= 2 ? random(0, heatLevel * 6) : 0;
    const technical = s.transition * 0.85 + s.mental * 0.15;
    res.times[key] = clamp(base + (100 - technical) * 1.15 + longExtra + heatExtra + random(-8, 10), 24, 420);
    if (res.times[key] < base + 20) res.flags.push(`${key.toUpperCase()} rápida`);
  });
  sortByRaceTime(race.results);
  const label = key === "t1" ? "T1" : "T2";
  logRace(race, `⚡ ${label}: lidera ${race.results[0].athlete.name}. Mejor ${label}: ${bestSplit(race.results, key)}.`);
}

function simulateBike(race) {
  const { distance, drafting } = race.config;
  const segments = generateBikeSegments(distance.bikeKm, distance.bikeSegmentKm, race.config.profile);
  const logEvery = Math.max(1, Math.floor(segments.length / 5));
  logRace(race, `🚴 Comienza la bici: ${segments.length} sectores. Umbral de grupo: ${drafting ? distance.groupGap : 5} s.`);

  segments.forEach((segment, index) => {
    const threshold = drafting ? distance.groupGap : 5;
    const groups = buildGroups(race.results, (r) => r.times.swim + r.times.t1 + r.times.bike, threshold);
    groups.forEach((group, groupIndex) => applyBikeSegmentToGroup(race, group, segment, groupIndex));

    if ((index + 1) % logEvery === 0 || index === segments.length - 1) {
      sortByBikeRaceTime(race.results);
      const kmDone = segments.slice(0, index + 1).reduce((sum, seg) => sum + seg.km, 0);
      logRace(race, `🚴 km ${kmDone.toFixed(1)}/${distance.bikeKm}: lidera ${race.results[0].athlete.name}. ${describeFrontGroups(race, threshold)}`);
    }
  });

  race.results.forEach((res) => {
    res.metrics.bikeAvgSpeed = distance.bikeKm / (res.times.bike / 3600);
    res.metrics.bikeAvgWatts = res.powerSamples.length ? weightedAverage(res.powerSamples) : estimateBikePowerWatts(res, res.metrics.bikeAvgSpeed, race.config, "flat", false);
    res.metrics.bikeWattsKg = res.metrics.bikeAvgWatts / Math.max(50, res.athlete.estimated.massKg || 75);
    res.metrics.hrBike = res.times.bike > 0 ? res.hrWeighted.bike / res.times.bike : estimateHr(res, 0.78, "bike", race.config, res.energy);
  });

  sortByRaceTime(race.results);
  const leader = race.results[0];
  logRace(race, `🚴 Fin bici: ${leader.athlete.name} llega primero a T2. Mejor bici: ${bestSplit(race.results, "bike")}. Líder ${leader.metrics.bikeAvgSpeed.toFixed(1)} km/h · ${Math.round(leader.metrics.bikeAvgWatts)} W.`);
}

function applyBikeSegmentToGroup(race, group, segment) {
  const speeds = group.map((res) => ({ res, baseSpeed: bikeBaseSpeed(res, segment, race.config) }));
  const sorted = [...speeds].sort((a, b) => b.baseSpeed - a.baseSpeed);
  const pullers = sorted.slice(0, Math.max(1, Math.ceil(group.length * 0.28)));
  const pullStrength = pullers.reduce((sum, item) => sum + item.baseSpeed, 0) / pullers.length;
  const avgPack = group.reduce((sum, res) => sum + res.athlete.stats.pack, 0) / group.length;
  let groupSpeed = pullStrength;
  if (race.config.drafting && group.length > 1) groupSpeed *= 1 + draftSpeedBonus(group.length, avgPack, segment.type);

  speeds.forEach(({ res, baseSpeed }) => {
    const s = res.athlete.stats;
    let finalSpeed = baseSpeed;
    let drafted = false;
    let dropped = false;
    let puller = false;

    if (race.config.drafting && group.length > 1) {
      const isPuller = pullers.some((p) => p.res.athlete.id === res.athlete.id);
      const holdCapacity = baseSpeed * 0.985 + s.pack * 0.03 + s.handling * 0.02 + s.endurance * 0.009 + s.mental * 0.006;
      const demand = groupSpeed * segment.holdDifficulty;
      if (holdCapacity >= demand) {
        finalSpeed = groupSpeed;
        drafted = !isPuller;
        puller = isPuller;
      } else {
        finalSpeed = baseSpeed * random(0.965, 0.995);
        dropped = true;
      }
    }

    const segmentTime = Math.max(1, (segment.km / finalSpeed) * 3600 + (dropped ? random(8, 28) : random(-2, 3)));
    res.times.bike += segmentTime;
    const watts = estimateBikePowerWatts(res, finalSpeed, race.config, segment.type, drafted);
    res.powerSamples.push({ value: watts, weight: segmentTime });
    const intensity = clamp(watts / Math.max(180, res.athlete.estimated.ftpWatts || 300), 0.50, 1.18);
    const hr = estimateHr(res, intensity, "bike", race.config, res.energy);
    res.hrWeighted.bike += hr * segmentTime;
    res.energy = clamp(res.energy - bikeEnergyLoss({ res, segment, config: race.config, finalSpeed, baseSpeed, drafted, puller, dropped, watts }), 0, 100);

    if (dropped && Math.random() < 0.20) res.flags.push("Cortado en bici");
    if (drafted && Math.random() < 0.04) res.flags.push("Ahorro drafting");
    if (puller && Math.random() < 0.05) res.flags.push("Tirando del grupo");
  });
}

function simulateRun(race) {
  const { distance } = race.config;
  const runKm = distance.runKm;
  const segmentKm = runKm <= 10 ? 1 : runKm <= 21.1 ? 2.1 : 4.2;
  let kmDone = 0;
  let sector = 0;
  logRace(race, `🏃 Comienza la carrera a pie: ${runKm} km.`);

  while (kmDone < runKm - 0.001) {
    sector += 1;
    const km = Math.min(segmentKm, runKm - kmDone);
    race.results.forEach((res) => {
      const pace = runPaceSecKm(res, race.config, kmDone, runKm);
      const time = pace * km;
      res.times.run += time;
      const intensity = paceToRunIntensity(pace, res, race.config);
      const hr = estimateHr(res, intensity, "run", race.config, res.energy);
      res.hrWeighted.run += hr * time;
      res.energy = clamp(res.energy - runEnergyLoss(res, race.config, km, kmDone / runKm), 0, 100);
    });
    kmDone += km;
    if (sector === 1 || kmDone >= runKm || sector % 3 === 0) {
      sortByRaceTime(race.results);
      const leader = race.results[0];
      const chasers = race.results.slice(1, 4).map((res) => `${res.athlete.name} +${formatGap(currentTotal(res) - currentTotal(leader))}`).join(" · ");
      logRace(race, `🏃 km ${kmDone.toFixed(1)}/${runKm}: ${leader.athlete.name} lidera. Persecución: ${chasers}.`);
    }
  }

  race.results.forEach((res) => {
    res.metrics.runPaceKm = res.times.run / runKm;
    res.metrics.hrRun = res.times.run > 0 ? res.hrWeighted.run / res.times.run : estimateHr(res, 0.80, "run", race.config, res.energy);
  });

  sortByRaceTime(race.results);
  const leader = race.results[0];
  logRace(race, `🏁 Meta: gana ${leader.athlete.name} con ${formatTime(currentTotal(leader))}. Ritmo run: ${formatPaceKm(leader.metrics.runPaceKm)}/km. Mejor run: ${bestSplit(race.results, "run")}.`);
}

function finalizeRace(race) {
  race.results.forEach((res) => {
    res.times.total = res.times.swim + res.times.t1 + res.times.bike + res.times.t2 + res.times.run;
    const activeTime = res.times.swim + res.times.bike + res.times.run;
    const activeHr = res.hrWeighted.swim + res.hrWeighted.bike + res.hrWeighted.run;
    res.metrics.hrAvg = activeTime ? activeHr / activeTime : 0;
    if (!res.metrics.bikeAvgSpeed) res.metrics.bikeAvgSpeed = race.config.distance.bikeKm / (res.times.bike / 3600);
    if (!res.metrics.bikeAvgWatts) res.metrics.bikeAvgWatts = estimateBikePowerWatts(res, res.metrics.bikeAvgSpeed, race.config, "flat", false);
    res.metrics.bikeWattsKg = res.metrics.bikeAvgWatts / Math.max(50, res.athlete.estimated.massKg || 75);
    if (!res.metrics.runPaceKm) res.metrics.runPaceKm = res.times.run / race.config.distance.runKm;
  });
  race.results.sort((a, b) => a.times.total - b.times.total);
}

function bikeBaseSpeed(res, segment, config) {
  const s = res.athlete.stats;
  const heatPenalty = config.heatLevel * Math.max(0, 100 - s.heat) * 0.020;
  const energyPenalty = res.energy < 45 ? (45 - res.energy) * 0.055 : 0;
  const nutritionBonus = (s.nutrition - 75) * 0.015;
  let speed;
  if (segment.type === "flat") speed = 27.5 + s.bikeFlat * 0.145 + s.aero * 0.065 + s.endurance * 0.020 + nutritionBonus;
  else if (segment.type === "rolling") speed = 25.2 + s.bikeFlat * 0.095 + s.bikeClimb * 0.070 + s.handling * 0.030 + s.endurance * 0.025 + nutritionBonus;
  else if (segment.type === "climb") speed = 14.8 + s.bikeClimb * 0.130 + s.runHill * 0.020 + s.endurance * 0.035 - segment.grade * 0.38 + nutritionBonus;
  else if (segment.type === "descent") speed = 35.0 + s.bikeDescend * 0.145 + s.handling * 0.080 + s.mental * 0.020 + Math.abs(segment.grade) * 0.45;
  else speed = 23.0 + s.bikeFlat * 0.070 + s.bikeClimb * 0.040 + s.bikeDescend * 0.045 + s.handling * 0.085 + s.mental * 0.035;
  const longPenalty = config.distance.id === "ironman" ? Math.max(0, 90 - s.endurance) * 0.035 : config.distance.id === "half" ? Math.max(0, 85 - s.endurance) * 0.020 : 0;
  return clamp(speed - heatPenalty - energyPenalty - longPenalty, 12, 68);
}

function bikeEnergyLoss({ res, segment, config, finalSpeed, baseSpeed, drafted, puller, dropped, watts }) {
  const s = res.athlete.stats;
  let terrainFactor = 1;
  if (segment.type === "climb") terrainFactor = 1.34;
  if (segment.type === "rolling") terrainFactor = 1.12;
  if (segment.type === "technical") terrainFactor = 1.16;
  if (segment.type === "descent") terrainFactor = 0.72;
  const distanceScale = config.distance.id === "sprint" ? 0.36 : config.distance.id === "olympic" ? 0.33 : config.distance.id === "half" ? 0.30 : 0.27;
  const speedIntensity = clamp(finalSpeed / Math.max(12, baseSpeed), 0.82, 1.28);
  const ftp = Math.max(180, res.athlete.estimated.ftpWatts || 300);
  const ifPenalty = Math.pow(clamp(watts / ftp, 0.55, 1.22), 1.32);
  let loss = segment.km * distanceScale * terrainFactor * Math.pow(speedIntensity, 1.45) * ifPenalty * (1 + config.heatLevel * Math.max(0, 100 - s.heat) * 0.0025) * (1 + Math.max(0, 86 - s.endurance) * 0.004);
  if (drafted) loss *= 0.68;
  if (puller) loss *= 1.08;
  if (dropped) loss *= 1.12;
  if (config.distance.id === "ironman") loss *= 1 - s.nutrition * 0.0012;
  return clamp(loss, 0.05, 8);
}

function runPaceSecKm(res, config, kmDone, totalKm) {
  const s = res.athlete.stats;
  const base = 370 - s.runFlat * 1.00 - s.runHill * 0.18 - s.endurance * 0.32 - s.mental * 0.16;
  const longPenalty = config.distance.runDistancePenalty * (1 + Math.max(0, 88 - s.endurance) * 0.009);
  const heatPenalty = config.heatLevel * Math.max(0, 100 - s.heat) * 0.38;
  const lowEnergyPenalty = res.energy < 50 ? Math.pow(50 - res.energy, 1.12) * 0.55 : 0;
  const marathonFade = Math.pow(kmDone / Math.max(1, totalKm), 1.7) * Math.max(0, 92 - s.endurance) * (config.distance.id === "ironman" ? 0.72 : config.distance.id === "half" ? 0.38 : 0.18);
  const finishBonus = kmDone / totalKm > 0.8 ? (s.explosive - 70) * -0.10 : 0;
  return clamp(base + longPenalty + heatPenalty + lowEnergyPenalty + marathonFade + finishBonus + random(-5, 7), 185, 560);
}

function runEnergyLoss(res, config, km, progress) {
  const s = res.athlete.stats;
  const base = config.distance.id === "sprint" ? 1.45 : config.distance.id === "olympic" ? 1.35 : config.distance.id === "half" ? 1.24 : 1.12;
  let loss = km * base * (1 + config.heatLevel * Math.max(0, 100 - s.heat) * 0.0032) * (1 + Math.max(0, 88 - s.endurance) * 0.004) * (1 + progress * 0.18);
  if (config.distance.id === "ironman") loss *= 1 - s.nutrition * 0.0014;
  return clamp(loss, 0.2, 12);
}

function estimateBikePowerWatts(res, speedKmh, config, terrainType, drafted) {
  const mass = res.athlete.estimated.massKg || 75;
  const bikeMass = 8.5;
  const totalMass = mass + bikeMass;
  const v = Math.max(3, speedKmh / 3.6);
  const rho = 1.205;
  const crr = terrainType === "technical" ? 0.0065 : 0.0052;
  let cda = 0.315 - (res.athlete.stats.aero - 75) * 0.00125 - (res.athlete.stats.handling - 75) * 0.00025;
  if (config.drafting && drafted) cda *= 0.72;
  cda = clamp(cda, 0.225, 0.38);
  let gradient = 0;
  if (terrainType === "climb") gradient = 0.035;
  if (terrainType === "rolling") gradient = 0.008;
  if (terrainType === "descent") gradient = -0.025;
  if (terrainType === "technical") gradient = 0.006;
  const aeroPower = 0.5 * rho * cda * Math.pow(v, 3);
  const rollingPower = totalMass * 9.81 * crr * v;
  const climbingPower = totalMass * 9.81 * gradient * v;
  const raw = (aeroPower + rollingPower + climbingPower) * 1.035;
  const cap = config.distance.id === "sprint" ? 1.08 : config.distance.id === "olympic" ? 0.98 : config.distance.id === "half" ? 0.82 : 0.72;
  const ftp = res.athlete.estimated.ftpWatts || 300;
  return clamp(raw, ftp * 0.48, ftp * cap * 1.10);
}

function estimateHr(res, intensity, discipline, config, energy) {
  const e = res.athlete.estimated || {};
  const s = res.athlete.stats;
  const maxHr = e.maxHr || 190;
  const thresholdHr = e.thresholdHr || Math.round(maxHr * 0.90);
  const restingHr = e.restingHr || 52;
  const bias = discipline === "swim" ? -7 : discipline === "bike" ? -3 : 2;
  const heatDrift = config.heatLevel * Math.max(0, 100 - s.heat) * 0.13;
  const fatigueDrift = energy < 45 ? (45 - energy) * 0.18 : 0;
  const mentalControl = (s.mental - 75) * -0.025;
  const target = restingHr + (thresholdHr - restingHr) * clamp(intensity, 0.45, 1.08) + bias + heatDrift + fatigueDrift + mentalControl + random(-2.5, 2.5);
  return Math.round(clamp(target, restingHr + 35, maxHr - 3));
}

function paceToRunIntensity(paceSecKm, res, config) {
  const s = res.athlete.stats;
  const fastPace = 355 - s.runFlat * 0.95 - s.endurance * 0.18;
  const ratio = fastPace / Math.max(185, paceSecKm);
  const offset = config.distance.id === "sprint" ? 0.08 : config.distance.id === "olympic" ? 0.03 : config.distance.id === "half" ? -0.04 : -0.10;
  return clamp(0.70 + ratio * 0.25 + offset, 0.62, 1.04);
}

function generateBikeSegments(totalKm, preferredKm, profile) {
  const segments = [];
  let remaining = totalKm;
  let index = 1;
  while (remaining > 0.001) {
    const km = Math.min(preferredKm, remaining);
    const type = pickTerrain(profile.weights);
    segments.push({ index, km, type, grade: terrainGrade(type), holdDifficulty: holdDifficulty(type) });
    remaining -= km;
    index += 1;
  }
  return segments;
}

function terrainGrade(type) {
  if (type === "flat") return random(-0.5, 0.8);
  if (type === "rolling") return random(-2.2, 3.2);
  if (type === "climb") return random(3.0, 8.5);
  if (type === "descent") return random(-8.5, -3.0);
  return random(-2.5, 2.5);
}

function holdDifficulty(type) {
  if (type === "flat") return 0.985;
  if (type === "rolling") return 0.995;
  if (type === "climb") return 1.012;
  if (type === "descent") return 1.005;
  return 1.018;
}

function draftSpeedBonus(groupSize, avgPack, terrainType) {
  let m = 1;
  if (terrainType === "climb") m = 0.35;
  if (terrainType === "descent") m = 0.55;
  if (terrainType === "technical") m = 0.45;
  if (terrainType === "rolling") m = 0.80;
  const sizeBonus = Math.min(0.060, (groupSize - 1) * 0.0065);
  const tacticalBonus = Math.max(0, avgPack - 70) * 0.0007;
  return (sizeBonus + tacticalBonus) * m;
}

async function importAthleteFromIntervals() {
  const status = document.getElementById("intervalsStatus");
  const athleteId = document.getElementById("intervalsAthleteId").value.trim() || "0";
  const apiKey = document.getElementById("intervalsApiKey").value.trim();
  const lookbackDays = Number(document.getElementById("intervalsLookback").value);
  if (!apiKey) {
    status.innerHTML = `<span class="bad">Falta API key.</span> Pega tu API key o usa demo.`;
    return;
  }
  setStatus("Importando Intervals.icu");
  status.textContent = "Conectando con Intervals.icu...";
  try {
    const authHeader = "Basic " + btoa(`API_KEY:${apiKey}`);
    const athleteMeta = await fetchIntervalsAthleteMeta(athleteId, authHeader).catch(() => ({}));
    const activities = await fetchIntervalsActivities(athleteId, authHeader, lookbackDays);
    if (!activities.length) throw new Error("No se encontraron actividades válidas en la ventana seleccionada");
    const profile = buildAthlete21ProfileFromActivities(activities, athleteMeta);
    updateAthlete21(profile);
    renderAthleteGrid();
    status.innerHTML = `<span class="good">Perfil 21 actualizado.</span> ${activities.length} actividades analizadas desde Intervals.icu.`;
    setStatus("Intervals importado");
  } catch (error) {
    console.error(error);
    status.innerHTML = `<span class="bad">No se pudo importar desde Intervals.icu.</span> ${escapeHtml(error.message)}.<br>El simulador mantiene el perfil fallback/demo.`;
    setStatus("Error importación");
  }
}

async function fetchIntervalsAthleteMeta(athleteId, authHeader) {
  const url = `https://intervals.icu/api/v1/athlete/${encodeURIComponent(athleteId)}`;
  const res = await fetch(url, { headers: { Authorization: authHeader, Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} leyendo atleta`);
  return await res.json();
}

async function fetchIntervalsActivities(athleteId, authHeader, lookbackDays) {
  const newest = new Date();
  const oldest = new Date();
  oldest.setDate(newest.getDate() - lookbackDays);
  const oldestStr = oldest.toISOString().slice(0, 10);
  const newestStr = newest.toISOString().slice(0, 10);
  const base = `https://intervals.icu/api/v1/athlete/${encodeURIComponent(athleteId)}`;

  const csvUrl = `${base}/activities.csv?oldest=${oldestStr}&newest=${newestStr}`;
  const csvRes = await fetch(csvUrl, { headers: { Authorization: authHeader, Accept: "text/csv" } });
  if (csvRes.ok) return parseActivitiesCsv(await csvRes.text());

  const jsonUrl = `${base}/activities?oldest=${oldestStr}&newest=${newestStr}`;
  const jsonRes = await fetch(jsonUrl, { headers: { Authorization: authHeader, Accept: "application/json" } });
  if (!jsonRes.ok) throw new Error(`HTTP ${csvRes.status}/${jsonRes.status} leyendo actividades`);
  return parseActivitiesJson(await jsonRes.json());
}

function parseActivitiesJson(payload) {
  const arr = Array.isArray(payload) ? payload : payload.activities || payload.data || [];
  return arr.map((a) => normalizeActivity({
    type: a.type || a.sport || a.category || a.name,
    distanceMeters: Number(a.distance || a.distance_m || a.meters || 0),
    movingTime: Number(a.moving_time || a.elapsed_time || a.duration || a.moving_time_s || 0),
    avgHr: Number(a.average_heartrate || a.avg_hr || a.average_hr || a.hr || 0),
    avgPower: Number(a.average_watts || a.avg_power || a.average_power || a.power || 0),
    elevationGain: Number(a.total_elevation_gain || a.elevation_gain || a.ascent || 0)
  })).filter(validActivity);
}

function parseActivitiesCsv(csvText) {
  const rows = parseCsv(csvText);
  if (rows.length < 2) return [];
  const headers = rows[0].map(normalizeKey);
  return rows.slice(1).map((row) => {
    const obj = {};
    headers.forEach((h, i) => obj[h] = row[i]);
    return normalizeActivity({
      type: getAny(obj, ["type", "sport", "activity_type", "category", "name"]),
      distanceMeters: toNumber(getAny(obj, ["distance", "distance_m", "meters", "total_distance"])),
      movingTime: toSeconds(getAny(obj, ["moving_time", "elapsed_time", "duration", "time", "moving_time_s"])),
      avgHr: toNumber(getAny(obj, ["average_heartrate", "avg_hr", "average_hr", "hr"])),
      avgPower: toNumber(getAny(obj, ["average_watts", "avg_power", "average_power", "power"])),
      elevationGain: toNumber(getAny(obj, ["total_elevation_gain", "elevation_gain", "elev_gain", "ascent"])),
    });
  }).filter(validActivity);
}

function normalizeActivity(a) {
  return { ...a, type: normalizeSportType(a.type), distanceMeters: a.distanceMeters || 0, movingTime: a.movingTime || 0, avgHr: a.avgHr || 0, avgPower: a.avgPower || 0, elevationGain: a.elevationGain || 0 };
}
function validActivity(a) { return a.type && a.distanceMeters > 0 && a.movingTime > 0; }

function buildAthlete21ProfileFromActivities(activities, meta = {}) {
  const swim = activities.filter((a) => a.type === "swim");
  const bike = activities.filter((a) => a.type === "bike");
  const run = activities.filter((a) => a.type === "run");

  const swimPace100 = median(swim.filter((a) => a.distanceMeters >= 300).map((a) => a.movingTime / (a.distanceMeters / 100))) || 115;
  const bikeSpeed = median(bike.filter((a) => a.distanceMeters >= 5000).map((a) => (a.distanceMeters / 1000) / (a.movingTime / 3600))) || 31;
  const bikePower = median(bike.filter((a) => a.avgPower > 80).map((a) => a.avgPower));
  const runPaceKm = median(run.filter((a) => a.distanceMeters >= 1000).map((a) => a.movingTime / (a.distanceMeters / 1000))) || 300;
  const climbDensity = median(bike.filter((a) => a.distanceMeters >= 5000).map((a) => a.elevationGain / Math.max(1, a.distanceMeters / 1000))) || 25;
  const avgHr = median(activities.filter((a) => a.avgHr > 70).map((a) => a.avgHr));
  const totalHours = activities.reduce((sum, a) => sum + a.movingTime, 0) / 3600;
  const longBikeKm = maxValue(bike.map((a) => a.distanceMeters / 1000));
  const longRunKm = maxValue(run.map((a) => a.distanceMeters / 1000));
  const longSwimKm = maxValue(swim.map((a) => a.distanceMeters / 1000));

  const stats = {
    swim: scoreFromLowerBetter(swimPace100, 70, 135),
    openWater: clamp(Math.round(scoreFromLowerBetter(swimPace100, 72, 140) - 2 + longSwimKm * 1.2), 45, 96),
    bikeFlat: scoreFromHigherBetter(bikeSpeed, 24, 42),
    bikeClimb: clamp(Math.round(scoreFromHigherBetter(bikeSpeed, 23, 39) + climbDensity * 0.18), 45, 96),
    bikeDescend: clamp(Math.round(68 + (bike.length > 8 ? 6 : 0) + climbDensity * 0.05), 45, 92),
    runFlat: scoreFromLowerBetter(runPaceKm, 210, 390),
    runHill: clamp(Math.round(scoreFromLowerBetter(runPaceKm, 220, 420) + climbDensity * 0.04), 45, 94),
    endurance: clamp(Math.round(58 + Math.min(32, totalHours * 0.8) + Math.min(10, longBikeKm / 18) + Math.min(8, longRunKm / 5)), 50, 96),
    explosive: clamp(Math.round(82 - Math.min(24, totalHours * 0.25) + scoreFromLowerBetter(runPaceKm, 210, 390) * 0.12), 48, 92),
    heat: 78,
    transition: clamp(Math.round(66 + Math.min(14, swim.length + bike.length + run.length) * 0.45), 55, 86),
    pack: clamp(Math.round(70 + Math.min(14, bike.length * 0.75)), 55, 90),
    aero: clamp(Math.round(scoreFromHigherBetter(bikeSpeed, 24, 42) + 2), 48, 94),
    handling: clamp(Math.round(66 + climbDensity * 0.12 + Math.min(12, bike.length * 0.45)), 52, 92),
    mental: clamp(Math.round(72 + Math.min(16, totalHours * 0.35)), 60, 94),
    nutrition: clamp(Math.round(68 + Math.min(22, longBikeKm / 6) + Math.min(8, longRunKm / 4)), 58, 96)
  };

  const massKg = toNumber(meta.weight) || toNumber(meta.weight_kg) || toNumber(meta.mass) || 75;
  const ftp = toNumber(meta.ftp) || toNumber(meta.threshold_power) || (bikePower ? Math.round(bikePower / 0.78) : Math.round(210 + stats.bikeFlat * 1.15 + stats.endurance * 0.55));
  const thresholdHr = toNumber(meta.lthr) || toNumber(meta.threshold_hr) || toNumber(meta.run_lthr) || (avgHr ? Math.round(clamp(avgHr + 12, 158, 186)) : 175);
  const maxHr = toNumber(meta.max_hr) || toNumber(meta.maxHr) || Math.round(clamp(thresholdHr + 17, 180, 202));
  const restingHr = toNumber(meta.resting_hr) || 52;

  let archetype = "Triatleta importado Intervals.icu";
  if (stats.endurance >= 88) archetype = "Larga distancia importado";
  if (stats.runFlat >= 88) archetype = "Runner importado";
  if (stats.bikeFlat >= 86 && stats.runFlat >= 82) archetype = "Bici-runner importado";
  if (stats.bikeClimb >= 86) archetype = "Escalador importado";
  if (stats.swim >= 84 && stats.bikeFlat >= 82) archetype = "Nadador-rodador importado";

  return {
    name: meta.name || meta.display_name || "Pablo Intervals.icu",
    country: meta.country || "ESP",
    archetype,
    estimated: {
      massKg, thresholdHr, maxHr, restingHr, ftpWatts: ftp,
      ftpWkg: ftp / Math.max(50, massKg),
      source: "Intervals.icu API",
      sample: { activities: activities.length, swimActivities: swim.length, bikeActivities: bike.length, runActivities: run.length, swimPace100, bikeSpeedKmh: bikeSpeed, runPaceKm, totalHours }
    },
    stats
  };
}

function updateAthlete21(profile) {
  const a = ATHLETES.find((x) => x.id === 21);
  if (!a) return;
  a.name = profile.name || a.name;
  a.country = profile.country || a.country;
  a.archetype = profile.archetype || a.archetype;
  a.estimated = { ...a.estimated, ...profile.estimated };
  a.stats = { ...a.stats, ...profile.stats };
}

function loadIntervalsDemoAthlete() {
  const profile = buildAthlete21ProfileFromActivities(generateDemoIntervalsActivities(), { name: "Pablo Intervals.icu", weight: 85, ftp: 255, lthr: 175, max_hr: 194, resting_hr: 58 });
  profile.archetype = "Bici-runner importado demo";
  profile.estimated.source = "Demo local Intervals.icu";
  updateAthlete21(profile);
  renderAthleteGrid();
  document.getElementById("intervalsStatus").innerHTML = `<span class="good">Perfil demo 21 cargado.</span> Generado con actividades ficticias tipo Intervals.icu.`;
  setStatus("Demo Intervals cargada");
}

function generateDemoIntervalsActivities() {
  const activities = [];
  for (let i = 0; i < 10; i++) activities.push({ type: "swim", distanceMeters: random(1500, 3500), movingTime: random(1500, 3800), avgHr: random(130, 152), avgPower: 0, elevationGain: 0 });
  for (let i = 0; i < 22; i++) { const km = random(35, 125), speed = random(29, 35.5); activities.push({ type: "bike", distanceMeters: km * 1000, movingTime: km / speed * 3600, avgHr: random(138, 164), avgPower: random(185, 265), elevationGain: random(250, 1650) }); }
  for (let i = 0; i < 18; i++) { const km = random(5, 22), pace = random(245, 330); activities.push({ type: "run", distanceMeters: km * 1000, movingTime: km * pace, avgHr: random(145, 172), avgPower: 0, elevationGain: random(20, 260) }); }
  return activities;
}

function buildGroups(items, getTime, threshold) {
  const sorted = [...items].sort((a, b) => getTime(a) - getTime(b));
  if (!sorted.length) return [];
  const groups = [];
  let g = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    if (getTime(sorted[i]) - getTime(sorted[i - 1]) <= threshold) g.push(sorted[i]);
    else { groups.push(g); g = [sorted[i]]; }
  }
  groups.push(g);
  return groups;
}

function describeFrontGroups(race, threshold) {
  const groups = buildGroups(race.results, (res) => res.times.swim + res.times.t1 + res.times.bike, threshold);
  return groups.slice(0, 3).map((g, i) => {
    const names = g.slice(0, 3).map((res) => res.athlete.name.split(" ")[0]).join(", ");
    return `G${i + 1}: ${g.length} [${names}${g.length > 3 ? ` +${g.length - 3}` : ""}]`;
  }).join(" · ");
}

function renderDistanceInfo() {
  const config = getRaceConfig();
  document.getElementById("distanceInfo").innerHTML = `
    <div class="info-card"><strong>${config.distance.label}</strong><span>${config.distance.description}</span></div>
    <div class="info-card"><strong>Drafting</strong><span>${config.drafting ? "Permitido: grupos, ahorro energético y cortes." : "Prohibido: bici individual tipo no-draft."}</span></div>
    <div class="info-card"><strong>Perfil</strong><span>${config.profile.label} · calor ${heatLabel(config.heatLevel)}</span></div>`;
}

function renderInitialSummary() {
  document.getElementById("raceSummary").innerHTML = `
    <div class="summary-card"><span class="summary-label">Triatletas</span><strong>21</strong><p>20 generados + 1 importable desde Intervals.icu.</p></div>
    <div class="summary-card"><span class="summary-label">Disciplinas</span><strong>5 bloques</strong><p>Natación · T1 · bici · T2 · carrera.</p></div>
    <div class="summary-card"><span class="summary-label">Métricas</span><strong>Ritmo · W · FC</strong><p>/100 m, km/h, W, W/kg, min/km y pulsos.</p></div>
    <div class="summary-card"><span class="summary-label">Drafting</span><strong>ON/OFF</strong><p>Pelotón por gap temporal y capacidad de grupo.</p></div>
    <div class="summary-card"><span class="summary-label">API</span><strong>Intervals</strong><p>Perfil 21 recalculado desde actividades recientes.</p></div>`;
}

function renderRaceSummary(race) {
  const w = race.results[0], s = race.results[1];
  const bestSwim = minBy(race.results, (r) => r.times.swim);
  const bestBike = minBy(race.results, (r) => r.times.bike);
  const bestRun = minBy(race.results, (r) => r.times.run);
  document.getElementById("raceSummary").innerHTML = `
    <div class="summary-card winner-card"><span class="summary-label">Ganador</span><strong>${w.athlete.name}</strong><p>${formatTime(w.times.total)} · FC ${Math.round(w.metrics.hrAvg)} ppm</p></div>
    <div class="summary-card"><span class="summary-label">Gap 2º</span><strong>${formatGap(s.times.total - w.times.total)}</strong><p>${s.athlete.name}</p></div>
    <div class="summary-card"><span class="summary-label">Mejor natación</span><strong>${bestSwim.athlete.name}</strong><p>${formatPace100(bestSwim.metrics.swimPace100)}/100 m</p></div>
    <div class="summary-card"><span class="summary-label">Mejor bici</span><strong>${bestBike.athlete.name}</strong><p>${bestBike.metrics.bikeAvgSpeed.toFixed(1)} km/h · ${Math.round(bestBike.metrics.bikeAvgWatts)} W</p></div>
    <div class="summary-card"><span class="summary-label">Mejor carrera</span><strong>${bestRun.athlete.name}</strong><p>${formatPaceKm(bestRun.metrics.runPaceKm)}/km</p></div>`;
  document.getElementById("raceMeta").textContent = `${race.config.distance.label} · ${race.config.profile.label} · Drafting ${race.config.drafting ? "ON" : "OFF"}`;
}

function renderResults(race) {
  const leader = race.results[0].times.total;
  document.getElementById("resultsBody").innerHTML = race.results.map((res, i) => {
    const color = res.team.color;
    const source = res.athlete.importable ? `<div class="small-muted">${escapeHtml(res.athlete.estimated.source || "Intervals")}</div>` : "";
    return `<tr>
      <td class="rank-cell">${i + 1}</td>
      <td><div class="athlete-name">${res.athlete.name}</div><div class="small-muted">${res.athlete.country} · ${res.athlete.archetype}</div></td>
      <td><span class="team-dot" style="background:${color}"></span>${res.team.name}${source}</td>
      <td>${formatTime(res.times.swim)}</td><td class="metric-cell">${formatPace100(res.metrics.swimPace100)}/100</td><td class="metric-cell">${Math.round(res.metrics.hrSwim)} ppm</td>
      <td>${formatTime(res.times.t1)}</td>
      <td>${formatTime(res.times.bike)}</td><td class="metric-cell">${res.metrics.bikeAvgSpeed.toFixed(1)} km/h</td><td class="metric-cell">${Math.round(res.metrics.bikeAvgWatts)} W</td><td class="metric-cell">${res.metrics.bikeWattsKg.toFixed(2)}</td><td class="metric-cell">${Math.round(res.metrics.hrBike)} ppm</td>
      <td>${formatTime(res.times.t2)}</td>
      <td>${formatTime(res.times.run)}</td><td class="metric-cell">${formatPaceKm(res.metrics.runPaceKm)}/km</td><td class="metric-cell">${Math.round(res.metrics.hrRun)} ppm</td>
      <td class="total-cell">${formatTime(res.times.total)}</td><td class="metric-cell">${Math.round(res.metrics.hrAvg)} ppm</td><td>${i === 0 ? "—" : `+${formatGap(res.times.total - leader)}`}</td>
      <td><div class="energy-bar"><span style="width:${res.energy}%"></span></div><small>${res.energy.toFixed(0)}%</small></td>
    </tr>`;
  }).join("");
}

function renderLog(race) {
  document.getElementById("raceLog").innerHTML = race.log.map((item) => `<div class="log-item"><span>${item.time}</span><p>${item.message}</p></div>`).join("");
}

function renderAthleteGrid() {
  document.getElementById("athleteGrid").innerHTML = ATHLETES.map((a) => {
    const team = getTeam(a.teamId), s = a.stats, e = a.estimated || {};
    const sample = e.sample ? `<div class="source-note">Muestra API: ${e.sample.activities} act. · swim ${e.sample.swimActivities} · bike ${e.sample.bikeActivities} · run ${e.sample.runActivities}</div>` : "";
    return `<article class="athlete-card ${a.importable ? "importable-card" : ""}">
      <div class="athlete-card-header"><div><h3>${a.name}</h3><p>${a.country} · ${a.archetype}</p></div><span class="team-dot large" style="background:${team.color}"></span></div>
      <div class="team-name">${team.name}</div>
      <div class="estimate-strip"><span>FTP ${e.ftpWatts || "—"} W</span><span>${e.massKg || "—"} kg</span><span>${e.ftpWatts && e.massKg ? (e.ftpWatts / e.massKg).toFixed(2) : "—"} W/kg</span><span>FCu ${e.thresholdHr || "—"}</span><span>FCmax ${e.maxHr || "—"}</span></div>
      <div class="ratings-grid">${ratingBlock("Nat",s.swim)}${ratingBlock("Open",s.openWater)}${ratingBlock("Bici",Math.round((s.bikeFlat+s.bikeClimb+s.bikeDescend)/3))}${ratingBlock("Run",Math.round((s.runFlat+s.runHill)/2))}${ratingBlock("Res",s.endurance)}${ratingBlock("Draft",s.pack)}${ratingBlock("Calor",s.heat)}${ratingBlock("T",s.transition)}</div>
      <details><summary>Ver todos los atributos</summary><div class="full-stats">${Object.keys(STAT_LABELS).map((k) => `<div><span>${STAT_LABELS[k]}</span><strong>${a.stats[k]}</strong></div>`).join("")}</div><div class="source-note">Fuente perfil: ${escapeHtml(e.source || "Base simulador")}</div>${sample}</details>
    </article>`;
  }).join("");
}

function ratingBlock(label, value) { return `<div class="rating-block"><span>${label}</span><strong>${value}</strong></div>`; }
function getTeam(id) { return TEAMS.find((team) => team.id === id); }
function logRace(race, message) { race.log.push({ time: new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" }), message }); }
function sortByRaceTime(results) { results.sort((a, b) => currentTotal(a) - currentTotal(b)); }
function sortByBikeRaceTime(results) { results.sort((a, b) => a.times.swim + a.times.t1 + a.times.bike - (b.times.swim + b.times.t1 + b.times.bike)); }
function currentTotal(res) { return res.times.swim + res.times.t1 + res.times.bike + res.times.t2 + res.times.run; }
function bestSplit(results, key) { const b = minBy(results, (r) => r.times[key]); return `${b.athlete.name} ${formatTime(b.times[key])}`; }
function topList(results, key) { const sorted = [...results].sort((a, b) => a.times[key] - b.times[key]); const lt = sorted[0].times[key]; return sorted.slice(0, 5).map((r, i) => i === 0 ? `${r.athlete.name} ${formatTime(r.times[key])}` : `${r.athlete.name} +${formatGap(r.times[key] - lt)}`).join(" · "); }
function minBy(arr, fn) { return [...arr].sort((a, b) => fn(a) - fn(b))[0]; }
function weightedAverage(samples) { const w = samples.reduce((s, x) => s + x.weight, 0); return w ? samples.reduce((s, x) => s + x.value * x.weight, 0) / w : 0; }
function random(min, max) { return min + Math.random() * (max - min); }
function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }
function setStatus(text) { document.getElementById("statusBadge").textContent = text; }
function heatLabel(level) { return level === 0 ? "fresco" : level === 1 ? "templado" : level === 2 ? "caluroso" : "muy caluroso"; }
function pickTerrain(weights) { const r = Math.random(); let acc = 0; for (const [type, w] of Object.entries(weights)) { acc += w; if (r <= acc) return type; } return "flat"; }
function formatTime(seconds) { seconds = Math.round(seconds); const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60), s = seconds % 60; return h > 0 ? `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}` : `${m}:${String(s).padStart(2,"0")}`; }
function formatGap(seconds) { seconds = Math.round(seconds); if (seconds < 60) return `${seconds}s`; const m = Math.floor(seconds / 60), s = seconds % 60; return m < 60 ? `${m}:${String(s).padStart(2,"0")}` : formatTime(seconds); }
function formatPace100(sec) { return formatTime(sec); }
function formatPaceKm(sec) { return formatTime(sec); }
function normalizeSportType(v) { const t = String(v || "").toLowerCase(); if (t.includes("swim") || t.includes("nat")) return "swim"; if (t.includes("ride") || t.includes("bike") || t.includes("bici") || t.includes("cycling") || t.includes("virtualride")) return "bike"; if (t.includes("run") || t.includes("carrera") || t.includes("trail")) return "run"; return ""; }
function normalizeKey(v) { return String(v || "").trim().replace(/^\uFEFF/, "").replace(/\s+/g, "_").replace(/[()/%]/g, "").toLowerCase(); }
function getAny(obj, keys) { for (const k of keys) { const n = normalizeKey(k); if (obj[n] !== undefined && obj[n] !== "") return obj[n]; } return ""; }
function toNumber(v) { if (v === undefined || v === null || v === "") return 0; const n = Number(String(v).replace(",", ".").replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : 0; }
function toSeconds(v) { const t = String(v || "").trim(); if (/^\d+:\d{2}:\d{2}$/.test(t)) { const [h,m,s] = t.split(":").map(Number); return h*3600+m*60+s; } if (/^\d+:\d{2}$/.test(t)) { const [m,s] = t.split(":").map(Number); return m*60+s; } return toNumber(t); }
function scoreFromLowerBetter(value, elite, weak) { return clamp(Math.round(100 - ((value - elite) / (weak - elite)) * 55), 45, 98); }
function scoreFromHigherBetter(value, weak, elite) { return clamp(Math.round(45 + ((value - weak) / (elite - weak)) * 53), 45, 98); }
function median(values) { const f = values.filter((v) => Number.isFinite(v) && v > 0).sort((a,b)=>a-b); if (!f.length) return 0; const mid = Math.floor(f.length/2); return f.length % 2 ? f[mid] : (f[mid-1]+f[mid])/2; }
function maxValue(values) { const f = values.filter((v) => Number.isFinite(v) && v > 0); return f.length ? Math.max(...f) : 0; }
function parseCsv(text) { const rows = []; let row = [], field = "", q = false; for (let i=0;i<text.length;i++) { const c=text[i], n=text[i+1]; if (c==='"' && q && n==='"') { field+='"'; i++; } else if (c==='"') q=!q; else if (c==="," && !q) { row.push(field); field=""; } else if ((c==="\n" || c==="\r") && !q) { if (field.length || row.length) { row.push(field); rows.push(row); row=[]; field=""; } if (c==="\r" && n==="\n") i++; } else field+=c; } if (field.length || row.length) { row.push(field); rows.push(row); } return rows; }
function escapeHtml(value) { return String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#039;"); }
