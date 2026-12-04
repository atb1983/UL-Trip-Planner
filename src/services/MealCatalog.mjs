/**
 * MealCatalog.mjs — the BUNDLED meal library (data, no logic).
 * =============================================================================
 * A reusable library of trail meals with recipes: what it is, what goes in it,
 * how to make it, and the two numbers the planner matches against (kcal and dry
 * grams per serving).
 *
 * WHY A CATALOG MODULE AND NOT A FIXTURE
 * -------------------------------------
 * `fixtures/*.json5` are read by the SERVER and inlined as window globals
 * (nutrition-config, plugin-surfaces). A meal library is browser content with no
 * server round trip, and the precedent for a browser-consumed catalog is a
 * module: `GearTaxonomy.mjs` holds the taxonomy, `GearKit.mjs` holds SUGGEST.
 * Same shape, same reason — the data ships with the code that reads it.
 *
 * THE SHAPE (one entry per meal)
 * ------------------------------
 *   id        stable key. `b_` bundled, `u_` user (the library store prefixes
 *             user ids so a user meal can never shadow a bundled one).
 *   slot      breakfast | trail | dinner — WHEN it is eaten, which is what the
 *             planner allocates kcal to. A slot is a time of day, not a
 *             temperature: the same slot has a cold and a hot option.
 *   kind      cold | hot. `cold` needs no fuel and no stove, so it is the only
 *             honest option on a trip whose pack drops stove + cookware (the
 *             engine's day-trip policy) — `hot` on such a trip is a NOTE, not a
 *             recommendation, and the planner says so rather than silently
 *             contradicting the gear decision.
 *   kcal      energy per serving (the number the planner matches).
 *   grams     DRY weight per serving — the number that has to be carried. Wet
 *             weight is meaningless in a pack.
 *             THE RULE: `grams` is everything you carry for ONE serving. The
 *             only weight not counted is WATER YOU DRAW AT CAMP. A recipe that
 *             makes several portions lists the whole batch, carries a
 *             `portions` count, and `grams` is one portion — a batch figure
 *             under a per-serving field is how a carried liquid used to hide
 *             (chia pudding claimed 70 g against 300 g of ingredients).
 *   portions  how many servings the ingredient list makes (default 1).
 *   prep      HOW MUCH WORK before it is eaten: ready | soak | home | cook
 *             (`MealPlanner.mealPrep`, which derives it when absent: `hot`
 *             cooks, a `cold-soak` tag soaks, everything else is ready). A
 *             second axis beside `kind` — boiled potatoes are `cold` kind and
 *             still needed a hob at home, and a short outing has neither the
 *             hob nor the ten minutes for a soak (user report 2026-12-03).
 *             Declare it only where the recipe knows better than the tags.
 *   tags      a CLOSED vocabulary: a tag states a fact the other fields do not
 *             carry. `hot` (kind), `cold-morning`/`warm-day` (temps), `ultra`
 *             (grams) and `no-cook` (kind === 'cold') are fields, not tags — a
 *             tag that duplicates a field goes stale the moment the field
 *             changes. Allowed: cold-soak, one-pot, high-carb, quick-energy,
 *             one-hand, freeze-dried, electrolyte (a real sodium source),
 *             caffeine and sweet (a dessert / treat — the plan's "always
 *             include something sweet" switch reads it) — the facts no other
 *             field carries, so a salted recipe used to state them only in its
 *             prose and the planner, which ranks on kcal/grams/temps, could
 *             not see them at all.
 *             Activity suitability is NOT a tag:
 *             see `bestFor` below, which is a real field the planner filters on.
 *   bestFor   what this meal suits. The ACTIVITIES are a closed list drawn from
 *             `MEAL_ACTIVITY_KINDS` (run, bike, hike, walk), and empty = no
 *             claim (it suits anything). This is the parameter autofill and the
 *             idea ranking read — a meal that does not name the trip's activity
 *             is filtered out of the fill and sorted last in the list, instead
 *             of each surface carrying its own guess about which meals suit
 *             what. A user meal may carry any other tag beside them ("vegan",
 *             "kids"); `MealPlanner.mealBestFor` ignores entries outside the
 *             vocabulary, so a custom tag is never read as "this trip does not
 *             match".
 *   temps     the weather bands it actually suits (GearKit temp keys), so a
 *             freezing morning does not get a cold-soak breakfast suggested for
 *             it. Empty = any.
 *   en / es   the meal's own words. Bundled CONTENT is bilingual in the data
 *             (like the plugin surfaces in fixtures/plugin-surfaces.json5);
 *             the app's own UI strings live in the flat i18n dict instead.
 *
 * These are ORDERS OF MAGNITUDE for planning, not nutrition advice — the
 * estimate's kcal is the authority and the planner only allocates it. See
 * MealPlanner.mjs.
 */

export const MEAL_SLOTS = Object.freeze(['breakfast', 'trail', 'dinner']);

// `cold` = cold SOAK (it needs water and time, not heat), `hot` = it needs a
// stove, `nocook` = it needs neither — trail mix, jerky, cheese and crackers are
// eaten as they are packed (user request: "there are some meals that don't need
// to be cooked at all neither cold nor hot … we need to update our
// recommendation meals to reflect that and the filters").
export const MEAL_KINDS = Object.freeze(['cold', 'hot', 'nocook']);

/** The closed activity vocabulary `bestFor` is drawn from. */
export const MEAL_ACTIVITY_KINDS = Object.freeze(['run', 'bike', 'hike', 'walk']);

/**
 * The bundled library. Ordered within each slot cold-first, so a render that
 * takes the head of the list shows the option that needs nothing.
 */
