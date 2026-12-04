'use strict';
const crypto = require('crypto');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const DAY = 24 * 60 * 60 * 1000;

// Strips control and invisible characters, squeezes spaces and limits the length.
function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, max).join('');
}

// A whole number inside a range, or an error.
function whole(value, min, max, what = 'number') {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new HttpError(400, `The ${what} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

// A uniform number in [0, 1) from the operating system's secure generator.
const random = () => crypto.randomInt(0, 2 ** 48 - 1) / (2 ** 48 - 1);

const newId = () => crypto.randomBytes(6).toString('hex');
const dayKey = (time = Date.now()) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

module.exports = { HttpError, DAY, cleanText, whole, random, newId, dayKey };
