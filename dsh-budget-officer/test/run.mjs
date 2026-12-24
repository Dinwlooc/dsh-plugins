// Two-layer runner: bottom-layer core fixtures and compatibility-layer fixtures run separately.
import { runCoreFixtures } from './core.test.mjs';
import { runCompatFixtures } from './compat.test.mjs';

const core = await runCoreFixtures();
const compat = await runCompatFixtures();
const pass = core.pass + compat.pass;
const fail = core.fail + compat.fail;
console.log('RESULT budget-officer test: pass=' + pass + ' fail=' + fail);
if (fail > 0) process.exit(1);
