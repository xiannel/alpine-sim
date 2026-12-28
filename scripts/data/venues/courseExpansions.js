// Declarative Course Completeness & Championship Coverage Patch (250 Mountains)
// Appends missing real-world courses and relaxes championship gender locks without
// modifying any existing course IDs or Kitzbühel / Schladming verbatim benchmarks.

export const VENUE_EXPANSIONS = Object.freeze({
  // =========================================================================
  // WORLD CUP / OWG / WSC / WC FINALS (+31 courses, 17 gender relaxations)
  // =========================================================================
  courchevel: {
    venuePatch: { nightRace: true },
    addCourses: [
      { id: 'emile_allais_gs', name: 'Stade Émile-Allais — Giant Slalom', discipline: 'GS', gender: 'X', dropM: 380, archetype: 'steep_wall' },
      { id: 'emile_allais_sl', name: 'Stade Émile-Allais — Night Slalom', discipline: 'SL', gender: 'X', dropM: 195, archetype: 'night_stadium', nightRace: true },
    ],
  },
  bormio: {
    genderOverrides: { stelvio_dh: 'X', stelvio_sg: 'X' },
    addCourses: [
      { id: 'stelvio_gs', name: 'Stelvio — Giant Slalom', discipline: 'GS', gender: 'X', dropM: 405, archetype: 'steep_wall' },
      { id: 'stelvio_sl', name: 'Stelvio — Slalom', discipline: 'SL', gender: 'X', dropM: 205, archetype: 'rolling_tech' },
    ],
  },
  cortina_dampezzo: {
    genderOverrides: { tofane_dh: 'X', tofane_sg: 'X', tofane_gs: 'X' },
    addCourses: [
      { id: 'col_druscie_sl', name: 'Col Drusciè A — Slalom', discipline: 'SL', gender: 'X', dropM: 200, archetype: 'steep_wall' },
    ],
  },
  val_gardena: {
    genderOverrides: { saslong_dh: 'X', saslong_sg: 'X' },
    addCourses: [
      { id: 'ciampinoi_sl', name: 'Ciampinoi — Slalom', discipline: 'SL', gender: 'X', dropM: 195, archetype: 'rolling_tech' },
    ],
  },
  st_moritz: {
    genderOverrides: { corviglia_dh: 'X', corviglia_sg: 'X' },
    addCourses: [
      { id: 'corviglia_gs', name: 'Corviglia — Giant Slalom', discipline: 'GS', gender: 'X', dropM: 375, archetype: 'steep_wall' },
      { id: 'corviglia_sl', name: 'Corviglia — Slalom', discipline: 'SL', gender: 'X', dropM: 195, archetype: 'rolling_tech' },
    ],
  },
  are: {
    genderOverrides: { stortloppsbacken_gs: 'X', gastrappet_sl: 'X' },
    addCourses: [
      { id: 'olympia_dh', name: 'Olympia — Downhill', discipline: 'DH', gender: 'X', dropM: 830, archetype: 'classic_downhill' },
      { id: 'olympia_sg', name: 'Olympia — Super-G', discipline: 'SG', gender: 'X', dropM: 540, archetype: 'technical_speed' },
    ],
  },
  schladming: {
    // Verbatim planai_sl and planai_gs remain byte-for-byte untouched
    addCourses: [
      { id: 'planai_dh', name: 'Planai — Downhill', discipline: 'DH', gender: 'X', dropM: 865, archetype: 'classic_downhill' },
      { id: 'planai_sg', name: 'Planai — Super-G', discipline: 'SG', gender: 'X', dropM: 560, archetype: 'technical_speed' },
      { id: 'planai_women_gs', name: "Planai — Women's Giant Slalom", discipline: 'GS', gender: 'W', dropM: 375, archetype: 'steep_wall' },
      { id: 'planai_women_sl', name: "Planai — Women's Slalom", discipline: 'SL', gender: 'W', dropM: 195, archetype: 'rolling_tech' },
    ],
  },
  beaver_creek: {
    addCourses: [
      { id: 'birds_of_prey_sl', name: 'Birds of Prey — Slalom', discipline: 'SL', gender: 'X', dropM: 200, archetype: 'steep_wall' },
    ],
  },
  garmisch_partenkirchen: {
    genderOverrides: { gudiberg_sl: 'X' },
    addCourses: [
      { id: 'kandahar_gs', name: 'Kandahar — Giant Slalom', discipline: 'GS', gender: 'X', dropM: 390, archetype: 'steep_wall' },
    ],
  },
  chamonix: {
    genderOverrides: { verte_houches_dh: 'X', verte_houches_sl: 'X' },
    addCourses: [
      { id: 'verte_houches_sg', name: 'La Verte des Houches — Super-G', discipline: 'SG', gender: 'X', dropM: 550, archetype: 'technical_speed' },
      { id: 'verte_houches_gs', name: 'La Verte des Houches — Giant Slalom', discipline: 'GS', gender: 'X', dropM: 385, archetype: 'steep_wall' },
    ],
  },
  val_disere: {
    genderOverrides: { ok_dh: 'X', ok_sg: 'X' },
  },
  kvitfjell: {
    addCourses: [
      { id: 'olympiabakken_gs', name: 'Olympiabakken — Giant Slalom', discipline: 'GS', gender: 'X', dropM: 375, archetype: 'glider_speed' },
      { id: 'olympiabakken_sl', name: 'Olympiabakken — Slalom', discipline: 'SL', gender: 'X', dropM: 195, archetype: 'rolling_tech' },
    ],
  },
  hafjell: {
    addCourses: [
      { id: 'olympialoypa_dh', name: 'Olympialøypa — Downhill', discipline: 'DH', gender: 'X', dropM: 820, archetype: 'classic_downhill' },
      { id: 'olympialoypa_sg', name: 'Olympialøypa — Super-G', discipline: 'SG', gender: 'X', dropM: 530, archetype: 'technical_speed' },
    ],
  },
  sestriere: {
    addCourses: [
      { id: 'kandahar_banchetta_dh', name: 'Kandahar Banchetta — Downhill', discipline: 'DH', gender: 'X', dropM: 840, archetype: 'classic_downhill' },
      { id: 'kandahar_banchetta_sg', name: 'Kandahar Banchetta — Super-G', discipline: 'SG', gender: 'X', dropM: 550, archetype: 'technical_speed' },
    ],
  },
  palisades_tahoe: {
    addCourses: [
      { id: 'kt22_dh', name: 'KT-22 Olympic — Downhill', discipline: 'DH', gender: 'X', dropM: 825, archetype: 'technical_speed' },
      { id: 'kt22_sg', name: 'KT-22 Olympic — Super-G', discipline: 'SG', gender: 'X', dropM: 530, archetype: 'technical_speed' },
    ],
  },
  jeongseon: {
    addCourses: [
      { id: 'gariwangsan_gs', name: 'Gariwangsan — Giant Slalom', discipline: 'GS', gender: 'X', dropM: 370, archetype: 'steep_wall' },
      { id: 'gariwangsan_sl', name: 'Gariwangsan — Slalom', discipline: 'SL', gender: 'X', dropM: 192, archetype: 'rolling_tech' },
    ],
  },
  livigno: {
    genderOverrides: { li_zeta_sg: 'X' },
    addCourses: [
      { id: 'li_zeta_dh', name: 'Li Zeta — Downhill', discipline: 'DH', gender: 'X', dropM: 820, archetype: 'glider_speed' },
      { id: 'li_zeta_sl', name: 'Li Zeta — Slalom', discipline: 'SL', gender: 'X', dropM: 195, archetype: 'rolling_tech' },
    ],
  },
  copper_mountain: {
    addCourses: [
      { id: 'rosis_run_sl', name: "Rosi's Run — Slalom", discipline: 'SL', gender: 'X', dropM: 195, archetype: 'rolling_tech' },
    ],
  },
  soldeu: {
    addCourses: [
      { id: 'avet_sl', name: 'Avet — Slalom', discipline: 'SL', gender: 'X', dropM: 198, archetype: 'steep_wall' },
    ],
  },
  lenzerheide: {
    addCourses: [
      { id: 'beltrametti_dh', name: 'Silvano Beltrametti — Downhill', discipline: 'DH', gender: 'X', dropM: 815, archetype: 'technical_speed' },
      { id: 'beltrametti_sl', name: 'Silvano Beltrametti — Slalom', discipline: 'SL', gender: 'X', dropM: 196, archetype: 'steep_wall' },
    ],
  },
  val_di_fassa: {
    venuePatch: { nightRace: true },
    genderOverrides: { la_volata_dh: 'X', la_volata_sg: 'X' },
    addCourses: [
      { id: 'la_volata_gs', name: 'La Volata — Giant Slalom', discipline: 'GS', gender: 'X', dropM: 375, archetype: 'steep_wall' },
      { id: 'aloch_sl', name: 'Ski Stadium Aloch — Night Slalom', discipline: 'SL', gender: 'X', dropM: 195, archetype: 'night_stadium', nightRace: true },
    ],
  },
  flachau: {
    addCourses: [
      { id: 'hermann_maier_gs', name: 'Hermann Maier Weltcupstrecke — Night Giant Slalom', discipline: 'GS', gender: 'W', dropM: 350, archetype: 'night_stadium', nightRace: true },
    ],
  },

  // =========================================================================
  // CONTINENTAL CUPS: EC / NAC / FEC / SAC / ANC (+27 courses)
  // =========================================================================
  // EC (+8)
  st_anton: {
    addCourses: [
      { id: 'karl_schranz_gs', name: 'Karl Schranz — EC Giant Slalom', discipline: 'GS', gender: 'X', dropM: 365, archetype: 'steep_wall' },
      { id: 'karl_schranz_sl', name: 'Karl Schranz — EC Slalom', discipline: 'SL', gender: 'X', dropM: 190, archetype: 'rolling_tech' },
    ],
  },
  santa_caterina: {
    addCourses: [
      { id: 'compagnoni_sl', name: 'Deborah Compagnoni — EC Slalom', discipline: 'SL', gender: 'X', dropM: 190, archetype: 'steep_wall' },
    ],
  },
  tarvisio: {
    addCourses: [
      { id: 'di_prampero_gs', name: 'Di Prampero — EC Giant Slalom', discipline: 'GS', gender: 'X', dropM: 355, archetype: 'steep_wall' },
      { id: 'di_prampero_sl', name: 'Di Prampero — EC Slalom', discipline: 'SL', gender: 'X', dropM: 185, archetype: 'rolling_tech' },
    ],
  },
  chatel: {
    addCourses: [
      { id: 'linga_sl', name: 'Linga — EC Slalom', discipline: 'SL', gender: 'X', dropM: 180, archetype: 'rolling_tech' },
    ],
  },
  pass_thurn: {
    addCourses: [
      { id: 'resterhoehe_gs', name: 'Resterhöhe — EC Giant Slalom', discipline: 'GS', gender: 'X', dropM: 340, archetype: 'rolling_tech' },
    ],
  },
  orcieres_merlette: {
    addCourses: [
      { id: 'camile_ricou_gs', name: 'Camille Ricou — EC Giant Slalom', discipline: 'GS', gender: 'X', dropM: 345, archetype: 'steep_wall' },
    ],
  },

  // NAC (+6)
  aspen: {
    addCourses: [
      { id: 'ruthies_sg', name: "Ruthie's Run — NAC Super-G", discipline: 'SG', gender: 'X', dropM: 510, archetype: 'technical_speed' },
      { id: 'ruthies_gs', name: "Ruthie's Run — NAC Giant Slalom", discipline: 'GS', gender: 'X', dropM: 375, archetype: 'steep_wall' },
    ],
  },
  whiteface: {
    addCourses: [
      { id: 'whiteface_sl', name: 'Whiteface — NAC Slalom', discipline: 'SL', gender: 'X', dropM: 190, archetype: 'steep_wall' },
    ],
  },
  kimberley: {
    addCourses: [
      { id: 'dreadnaught_gs', name: 'Dreadnaught — NAC Giant Slalom', discipline: 'GS', gender: 'X', dropM: 345, archetype: 'rolling_tech' },
    ],
  },
  big_sky: {
    addCourses: [
      { id: 'lone_peak_sl', name: 'Lone Peak — NAC Slalom', discipline: 'SL', gender: 'X', dropM: 185, archetype: 'rolling_tech' },
    ],
  },
  red_mountain: {
    addCourses: [
      { id: 'nancy_greene_sl', name: 'Nancy Greene — NAC Slalom', discipline: 'SL', gender: 'X', dropM: 180, archetype: 'rolling_tech' },
    ],
  },

  // FEC (+5)
  yanqing: {
    addCourses: [
      { id: 'ice_river_sl', name: 'Ice River — FEC Slalom', discipline: 'SL', gender: 'X', dropM: 192, archetype: 'steep_wall' },
    ],
  },
  shiga_kogen: {
    addCourses: [
      { id: 'higashidate_dh', name: 'Higashidateyama — FEC Downhill', discipline: 'DH', gender: 'X', dropM: 660, archetype: 'classic_downhill' },
    ],
  },
  yongpyong: {
    addCourses: [
      { id: 'rainbow_dh', name: 'Rainbow — FEC Downhill', discipline: 'DH', gender: 'X', dropM: 640, archetype: 'classic_downhill' },
      { id: 'rainbow_sg', name: 'Rainbow — FEC Super-G', discipline: 'SG', gender: 'X', dropM: 470, archetype: 'technical_speed' },
    ],
  },
  high1: {
    addCourses: [
      { id: 'victoria_dh', name: 'Victoria — FEC Downhill', discipline: 'DH', gender: 'X', dropM: 620, archetype: 'glider_speed' },
    ],
  },

  // SAC (+5)
  cerro_castor: {
    addCourses: [
      { id: 'halcon_sg', name: 'Halcón — SAC Super-G', discipline: 'SG', gender: 'X', dropM: 450, archetype: 'technical_speed' },
    ],
  },
  corralco: {
    addCourses: [
      { id: 'lonquimay_sl', name: 'Lonquimay — SAC Slalom', discipline: 'SL', gender: 'X', dropM: 180, archetype: 'rolling_tech' },
    ],
  },
  el_colorado: {
    addCourses: [
      { id: 'cornisa_gs', name: 'Cornisa — SAC Giant Slalom', discipline: 'GS', gender: 'X', dropM: 345, archetype: 'steep_wall' },
    ],
  },
  la_parva: {
    addCourses: [
      { id: 'barros_negros_gs', name: 'Barros Negros — SAC Giant Slalom', discipline: 'GS', gender: 'X', dropM: 350, archetype: 'steep_wall' },
    ],
  },
  las_lenas: {
    addCourses: [
      { id: 'marte_sl', name: 'Marte — SAC Slalom', discipline: 'SL', gender: 'X', dropM: 185, archetype: 'steep_wall' },
    ],
  },

  // ANC (+3)
  thredbo: {
    addCourses: [
      { id: 'world_cup_dh', name: 'World Cup — ANC Downhill', discipline: 'DH', gender: 'X', dropM: 560, archetype: 'classic_downhill' },
    ],
  },
  treble_cone: {
    addCourses: [
      { id: 'home_basin_sl', name: 'Home Basin — ANC Slalom', discipline: 'SL', gender: 'X', dropM: 185, archetype: 'rolling_tech' },
    ],
  },
  mt_hotham: {
    addCourses: [
      { id: 'heavenly_valley_sg', name: 'Heavenly Valley — ANC Super-G', discipline: 'SG', gender: 'X', dropM: 430, archetype: 'technical_speed' },
    ],
  },

  // =========================================================================
  // FIS OWG/WSC HOSTS & REGIONAL SPEED DESERTS (+15 courses)
  // =========================================================================
  portillo: {
    addCourses: [
      { id: 'roca_jack_sl', name: 'Roca Jack — FIS Slalom', discipline: 'SL', gender: 'X', dropM: 185, archetype: 'steep_wall' },
    ],
  },
  shizukuishi: {
    addCourses: [
      { id: 'shizukuishi_sl', name: 'Shizukuishi — FIS Slalom', discipline: 'SL', gender: 'X', dropM: 180, archetype: 'rolling_tech' },
    ],
  },
  nakiska: {
    addCourses: [
      { id: 'nakiska_dh', name: 'Olympic Downhill — FIS Downhill', discipline: 'DH', gender: 'X', dropM: 620, archetype: 'classic_downhill' },
      { id: 'nakiska_sl', name: 'Map Leaf — FIS Slalom', discipline: 'SL', gender: 'X', dropM: 180, archetype: 'rolling_tech' },
    ],
  },
  norefjell: {
    addCourses: [
      { id: 'norefjell_gs', name: 'Olympia — FIS Giant Slalom', discipline: 'GS', gender: 'X', dropM: 335, archetype: 'rolling_tech' },
      { id: 'norefjell_sl', name: 'Olympia — FIS Slalom', discipline: 'SL', gender: 'X', dropM: 175, archetype: 'rolling_tech' },
    ],
  },
  les_menuires: {
    addCourses: [
      { id: 'stade_menuires_dh', name: 'La Masse — FIS Downhill', discipline: 'DH', gender: 'X', dropM: 590, archetype: 'classic_downhill' },
      { id: 'stade_menuires_sg', name: 'La Masse — FIS Super-G', discipline: 'SG', gender: 'X', dropM: 440, archetype: 'technical_speed' },
    ],
  },
  zakopane: {
    addCourses: [
      { id: 'kasprowy_dh', name: 'Kasprowy Wierch — FIS Downhill', discipline: 'DH', gender: 'X', dropM: 560, archetype: 'classic_downhill' },
      { id: 'kasprowy_sg', name: 'Kasprowy Wierch — FIS Super-G', discipline: 'SG', gender: 'X', dropM: 420, archetype: 'technical_speed' },
    ],
  },
  formigal: {
    addCourses: [
      { id: 'formigal_dh', name: 'Tres Hombres — FIS Downhill', discipline: 'DH', gender: 'X', dropM: 570, archetype: 'classic_downhill' },
    ],
  },
  la_molina: {
    addCourses: [
      { id: 'la_molina_sg', name: 'Estadi — FIS Super-G', discipline: 'SG', gender: 'X', dropM: 430, archetype: 'technical_speed' },
    ],
  },
  ordino_arcalis: {
    addCourses: [
      { id: 'arcalis_sg', name: 'La Coma — FIS Super-G', discipline: 'SG', gender: 'X', dropM: 440, archetype: 'technical_speed' },
    ],
  },
  falls_creek: {
    addCourses: [
      { id: 'falls_creek_dh', name: 'Summit — FIS Downhill', discipline: 'DH', gender: 'X', dropM: 520, archetype: 'glider_speed' },
      { id: 'falls_creek_sg', name: 'Summit — FIS Super-G', discipline: 'SG', gender: 'X', dropM: 390, archetype: 'technical_speed' },
    ],
  },

  // =========================================================================
  // ENL OWG HOSTS & REGIONAL SPEED DESERTS (+14 courses)
  // =========================================================================
  chamrousse: {
    addCourses: [
      { id: 'recoin_sl', name: 'Recoin — ENL Slalom', discipline: 'SL', gender: 'X', dropM: 145, archetype: 'club_homologated' },
    ],
  },
  bjelasnica: {
    addCourses: [
      { id: 'bjelasnica_sl', name: 'Olympic Stadium — ENL Slalom', discipline: 'SL', gender: 'X', dropM: 148, archetype: 'club_homologated' },
    ],
  },
  park_city: {
    addCourses: [
      { id: 'cbs_run_dh', name: "C.B.'s Run — ENL Downhill", discipline: 'DH', gender: 'X', dropM: 470, archetype: 'club_homologated' },
      { id: 'cbs_run_sg', name: "C.B.'s Run — ENL Super-G", discipline: 'SG', gender: 'X', dropM: 350, archetype: 'club_homologated' },
    ],
  },
  sapporo_teine: {
    addCourses: [
      { id: 'teine_dh', name: 'Teine Olympic — ENL Downhill', discipline: 'DH', gender: 'X', dropM: 460, archetype: 'club_homologated' },
      { id: 'teine_sg', name: 'Teine Olympic — ENL Super-G', discipline: 'SG', gender: 'X', dropM: 340, archetype: 'club_homologated' },
    ],
  },
  autrans: {
    addCourses: [
      { id: 'autrans_sg', name: 'La Sure — ENL Super-G', discipline: 'SG', gender: 'X', dropM: 330, archetype: 'club_homologated' },
    ],
  },
  phoenix_pyeongchang: {
    addCourses: [
      { id: 'phoenix_sg', name: 'Panorama — ENL Super-G', discipline: 'SG', gender: 'X', dropM: 335, archetype: 'club_homologated' },
    ],
  },
  grosser_arber: {
    addCourses: [
      { id: 'arber_dh', name: 'Weltcupstrecke — ENL Downhill', discipline: 'DH', gender: 'X', dropM: 410, archetype: 'club_homologated' },
      { id: 'arber_sg', name: 'Weltcupstrecke — ENL Super-G', discipline: 'SG', gender: 'X', dropM: 315, archetype: 'club_homologated' },
    ],
  },
  feldberg: {
    addCourses: [
      { id: 'feldberg_sg', name: 'Seebuck — ENL Super-G', discipline: 'SG', gender: 'X', dropM: 305, archetype: 'club_homologated' },
    ],
  },
  pas_de_la_casa: {
    addCourses: [
      { id: 'pas_de_la_casa_dh', name: 'Directa — ENL Downhill', discipline: 'DH', gender: 'X', dropM: 450, archetype: 'club_homologated' },
    ],
  },
  valle_nevado: {
    addCourses: [
      { id: 'valle_nevado_dh', name: 'Andes Express — ENL Downhill', discipline: 'DH', gender: 'X', dropM: 460, archetype: 'club_homologated' },
    ],
  },
  remarkables: {
    addCourses: [
      { id: 'remarkables_dh', name: 'Shadow Basin — ENL Downhill', discipline: 'DH', gender: 'X', dropM: 430, archetype: 'club_homologated' },
    ],
  },
});

