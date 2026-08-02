import dotenv from 'dotenv';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
dotenv.config();

const { getRuntimeConfig, isProduction } = require('../env-contract');

let runtimeConfig;
try {
  runtimeConfig = getRuntimeConfig(process.env);
  for (const warning of runtimeConfig.warnings) {
    console.warn('[CONFIG] ' + warning);
  }
} catch (error) {
  console.error('[CONFIG] Invalid environment configuration: ' + error.message);
  process.exit(1);
}

const productionEnvironment = isProduction(process.env);

export { runtimeConfig, productionEnvironment };
