import dotenv from 'dotenv';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
dotenv.config();

const { describeConfigFailure, getRuntimeConfig, isProduction } = require('../env-contract');

let runtimeConfig;
try {
  runtimeConfig = getRuntimeConfig(process.env);
  for (const warning of runtimeConfig.warnings) {
    console.warn('[CONFIG] ' + warning);
  }
} catch (error) {
  // The thrown message already opens with the phrase — state it once, then say
  // what a deployment has to add (variable names and a generator, never values).
  console.error('[CONFIG] ' + error.message);
  for (const line of describeConfigFailure(error.variables || [])) {
    console.error('[CONFIG] ' + line);
  }
  process.exit(1);
}

const productionEnvironment = isProduction(process.env);

export { runtimeConfig, productionEnvironment };
