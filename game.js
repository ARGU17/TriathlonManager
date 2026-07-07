const {
  DISTANCES,
  TERRAIN_PRESETS,
  TEAMS,
  ATHLETES,
  STAT_LABELS
} = window.TRI_DATA;

let lastRace = null;

document.addEventListener("DOMContentLoaded", () => {
  bindUI();
  renderDistanceInfo();
  renderAthleteGrid();
  renderInitialSummary();

  document.getElementById("distanceSelect").addEventListener("change", renderDistanceInfo);
  document.getElementById("profileSelect").addEventListener("change", renderDistanceInfo);
  document.getElementById("heatSelect").addEventListener("change", renderDistanceInfo);
  document.getElementById("draftingToggle").addEventListener("change", renderDistanceInfo);
});

function bindUI() {
  document.getElementById("simulateBtn").addEventListener("click", () => {
    simulateRace();
  });

  document.getElementById("resetBtn").addEventListener("click", () => {
    lastRace = null;
    setStatus("Listo");
    document.getElementById("resultsBody").innerHTML = `
      <tr>
        <td colspan="11" class="empty-cell">Pulsa “Simular carrera completa”.</td>
      </tr>
    `;
    document.getElementById("raceLog").innerHTML = `
      <p class="muted">Aquí aparecerán los eventos importantes de la carrera.</p>
    `;
    document.getElementById("raceMeta").textContent = "Sin carrera simulada";
    renderInitialSummary();
  });
}

