import type { TargetRefusal } from '../contracts/target';

// The outbound refused a destination (outbound.ts): by this URL check before any connection, or by the lookup of a
// connection whose host name answered a private address. Not a network failure.
export class PolicyRefusal extends Error {
  constructor(readonly refusal: TargetRefusal) {
    super(refusal);
  }
}
