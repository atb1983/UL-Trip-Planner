/**
 * trailTipsData.mjs — editable source of truth for the Trail Tips widget.
 * ===================================================================
 * Each tip: { emoji, title, body, when? }
 *
 *   - `emoji` / `title` / `body` render in the carousel card.
 *   - `when(ctx)` is an OPTIONAL predicate. Return true to show the tip
 *     for the given active-trip context; omit it (or set it falsy) to
 *     always show the tip. This is what keeps irrelevant tips out of the
 *     carousel: e.g. "Sleep Warm" only appears once the trip is actually
 *     an overnighter.
 *
 * `ctx` (see TrailTipsWidget.resolveTripContext) is:
 *   { hasTrip, activity, isOvernight, durationDays, intensity, crew, origin, phase,
 *     distance, packWeight, startDate, season, tempC, dogComing, sleepMode }
 *
 *   - `season` (draft startDate month): 'spring' | 'summer' | 'fall' | 'winter'
 *   - `tempC`  (live current temp °C from the hydrated mission result, or null)
 *   - `distance` / `packWeight` come from the designer draft (km / kg)
 *   - `dogComing` / `sleepMode` come from the hydrated mission params
 *
 * Edit this file to add / remove / re-order tips — no other file needs
 * to change. (We use a `.mjs` module rather than `.json` so each tip can
 * carry a `when` predicate; the build mirrors ESM modules to /js/widgets
 * as-is, whereas it does not bundle/fetch JSON at runtime.)
 */