function simulateRace() {
  const config = getRaceConfig();

  const race = {
    config,
    log: [],
    results: ATHLETES.map((athlete) => ({
      athlete,
      team: getTeam(athlete.teamId),
      times: {
        swim: 0,
        t1: 0,
        bike: 0,
        t2: 0,
        run: 0,
        total: 0
      },
      energy: 100,
      bikeGroups: [],
      flags: []
    }))
  };

  logRace(race, `🏁 Salida: ${config.distance.label} · ${config.distance.description}`);
  logRace(
    race,
    `⚙️ Configuración: perfil ${config.profile.label}, calor ${heatLabel(config.heatLevel)}, drafting ${
      config.drafting ? "PERMITIDO" : "PROHIBIDO"
    }.`
  );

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

function getRaceConfig() {
  const distanceKey = document.getElementById("distanceSelect").value;
  const profileKey = document.getElementById("profileSelect").value;
  const heatLevel = Number(document.getElementById("heatSelect").value);
  const drafting = document.getElementById("draftingToggle").checked;

  return {
    distanceKey,
    profileKey,
    heatLevel,
    drafting,
    distance: DISTANCES[distanceKey],
    profile: TERRAIN_PRESETS[profileKey]
  };
}

function simulateSwim(race) {
  const { distance, heatLevel } = race.config;
  const swimKm = distance.swimKm;

  race.results.forEach((res) => {
    const s = res.athlete.stats;

    const basePace100 =
      132
      - s.swim * 0.27
      - s.openWater * 0.17
      - s.mental * 0.04;

    const longCoursePenalty =
      swimKm >= 3.8
        ? 8 + (100 - s.endurance) * 0.08
        : swimKm >= 1.9
        ? 3 + (100 - s.endurance) * 0.04
        : swimKm >= 1.5
        ? 1.5
        : 0;

    const openWaterChaos = random(-4, 6) - s.openWater * 0.015;
    const heatPenalty = heatLevel > 1 ? Math.max(0, (heatLevel - 1) * (100 - s.heat) * 0.015) : 0;

    const pace100 = clamp(
      basePace100 + longCoursePenalty + openWaterChaos + heatPenalty,
      70,
      135
    );

    const time = swimKm * 10 * pace100;

    res.times.swim = time;

    const energyLoss =
      swimKm * 2.4 *
      (1 + Math.max(0, 82 - s.endurance) / 120) *
      (1 + heatLevel * 0.03);

    res.energy = clamp(res.energy - energyLoss, 0, 100);
  });

  sortByRaceTime(race.results);

  const leader = race.results[0];
  logRace(
    race,
    `🏊 Natación: ${leader.athlete.name} sale primero del agua en ${formatTime(
      leader.times.swim
    )}. Top 5: ${topList(race.results, "swim")}.`
  );
}

function simulateTransition(race, transitionKey) {
  const { distance, heatLevel } = race.config;

  race.results.forEach((res) => {
    const s = res.athlete.stats;
    const base = transitionKey === "t1" ? distance.t1Base : distance.t2Base;

    const technicalBonus = s.transition * 0.85 + s.mental * 0.15;
    const longCourseExtra = distance.id === "ironman" ? random(20, 80) : distance.id === "half" ? random(10, 35) : random(0, 15);
    const heatExtra = heatLevel >= 2 ? random(0, heatLevel * 6) : 0;

    const time = clamp(
      base + (100 - technicalBonus) * 1.15 + longCourseExtra + heatExtra + random(-8, 10),
      24,
      420
    );

    res.times[transitionKey] = time;

    if (time < base + 20) {
      res.flags.push(`${transitionKey.toUpperCase()} rápida`);
    }
  });

  sortByRaceTime(race.results);

  const leader = race.results[0];
  const label = transitionKey === "t1" ? "T1" : "T2";

  logRace(
    race,
    `⚡ ${label}: ${leader.athlete.name} mantiene liderato tras transición. Mejor ${label}: ${bestSplit(
      race.results,
      transitionKey
    )}.`
  );
}

function simulateBike(race) {
  const { distance, drafting } = race.config;
  const segments = generateBikeSegments(distance.bikeKm, distance.bikeSegmentKm, race.config.profile);
  const logEvery = Math.max(1, Math.floor(segments.length / 5));

  logRace(
    race,
    `🚴 Comienza la bici: ${segments.length} sectores. La distancia entre grupos se evalúa con umbral de ${
      drafting ? distance.groupGap : 5
    } s.`
  );

  segments.forEach((segment, index) => {
    const getCurrentTime = (res) => res.times.swim + res.times.t1 + res.times.bike;

    const groupThreshold = drafting ? distance.groupGap : 5;
    const groups = buildGroups(race.results, getCurrentTime, groupThreshold);

    groups.forEach((group, groupIndex) => {
      applyBikeSegmentToGroup(race, group, segment, groupIndex);
    });

    if ((index + 1) % logEvery === 0 || index === segments.length - 1) {
      sortByBikeRaceTime(race.results);

      const kmDone = segments
        .slice(0, index + 1)
        .reduce((sum, seg) => sum + seg.km, 0);

      const frontGroups = describeFrontGroups(race, groupThreshold);
      const leader = race.results[0];

      logRace(
        race,
        `🚴 km ${kmDone.toFixed(1)}/${distance.bikeKm}: lidera ${leader.athlete.name}. ${frontGroups}`
      );
    }
  });

  sortByRaceTime(race.results);

  const leader = race.results[0];
  logRace(
    race,
    `🚴 Fin de bici: ${leader.athlete.name} llega primero a T2. Mejor parcial bici: ${bestSplit(
      race.results,
      "bike"
    )}.`
  );
}

function applyBikeSegmentToGroup(race, group, segment, groupIndex) {
  const { drafting } = race.config;
  const speeds = group.map((res) => ({
    res,
    baseSpeed: bikeBaseSpeed(res, segment, race.config)
  }));

  const sortedSpeeds = [...speeds].sort((a, b) => b.baseSpeed - a.baseSpeed);
  const pullerCount = Math.max(1, Math.ceil(group.length * 0.28));
  const pullers = sortedSpeeds.slice(0, pullerCount);

  const pullStrength =
    pullers.reduce((sum, item) => sum + item.baseSpeed, 0) / pullers.length;

  const avgPack =
    group.reduce((sum, res) => sum + res.athlete.stats.pack, 0) / group.length;

  let groupSpeed = pullStrength;

  if (drafting && group.length > 1) {
    const draftBonus = draftSpeedBonus(group.length, avgPack, segment.type);
    groupSpeed = pullStrength * (1 + draftBonus);
  }

  speeds.forEach((item) => {
    const res = item.res;
    const s = res.athlete.stats;
    const baseSpeed = item.baseSpeed;

    let finalSpeed = baseSpeed;
    let drafted = false;
    let dropped = false;
    let puller = false;

    if (drafting && group.length > 1) {
      const isPuller = pullers.some((p) => p.res.athlete.id === res.athlete.id);

      const holdCapacity =
        baseSpeed * 0.985 +
        s.pack * 0.030 +
        s.handling * 0.020 +
        s.endurance * 0.009 +
        s.mental * 0.006;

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

    const segmentTime = (segment.km / finalSpeed) * 3600;
    const stochasticGap = dropped ? random(8, 28) : random(-2, 3);

    res.times.bike += Math.max(1, segmentTime + stochasticGap);

    const energyLoss = bikeEnergyLoss({
      res,
      segment,
      config: race.config,
      finalSpeed,
      baseSpeed,
      drafted,
      puller,
      dropped
    });

    res.energy = clamp(res.energy - energyLoss, 0, 100);

    if (dropped && Math.random() < 0.2) {
      res.flags.push("Cortado en bici");
    }

    if (drafted && Math.random() < 0.04) {
      res.flags.push("Ahorro drafting");
    }

    if (puller && Math.random() < 0.05) {
      res.flags.push("Tirando del grupo");
    }
  });
}

function simulateRun(race) {
  const { distance } = race.config;
  const runKm = distance.runKm;
  const segmentKm = runKm <= 10 ? 1 : runKm <= 21.1 ? 2.1 : 4.2;
  let kmDone = 0;
  let sector = 0;

  logRace(race, `🏃 Comienza la carrera a pie: ${runKm} km. Aquí ya no hay drafting útil.`);

  while (kmDone < runKm - 0.001) {
    sector += 1;
    const km = Math.min(segmentKm, runKm - kmDone);

    race.results.forEach((res) => {
      const pace = runPaceSecKm(res, race.config, kmDone, runKm);
      const time = pace * km;

      res.times.run += time;

      const energyLoss = runEnergyLoss(res, race.config, km, kmDone / runKm);
      res.energy = clamp(res.energy - energyLoss, 0, 100);
    });

    kmDone += km;

    if (sector === 1 || kmDone >= runKm || sector % 3 === 0) {
      sortByRaceTime(race.results);

      const leader = race.results[0];
      const chasers = race.results
        .slice(1, 4)
        .map((res) => `${res.athlete.name} +${formatGap(currentTotal(res) - currentTotal(leader))}`)
        .join(" · ");

      logRace(
        race,
        `🏃 km ${kmDone.toFixed(1)}/${runKm}: ${leader.athlete.name} lidera. Persecución: ${chasers}.`
      );
    }
  }

  sortByRaceTime(race.results);

  const leader = race.results[0];
  logRace(
    race,
    `🏁 Meta: gana ${leader.athlete.name} con ${formatTime(currentTotal(leader))}. Mejor carrera a pie: ${bestSplit(
      race.results,
      "run"
    )}.`
  );
}

function finalizeRace(race) {
  race.results.forEach((res) => {
    res.times.total =
      res.times.swim +
      res.times.t1 +
      res.times.bike +
      res.times.t2 +
      res.times.run;
  });

  race.results.sort((a, b) => a.times.total - b.times.total);
}

function bikeBaseSpeed(res, segment, config) {
  const s = res.athlete.stats;
  const heatPenalty = config.heatLevel * Math.max(0, 100 - s.heat) * 0.020;
  const energyPenalty = res.energy < 45 ? (45 - res.energy) * 0.055 : 0;
  const nutritionBonus = (s.nutrition - 75) * 0.015;

  let speed;

  if (segment.type === "flat") {
    speed =
      27.5 +
      s.bikeFlat * 0.145 +
      s.aero * 0.065 +
      s.endurance * 0.020 +
      nutritionBonus;
  } else if (segment.type === "rolling") {
    speed =
      25.2 +
      s.bikeFlat * 0.095 +
      s.bikeClimb * 0.070 +
      s.handling * 0.030 +
      s.endurance * 0.025 +
      nutritionBonus;
  } else if (segment.type === "climb") {
    speed =
      14.8 +
      s.bikeClimb * 0.130 +
      s.runHill * 0.020 +
      s.endurance * 0.035 -
      segment.grade * 0.38 +
      nutritionBonus;
  } else if (segment.type === "descent") {
    speed =
      35.0 +
      s.bikeDescend * 0.145 +
      s.handling * 0.080 +
      s.mental * 0.020 +
      Math.abs(segment.grade) * 0.45;
  } else {
    speed =
      23.0 +
      s.bikeFlat * 0.070 +
      s.bikeClimb * 0.040 +
      s.bikeDescend * 0.045 +
      s.handling * 0.085 +
      s.mental * 0.035;
  }

  const longCoursePenalty =
    config.distance.id === "ironman"
      ? Math.max(0, 90 - s.endurance) * 0.035
      : config.distance.id === "half"
      ? Math.max(0, 85 - s.endurance) * 0.020
      : 0;

  return clamp(speed - heatPenalty - energyPenalty - longCoursePenalty, 12, 68);
}

function bikeEnergyLoss({ res, segment, config, finalSpeed, baseSpeed, drafted, puller, dropped }) {
  const s = res.athlete.stats;

  let terrainFactor = 1;

  if (segment.type === "climb") terrainFactor = 1.34;
  if (segment.type === "rolling") terrainFactor = 1.12;
  if (segment.type === "technical") terrainFactor = 1.16;
  if (segment.type === "descent") terrainFactor = 0.72;

  const distanceScale =
    config.distance.id === "sprint"
      ? 0.36
      : config.distance.id === "olympic"
      ? 0.33
      : config.distance.id === "half"
      ? 0.30
      : 0.27;

  let intensity = finalSpeed / Math.max(12, baseSpeed);
  intensity = clamp(intensity, 0.82, 1.28);

  let loss =
    segment.km *
    distanceScale *
    terrainFactor *
    Math.pow(intensity, 1.45) *
    (1 + config.heatLevel * Math.max(0, 100 - s.heat) * 0.0025) *
    (1 + Math.max(0, 86 - s.endurance) * 0.004);

  if (drafted) loss *= 0.68;
  if (puller) loss *= 1.08;
  if (dropped) loss *= 1.12;

  if (config.distance.id === "ironman") {
    loss *= 1 - s.nutrition * 0.0012;
  }

  return clamp(loss, 0.05, 8);
}

function runPaceSecKm(res, config, kmDone, totalKm) {
  const s = res.athlete.stats;

  const base =
    370
    - s.runFlat * 1.00
    - s.runHill * 0.18
    - s.endurance * 0.32
    - s.mental * 0.16;

  const longPenalty =
    config.distance.runDistancePenalty *
    (1 + Math.max(0, 88 - s.endurance) * 0.009);

  const heatPenalty =
    config.heatLevel *
    Math.max(0, 100 - s.heat) *
    0.38;

  const lowEnergyPenalty =
    res.energy < 50
      ? Math.pow(50 - res.energy, 1.12) * 0.55
      : 0;

  const marathonFade =
    Math.pow(kmDone / Math.max(1, totalKm), 1.7) *
    Math.max(0, 92 - s.endurance) *
    (config.distance.id === "ironman" ? 0.72 : config.distance.id === "half" ? 0.38 : 0.18);

  const explosiveFinishBonus =
    kmDone / totalKm > 0.8
      ? (s.explosive - 70) * -0.10
      : 0;

  const randomNoise = random(-5, 7);

  return clamp(
    base +
      longPenalty +
      heatPenalty +
      lowEnergyPenalty +
      marathonFade +
      explosiveFinishBonus +
      randomNoise,
    185,
    560
  );
}

function runEnergyLoss(res, config, km, progress) {
  const s = res.athlete.stats;

  const base =
    config.distance.id === "sprint"
      ? 1.45
      : config.distance.id === "olympic"
      ? 1.35
      : config.distance.id === "half"
      ? 1.24
      : 1.12;

  let loss =
    km *
    base *
    (1 + config.heatLevel * Math.max(0, 100 - s.heat) * 0.0032) *
    (1 + Math.max(0, 88 - s.endurance) * 0.004) *
    (1 + progress * 0.18);

  if (config.distance.id === "ironman") {
    loss *= 1 - s.nutrition * 0.0014;
  }

  return clamp(loss, 0.2, 12);
}

function generateBikeSegments(totalKm, preferredSegmentKm, profile) {
  const segments = [];
  let remaining = totalKm;
  let index = 1;

  while (remaining > 0.001) {
    const km = Math.min(preferredSegmentKm, remaining);
    const type = pickTerrain(profile.weights);
    const grade = terrainGrade(type);

    segments.push({
      index,
      km,
      type,
      grade,
      holdDifficulty: holdDifficulty(type)
    });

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
  let terrainMultiplier = 1;

  if (terrainType === "climb") terrainMultiplier = 0.35;
  if (terrainType === "descent") terrainMultiplier = 0.55;
  if (terrainType === "technical") terrainMultiplier = 0.45;
  if (terrainType === "rolling") terrainMultiplier = 0.80;

  const sizeBonus = Math.min(0.060, (groupSize - 1) * 0.0065);
  const tacticalBonus = Math.max(0, avgPack - 70) * 0.0007;

  return (sizeBonus + tacticalBonus) * terrainMultiplier;
}

function buildGroups(items, getTime, thresholdSeconds) {
  const sorted = [...items].sort((a, b) => getTime(a) - getTime(b));
  const groups = [];

  let currentGroup = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const current = sorted[i];

    const gapToPrevious = getTime(current) - getTime(prev);

    if (gapToPrevious <= thresholdSeconds) {
      currentGroup.push(current);
    } else {
      groups.push(currentGroup);
      currentGroup = [current];
    }
  }

  groups.push(currentGroup);
  return groups;
}

function describeFrontGroups(race, threshold) {
  const groups = buildGroups(
    race.results,
    (res) => res.times.swim + res.times.t1 + res.times.bike,
    threshold
  );

  const descriptions = groups.slice(0, 3).map((group, index) => {
    const names = group.slice(0, 3).map((res) => res.athlete.name.split(" ")[0]).join(", ");
    const suffix = group.length > 3 ? ` +${group.length - 3}` : "";
    return `G${index + 1}: ${group.length} triatleta(s) [${names}${suffix}]`;
  });

  return descriptions.join(" · ");
}

function sortByRaceTime(results) {
  results.sort((a, b) => currentTotal(a) - currentTotal(b));
}

function sortByBikeRaceTime(results) {
  results.sort(
    (a, b) =>
      a.times.swim + a.times.t1 + a.times.bike -
      (b.times.swim + b.times.t1 + b.times.bike)
  );
}

function currentTotal(res) {
  return (
    res.times.swim +
    res.times.t1 +
    res.times.bike +
    res.times.t2 +
    res.times.run
  );
}

function getTeam(teamId) {
  return TEAMS.find((team) => team.id === teamId);
}

function logRace(race, message) {
  race.log.push({
    time: new Date().toLocaleTimeString("es-ES", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    }),
    message
  });
}

function bestSplit(results, key) {
  const best = [...results].sort((a, b) => a.times[key] - b.times[key])[0];
  return `${best.athlete.name} ${formatTime(best.times[key])}`;
}

function topList(results, key) {
  const sorted = [...results].sort((a, b) => a.times[key] - b.times[key]);
  const leaderTime = sorted[0].times[key];

  return sorted
    .slice(0, 5)
    .map((res, index) => {
      if (index === 0) return `${res.athlete.name} ${formatTime(res.times[key])}`;
      return `${res.athlete.name} +${formatGap(res.times[key] - leaderTime)}`;
    })
    .join(" · ");
}

function renderDistanceInfo() {
  const config = getRaceConfig();
  const info = document.getElementById("distanceInfo");

  info.innerHTML = `
    <div class="info-card">
      <strong>${config.distance.label}</strong>
      <span>${config.distance.description}</span>
    </div>
    <div class="info-card">
      <strong>Drafting</strong>
      <span>${config.drafting ? "Permitido: grupos, ahorro energético y cortes." : "Prohibido: bici individual tipo no-draft."}</span>
    </div>
    <div class="info-card">
      <strong>Perfil</strong>
      <span>${config.profile.label} · calor ${heatLabel(config.heatLevel)}</span>
    </div>
  `;
}

function renderInitialSummary() {
  const summary = document.getElementById("raceSummary");

  summary.innerHTML = `
    <div class="summary-card">
      <span class="summary-label">Triatletas</span>
      <strong>20</strong>
      <p>Un equipo por cada triatleta.</p>
    </div>
    <div class="summary-card">
      <span class="summary-label">Disciplinas</span>
      <strong>5 bloques</strong>
      <p>Natación · T1 · bici · T2 · carrera.</p>
    </div>
    <div class="summary-card">
      <span class="summary-label">Drafting</span>
      <strong>ON/OFF</strong>
      <p>Grupos por diferencia temporal y capacidad de pelotón.</p>
    </div>
    <div class="summary-card">
      <span class="summary-label">Ratings</span>
      <strong>1-100</strong>
      <p>Modelo base con fatiga, calor, técnica y nutrición.</p>
    </div>
  `;
}

function renderRaceSummary(race) {
  const summary = document.getElementById("raceSummary");
  const winner = race.results[0];
  const second = race.results[1];
  const bestSwim = [...race.results].sort((a, b) => a.times.swim - b.times.swim)[0];
  const bestBike = [...race.results].sort((a, b) => a.times.bike - b.times.bike)[0];
  const bestRun = [...race.results].sort((a, b) => a.times.run - b.times.run)[0];

  summary.innerHTML = `
    <div class="summary-card winner-card">
      <span class="summary-label">Ganador</span>
      <strong>${winner.athlete.name}</strong>
      <p>${winner.team.name} · ${formatTime(winner.times.total)}</p>
    </div>
    <div class="summary-card">
      <span class="summary-label">Gap 2º</span>
      <strong>${formatGap(second.times.total - winner.times.total)}</strong>
      <p>${second.athlete.name}</p>
    </div>
    <div class="summary-card">
      <span class="summary-label">Mejor natación</span>
      <strong>${bestSwim.athlete.name}</strong>
      <p>${formatTime(bestSwim.times.swim)}</p>
    </div>
    <div class="summary-card">
      <span class="summary-label">Mejor bici</span>
      <strong>${bestBike.athlete.name}</strong>
      <p>${formatTime(bestBike.times.bike)}</p>
    </div>
    <div class="summary-card">
      <span class="summary-label">Mejor carrera</span>
      <strong>${bestRun.athlete.name}</strong>
      <p>${formatTime(bestRun.times.run)}</p>
    </div>
  `;

  document.getElementById("raceMeta").textContent = `${race.config.distance.label} · ${race.config.profile.label} · Drafting ${
    race.config.drafting ? "ON" : "OFF"
  }`;
}

function renderResults(race) {
  const body = document.getElementById("resultsBody");
  const leaderTime = race.results[0].times.total;

  body.innerHTML = race.results
    .map((res, index) => {
      const gap = index === 0 ? "—" : `+${formatGap(res.times.total - leaderTime)}`;
      const teamColor = res.team.color;

      return `
        <tr>
          <td class="rank-cell">${index + 1}</td>
          <td>
            <div class="athlete-name">${res.athlete.name}</div>
            <div class="small-muted">${res.athlete.country} · ${res.athlete.archetype}</div>
          </td>
          <td>
            <span class="team-dot" style="background:${teamColor}"></span>
            ${res.team.name}
          </td>
          <td>${formatTime(res.times.swim)}</td>
          <td>${formatTime(res.times.t1)}</td>
          <td>${formatTime(res.times.bike)}</td>
          <td>${formatTime(res.times.t2)}</td>
          <td>${formatTime(res.times.run)}</td>
          <td class="total-cell">${formatTime(res.times.total)}</td>
          <td>${gap}</td>
          <td>
            <div class="energy-bar">
              <span style="width:${res.energy}%"></span>
            </div>
            <small>${res.energy.toFixed(0)}%</small>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderLog(race) {
  const log = document.getElementById("raceLog");

  log.innerHTML = race.log
    .map(
      (item) => `
        <div class="log-item">
          <span>${item.time}</span>
          <p>${item.message}</p>
        </div>
      `
    )
    .join("");
}

function renderAthleteGrid() {
  const grid = document.getElementById("athleteGrid");

  grid.innerHTML = ATHLETES.map((athlete) => {
    const team = getTeam(athlete.teamId);
    const s = athlete.stats;

    return `
      <article class="athlete-card">
        <div class="athlete-card-header">
          <div>
            <h3>${athlete.name}</h3>
            <p>${athlete.country} · ${athlete.archetype}</p>
          </div>
          <span class="team-dot large" style="background:${team.color}"></span>
        </div>

        <div class="team-name">${team.name}</div>

        <div class="ratings-grid">
          ${ratingBlock("Nat", s.swim)}
          ${ratingBlock("Open", s.openWater)}
          ${ratingBlock("Bici", Math.round((s.bikeFlat + s.bikeClimb + s.bikeDescend) / 3))}
          ${ratingBlock("Run", Math.round((s.runFlat + s.runHill) / 2))}
          ${ratingBlock("Res", s.endurance)}
          ${ratingBlock("Draft", s.pack)}
          ${ratingBlock("Calor", s.heat)}
          ${ratingBlock("T", s.transition)}
        </div>

        <details>
          <summary>Ver todos los atributos</summary>
          <div class="full-stats">
            ${Object.keys(STAT_LABELS)
              .map((key) => {
                return `
                  <div>
                    <span>${STAT_LABELS[key]}</span>
                    <strong>${athlete.stats[key]}</strong>
                  </div>
                `;
              })
              .join("")}
          </div>
        </details>
      </article>
    `;
  }).join("");
}

function ratingBlock(label, value) {
  return `
    <div class="rating-block">
      <span>${label}</span>
      <strong>${value}</strong>
    </div>
  `;
}

function setStatus(text) {
  document.getElementById("statusBadge").textContent = text;
}

function heatLabel(level) {
  if (level === 0) return "fresco";
  if (level === 1) return "templado";
  if (level === 2) return "caluroso";
  return "muy caluroso";
}

function pickTerrain(weights) {
  const roll = Math.random();
  let acc = 0;

  for (const [type, weight] of Object.entries(weights)) {
    acc += weight;
    if (roll <= acc) return type;
  }

  return "flat";
}

function formatTime(seconds) {
  seconds = Math.round(seconds);

  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;

  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatGap(seconds) {
  seconds = Math.round(seconds);

  if (seconds < 60) return `${seconds}s`;

  const m = Math.floor(seconds / 60);
  const s = seconds % 60;

  if (m < 60) return `${m}:${String(s).padStart(2, "0")}`;

  return formatTime(seconds);
}

function random(min, max) {
  return min + Math.random() * (max - min);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
