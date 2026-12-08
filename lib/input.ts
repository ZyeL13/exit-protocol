export const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const validMint = (address: string) => MINT_PATTERN.test(address);
export const tokenText = (value: string) => value.slice(0, 100);