export const TRAIL_TIPS = [
  // ── Core trip tips (broadly relevant, but still trip-scoped) ────────
  { emoji: '🎒', icon: 'svgBox', title: 'Pack Light', body: 'Every gram counts. Aim for a base weight under 4.5 kg (10 lbs).',
    when: function (c) { return c.hasTrip === true; } },
  { emoji: '💧', icon: 'svgDroplet', title: 'Hydrate Smart', body: 'Drink before you feel thirsty. Carry at least 1L per 5 km of hiking.',
    when: function (c) { return c.hasTrip === true; } },
  { emoji: '🥾', icon: 'svgFootprints', title: 'Break In Boots', body: 'Never hike a new route in untested footwear. 50 km of break-in minimum.',
    when: function (c) { return c.activity === 'hike' || c.activity === 'run' || c.activity === 'walk'; } },
  { emoji: '🌡️', icon: 'svgThermometer', title: 'Layer Up', body: 'Merino base + fleece mid + wind shell covers 90% of three-season conditions.',
    when: function (c) { return c.hasTrip === true && c.season !== 'summer'; } },
  { emoji: '🍫', icon: 'svgMeal', title: 'Calorie Density', body: 'Aim for 125–150 cal/oz. Nuts, nut butters, and olive oil are your friends.',
    when: function (c) { return c.hasTrip === true && (c.isOvernight || c.distance >= 15 || c.intensity === 'high'); } },
  { emoji: '🔋', icon: 'svgBolt', title: 'Power Management', body: 'Keep devices in airplane mode. A 10,000 mAh pack lasts 5–7 days for GPS + phone.',
    when: function (c) { return c.isOvernight === true; } },
  { emoji: '🧭', icon: 'svgCompass', title: 'Know Your Route', body: 'Download offline maps before you leave. Cell service is unreliable in the backcountry.',
    when: function (c) { return c.hasTrip === true; } },
  { emoji: '🌙', icon: 'svgMoon', title: 'Sleep Warm', body: 'A pad with R-value over 4.0 and a quilt rated 10°F below expected temps.',
    when: function (c) { return c.hasTrip && c.isOvernight; } },
  { emoji: '💉', icon: 'svgBandage', title: 'First Aid Basics', body: 'Carry blister care, ibuprofen, antihistamines, and an emergency blanket.',
    when: function (c) { return c.hasTrip === true; } },
  { emoji: '🌄', icon: 'svgSunrise', title: 'Start Early', body: 'Dawn is the best time to hike — cooler temps, better light, fewer bugs.',
    when: function (c) { return c.season === 'summer' || (typeof c.tempC === 'number' && c.tempC >= 25) || c.distance >= 15; } },
  { emoji: '🧤', icon: 'svgShirt', title: 'Extreme Cold', body: 'Keep a warm layer and mittens in your pack even in summer. Hypothermia can strike at surprisingly mild temperatures if you are wet or tired.',
    when: function (c) { return c.season === 'winter' || (typeof c.tempC === 'number' && c.tempC <= 8); } },
  { emoji: '☀️', icon: 'svgSun', title: 'Sun Protection', body: 'Apply sunscreen every 2 hours, even on cloudy days. Wear a wide-brim hat and UV-blocking sunglasses at high elevation.',
    when: function (c) { return c.season === 'summer' || (typeof c.uvIndex === 'number' && c.uvIndex >= 5) || (typeof c.tempC === 'number' && c.tempC >= 24); } },
  { emoji: '🌧️', icon: 'svgCloudRain', title: 'Rain Strategy', body: 'Pack a pack cover and keep critical items in dry bags. Ponchos work in a pinch but cause chafing on long hikes.',
    when: function (c) { return c.hasRain === true; } },
  { emoji: '🐻', icon: 'svgPaw', title: 'Wildlife Safety', body: 'Store food in bear canisters or hung 10ft up. Make noise on blind corners. Give all animals plenty of space.',
    when: function (c) { return c.hasTrip && c.isOvernight; } },
  { emoji: '🔥', icon: 'svgFlame', title: 'Fire Safety', body: 'Use established fire rings only. Drown fires until cold to touch. Never leave a campfire unattended.',
    when: function (c) { return c.isOvernight === true; } },
  { emoji: '🌿', icon: 'svgLeaf', title: 'Leave No Trace', body: 'Pack out all trash. Respect wildlife. Camp on durable surfaces. Stay on the trail. Leave rocks and plants where they are.',
    when: function (c) { return c.hasTrip === true; } },
  { emoji: '💊', icon: 'svgBandage', title: 'First Aid Kit', body: 'Blister care, ibuprofen, antihistamines, and an emergency blanket. Know how to use everything in your kit before you go.',
    when: function (c) { return c.hasTrip === true; } },
  { emoji: '⏱️', icon: 'svgClock', title: 'Pace Yourself', body: 'Start slower than you think you need to. A sustainable pace prevents injury and keeps you hiking strong on day three.',
    when: function (c) { return c.isOvernight === true || c.distance >= 12 || c.intensity === 'high'; } },
  { emoji: '🚰', icon: 'svgDroplet', title: 'Water Treatment', body: 'Filter, UV, or chemical treatment all work. Carry a backup method. Giardia ruins trips — treat every questionable source.',
    when: function (c) { return c.isOvernight === true || c.distance >= 15; } },
  { emoji: '📱', icon: 'svgSignal', title: 'Communication', body: 'A satellite messenger or inReach is recommended for multi-day trips beyond cell coverage. Test the device before departure.',
    when: function (c) { return c.hasTrip && c.isOvernight; } },
  { emoji: '🏕️', icon: 'svgCamp', title: 'Campsite Selection', body: 'Arrive 2h before dark to set up camp. Look for natural windbreaks, level ground, and avoid dry creek beds.',
    when: function (c) { return c.hasTrip && c.isOvernight; } },
  { emoji: '🆘', icon: 'svgAlert', title: 'Emergency Plan', body: 'Share your itinerary with a contact. Know the nearest evacuation points. Carry a personal locator beacon in remote areas.',
    when: function (c) { return c.hasTrip && c.isOvernight; } },
  { emoji: '🎒', icon: 'svgBox', title: 'Gear Redundancy', body: 'Carry a backup light source, extra fire starter, and a repair kit for critical gear. Duct tape wraps on trekking poles save trips.',
    when: function (c) { return c.hasTrip && c.isOvernight; } },
  { emoji: '🍫', icon: 'svgMeal', title: 'Nutrition Strategy', body: 'Pack 2500–3500 cal/day for moderate exertion. Ready-to-eat meals save fuel. Add electrolyte tabs to every water refill.',
    when: function (c) { return c.hasTrip && c.isOvernight; } },
  { emoji: '🌍', icon: 'svgRoute', title: 'Route Navigation', body: 'Download offline maps and GPX tracks before you lose signal. Mark waypoints for water sources and camp spots.',
    when: function (c) { return c.hasTrip === true; } },
  { emoji: '⛈️', icon: 'svgCloudRain', title: 'Weather Windows', body: 'Plan high-exposure sections for morning hours when winds are typically calmer. Afternoon thunderstorms are common in alpine terrain.',
    when: function (c) { return c.hasRain === true || c.season === 'summer'; } },
  // ── Seasonal tips (derived from the trip start date) ────────────────
  { emoji: '🌸', icon: 'svgLeaf', title: 'Spring Mud Season', body: 'Snowmelt turns trails to mud and streams run high. Waterproof boots and gaiters keep the day pleasant.',
    when: function (c) { return c.season === 'spring'; } },
  { emoji: '☀️', icon: 'svgSun', title: 'Beat the Midday Heat', body: 'Do the exposed ridge in the morning, rest in the shade at noon, and add electrolytes to every refill.',
    when: function (c) { return c.season === 'summer'; } },
  { emoji: '🍂', icon: 'svgLeaf', title: 'Fall Temperature Swings', body: 'Mornings near freezing, afternoons warm. Start layered, shed on the climb, and keep a warm layer for the summit.',
    when: function (c) { return c.season === 'fall'; } },
  { emoji: '🏔️', icon: 'svgMountain', title: 'Altitude Prep', body: 'Overnight in the shoulder season means a cold, thin night at elevation. Pack the warmer quilt, expect a slower pace, and set your turn-around before the climb.',
    when: function (c) { return c.season === 'fall' && c.isOvernight === true; } },
  { emoji: '❄️', icon: 'svgSnowflake', title: 'Winter Daylight Is Precious', body: 'Days are short — plan to be off exposed terrain before dark and carry a headlamp even on day hikes.',
    when: function (c) { return c.season === 'winter'; } },
  // ── Live-condition tips (from the hydrated weather result) ──────────
  { emoji: '🥵', icon: 'svgThermometer', title: 'Hot Day Protocol', body: 'On 28 °C+ days carry an extra litre of water, wet a bandana at every stream, and rest in shade during the hottest hours.',
    when: function (c) { return typeof c.tempC === 'number' && c.tempC > 28; } },
  { emoji: '🧊', icon: 'svgSnowflake', title: 'Cold Snap Ready', body: 'Below 5 °C, insulate your water bottle, pack a warm hat and gloves, and eat before bed — staying warm overnight starts with fuel.',
    when: function (c) { return typeof c.tempC === 'number' && c.tempC < 5; } },
  { emoji: '💨', icon: 'svgWind', title: 'Strong Wind Advisory', body: 'Wind speeds above 25 km/h expected. Secure loose gear, face tent door away from wind, and consider postponing exposed ridge traverses.',
    when: function (c) { return typeof c.windSpeed === 'number' && c.windSpeed > 25; } },
  { emoji: '☔', icon: 'svgCloudRain', title: 'Rain Prep', body: 'Pack a pack cover and keep critical items in dry bags. If sustained rain is forecast, add a rain jacket and avoid camp set-up in low-lying areas.',
    when: function (c) { return c.hasRain === true; } },
  { emoji: '🌫️', icon: 'svgCloudSun', title: 'Fog Navigation', body: 'Reduce speed, use a compass or GPS backup, and keep the group together — visibility drops quickly in foggy conditions.',
    when: function (c) { return c.season === 'fall' && c.hasRain === true; } },
  { emoji: '🧴', icon: 'svgDroplet', title: 'Extra SPF', body: 'UV index above 7 requires SPF 50+ sunscreen every 2 hours, lip balm with SPF, and UV-protective clothing — especially at high elevation.',
    when: function (c) { return typeof c.uvIndex === 'number' && c.uvIndex > 7; } },
  { emoji: '🌬️', icon: 'svgWind', title: 'Tent in Wind', body: 'Wind above 30 km/h flattens an exposed pitch. Aim the door downwind, add every guy-line, and drop to a lower, sheltered site if you can.',
    when: function (c) { return typeof c.windSpeed === 'number' && c.windSpeed > 30 && c.isOvernight === true; } },
  { emoji: '🧯', icon: 'svgFlame', title: 'Tent Leak Check', body: 'Rain plus an overnight stay finds every seam. Pitch the fly taut, re-seal the obvious wear points, and keep the sleep system in a dry bag.',
    when: function (c) { return c.hasRain === true && c.isOvernight === true; } },
  // ── Trip-parameter tips (distance / weight / crew / intensity) ──────
  { emoji: '📏', icon: 'svgRuler', title: 'Structure the Long Day', body: 'For 20+ km days, split the route into segments with planned regroup points, and know your bail-out trails before the halfway mark.',
    when: function (c) { return c.distance >= 20; } },
  { emoji: '⚖️', icon: 'svgScale', title: 'Question the Heavy Pack', body: 'A heavy pack drains energy fast. Re-weigh the maybe-items and drop anything you did not use on the last trip.',
    when: function (c) { return c.packWeight >= 14; } },
  { emoji: '🐕', icon: 'svgPaw', title: 'Dog on Trail', body: 'Carry extra water and a collapsible bowl, check paw pads at every rest, and leash up near livestock and blind corners.',
    when: function (c) { return c.dogComing === true; } },
  { emoji: '🐕‍🦺', icon: 'svgPaw', title: 'Dog Heat', body: 'Summer heat is harder on a dog than on you. Start early, carry extra water and a bowl, and check the paw pads at every rest.',
    when: function (c) { return c.dogComing === true && c.season === 'summer'; } },
  { emoji: '🚴', icon: 'svgActivity', title: 'Bike Tools', body: 'Carry a multi-tool, spare tube, tyre levers and a pump, and know how to fix a flat before it strands you mid-route.',
    when: function (c) { return c.activity === 'bike'; } },
  { emoji: '🧍', icon: 'svgUser', title: 'Hiking Solo', body: 'Share your plan with a contact, check in at trailheads, and consider a satellite messenger beyond cell coverage.',
    when: function (c) { return c.crew === 'solo'; } },
  { emoji: '🏃', icon: 'svgActivity', title: 'High-Intensity Pacing', body: 'At high intensity, eat every 45–60 minutes and recover on descents — pushing every uphill burns the day fuel early.',
    when: function (c) { return c.intensity === 'high'; } },
  { emoji: '🛌', icon: 'svgMoon', title: 'Ultralight Sleep', body: 'In ultralight sleep mode every gram counts — a closed-cell pad plus a quilt rated 10 °F below the forecast keeps weight down without a cold night.',
    when: function (c) { return c.sleepMode === 1 || c.sleepMode === '1'; } },
  // ── Lifecycle tip (trip is live / on trail) ─────────────────────────
  { emoji: '⛰️', icon: 'svgMountain', title: 'Trip Is Live', body: 'Your trip is live — save battery, check your water at every waypoint, and trust the briefing you prepared.',
    when: function (c) { return c.phase === 'active'; } },
  // ── Condition-relevant tips (formerly evergreen) ────────────────────
  { emoji: '🧴', icon: 'svgDroplet', title: 'Reapply Sunscreen', body: 'Sweat and swimming wash SPF away. Reapply every 2 hours and cover ears, neck and the back of the hands.',
    when: function (c) { return c.season === 'summer' || (typeof c.tempC === 'number' && c.tempC >= 22) || (typeof c.uvIndex === 'number' && c.uvIndex >= 5); } },
  { emoji: '🪨', icon: 'svgMountain', title: 'Crossing Creeks', body: 'Unbuckle your hip belt before a river crossing, use a stick for stability, and face upstream as you move.',
    when: function (c) { return c.hasRain === true || c.season === 'spring'; } },
  { emoji: '🍌', icon: 'svgMeal', title: 'Prevent Cramps', body: 'Salt, potassium and steady pacing prevent the night cramps that follow a hard day. Snack before you feel empty.',
    when: function (c) { return (typeof c.tempC === 'number' && c.tempC >= 24) || c.distance >= 15 || c.intensity === 'high'; } },
  // ── Additional condition-relevant tips ──────────────────────────────
  { emoji: '🧢', icon: 'svgSun', title: 'Shade Breaks', body: 'Plan short shade breaks on hot or high-UV days. Cooling down early prevents heat fatigue later.',
    when: function (c) { return (typeof c.tempC === 'number' && c.tempC >= 26) || (typeof c.uvIndex === 'number' && c.uvIndex >= 6); } },
  { emoji: '🧦', icon: 'svgFootprints', title: 'Keep Feet Dry', body: 'Wet feet blister fast. Change socks after creek crossings and air your feet during breaks on rainy days.',
    when: function (c) { return c.hasRain === true || c.season === 'spring'; } },
  { emoji: '🌬️', icon: 'svgWind', title: 'Wind Layer Ready', body: 'A light wind shell adds warmth without much weight. Put it on before you get chilled on exposed sections.',
    when: function (c) { return typeof c.windSpeed === 'number' && c.windSpeed >= 15; } },
  { emoji: '🔦', icon: 'svgBolt', title: 'Headlamp Before Dark', body: 'Short days and late finishes are easier with a headlamp ready. Check batteries before you leave.',
    when: function (c) { return c.season === 'winter' || c.season === 'fall' || c.isOvernight === true; } },
  { emoji: '🥶', icon: 'svgSnowflake', title: 'Protect Water From Freezing', body: 'Keep bottles inside your pack or upside down in freezing conditions so the cap doesn’t freeze first.',
    when: function (c) { return typeof c.tempC === 'number' && c.tempC <= 0; } },
  { emoji: '🐾', icon: 'svgPaw', title: 'Paw Check Stops', body: 'On long or hot days, check your dog’s paws for heat, grit, or cracking at every rest stop.',
    when: function (c) { return c.dogComing === true && (c.distance >= 10 || (typeof c.tempC === 'number' && c.tempC >= 22)); } },
  { emoji: '🚲', icon: 'svgActivity', title: 'Bike Visibility', body: 'Low light, rain, or fog reduce visibility. Use lights and bright layers so others can see you early.',
    when: function (c) { return c.activity === 'bike' && (c.hasRain === true || c.season === 'winter' || c.season === 'fall'); } },
  { emoji: '🧭', icon: 'svgCompass', title: 'Low Visibility Navigation', body: 'In fog, rain, or snow, navigate by short bearings and confirm your position often.',
    when: function (c) { return c.hasRain === true || c.season === 'winter' || (typeof c.windSpeed === 'number' && c.windSpeed >= 30); } },
  { emoji: '🫗', icon: 'svgDroplet', title: 'Extra Water On Hot Days', body: 'Heat increases water loss quickly. Add extra water and plan refill points before exposed sections.',
    when: function (c) { return typeof c.tempC === 'number' && c.tempC >= 28; } },
  { emoji: '🥪', icon: 'svgMeal', title: 'Snack On Schedule', body: 'On long or intense days, eat small amounts regularly instead of waiting until you feel drained.',
    when: function (c) { return c.distance >= 12 || c.intensity === 'high' || c.isOvernight === true; } }
];
