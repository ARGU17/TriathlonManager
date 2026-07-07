window.TRI_DATA = (() => {
  const DISTANCES = {
    sprint: { id: "sprint", label: "Triatlón Sprint", swimKm: 0.75, bikeKm: 20, runKm: 5, t1Base: 45, t2Base: 35, groupGap: 14, runDistancePenalty: 0, bikeSegmentKm: 2.5, description: "750 m natación · 20 km bici · 5 km carrera" },
    olympic: { id: "olympic", label: "Triatlón Olímpico", swimKm: 1.5, bikeKm: 40, runKm: 10, t1Base: 60, t2Base: 45, groupGap: 18, runDistancePenalty: 10, bikeSegmentKm: 4, description: "1.5 km natación · 40 km bici · 10 km carrera" },
    half: { id: "half", label: "Medio IRONMAN 70.3", swimKm: 1.9, bikeKm: 90, runKm: 21.1, t1Base: 105, t2Base: 80, groupGap: 26, runDistancePenalty: 24, bikeSegmentKm: 7.5, description: "1.9 km natación · 90 km bici · 21.1 km carrera" },
    ironman: { id: "ironman", label: "IRONMAN", swimKm: 3.8, bikeKm: 180, runKm: 42.2, t1Base: 180, t2Base: 135, groupGap: 36, runDistancePenalty: 42, bikeSegmentKm: 10, description: "3.8 km natación · 180 km bici · 42.2 km carrera" }
  };

  const TERRAIN_PRESETS = {
    flat: { id: "flat", label: "Llano", weights: { flat: 0.68, rolling: 0.22, climb: 0.03, descent: 0.04, technical: 0.03 } },
    rolling: { id: "rolling", label: "Rompepiernas", weights: { flat: 0.34, rolling: 0.38, climb: 0.12, descent: 0.10, technical: 0.06 } },
    mountain: { id: "mountain", label: "Montañoso", weights: { flat: 0.18, rolling: 0.24, climb: 0.26, descent: 0.22, technical: 0.10 } },
    technical: { id: "technical", label: "Técnico", weights: { flat: 0.26, rolling: 0.27, climb: 0.12, descent: 0.15, technical: 0.20 } }
  };

  const TEAMS = [
    [1,"AeroLab Tri Team","#5eead4"],[2,"Basque Endurance Project","#93c5fd"],[3,"Nordic VO2 Racing","#c4b5fd"],[4,"Atlantic Swim Squad","#67e8f9"],[5,"Pyrenees Power Unit","#fde68a"],
    [6,"Continental Pace Factory","#fca5a5"],[7,"HeatLab Performance","#fdba74"],[8,"VeloRun Dynamics","#86efac"],[9,"Iron Peak Racing","#d9f99d"],[10,"Blue Carbon Tri","#7dd3fc"],
    [11,"DraftLine Academy","#a7f3d0"],[12,"Summit Transition Club","#f0abfc"],[13,"High Cadence Union","#fef08a"],[14,"Open Water Collective","#bae6fd"],[15,"RunLab Elite","#fecdd3"],
    [16,"Descent Hunters Tri","#ddd6fe"],[17,"Long Course Syndicate","#bbf7d0"],[18,"Lactate Control Racing","#fed7aa"],[19,"Coastal Torque Team","#99f6e4"],[20,"Red Zone Triathlon","#fecaca"],
    [21,"Astur MMR Gobik Tri Team","#ffffff"]
  ].map(([id, name, color]) => ({ id, name, color }));

  const STAT_LABELS = {
    swim: "Natación", openWater: "Aguas abiertas", bikeFlat: "Bici llano", bikeClimb: "Bici subida", bikeDescend: "Bici bajada", runFlat: "Carrera llano", runHill: "Carrera subida",
    endurance: "Resistencia", explosive: "Explosividad", heat: "Resistencia al calor", transition: "Transiciones", pack: "Drafting / pelotón", aero: "Aerodinámica", handling: "Manejo bici", mental: "Mental", nutrition: "Nutrición"
  };

  function athlete(id, name, country, teamId, archetype, massKg, thresholdHr, maxHr, ftpWatts, stats, extra = {}) {
    return { id, name, country, teamId, archetype, estimated: { massKg, thresholdHr, maxHr, ftpWatts, restingHr: extra.restingHr || 52, source: extra.source || "Base simulador" }, stats, importable: !!extra.importable };
  }

  const ATHLETES = [
    athlete(1,"Iker Aranburu","ESP",1,"Completo aerodinámico",72,176,192,325,{swim:82,openWater:84,bikeFlat:88,bikeClimb:76,bikeDescend:78,runFlat:83,runHill:78,endurance:86,explosive:74,heat:76,transition:84,pack:82,aero:91,handling:79,mental:86,nutrition:82}),
    athlete(2,"Martin Keller","GER",2,"Rodador diesel",76,172,188,335,{swim:74,openWater:72,bikeFlat:91,bikeClimb:74,bikeDescend:75,runFlat:77,runHill:73,endurance:90,explosive:62,heat:68,transition:73,pack:86,aero:88,handling:72,mental:83,nutrition:88}),
    athlete(3,"Lucas Moreau","FRA",3,"Escalador técnico",65,178,194,305,{swim:70,openWater:74,bikeFlat:76,bikeClimb:92,bikeDescend:88,runFlat:78,runHill:87,endurance:84,explosive:78,heat:73,transition:78,pack:74,aero:70,handling:90,mental:85,nutrition:78}),
    athlete(4,"Nicolás Rivas","CHI",4,"Nadador aguas abiertas",73,174,190,285,{swim:93,openWater:95,bikeFlat:73,bikeClimb:68,bikeDescend:70,runFlat:76,runHill:70,endurance:80,explosive:82,heat:84,transition:86,pack:72,aero:68,handling:71,mental:81,nutrition:77}),
    athlete(5,"Tomás Etxeberria","ESP",5,"Bici montaña",67,177,193,315,{swim:67,openWater:69,bikeFlat:79,bikeClimb:94,bikeDescend:91,runFlat:74,runHill:84,endurance:86,explosive:76,heat:72,transition:70,pack:70,aero:72,handling:92,mental:87,nutrition:84}),
    athlete(6,"Sven Andersen","DEN",6,"Especialista contrarreloj",78,171,187,360,{swim:78,openWater:76,bikeFlat:95,bikeClimb:80,bikeDescend:77,runFlat:75,runHill:71,endurance:88,explosive:66,heat:63,transition:75,pack:78,aero:96,handling:76,mental:84,nutrition:86}),
    athlete(7,"Rafael Mendes","BRA",7,"Calor y carrera",70,179,196,300,{swim:72,openWater:75,bikeFlat:77,bikeClimb:75,bikeDescend:74,runFlat:91,runHill:86,endurance:87,explosive:79,heat:96,transition:79,pack:76,aero:73,handling:75,mental:88,nutrition:82}),
    athlete(8,"Oliver Hart","GBR",8,"Runner puro",68,181,197,285,{swim:66,openWater:64,bikeFlat:74,bikeClimb:70,bikeDescend:69,runFlat:96,runHill:89,endurance:85,explosive:86,heat:74,transition:77,pack:68,aero:70,handling:69,mental:82,nutrition:76}),
    athlete(9,"Jan Novak","CZE",9,"IRONMAN diesel",75,168,184,318,{swim:73,openWater:76,bikeFlat:83,bikeClimb:81,bikeDescend:78,runFlat:82,runHill:80,endurance:96,explosive:55,heat:79,transition:68,pack:75,aero:80,handling:78,mental:93,nutrition:96}),
    athlete(10,"Adrien Dubois","FRA",10,"Nadador-rodador",74,173,190,325,{swim:88,openWater:86,bikeFlat:87,bikeClimb:73,bikeDescend:72,runFlat:73,runHill:70,endurance:82,explosive:76,heat:71,transition:83,pack:84,aero:87,handling:74,mental:79,nutrition:78}),
    athlete(11,"Marco Bianchi","ITA",11,"Táctico de grupo",71,176,192,315,{swim:76,openWater:78,bikeFlat:82,bikeClimb:77,bikeDescend:81,runFlat:80,runHill:78,endurance:83,explosive:81,heat:82,transition:82,pack:94,aero:82,handling:84,mental:89,nutrition:81}),
    athlete(12,"Pavel Sokolov","POL",12,"Explosivo sprint",72,180,197,330,{swim:81,openWater:79,bikeFlat:84,bikeClimb:76,bikeDescend:76,runFlat:86,runHill:80,endurance:76,explosive:96,heat:68,transition:91,pack:83,aero:80,handling:79,mental:80,nutrition:70}),
    athlete(13,"Andreas Vogel","AUT",13,"Alta cadencia",70,174,190,315,{swim:75,openWater:73,bikeFlat:86,bikeClimb:83,bikeDescend:82,runFlat:78,runHill:83,endurance:84,explosive:72,heat:70,transition:76,pack:80,aero:84,handling:83,mental:81,nutrition:84}),
    athlete(14,"Diego Valdés","MEX",14,"Aguas abiertas y calor",71,178,195,295,{swim:89,openWater:93,bikeFlat:75,bikeClimb:73,bikeDescend:72,runFlat:80,runHill:76,endurance:81,explosive:80,heat:94,transition:84,pack:74,aero:70,handling:72,mental:84,nutrition:80}),
    athlete(15,"Hugo Van Dijk","NED",15,"Corredor finalizador",69,180,196,305,{swim:69,openWater:67,bikeFlat:80,bikeClimb:72,bikeDescend:70,runFlat:93,runHill:85,endurance:88,explosive:84,heat:72,transition:74,pack:76,aero:76,handling:70,mental:86,nutrition:82}),
    athlete(16,"Mateusz Zielinski","POL",16,"Bajador agresivo",73,176,193,315,{swim:71,openWater:72,bikeFlat:79,bikeClimb:81,bikeDescend:96,runFlat:76,runHill:79,endurance:82,explosive:78,heat:69,transition:73,pack:77,aero:75,handling:96,mental:83,nutrition:79}),
    athlete(17,"João Pereira","POR",17,"Larga distancia",72,170,186,310,{swim:77,openWater:79,bikeFlat:82,bikeClimb:80,bikeDescend:78,runFlat:84,runHill:81,endurance:94,explosive:60,heat:88,transition:72,pack:73,aero:80,handling:78,mental:91,nutrition:92}),
    athlete(18,"Erik Lund","SWE",18,"Control de lactato",74,169,185,320,{swim:80,openWater:78,bikeFlat:84,bikeClimb:79,bikeDescend:77,runFlat:82,runHill:78,endurance:89,explosive:68,heat:64,transition:80,pack:79,aero:83,handling:78,mental:87,nutrition:86}),
    athlete(19,"Gorka Lasa","ESP",19,"Costero potente",71,177,194,320,{swim:83,openWater:88,bikeFlat:83,bikeClimb:78,bikeDescend:80,runFlat:79,runHill:77,endurance:84,explosive:75,heat:77,transition:85,pack:81,aero:84,handling:82,mental:85,nutrition:82}),
    athlete(20,"Mateo Russo","ARG",20,"Ataque final",70,179,196,315,{swim:73,openWater:74,bikeFlat:81,bikeClimb:78,bikeDescend:77,runFlat:88,runHill:82,endurance:82,explosive:90,heat:86,transition:81,pack:82,aero:78,handling:78,mental:88,nutrition:79}),
    athlete(21,"Pablo Intervals.icu","ESP",21,"Perfil importable desde Intervals.icu",75,175,194,300,{swim:74,openWater:73,bikeFlat:82,bikeClimb:78,bikeDescend:75,runFlat:81,runHill:77,endurance:84,explosive:72,heat:76,transition:75,pack:78,aero:80,handling:76,mental:82,nutrition:80},{importable:true,source:"Fallback local · pendiente de importación API"})
  ];

  return { DISTANCES, TERRAIN_PRESETS, TEAMS, ATHLETES, STAT_LABELS };
})();
