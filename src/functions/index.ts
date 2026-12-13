// Importing a pack registers its functions as a side effect.
import "./math.js";
import "./stats.js";
import "./logical.js";
import "./text.js";
import "./lookup.js";
import "./xlookup.js";
import "./info.js";
import "./financial.js";
import "./date.js";
import "./amortisation.js";
import "./bonds.js";
import "./arrays.js";
import "./shaping.js";
import "./dynamic.js";
import "./matrix.js";
import "./regression.js";
import "./distributions.js";
import "./inference.js";

export * from "./registry.js";
export { solveRate } from "./solver.js";
export type { SolveOptions } from "./solver.js";
export type { LoanTerms } from "./amortisation.js";
export { setClock } from "./date.js";
export type { Clock } from "./date.js";