export const BUNDLED_MEALS = Object.freeze([
  // ── Breakfast ────────────────────────────────────────────────────────
  {
    id: 'b_oats_cold',
    bestFor: ['run', 'bike', 'hike'],
    slot: 'breakfast',
    kind: 'cold',
    // "Overnight" is the recipe, not a name: mixed the night before and left to
    // soak. Without this it derived `ready` from its tags and the planner
    // offered it as an instant breakfast on a quick outing (catalogue audit
    // 2026-12-04).
    prep: 'soak',
    kcal: 520,
    grams: 110,
    temps: [],
    icon: '🥣',
    tags: ['high-carb'],
    en: {
      name: 'Overnight oats & nut butter',
      desc: 'Stirred together the night before; eats cold straight from the jar.',
      ingredients: ['60 g rolled oats', '2 tbsp nut butter', '1 tbsp honey or syrup', '150 ml water', 'Pinch of salt'],
      steps: ['Mix everything in a jar the night before.', 'Seal and leave out of a cold bag overnight.', 'Eat straight from the jar in the morning.'],
    },
    es: {
      name: 'Avena nocturna y crema de frutos secos',
      desc: 'Se mezcla la noche antes; se come fría directamente del bote.',
      ingredients: ['60 g de copos de avena', '2 cdas de crema de frutos secos', '1 cda de miel o sirope', '150 ml de agua', 'Pizca de sal'],
      steps: ['Mezcla todo en un bote la noche anterior.', 'Cierra y déjala fuera de la bolsa fría toda la noche.', 'Come del bote por la mañana.'],
    },
  },
  {
    id: 'b_chia_cold',
    bestFor: ['hike', 'bike'],
    slot: 'breakfast',
    kind: 'cold',
    // "Rest 10 minutes, stir again" — a short soak, but still time the outing
    // has to give it (catalogue audit 2026-12-04).
    prep: 'soak',
    kcal: 380,
    // 80 g, not 70: the pudding is made with coconut-milk POWDER plus trail
    // water, so the powder is carried (the 200 ml of tinned milk was 200 g of
    // weight hiding under a 70 g claim — the recipe is fixed below, the number
    // with it).
    grams: 80,
    temps: ['lt0', 'range0_2'],
    icon: '🥛',
    tags: [],
    en: {
      name: 'Chia & coconut pudding',
      desc: 'The cold-morning one: no heat, and it does not freeze solid in the jar.',
      ingredients: ['3 tbsp chia seeds', '40 g coconut milk powder', '1 tbsp honey', '180 ml water', 'Handful of berries'],
      steps: ['Mix the coconut milk powder into the water, then stir the chia in.', 'Rest 10 minutes, stir again to break the clumps.', 'Top with berries; sweeten to taste.'],
    },
    es: {
      name: 'Pudin de chía y coco',
      desc: 'El del frío: sin calor y no se congela en el bote.',
      ingredients: ['3 cdas de semillas de chía', '40 g de leche de coco en polvo', '1 cda de miel', '180 ml de agua', 'Puñado de frutos rojos'],
      steps: ['Disuelve la leche de coco en polvo en el agua y añade la chía.', 'Reposa 10 minutos y vuelve a batir para quitar grumos.', 'Añade los frutos rojos y endulza al gusto.'],
    },
  },
  {
    id: 'b_oats_hot',
    bestFor: ['hike', 'walk'],
    slot: 'breakfast',
    kind: 'hot',
    kcal: 560,
    grams: 120,
    temps: [],
    icon: '♨️',
    tags: ['one-pot'],
    en: {
      name: 'Oat porridge, honey & nuts',
      desc: 'One pot, ten minutes, and the only breakfast that warms you through.',
      ingredients: ['70 g oats', '250 ml water', '1 tbsp honey', '30 g nuts or seeds', 'Pinch of salt'],
      steps: ['Bring the water to a boil, add the oats.', 'Simmer 8-10 minutes, stirring.', 'Sweeten and top with nuts.'],
    },
    es: {
      name: 'Gachas de avena con miel y frutos secos',
      desc: 'Una olla, diez minutos, y el único desayuno que te calienta de verdad.',
      ingredients: ['70 g de avena', '250 ml de agua', '1 cda de miel', '30 g de frutos secos o semillas', 'Pizca de sal'],
      steps: ['Hierve el agua y añade la avena.', 'Cocina 8-10 minutos removiendo.', 'Endulza y añade los frutos secos.'],
    },
  },
  {
    id: 'b_noodle_hot',
    bestFor: ['hike', 'walk'],
    slot: 'breakfast',
    kind: 'hot',
    kcal: 610,
    grams: 130,
    temps: [],
    icon: '🍜',
    tags: ['one-pot', 'high-carb'],
    en: {
      name: 'Noodle soup, miso style',
      desc: 'Hot, salty, and it is really soup once the noodles are in.',
      ingredients: ['80 g noodles', '1 tbsp miso or bouillon paste', '300 ml water', '1 tsp oil', 'Garlic / ginger to taste'],
      steps: ['Boil the water with the bouillon paste.', 'Add the noodles; cook to the packet time.', 'Take off the heat, stir the miso in, add the oil.'],
    },
    es: {
      name: 'Sopa de fideos al estilo miso',
      desc: 'Caliente, salada, y es sopa de verdad cuando cede los fideos.',
      ingredients: ['80 g de fideos', '1 cda de pasta de miso o consomé', '300 ml de agua', '1 cdta de aceite', 'Ajo o jengibre al gusto'],
      steps: ['Hierve el agua con la pasta.', 'Añade los fideos y cuece según el paquete.', 'Retira del fuego, mezcla el miso y añade el aceite.'],
    },
  },
  {
    id: 'b_porridge_cup_hot',
    bestFor: ['hike', 'walk'],
    slot: 'breakfast',
    kind: 'hot',
    kcal: 390,
    grams: 90,
    temps: [],
    icon: '🥤',
    tags: [],
    en: {
      name: 'Porridge in a cup',
      desc: 'Hot breakfast with no pot to wash: instant oats and milk powder, steeped in a mug.',
      ingredients: ['60 g instant oats', '20 g milk powder', '1 tbsp honey', '200 ml hot water', 'Pinch of salt'],
      steps: ['Put the oats, milk powder and salt in a mug.', 'Pour the hot water over and stir once.', 'Cover with a lid or a sock for 5 minutes, then eat.'],
    },
    es: {
      name: 'Gachas en vaso',
      desc: 'Desayuno caliente sin olla que fregar: avena instantánea y leche en polvo en un vaso.',
      ingredients: ['60 g de avena instantánea', '20 g de leche en polvo', '1 cda de miel', '200 ml de agua caliente', 'Pizca de sal'],
      steps: ['Pon la avena, la leche en polvo y la sal en un vaso.', 'Vierte el agua caliente y remueve una vez.', 'Tapa 5 minutos con una tapa o un calcetín y come.'],
    },
  },

  // ── Trail (eaten on the move, no cook) ───────────────────────────────
  {
    id: 't_bites_cold',
    bestFor: ['run', 'bike', 'hike', 'walk'],
    slot: 'trail',
    kind: 'cold',
    // Blitzed, rested and rolled at home (its own description: "Roll them the
    // night before") — a kitchen task, so not a trail-side snack
    // (catalogue audit 2026-12-04).
    prep: 'home',
    kcal: 240,
    grams: 60,
    // The list is a four-bite batch (~200 g); the weight is one bite.
    portions: 4,
    temps: [],
    icon: '🍪',
    tags: ['quick-energy'],
    en: {
      name: 'Date & nut energy bites',
      desc: 'The trail snack that is also a meal. Roll them the night before.',
      ingredients: ['100 g dates', '60 g nuts or seeds', '2 tbsp tahini or nut butter', '1 tbsp cocoa or cinnamon'],
      steps: ['Chop or blitz the dates to a paste.', 'Mix everything and rest 10 minutes.', 'Roll into balls; keep cold or they go soft.'],
    },
    es: {
      name: 'Bolas de dátil y frutos secos',
      desc: 'La tentación del monte que además es comida. Enrúllalas la noche antes.',
      ingredients: ['100 g de dátiles', '60 g de frutos secos o semillas', '2 cdas de tahini o crema de frutos secos', '1 cda de cacao o canela'],
      steps: ['Trocea o tritura los dátiles hasta hacer una pasta.', 'Mezcla todo y reposa 10 minutos.', 'Forma bolas; mantenlas frías o se ablandan.'],
    },
  },
  {
    id: 't_wrap_cold',
    bestFor: ['bike', 'hike'],
    slot: 'trail',
    kind: 'cold',
    kcal: 430,
    grams: 90,
    // Two tortillas in the list: the weight is ONE wrap of the batch.
    portions: 2,
    temps: [],
    icon: '🌯',
    tags: ['one-hand'],
    en: {
      name: 'Tortilla wrap, nut butter & honey',
      desc: 'One hand, no utensils, and it survives being squashed in a pack.',
      ingredients: ['2 tortillas', '2 tbsp nut butter', '1 tbsp honey', 'Sliced banana or apple', 'Pinch of salt'],
      steps: ['Spread, drizzle, layer, roll.', 'Wrap in paper if you have it.', 'Eat before it gets soggy.'],
    },
    es: {
      name: 'Wrap de tortilla, crema de frutos secos y miel',
      desc: 'Con una mano, sin cubiertos, y aguanta aplastado en la mochila.',
      ingredients: ['2 tortillas', '2 cdas de crema de frutos secos', '1 cda de miel', 'Plátano o manzana en rodajas', 'Pizca de sal'],
      steps: ['Unta, agrega, superpone y enrolla.', 'Envuélvelo en papel si tienes.', 'Cómelo antes de que se empape.'],
    },
  },
  {
    id: 't_ricecake_cold',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'cold',
    kcal: 260,
    grams: 45,
    temps: [],
    icon: '🍘',
    tags: ['quick-energy', 'sweet'],
    en: {
      name: 'Rice cakes & honey',
      desc: 'The 45 g option when the weight budget is the constraint, not appetite.',
      ingredients: ['4 rice cakes', '2 tbsp honey or jam', 'Pinch of salt'],
      steps: ['Carry them in a small bag so they do not crush.', 'Eat with water; the salt helps.'],
    },
    es: {
      name: 'Galletas de arroz con miel',
      desc: 'La opción de 45 g cuando el peso es la restricción y no el apetito.',
      ingredients: ['4 galletas de arroz', '2 cdas de miel o mermelada', 'Pizca de sal'],
      steps: ['Llévalas en una bolsita para que no se rompan.', 'Come con agua; la sal ayuda.'],
    },
  },
  {
    id: 't_trailmix_cold',
    bestFor: ['run', 'bike', 'hike', 'walk'],
    slot: 'trail',
    kind: 'cold',
    kcal: 300,
    grams: 55,
    // A two-portion batch in the list.
    portions: 2,
    temps: [],
    icon: '🥜',
    tags: ['quick-energy'],
    en: {
      name: 'Trail mix & jerky',
      desc: 'Not glamorous and reliably eaten when nothing else is.',
      ingredients: ['80 g trail mix', '40 g jerky', 'Raisins or dried fruit'],
      steps: ['Portion into two bags so you do not eat it all at once.', 'Keep the jerky out of the hot bag.'],
    },
    es: {
      name: 'Frutos secos y cecina',
      desc: 'Nada glamuroso y que se come siempre cuando no hay nada más.',
      ingredients: ['80 g de mezcla de frutos secos', '40 g de cecina', 'Pasas o fruta seca'],
      steps: ['Reparte en dos bolsas para no comértelo todo de golpe.', 'Saca la cecina de la bolsa caliente.'],
    },
  },

  // ── Dinner ──────────────────────────────────────────────────────────
  {
    id: 'd_curry_hot',
    bestFor: ['hike', 'bike', 'walk'],
    slot: 'dinner',
    kind: 'hot',
    kcal: 700,
    grams: 150,
    temps: [],
    icon: '🍛',
    tags: ['freeze-dried'],
    en: {
      name: 'Freeze-dried curry & rice',
      desc: 'Hot water, wait, eat. The highest kcal-per-gram of anything here.',
      ingredients: ['1 pouch freeze-dried curry', '60 g rice', '250 ml water'],
      steps: ['Add the rice and water to the pouch.', 'Wait the time on the pouch — do not shortcut it.', 'Stir, rest 5 minutes, eat hot.'],
    },
    es: {
      name: 'Curry liofilizado con arroz',
      desc: 'Agua caliente, esperar, comer. El de más kcal por gramo de esta lista.',
      ingredients: ['1 sobre de curry liofilizado', '60 g de arroz', '250 ml de agua'],
      steps: ['Añade el arroz y el agua al sobre.', 'Espera el tiempo del sobre: no lo apures.', 'Remueve, reposa 5 minutos y come caliente.'],
    },
  },
  {
    id: 'd_pasta_hot',
    bestFor: ['hike', 'bike', 'walk'],
    slot: 'dinner',
    kind: 'hot',
    kcal: 680,
    grams: 160,
    temps: [],
    icon: '🍝',
    tags: ['one-pot', 'high-carb'],
    en: {
      name: 'Pasta, olive oil & tomato',
      desc: 'Boil water, cook pasta, pour oil over it. One pot if you are careful.',
      ingredients: ['100 g pasta', '2 tbsp olive oil', '1 tbsp tomato paste', 'Salt, pepper, hard cheese'],
      steps: ['Boil the pasta in the water you will use to drink the rest of.', 'Drain; stir through oil, tomato paste and seasoning.', 'Top with cheese if you packed some.'],
    },
    es: {
      name: 'Pasta con aceite de oliva y tomate',
      desc: 'Hierve agua, cuece la pasta, echa aceite. Una olla si tienes cuidado.',
      ingredients: ['100 g de pasta', '2 cdas de aceite de oliva', '1 cda de pasta de tomate', 'Sal, pimienta, queso curado'],
      steps: ['Cuece la pasta en el agua que luego beberás.', 'Escurre y mezcla con aceite, tomate y sazón.', 'Añade queso si llevaste.'],
    },
  },
  {
    id: 'd_couscous_hot',
    bestFor: ['hike', 'bike', 'walk'],
    slot: 'dinner',
    kind: 'hot',
    kcal: 480,
    grams: 100,
    temps: [],
    icon: '🍲',
    tags: ['one-pot', 'high-carb'],
    en: {
      name: 'Couscous & bouillon, hot',
      desc: 'The hot cousin of the cold-soak bowl: one pot, five minutes, no draining.',
      ingredients: ['70 g couscous', '1 bouillon cube', '1 tbsp olive oil', '250 ml boiling water', 'Dried herbs'],
      steps: ['Boil the water and dissolve the cube in it.', 'Pour over the couscous, cover, rest 5 minutes.', 'Fluff with a fork, stir the oil through.'],
    },
    es: {
      name: 'Cuscús caliente con caldo',
      desc: 'El primo caliente del cuscús en frío: una olla, cinco minutos y nada que escurrir.',
      ingredients: ['70 g de cuscús', '1 pastilla de caldo', '1 cda de aceite de oliva', '250 ml de agua hirviendo', 'Hierbas secas'],
      steps: ['Hierve el agua y disuelve la pastilla.', 'Vierte sobre el cuscús, tapa y reposa 5 minutos.', 'Airea con un tenedor y mezcla el aceite.'],
    },
  },
  {
    id: 'd_bolognese_hot',
    bestFor: ['hike', 'bike'],
    slot: 'dinner',
    kind: 'hot',
    kcal: 640,
    grams: 120,
    temps: [],
    icon: '🍝',
    tags: ['freeze-dried'],
    en: {
      name: 'Freeze-dried bolognese & pasta',
      desc: 'A second ultralight hot dinner, and not rice-based — the curry pouch was the only one.',
      ingredients: ['1 pouch freeze-dried bolognese', '60 g pasta', '250 ml water'],
      steps: ['Cook the pasta in the water.', 'Stir the pouch in and take it off the heat.', 'Wait the pouch time, stir again, eat hot.'],
    },
    es: {
      name: 'Boloñesa liofilizada con pasta',
      desc: 'Una segunda cena caliente ultraligera, y no de arroz: el curry era la única.',
      ingredients: ['1 sobre de boloñesa liofilizada', '60 g de pasta', '250 ml de agua'],
      steps: ['Cuece la pasta en el agua.', 'Añade el sobre y retira del fuego.', 'Espera el tiempo del sobre, remueve y come caliente.'],
    },
  },
  {
    id: 'd_tortellini_cold',
    bestFor: ['hike', 'bike', 'walk'],
    slot: 'dinner',
    kind: 'cold',
    kcal: 640,
    grams: 170,
    // GearKit's bands, not invented ones: `range18_24` is not a key the planner
    // can ever match, so these two dinners were invisible on any trip whose
    // temperature was known.
    temps: ['range15_18', 'gt18'],
    icon: '🥗',
    tags: ['cold-soak'],
    en: {
      name: 'Cold-soak tortellini & olive oil',
      desc: 'No boil: soak the pasta in cold water, drain, dress it. The one-pot hot-weather dinner.',
      ingredients: ['120 g tortellini or gnocchi', '3 tbsp olive oil', 'Vinegar or lemon', 'Salt, pepper, dried herbs'],
      steps: ['Cover the pasta with cold water and leave 20-30 minutes.', 'Drain and shake dry.', 'Toss with oil, vinegar and seasoning.'],
    },
    es: {
      name: 'Tortellini en frío con aceite de oliva',
      desc: 'Sin hervor: deja la pasta en agua fría, escurre y aliña. La cena de una olla para el calor.',
      ingredients: ['120 g de tortellini o ñoquis', '3 cdas de aceite de oliva', 'Vinagre o limón', 'Sal, pimienta, hierbas secas'],
      steps: ['Cubre la pasta con agua fría y deja 20-30 minutos.', 'Escurre y sacude bien.', 'Mezcla con aceite, vinagre y sazón.'],
    },
  },
  {
    id: 'd_couscous_cold',
    bestFor: ['hike', 'bike', 'walk'],
    slot: 'dinner',
    kind: 'cold',
    kcal: 520,
    // 190, not 140: the tin of tuna in oil is carried — only water drawn at
    // camp is not.
    grams: 190,
    temps: ['gt18'],
    icon: '🥣',
    tags: ['cold-soak'],
    en: {
      name: 'Cold-soak couscous & tuna',
      desc: 'Couscous does not need heat at all — it only needs water and ten minutes.',
      ingredients: ['80 g couscous', '1 tin tuna in olive oil', '1 tbsp olive oil', 'Lemon, salt, pepper'],
      steps: ['Cover the couscous with cold water, 1:1 by volume.', 'Wait 10 minutes, fluff with a fork.', 'Stir through the tuna and oil; season.'],
    },
    es: {
      name: 'Cuscús en frío con atún',
      desc: 'El cuscús no necesita calor: solo agua y diez minutos.',
      ingredients: ['80 g de cuscús', '1 lata de atún en aceite de oliva', '1 cda de aceite de oliva', 'Limón, sal, pimienta'],
      steps: ['Cubre el cuscús con agua fría, 1:1 en volumen.', 'Espera 10 minutos y airea con un tenedor.', 'Mezcla con el atún y el aceite; sazona.'],
    },
  },
  {
    id: 'd_noodles_cold',
    bestFor: ['hike', 'bike', 'walk'],
    slot: 'dinner',
    kind: 'cold',
    kcal: 690,
    grams: 130,
    // The high-calorie cold dinner: rice noodles soften in cold water, so the
    // warm-weather set is not stuck at 640 kcal while the hot one reaches 700.
    temps: ['range15_18', 'gt18'],
    icon: '🥡',
    tags: ['cold-soak'],
    en: {
      name: 'Cold-soak rice noodles, sesame & soy',
      desc: 'The biggest cold dinner here: rice noodles soften without heat, and the dressings are shelf-stable.',
      ingredients: ['80 g rice noodles', '1 tbsp sesame oil', '1 tbsp soy sauce', '10 g dried mushrooms', '1 tsp sugar', '300 ml water'],
      steps: ['Cover the noodles and mushrooms with cold water; 20 minutes.', 'Drain, keeping a splash of the water.', 'Toss with oil, soy and sugar; eat cold.'],
    },
    es: {
      name: 'Fideos de arroz en frío con sésamo y soja',
      desc: 'La cena fría más contundente: los fideos de arroz se ablandan sin calor y los aliños aguantan en la mochila.',
      ingredients: ['80 g de fideos de arroz', '1 cda de aceite de sésamo', '1 cda de salsa de soja', '10 g de setas secas', '1 cdta de azúcar', '300 ml de agua'],
      steps: ['Cubre los fideos y las setas con agua fría; 20 minutos.', 'Escurre y guarda un chorrito del agua.', 'Mezcla con aceite, soja y azúcar; come en frío.'],
    },
  },
  // ── No-cook (neither a stove nor a soak: open and eat) ────────────────
  {
    id: 't_mix_jerky',
    bestFor: ['run', 'bike', 'hike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 430,
    grams: 140,
    temps: [],
    icon: '🥜',
    tags: ['quick-energy', 'one-hand'],
    en: {
      name: 'Trail mix & jerky',
      desc: 'The one that needs nothing at all: no stove, no soak, no water — open the bag and walk.',
      ingredients: ['80 g nuts and raisins', '50 g beef or soy jerky', '10 g chocolate'],
      steps: ['Portion the mix into a zip bag before you leave.', 'Add the jerky separately so it stays dry.', 'Eat on the move; keep the bag sealed after.'],
    },
    es: {
      name: 'Mezcla de frutos secos y cecina',
      desc: 'La que no necesita nada: ni hornillo, ni remojo, ni agua; abre la bolsa y camina.',
      ingredients: ['80 g de frutos secos y pasas', '50 g de cecina de ternera o de soja', '10 g de chocolate'],
      steps: ['Reparte la mezcla en una bolsa zip antes de salir.', 'Lleva la cecina aparte para que no se humedezca.', 'Come andando y cierra la bolsa después.'],
    },
  },
  {
    id: 'b_bar_nocook',
    bestFor: ['run', 'bike'],
    slot: 'breakfast',
    kind: 'nocook',
    kcal: 420,
    grams: 95,
    temps: [],
    icon: '🍫',
    tags: ['quick-energy'],
    en: {
      name: 'Granola bar & dried fruit',
      desc: 'The run-morning breakfast: nothing to cook, nothing to soak, and it goes down while you lace up.',
      ingredients: ['70 g oat granola bar', '25 g dried fruit', 'Pinch of salt'],
      steps: ['Pick bars with oats first on the label.', 'Eat it with a mouthful of water so it is not dry.', 'Keep one spare for the way back.'],
    },
    es: {
      name: 'Barrita de avena y fruta seca',
      desc: 'El desayuno de día de carrera: nada que cocer, nada que remojar, y se come mientras te atas las zapatillas.',
      ingredients: ['70 g de barrita de avena', '25 g de fruta seca', 'Pizca de sal'],
      steps: ['Elige barritas con avena como primer ingrediente.', 'Cómela con un trago de agua para que no reseque.', 'Guarda una de repuesto para la vuelta.'],
    },
  },
  {
    id: 't_chews_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 220,
    grams: 60,
    temps: [],
    icon: '🍬',
    tags: ['quick-energy', 'one-hand'],
    en: {
      name: 'Energy chews',
      desc: 'The running snack: 60 g, one hand, eaten in a minute without breaking stride.',
      ingredients: ['55 g energy chews', '5 g salt sachet'],
      steps: ['Open the bag before you start moving.', 'Take a few at each climb rather than all at once.', 'Drink with them; they are sticky without water.'],
    },
    es: {
      name: 'Gominolas energéticas',
      desc: 'La tentación de carrera: 60 g, con una mano y se come en un minuto sin parar el paso.',
      ingredients: ['55 g de gominolas energéticas', '5 g de sobre de sal'],
      steps: ['Abre la bolsa antes de empezar a moverte.', 'Toma unas pocas en cada subida, no todas de golpe.', 'Bebe con ellas: sin agua se pegan.'],
    },
  },
  {
    id: 't_dried_fruit',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 260,
    grams: 75,
    temps: [],
    icon: '🍑',
    tags: ['quick-energy', 'one-hand'],
    en: {
      name: 'Dried fruit & salted nuts',
      desc: 'Sugar and salt in one bag, and the salt is the part that keeps a long run honest.',
      ingredients: ['50 g dried apricots', '25 g salted nuts'],
      steps: ['Mix them in one bag so a handful is a balanced mouthful.', 'Eat the salty half as you sweat, not after.', 'Keep it in a pocket you can reach without stopping.'],
    },
    es: {
      name: 'Fruta seca y frutos secos salados',
      desc: 'Azúcar y sal en una bolsa, y la sal es lo que mantiene honesta una carrera larga.',
      ingredients: ['50 g de orejones', '25 g de frutos secos salados'],
      steps: ['Mézclalos en una bolsa para que el puñado sea equilibrado.', 'Come la parte salada mientras sudas, no después.', 'Llévalo en un bolsillo al que llegues sin parar.'],
    },
  },
  {
    id: 'd_couscous_cup_hot',
    bestFor: ['bike', 'hike'],
    slot: 'dinner',
    kind: 'hot',
    kcal: 520,
    grams: 105,
    temps: [],
    icon: '🥣',
    tags: ['one-pot', 'high-carb'],
    en: {
      name: 'Couscous cup, instant',
      desc: 'The one big stop of a riding day: boiling water in a mug, five minutes, no pot to clean.',
      ingredients: ['70 g couscous', '20 g milk powder', '15 g olive oil', '1 bouillon cube', '250 ml water'],
      steps: ['Boil the water and dissolve the cube.', 'Pour over the couscous, cover, rest five minutes.', 'Stir the milk powder and oil through and eat it hot.'],
    },
    es: {
      name: 'Vaso de cuscús instantáneo',
      desc: 'La gran parada de un día de bici: agua hirviendo en un vaso, cinco minutos y ninguna olla que fregar.',
      ingredients: ['70 g de cuscús', '20 g de leche en polvo', '15 g de aceite de oliva', '1 pastilla de caldo', '250 ml de agua'],
      steps: ['Hierve el agua y disuelve la pastilla.', 'Vierte sobre el cuscús, tapa y reposa cinco minutos.', 'Mezcla la leche en polvo y el aceite y cómelo caliente.'],
    },
  },
  {
    id: 't_cheese_crackers',
    bestFor: ['bike', 'hike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 380,
    grams: 150,
    temps: ['lt0', 'range0_2', 'range2_5'],
    icon: '🧀',
    tags: ['one-hand'],
    en: {
      name: 'Cheese, crackers & olives',
      desc: 'A cold plate that keeps in a pack: hard cheese, oat crackers and a small tin of olives.',
      ingredients: ['70 g hard cheese', '60 g oat crackers', '1 small tin of olives'],
      steps: ['Cut the cheese at home and wrap it in paper.', 'Pack the crackers flat so they do not crumble.', 'Assemble when you stop; the tin is the plate.'],
    },
    es: {
      name: 'Queso, galletas y aceitunas',
      desc: 'Un plato frío que aguanta en la mochila: queso curado, galletas de avena y una lata pequeña de aceitunas.',
      ingredients: ['70 g de queso curado', '60 g de galletas de avena', '1 lata pequeña de aceitunas'],
      steps: ['Corta el queso en casa y envuélvelo en papel.', 'Lleva las galletas planas para que no se rompan.', 'Monta el plato al parar; la lata hace de plato.'],
    },
  },

  // ── Activity meals (run / ride) ──────────────────────────────────────
  // Meals written for moving, not for sitting down: what a run eats before and
  // during, what a ride grabs without stopping, and the one hot cup a ride does
  // stop for (user request 2026-11-19: "more special meals for other activities
  // — running, cycling").
  {
    id: 'b_muesli_cold',
    bestFor: ['run', 'bike'],
    slot: 'breakfast',
    kind: 'cold',
    kcal: 560,
    grams: 125,
    temps: [],
    icon: '🥣',
    tags: ['cold-soak', 'high-carb'],
    en: {
      name: 'Muesli, cold-soak',
      desc: 'The run-morning bowl you do not cook: muesli and milk powder soaked while you get dressed.',
      ingredients: ['70 g muesli', '30 g milk powder', '25 g raisins', '180 ml water'],
      steps: ['Put the dry mix in a bag the night before.', 'Add water first thing and shake.', 'Eat it after ten minutes; there is no pot to clean.'],
    },
    es: {
      name: 'Muesli en frío',
      desc: 'El bol de mañana de carrera que no se cocina: muesli y leche en polvo en remojo mientras te vistes.',
      ingredients: ['70 g de muesli', '30 g de leche en polvo', '25 g de pasas', '180 ml de agua'],
      steps: ['Prepara la mezcla seca en una bolsa la noche anterior.', 'Añade el agua a primera hora y agita.', 'Cómelo a los diez minutos; no hay olla que fregar.'],
    },
  },
  {
    id: 't_gels_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 200,
    grams: 60,
    temps: [],
    icon: '🧃',
    tags: ['quick-energy', 'one-hand'],
    en: {
      name: 'Energy gels',
      desc: 'Two gels for a hard hour: 60 g, no chewing, and they fit a running vest.',
      ingredients: ['60 g energy gel'],
      steps: ['Take one before the climb, not after it.', 'Follow each with water so it is not a syrup in the mouth.', 'Pocket the empty; it weighs nothing once used.'],
    },
    es: {
      name: 'Geles energéticos',
      desc: 'Dos geles para una hora dura: 60 g, sin masticar y caben en el chaleco de carrera.',
      ingredients: ['60 g de gel energético'],
      steps: ['Toma uno antes de la subida, no después.', 'Bebe agua con cada uno para que no sea jarabe.', 'Guarda el envase vacío; una vez usado no pesa.'],
    },
  },
  {
    id: 't_pretzels_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 300,
    grams: 80,
    temps: [],
    icon: '🥨',
    tags: ['quick-energy', 'one-hand', 'electrolyte'],
    en: {
      name: 'Salted pretzels & raisins',
      desc: 'Sugar for the legs and salt for the sweat, in one bag that costs almost no weight.',
      ingredients: ['50 g salted pretzels', '30 g raisins'],
      steps: ['Mix them; the salt and the sweet together are eaten on a long effort.', 'Keep the bag in a hip pocket.', 'Refill at a tap whenever the salt is gone.'],
    },
    es: {
      name: 'Pretzels salados y pasas',
      desc: 'Azúcar para las piernas y sal para el sudor, en una bolsa que casi no pesa.',
      ingredients: ['50 g de pretzels salados', '30 g de pasas'],
      steps: ['Mézclalos; sal y dulce juntos se comen en un esfuerzo largo.', 'Llévala en un bolsillo del pantalón.', 'Rellena en una fuente cuando se acabe la sal.'],
    },
  },
  {
    id: 't_pbj_nocook',
    bestFor: ['bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 440,
    grams: 120,
    temps: [],
    icon: '🥪',
    tags: ['one-hand', 'high-carb'],
    en: {
      name: 'Peanut butter sandwich',
      desc: 'The ride lunch that needs no kitchen: bread, peanut butter, jam, eaten at a junction.',
      ingredients: ['90 g bread', '30 g peanut butter', '15 g jam'],
      steps: ['Make it in the morning and wrap it flat.', 'Squash it into the top of the pack, not the bottom.', 'Eat it before a long descent.'],
    },
    es: {
      name: 'Bocadillo de crema de cacahuete',
      desc: 'El almuerzo de bici que no necesita cocina: pan, crema de cacahuete y mermelada, comido en un cruce.',
      ingredients: ['90 g de pan', '30 g de crema de cacahuete', '15 g de mermelada'],
      steps: ['Préparalo por la mañana y envuélvelo plano.', 'Colócalo arriba en la mochila, no al fondo.', 'Cómelo antes de un descenso largo.'],
    },
  },
  {
    id: 't_fruitcake_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 380,
    grams: 100,
    temps: [],
    icon: '🍰',
    tags: ['quick-energy', 'one-hand', 'sweet'],
    en: {
      name: 'Dense fruit cake',
      desc: 'A 100 g slab that survives the pack and eats like a meal on a run.',
      ingredients: ['80 g fruit cake', '20 g almonds'],
      steps: ['Cut it into two slabs and wrap them separately.', 'Take one at the halfway point.', 'The almonds are for the last hour, chewed slowly.'],
    },
    es: {
      name: 'Bizcocho denso de frutas',
      desc: 'Un bloque de 100 g que aguanta en la mochila y se come como una comida en carrera.',
      ingredients: ['80 g de bizcocho de frutas', '20 g de almendras'],
      steps: ['Córtalo en dos bloques y envuélvelos por separado.', 'Toma uno a mitad de ruta.', 'Las almendras son para la última hora, masticadas despacio.'],
    },
  },
  {
    id: 'd_mash_hot',
    bestFor: ['bike', 'hike'],
    slot: 'dinner',
    kind: 'hot',
    kcal: 560,
    grams: 130,
    temps: [],
    icon: '🥔',
    tags: ['one-pot', 'high-carb'],
    en: {
      name: 'Instant mash & cheese',
      desc: 'The ride\u2019s one hot stop: boil a mug of water, stir, and the stove goes away again.',
      ingredients: ['80 g instant mash', '30 g cheese', '20 g milk powder', '300 ml water'],
      steps: ['Boil the water and take it off the heat.', 'Stir in the mash, milk powder and cheese.', 'Wait two minutes; eat it before it sets.'],
    },
    es: {
      name: 'Puré instantáneo con queso',
      desc: 'La única parada caliente de la bici: hierve un vaso de agua, remueve y apaga el hornillo.',
      ingredients: ['80 g de puré instantáneo', '30 g de queso', '20 g de leche en polvo', '300 ml de agua'],
      steps: ['Hierve el agua y retírala del fuego.', 'Incorpora el puré, la leche en polvo y el queso.', 'Espera dos minutos y cómelo antes de que cuaje.'],
    },
  },
  {
    id: 'd_recovery_nocook',
    bestFor: ['run'],
    slot: 'dinner',
    kind: 'nocook',
    kcal: 420,
    grams: 110,
    temps: [],
    icon: '🥤',
    tags: ['quick-energy', 'high-carb', 'sweet'],
    en: {
      name: 'Chocolate milk & dried banana',
      desc: 'What a run eats after it stops: a recovery drink and something to chew, no stove at all.',
      ingredients: ['50 g chocolate milk powder', '60 g dried banana'],
      steps: ['Shake the powder into water at the finish.', 'Eat the banana on the walk back.', 'It replaces the sit-down dinner a run never has.'],
    },
    es: {
      name: 'Leche de chocolate y plátano seco',
      desc: 'Lo que come una carrera al parar: bebida de recuperación y algo que masticar, sin hornillo.',
      ingredients: ['50 g de leche de chocolate en polvo', '60 g de plátano seco'],
      steps: ['Agita el polvo en agua al terminar.', 'Come el plátano de vuelta.', 'Sustituye la cena sentada que una carrera nunca tiene.'],
    },
  },

  // ── Running fuel (user request 2026-11-20: "add more running meals") ────
  // A run eats on the move and cannot chew hard: these are the fuel items a
  // runner actually carries. The obvious ones were already here (gels, chews,
  // pretzels, trail mix, dried fruit, rice cakes, tortilla wrap, PB&J, fruit
  // cake), so this shelf fills the gaps around them — a drink the run mixes
  // itself, a natural single-ingredient gel, the cheap supermarket sweets, the
  // savoury starch that beats sugar fatigue, and the late-run cola.
  {
    id: 't_diy_drink_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 250,
    grams: 65,
    temps: [],
    icon: '💧',
    tags: ['quick-energy', 'electrolyte'],
    en: {
      name: 'DIY sports drink, sugar & salt',
      desc: 'The cheapest fuel here: sugar, a pinch of salt and a squeeze of lime in the flask you already carry.',
      ingredients: ['50 g table sugar', '10 g maltodextrin', '3 g salt', '1 lime wedge', '500 ml water'],
      steps: ['Bag the dry mix the night before.', 'Shake it into 500 ml of water at the start; it dissolves cold.', 'Sip every 15-20 minutes instead of drinking it all at once.'],
    },
    es: {
      name: 'Bebida isotónica casera, azúcar y sal',
      desc: 'El combustible más barato: azúcar, una pizca de sal y un chorro de lima en la botella que ya llevas.',
      ingredients: ['50 g de azúcar blanco', '10 g de maltodextrina', '3 g de sal', '1 gajo de lima', '500 ml de agua'],
      steps: ['Prepara la mezcla seca en una bolsa la noche anterior.', 'Agítala en 500 ml de agua al salir; se disuelve en frío.', 'Bebe a sorbos cada 15-20 minutos, no todo de golpe.'],
    },
  },
  {
    id: 't_maple_nocook',
    bestFor: ['run'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 240,
    grams: 95,
    temps: [],
    icon: '🍁',
    tags: ['quick-energy', 'one-hand', 'sweet'],
    en: {
      name: 'Maple syrup packets',
      desc: 'A natural single-ingredient gel: no maltodextrin, no gums, and it tastes like breakfast.',
      ingredients: ['90 g maple syrup', '5 g sea salt'],
      steps: ['Take one packet an hour, always with water.', 'Stir the salt into a packet if you sweat heavily.', 'Pocket the empty until the next bin.'],
    },
    es: {
      name: 'Sobres de sirope de arce',
      desc: 'Un gel natural de un solo ingrediente: sin maltodextrina ni gomas, y sabe a desayuno.',
      ingredients: ['90 g de sirope de arce', '5 g de sal marina'],
      steps: ['Toma un sobre cada hora, siempre con agua.', 'Mezcla la sal en un sobre si sudas mucho.', 'Guarda el envase vacío hasta la próxima papelera.'],
    },
  },
  {
    id: 't_gummies_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 220,
    grams: 65,
    temps: [],
    icon: '🐻',
    tags: ['quick-energy', 'one-hand', 'electrolyte', 'sweet'],
    en: {
      name: 'Gummy bears & a salt sachet',
      desc: 'Sports chews at a fraction of the price: pure sugar you can micro-dose every climb.',
      ingredients: ['60 g gummy bears', '5 g salt sachet'],
      steps: ['Decant into a bag you can open one-handed.', 'Take a few every 15-20 minutes, not a handful at once.', 'Keep the salt sachet for the second half, when the sweet stops going down.'],
    },
    es: {
      name: 'Ositos de goma y sobre de sal',
      desc: 'Gominolas deportivas a una fracción del precio: azúcar puro para dosificar en cada subida.',
      ingredients: ['60 g de ositos de goma', '5 g de sobre de sal'],
      steps: ['Pásalos a una bolsa que puedas abrir con una mano.', 'Toma unos pocos cada 15-20 minutos, no un puñado de golpe.', 'Guarda la sal para la segunda mitad, cuando lo dulce ya no entra.'],
    },
  },
  {
    id: 't_fig_bars_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 300,
    grams: 90,
    temps: [],
    icon: '🥧',
    tags: ['quick-energy', 'one-hand', 'sweet'],
    en: {
      name: 'Fig bars & almonds',
      desc: 'Soft-baked fig cookies that hold together in a pocket, with a few nuts to slow the sugar down.',
      ingredients: ['70 g fig cookies', '20 g almonds'],
      steps: ['Split the bars into two pockets so you do not eat the lot at once.', 'Take the almonds in the final hour, chewed slowly.', 'They survive a warm vest better than chocolate.'],
    },
    es: {
      name: 'Barritas de higo y almendras',
      desc: 'Galletas blandas de higo que aguantan en el bolsillo, con unas almendras para frenar el azúcar.',
      ingredients: ['70 g de galletas de higo', '20 g de almendras'],
      steps: ['Reparte las barritas en dos bolsillos para no comértelas de golpe.', 'Deja las almendras para la última hora, masticadas despacio.', 'Aguantan mejor el calor que el chocolate.'],
    },
  },
  {
    id: 't_stroopwafel_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 330,
    grams: 100,
    temps: [],
    icon: '🧇',
    tags: ['quick-energy', 'one-hand', 'sweet'],
    en: {
      name: 'Stroopwafels',
      desc: 'Two thin waffles of caramel that soften in a warm pocket and eat like real food.',
      ingredients: ['90 g stroopwafels', '10 g salted nuts'],
      steps: ['Keep them flat, in a pocket that gets warm.', 'Take one at the top of a climb.', 'The nuts are the savoury finish when the caramel cloys.'],
    },
    es: {
      name: 'Stroopwafels',
      desc: 'Dos obleas finas de caramelo que se ablandan en un bolsillo caliente y saben a comida de verdad.',
      ingredients: ['90 g de stroopwafels', '10 g de frutos secos salados'],
      steps: ['Llévalas planas, en un bolsillo que coja calor.', 'Toma una al coronar una subida.', 'Los frutos secos son el final salado cuando el caramelo empalaga.'],
    },
  },
  {
    id: 't_rice_balls_nocook',
    bestFor: ['run', 'hike'],
    slot: 'trail',
    kind: 'nocook',
    prep: 'home',
    kcal: 330,
    grams: 120,
    temps: [],
    icon: '🍙',
    tags: ['high-carb', 'one-hand', 'electrolyte'],
    en: {
      name: 'Salted rice balls',
      desc: 'Short-grain rice pressed with salt: very high glycemic index and the gentlest thing on a churning stomach.',
      ingredients: ['100 g cooked sushi rice', '15 g salted salmon or umeboshi', '3 g salt'],
      steps: ['Make them at home the night before and wrap each in film.', 'Season the outside with salt, not the inside.', 'Eat one every 45-60 minutes; they need no water to soften.'],
    },
    es: {
      name: 'Bolas de arroz saladas',
      desc: 'Arroz de grano corto prensado con sal: índice glucémico muy alto y lo más suave para un estómago revuelto.',
      ingredients: ['100 g de arroz de sushi cocido', '15 g de salmón salado o umeboshi', '3 g de sal'],
      steps: ['Hazlas en casa la noche anterior y envuelve cada una en film.', 'Sala por fuera, no por dentro.', 'Come una cada 45-60 minutos; no necesitan agua para ablandarse.'],
    },
  },
  {
    id: 't_potatoes_nocook',
    bestFor: ['run', 'hike', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    prep: 'home',
    kcal: 230,
    grams: 170,
    temps: [],
    icon: '🥔',
    tags: ['high-carb', 'quick-energy', 'electrolyte'],
    en: {
      name: 'Salted boiled potatoes',
      desc: 'The ultra-runner staple: savoury starch and sodium in a bag, and no sugar on the palate.',
      ingredients: ['150 g baby potatoes', '5 g salt', '10 g olive oil'],
      steps: ['Boil them the night before and salt them while warm.', 'Toss in the oil so they do not stick together.', 'Eat with a pinch more salt every hour; they are the fix for sugar fatigue.'],
    },
    es: {
      name: 'Patatas cocidas con sal',
      desc: 'El clásico del ultra: almidón salado y sodio en una bolsa, sin azúcar en el paladar.',
      ingredients: ['150 g de patatas pequeñas', '5 g de sal', '10 g de aceite de oliva'],
      steps: ['Cuécelas la noche anterior y sálalas en caliente.', 'Mézclalas con el aceite para que no se peguen.', 'Come con una pizca más de sal cada hora; es el remedio contra la fatiga de azúcar.'],
    },
  },
  {
    id: 't_fruit_pouch_nocook',
    bestFor: ['run', 'walk'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 180,
    grams: 200,
    temps: [],
    icon: '🍎',
    tags: ['quick-energy', 'one-hand'],
    en: {
      name: 'Applesauce pouches',
      desc: 'No chewing at all: squeezeable purée that goes down on a climb when a bar would not.',
      ingredients: ['200 g applesauce', '5 g salt'],
      steps: ['Keep two pouches in the vest, not the pack.', 'Take one before a long climb, when chewing is a chore.', 'Add a pinch of salt to one for the second half.'],
    },
    es: {
      name: 'Pouches de compota de manzana',
      desc: 'Sin masticar nada: puré para chupar que entra en una subida cuando una barrita no.',
      ingredients: ['200 g de compota de manzana', '5 g de sal'],
      steps: ['Lleva dos pouches en el chaleco, no en la mochila.', 'Toma uno antes de una subida larga, cuando masticar es un trabajo.', 'Añade una pizca de sal a uno para la segunda mitad.'],
    },
  },
  {
    id: 't_crackers_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 320,
    grams: 90,
    temps: [],
    icon: '🥯',
    tags: ['quick-energy', 'one-hand', 'electrolyte'],
    en: {
      name: 'Salted crackers & peanut butter',
      desc: 'Fast refined starch with salt on the surface: thirst-triggering and it never tastes sweet.',
      ingredients: ['70 g salted crackers', '20 g peanut butter'],
      steps: ['Pipe the peanut butter between four crackers at home.', 'Wrap them flat so they do not crumble.', 'Eat one every half hour with a mouthful of water.'],
    },
    es: {
      name: 'Galletas saladas con crema de cacahuete',
      desc: 'Almidón refinado rápido con sal en la superficie: da sed y nunca sabe dulce.',
      ingredients: ['70 g de galletas saladas', '20 g de crema de cacahuete'],
      steps: ['Unta la crema entre cuatro galletas en casa.', 'Envuélvelas planas para que no se rompan.', 'Come una cada media hora con un trago de agua.'],
    },
  },
  {
    id: 't_cola_nocook',
    bestFor: ['run', 'bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 210,
    grams: 500,
    temps: [],
    icon: '🥤',
    tags: ['quick-energy', 'caffeine'],
    en: {
      name: 'Flat cola flask',
      desc: 'The late-effort fix: simple sugar, fluid and a caffeine kick, flat so it does not fizz in a vest.',
      ingredients: ['500 g flat cola'],
      steps: ['Open it the night before so the gas goes.', 'Carry it in the flask you will finish, not a spare.', 'Drink it in the last hour, when gels stop going down.'],
    },
    es: {
      name: 'Botella de cola sin gas',
      desc: 'El arreglo del tramo final: azúcar simple, líquido y cafeína, sin gas para que no reviente en el chaleco.',
      ingredients: ['500 g de cola sin gas'],
      steps: ['Ábrela la noche anterior para que pierda el gas.', 'Llévala en la botella que vas a terminar, no en una de repuesto.', 'Bébela en la última hora, cuando los geles ya no entran.'],
    },
  },
  {
    id: 'b_banana_ricecake_nocook',
    bestFor: ['run', 'bike'],
    slot: 'breakfast',
    kind: 'nocook',
    kcal: 400,
    grams: 160,
    temps: [],
    icon: '🍌',
    tags: ['quick-energy', 'one-hand'],
    en: {
      name: 'Banana, rice cakes & peanut butter',
      desc: 'A run-morning breakfast eaten standing up: potassium, fast carbs and a little fat to hold them.',
      ingredients: ['100 g banana', '3 rice cakes', '30 g peanut butter'],
      steps: ['Spread the peanut butter on the rice cakes at home.', 'Eat the banana first; it is the part that settles the stomach.', 'Wrap the cakes flat and eat them on the way to the trailhead.'],
    },
    es: {
      name: 'Plátano, galletas de arroz y crema de cacahuete',
      desc: 'Un desayuno de día de carrera que se come de pie: potasio, carbohidrato rápido y un poco de grasa que lo sostiene.',
      ingredients: ['100 g de plátano', '3 galletas de arroz', '30 g de crema de cacahuete'],
      steps: ['Unta la crema en las galletas en casa.', 'Cómete el plátano primero; es lo que asienta el estómago.', 'Envuelve las galletas planas y cómelas de camino al inicio.'],
    },
  },

  // ── Cycling fuel (user request 2026-11-20: "the following ones are for
  // cycling especially") ──────────────────────────────────────────────────
  // A bike carries more than a vest and the stomach is not sloshing, so these
  // are the pocket-sized SOLID meals and bottle mixes a ride can actually eat
  // — the food that fails on a run. Gels, chews, pretzels, the nut-butter
  // wrap, the PB&J, the couscous cup and the mash already cover the rest.
  {
    id: 't_ricecakes_bike_nocook',
    bestFor: ['bike'],
    slot: 'trail',
    kind: 'nocook',
    // Cooked, pressed into a tray, cooled and cut at home — the same class as
    // the rice balls, and it used to read as an open-the-wrapper snack
    // (catalogue audit 2026-12-04).
    prep: 'home',
    kcal: 260,
    grams: 165,
    temps: [],
    icon: '🍚',
    tags: ['high-carb', 'one-hand', 'electrolyte'],
    en: {
      name: 'Sticky rice cakes, soy & salt',
      desc: 'The pro-peloton pocket food: pressed sushi rice that holds together in a jersey and eats without crumbling.',
      ingredients: ['150 g cooked sushi rice', '8 g coconut oil', '3 g salt', '5 g soy sauce'],
      steps: ['Cook the rice soft, stir the oil, soy and salt through it.', 'Press into a tray, cool, and cut into squares.', 'Wrap each square in foil and tear a tab you can open with your teeth.'],
    },
    es: {
      name: 'Tortitas de arroz glutinoso, soja y sal',
      desc: 'La comida de bolsillo del pelotón: arroz de sushi prensado que aguanta en el maillot y se come sin desmigarse.',
      ingredients: ['150 g de arroz de sushi cocido', '8 g de aceite de coco', '3 g de sal', '5 g de salsa de soja'],
      steps: ['Cuece el arroz blando y mézclale el aceite, la soja y la sal.', 'Prensa en una bandeja, deja enfriar y corta en cuadrados.', 'Envuelve cada cuadrado en papel de aluminio y déjate una pestaña para abrirlo con los dientes.'],
    },
  },
  {
    id: 't_panini_nocook',
    bestFor: ['bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 420,
    grams: 140,
    temps: [],
    icon: '🥪',
    tags: ['high-carb', 'one-hand'],
    en: {
      name: 'Brioche roll with prosciutto & cream cheese',
      desc: 'A soft roll compresses into a jersey pocket and does not dry your mouth like a bar.',
      ingredients: ['90 g brioche roll', '30 g prosciutto', '20 g cream cheese'],
      steps: ['Build it in the morning and wrap it flat in paper.', 'Squash it into the middle jersey pocket, not under the saddle bag.', 'Eat it on a flat or a steady climb, never before a technical descent.'],
    },
    es: {
      name: 'Bollo brioche con prosciutto y queso crema',
      desc: 'Un bollo blando se comprime en el bolsillo del maillot y no seca la boca como una barrita.',
      ingredients: ['90 g de bollo brioche', '30 g de prosciutto', '20 g de queso crema'],
      steps: ['Móntalo por la mañana y envuélvelo plano en papel.', 'Mételo en el bolsillo central del maillot, no bajo el bolso del sillín.', 'Cómelo en un llano o una subida tendida, nunca antes de un descenso técnico.'],
    },
  },
  {
    id: 't_flapjack_nocook',
    bestFor: ['bike', 'hike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 380,
    grams: 120,
    temps: [],
    icon: '🍰',
    tags: ['high-carb', 'one-hand', 'sweet'],
    en: {
      name: 'Baked oat flapjack',
      desc: 'Slow-releasing oats baked with honey and banana: steady Zone 2 fuel that survives a jersey pocket.',
      ingredients: ['70 g oats', '30 g honey', '20 g mashed banana', 'Pinch of salt'],
      steps: ['Bake a tray at home and cut it into 100 g bars.', 'Wrap each bar in paper so it does not glue to the pocket.', 'Eat one every hour on a long steady ride.'],
    },
    es: {
      name: 'Flapjack de avena al horno',
      desc: 'Avena de liberación lenta horneada con miel y plátano: combustible estable de Zona 2 que aguanta en el bolsillo del maillot.',
      ingredients: ['70 g de avena', '30 g de miel', '20 g de plátano machacado', 'Pizca de sal'],
      steps: ['Hornea una bandeja en casa y córtala en barritas de 100 g.', 'Envuelve cada barrita en papel para que no se pegue al bolsillo.', 'Come una cada hora en una salida larga y estable.'],
    },
  },
  {
    id: 't_croissant_nocook',
    bestFor: ['bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 370,
    grams: 110,
    temps: [],
    icon: '🥐',
    tags: ['quick-energy', 'one-hand', 'sweet'],
    en: {
      name: 'Mini croissants / pain au chocolat',
      desc: 'For the big-kilometre days: high-calorie, easy to chew and it feels like a stop without stopping.',
      ingredients: ['100 g mini croissants', '10 g chocolate'],
      steps: ['Buy them the morning of the ride and bag them separately.', 'Eat them in the first half, while solids still go down.', 'Keep the chocolate for the last hour if you want a treat.'],
    },
    es: {
      name: 'Mini croissants / pain au chocolat',
      desc: 'Para los días de muchos kilómetros: muchas calorías, fácil de masticar y sabe a parada sin parar.',
      ingredients: ['100 g de mini croissants', '10 g de chocolate'],
      steps: ['Cómpralos la mañana de la salida y guárdalos en bolsas separadas.', 'Cómelos en la primera mitad, cuando lo sólido todavía entra.', 'Guarda el chocolate para la última hora si quieres un premio.'],
    },
  },
  {
    id: 't_savory_wrap_nocook',
    bestFor: ['bike', 'hike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 380,
    grams: 140,
    temps: [],
    icon: '🌮',
    tags: ['one-hand', 'high-carb'],
    en: {
      name: 'Savoury tortilla wrap, ham & cheese',
      desc: 'The salty half of a long ride: a flour tortilla rolls tight, survives the pocket, and is not another sweet thing.',
      ingredients: ['1 tortilla', '40 g ham', '30 g cheese', '10 g hummus'],
      steps: ['Roll it tight in the morning and wrap it in paper.', 'Cut it in half so it fits a jersey pocket flat.', 'Eat it early — savoury food is what stops sugar fatigue later.'],
    },
    es: {
      name: 'Wrap salado de tortilla con jamón y queso',
      desc: 'La mitad salada de una salida larga: una tortilla de trigo se enrolla apretada, aguanta el bolsillo y no es otra cosa dulce.',
      ingredients: ['1 tortilla', '40 g de jamón', '30 g de queso', '10 g de hummus'],
      steps: ['Enróllala apretada por la mañana y envuélvela en papel.', 'Córtala por la mitad para que quepa plana en el bolsillo del maillot.', 'Cómela pronto: la comida salada es lo que evita la fatiga de azúcar después.'],
    },
  },
  {
    id: 't_carb_bottle_nocook',
    bestFor: ['bike'],
    slot: 'trail',
    kind: 'nocook',
    kcal: 480,
    grams: 125,
    temps: [],
    icon: '🍼',
    tags: ['quick-energy', 'electrolyte'],
    en: {
      name: 'High-carb bottle, 1:0.8 maltodextrin & fructose',
      desc: 'All the fuel in one bottle for technical terrain: low-osmolarity maltodextrin carries 90 g of carbs without tasting like syrup.',
      ingredients: ['90 g maltodextrin', '30 g fructose', '3 g salt', '750 ml water'],
      steps: ['Mix the powders in a bag; add a quarter teaspoon of the salt.', 'Dissolve in a 750 ml bottle the night before, or shake hard at the start.', 'Keep plain water in the second cage so hydration and carbs are adjusted separately.'],
    },
    es: {
      name: 'Botella de alto carbohidrato, maltodextrina y fructosa 1:0,8',
      desc: 'Todo el combustible en una botella para terreno técnico: la maltodextrina, de baja osmolaridad, lleva 90 g de carbohidratos sin saber a jarabe.',
      ingredients: ['90 g de maltodextrina', '30 g de fructosa', '3 g de sal', '750 ml de agua'],
      steps: ['Mezcla los polvos en una bolsa; añade un cuarto de cucharadita de la sal.', 'Disuélvelo en una botella de 750 ml la noche anterior o agita fuerte al salir.', 'Lleva agua sola en el segundo portabidones para ajustar hidratación y carbohidratos por separado.'],
    },
  },
]);

/**
 * The carried-weight band for a serving, DERIVED from `grams` — never stored.
 *
 * The thresholds are the ultralight heuristic the audit used: ≤60 g is ultra,
 * ≤100 g light, ≤140 g standard, above that heavy. A stored band (the old
 * `ultra` tag) goes stale the moment the weight changes; this cannot.
 */
export function weightBand(grams) {
  const g = Number(grams);
  if (!isFinite(g) || g <= 0) return '';
  if (g <= 60) return 'ultra';
  if (g <= 100) return 'light';
  if (g <= 140) return 'standard';
  return 'heavy';
}

/** One bundled entry by id, or null. */
export function bundledMeal(id) {
  const key = String(id == null ? '' : id);
  for (let i = 0; i < BUNDLED_MEALS.length; i++) {
    if (BUNDLED_MEALS[i].id === key) return BUNDLED_MEALS[i];
  }
  return null;
}