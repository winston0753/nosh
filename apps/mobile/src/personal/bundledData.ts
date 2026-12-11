/**
 * The pilot data bundled into the app.  `nosh-pilot-data` is resolved by
 * metro.config.js: assets/pilot/data.json in personal mode when it exists,
 * otherwise data/missing.json (an empty object), which parses as "missing".
 */

// Resolved by metro.config.js (and jest's moduleNameMapper), not node resolution.
// eslint-disable-next-line import/no-unresolved
import rawPilotData from 'nosh-pilot-data';
import { parsePilotData, type PilotDataResult } from './data';

export const bundledPilotData: PilotDataResult = parsePilotData(rawPilotData);
