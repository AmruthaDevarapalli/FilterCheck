/**
 * Bloom Filter implementation.
 *
 * A Bloom filter is a space-efficient probabilistic data structure that tests
 * whether an element is a member of a set. False positives are possible,
 * but false negatives are not.
 */
class BloomFilter {
  /**
   * @param {number} expectedElements - expected number of elements to insert
   * @param {number} falsePositiveRate - desired false-positive probability (0-1)
   */
  constructor(expectedElements, falsePositiveRate = 0.01) {
    // Optimal bit array size: m = -(n * ln(p)) / (ln2)^2
    this.size = Math.ceil(
      -(expectedElements * Math.log(falsePositiveRate)) / (Math.LN2 * Math.LN2)
    );
    // Optimal number of hash functions: k = (m/n) * ln2
    this.numHashes = Math.max(1, Math.round((this.size / expectedElements) * Math.LN2));
    // Use a typed array for the bit vector (1 bit per byte for simplicity)
    this.bits = new Uint8Array(this.size);
    this.insertedCount = 0;
  }

  /**
   * Simple hash function using FNV-1a style mixing with a seed.
   */
  _hash(value, seed) {
    const str = String(value);
    let h = seed ^ 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    // Ensure positive and within bounds
    return ((h >>> 0) % this.size);
  }

  /**
   * Insert an element into the Bloom filter.
   */
  add(value) {
    for (let i = 0; i < this.numHashes; i++) {
      const idx = this._hash(value, i * 0x9e3779b9);
      this.bits[idx] = 1;
    }
    this.insertedCount++;
  }

  /**
   * Test whether an element might be in the set.
   * @returns {boolean} true if possibly in set, false if definitely not.
   */
  lookup(value) {
    for (let i = 0; i < this.numHashes; i++) {
      const idx = this._hash(value, i * 0x9e3779b9);
      if (this.bits[idx] === 0) return false;
    }
    return true;
  }

  /**
   * Estimate memory usage in bytes.
   */
  memoryUsage() {
    // Uint8Array uses 1 byte per element + small overhead
    return this.bits.byteLength + 64; // 64 bytes overhead estimate
  }
}

// Export for both module and browser contexts
if (typeof module !== 'undefined' && module.exports) {
  module.exports = BloomFilter;
}
