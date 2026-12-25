/** A picture or voice in public/, with a hash of all of them (next.config.ts): phones keep these for a week, so a changed one needs a new address. */
export const pub = (path: string) => `${path}?v=${process.env.NEXT_PUBLIC_ART ?? "0"}`;
