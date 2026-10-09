/**
 * Currency conversion and formatting utilities.
 * Exchange rate is configurable via VITE_USD_TO_INR_RATE env variable.
 */

export const USD_TO_INR = Number(import.meta.env.VITE_USD_TO_INR_RATE) || 83;

export const MIN_ORDER_INR = Number(import.meta.env.VITE_MIN_ORDER_INR) || 100;

/**
 * Convert USD to INR, rounded to whole rupees.
 */
export function usdToInr(usd) {
  return Math.round(usd * USD_TO_INR);
}

/**
 * Exact (unrounded) USD to INR conversion for precise calculations.
 */
export function usdToInrExact(usd) {
  return usd * USD_TO_INR;
}

/**
 * Format a number as Indian Rupees.
 */
export function formatINR(value) {
  const num = typeof value === 'number' ? value : Number(value) || 0;
  return `\u20B9${Math.round(num).toLocaleString('en-IN')}`;
}

/**
 * Format a number as INR with decimal places.
 */
export function formatINRPrecise(value, decimals = 2) {
  const num = typeof value === 'number' ? value : Number(value) || 0;
  return `\u20B9${num.toLocaleString('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}
