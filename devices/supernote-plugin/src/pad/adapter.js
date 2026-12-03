/* The only file that names parts A (the ink view) and B (recognition) of the writing pad (PAD-CONTRACT.md).
 * Until they are merged, both come from ./stubs (same interface as the contract). When they land, switch ONLY the two
 * marked import lines:
 *
 *   part A:  import * as PartA from './stubs';   ->   import * as PartA from './InkPad';
 *   part B:  import * as PartB from './stubs';   ->   import * as PartB from './recognize';
 *
 * Both forms of export work for A (default export, or a named InkPad / PolskiInkPad). If B's createRecognizer needs
 * deps (the SDK calls, the native module, the engine order), they go into `recognizerDeps` below.
 */
import * as PartA from './stubs';      // PART A: switch to './InkPad' when part A is merged
import * as PartB from './stubs';      // PART B: switch to './recognize' when part B is merged

export const InkPad = PartA.default || PartA.InkPad || PartA.PolskiInkPad;
export const isStub = {ink: !!PartA.IS_STUB, recognize: !!PartB.IS_STUB};

export const recognizerDeps = {};
export function makeRecognizer() {
  try { return PartB.createRecognizer(recognizerDeps); }
  catch (e) {
    /* a recogniser that cannot even be built must not stop the panel: every read then says why */
    const why = String(e && e.message || e);
    return {
      available: async () => ({sdk: false, mlkit: false, order: [], why}),
      recognize: async () => { const err = new Error('No recogniser: ' + why); err.code = 'init'; throw err; },
    };
  }
}
