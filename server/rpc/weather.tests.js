'use strict';

const assert = require('node:assert/strict');
const { WEATHER_METHODS, createWeatherHandler } = require('./weather');

async function run() {
  const calls = [];
  const fakeWeatherService = {
    getWeatherData(locationInfo, refresh, mode, period, offset, tempBand, mockScenario) {
      calls.push(['getWeatherData', locationInfo, refresh, mode, period, offset, tempBand, mockScenario]);
      return {
        location: (locationInfo && locationInfo.name) || 'Madrid',
        current: {
          dt: 1700000000,
          temp: 12.5,
          feel: 11,
          wind: 4,
          windDeg: 200,
          humidity: 60,
          rain: 0,
          uvi: 3,
          condition: 'Clear',
          clouds: 10,
          thermalIcon: '☀️',
        },
        days: [{ sunrise: 1, sunset: 2, moonrise: 3, moonset: 4 }],
        isNight: false,
        isDemo: false,
        lastUpdatedRaw: 1700000000000,
        lastUpdated: '13:00',
      };
    },
  };
  const weatherHandler = createWeatherHandler({ getWeatherService: () => fakeWeatherService });

  assert.deepEqual([...WEATHER_METHODS].sort(), ['getAirPollution', 'getCurrentWeather', 'getDailyForecast16', 'getWeatherForecast']);
  assert.equal(weatherHandler.canHandle('getCurrentWeather'), true);
  assert.equal(weatherHandler.canHandle('getWeatherForecast'), true);
  assert.equal(weatherHandler.canHandle('getAirPollution'), true);
  assert.equal(weatherHandler.canHandle('getDailyForecast16'), true);
  assert.equal(weatherHandler.canHandle('nope'), false);

  // getCurrentWeather — flattened current-day shape
  const current = await weatherHandler.execute('getCurrentWeather', [{ lat: 1, lon: 2, name: 'X' }, 'live', false], 'user-a');
  assert.equal(current.location, 'X');
  assert.equal(current.temp, 12.5);
  assert.equal(current.condition, 'Clear');
  assert.equal(current.isDemo, false);
  assert.equal(current.lastUpdated, '13:00');
  assert.deepEqual(calls.at(-1)[3], 'live', 'mode forwarded');

  // getWeatherForecast — full payload passthrough
  const forecast = await weatherHandler.execute('getWeatherForecast', [{ name: 'Y', mockScenario: 'rain' }, 'live', true], 'user-a');
  assert.equal(forecast.location, 'Y');
  assert.deepEqual(calls.at(-1)[6], 'gt18', 'temp band forwarded');
  assert.deepEqual(calls.at(-1)[7], 'rain', 'mock scenario forwarded');

  // getAirPollution + getDailyForecast16 — capability passthroughs
  const fakeAir = { aqi: 2, category: 'Fair', dt: 1700000000, components: { pm2_5: 0.5 } };
  const fakeDaily = { list: [{ dt: 1700000000, tempMin: 12, tempMax: 26 }], city: 'Madrid, ES' };
  fakeWeatherService.airPollution = (lat, lon) => {
    calls.push(['airPollution', lat, lon]);
    return fakeAir;
  };
  fakeWeatherService.dailyForecast16 = (lat, lon) => {
    calls.push(['dailyForecast16', lat, lon]);
    return fakeDaily;
  };
  const air = await weatherHandler.execute('getAirPollution', [40.4168, -3.7038], 'user-a');
  assert.equal(air.aqi, 2);
  assert.equal(air.category, 'Fair');
  assert.deepEqual(calls.at(-1), ['airPollution', 40.4168, -3.7038]);
  const daily = await weatherHandler.execute('getDailyForecast16', [40.4168, -3.7038], 'user-a');
  assert.equal(daily.list.length, 1);
  assert.equal(daily.city, 'Madrid, ES');
  assert.deepEqual(calls.at(-1), ['dailyForecast16', 40.4168, -3.7038]);

  // No-data → null
  const nullSvc = { getWeatherData: () => null };
  const nullHandler = createWeatherHandler({ getWeatherService: () => nullSvc });
  assert.equal(await nullHandler.execute('getCurrentWeather', [], 'user-a'), null);
  assert.equal(await nullHandler.execute('getWeatherForecast', [], 'user-a'), null);
  assert.equal(await nullHandler.execute('getAirPollution', [1, 2], 'user-a'), null);
  assert.equal(await nullHandler.execute('getDailyForecast16', [1, 2], 'user-a'), null);

  // Service error → null (graceful)
  const errSvc = { getWeatherData: () => { throw new Error('boom'); } };
  const errHandler = createWeatherHandler({ getWeatherService: () => errSvc });
  assert.equal(await errHandler.execute('getCurrentWeather', [], 'user-a'), null);
  assert.equal(await errHandler.execute('getWeatherForecast', [], 'user-a'), null);

  // Unknown method rejected
  await assert.rejects(() => weatherHandler.execute('nope', [], 'user-a'), /Unsupported weather RPC method/);

  // Factory validation
  assert.throws(() => createWeatherHandler({}), /requires getWeatherService/);

  console.log('weather.tests.js: all assertions passed');
}

if (require.main === module) {
  run().catch((error) => {
    console.error('weather.tests.js FAILED:', error);
    process.exitCode = 1;
  });
}

module.exports = { run };