type Keys<T> = T extends unknown ? keyof T : never;

// What a plugin is handed is written by hand, so a field the app's concept gains is closed until someone writes it. A
// ledger sits beside each such projection and names every field of the concept: true when the projection hands it (under
// whatever name), or the reason it is withheld. A new field fails the type check here until one of the two is decided.
export type Ledger<T> = { readonly [K in Keys<T>]-?: true | string };