/**
 * Non-destructively clones a venue blueprint and applies any declarative
 * course additions, venue flags, or non-verbatim gender relaxations.
 */
export function applyCourseExpansions(bp) {
  const exp = VENUE_EXPANSIONS[bp.id];
  if (!exp) return bp;

  const next = {
    ...bp,
    ...(exp.venuePatch || {}),
    courses: (bp.courses || []).map((c) => {
      if (c.verbatim) return c; // Never mutate verbatim benchmark courses
      const cid = c.id;
      const gOverride = exp.genderOverrides?.[cid];
      return gOverride ? { ...c, gender: gOverride } : { ...c };
    }),
  };

  const existingIds = new Set(next.courses.map((c) => (c.verbatim ? c.verbatim.id : c.id)));
  for (const rawAdd of exp.addCourses || []) {
    if (existingIds.has(rawAdd.id)) continue;
    const finishAltM = Math.round(rawAdd.finishAltM ?? next.baseAltitudeM);
    const startAltM = rawAdd.startAltM != null
      ? Math.round(rawAdd.startAltM)
      : finishAltM + Math.round(rawAdd.dropM);
    const { dropM, ...rest } = rawAdd;
    next.courses.push({
      ...rest,
      finishAltM,
      startAltM,
    });
    existingIds.add(rawAdd.id);
  }

  return next;
}
