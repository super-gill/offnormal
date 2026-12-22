export const percent = (frac: number, decimals = 0): string => (frac * 100).toFixed(decimals);

export const megapascals = (pressurePa: number): string => (pressurePa / 1e6).toFixed(2);
