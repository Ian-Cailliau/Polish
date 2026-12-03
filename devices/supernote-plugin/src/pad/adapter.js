/* The only file that names parts A (the ink view) and B (recognition) of the writing pad (PAD-CONTRACT.md).
 * Both are merged; ./stubs keeps the contract's stand-ins for the Node tests and for a JS-only build.
 *
 * Both forms of export work for A (default export, or a named InkPad / PolskiInkPad). If B's createRecognizer needs
 * deps (the SDK calls, the native module, the engine order), they go into `recognizerDeps` below.
 */
import * as PartA from './InkPad';     // part A: the native ink view (merged)
import * as PartB from './recognize-device'; // part B: the recogniser wired to the SDK and ML Kit (merged)

export const InkPad = PartA.default || PartA.InkPad || PartA.PolskiInkPad;
export const isStub = {ink: !!PartA.IS_STUB, recognize: !!PartB.IS_STUB};

export const recognizerDeps = {};
export function makeRecognizer() {
  try { return PartB.recognizer || PartB.createDeviceRecognizer(recognizerDeps); }
  catch (e) {
    /* a recogniser that cannot even be built must not stop the panel: every read then says why */
    const why = String(e && e.message || e);
    return {
      available: async () => ({sdk: false, mlkit: false, order: [], why}),
      recognize: async () => { const err = new Error('No recogniser: ' + why); err.code = 'init'; throw err; },
    };
  }
}
