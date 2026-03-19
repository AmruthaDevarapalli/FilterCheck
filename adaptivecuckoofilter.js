/**
 * Adaptive Cuckoo Filter implementation.
 *
 * An extension of the Cuckoo Filter that adapts to false positives by
 * expanding the fingerprint of elements that cause false positives.
 * When a false positive is detected (via a negative feedback signal),
 * the filter replaces the short fingerprint with a longer one to reduce
 * the probability of the same false positive occurring again.
 *
 * Reference: "Adaptive Cuckoo Filters" (Mitzenmacher et al.)
 */
class AdaptiveCuckooFilter {
  /**
   * @param {number} capacity - total number of entries
   * @param {number} bucketSize - slots per bucket (default 4)
   * @param {number} initialFingerprintSize - initial fingerprint bits (default 8)
   * @param {number} maxFingerprintSize - max fingerprint bits after adaptation (default 16)
   * @param {number} maxKicks - max evictions during insert (default 500)
   */
  constructor(
    capacity,
    bucketSize = 4,
    initialFingerprintSize = 8,
    maxFingerprintSize = 16,
    maxKicks = 500
  ) {
    this.bucketSize = bucketSize;
    this.initialFingerprintSize = initialFingerprintSize;
    this.maxFingerprintSize = maxFingerprintSize;
    this.maxKicks = maxKicks;
    this.numBuckets = AdaptiveCuckooFilter._nextPow2(Math.ceil(capacity / bucketSize));

    // Each bucket entry stores { fp, fpSize }
    this.buckets = new Array(this.numBuckets);
    for (let i = 0; i < this.numBuckets; i++) {
      this.buckets[i] = [];
    }
    this.count = 0;
    // Track adaptation count for stats
    this.adaptationCount = 0;
  }

  static _nextPow2(v) {
    let p = 1;
    while (p < v) p <<= 1;
    return Math.max(p, 1);
  }

  static _fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  /**
   * Generate a large hash (two 32-bit halves) for a value, giving enough
   * bits for fingerprint expansion.
   */
  static _fullHash(value) {
    const s = String(value);
    const h1 = AdaptiveCuckooFilter._fnv1a('fp1:' + s);
    const h2 = AdaptiveCuckooFilter._fnv1a('fp2:' + s);
    // Combine into a single large number (up to 32 bits is sufficient for our use)
    return { h1, h2 };
  }

  /**
   * Compute fingerprint at a given bit-size.
   */
  _fingerprint(value, fpSize) {
    const { h1, h2 } = AdaptiveCuckooFilter._fullHash(value);
    // Combine hashes and mask to fpSize bits
    const combined = (h1 ^ (h2 >>> (32 - fpSize)));
    const mask = (1 << fpSize) - 1;
    return (combined & mask) || 1; // never zero
  }

  /**
   * Primary bucket index.
   */
  _indexHash(value) {
    return AdaptiveCuckooFilter._fnv1a(String(value)) & (this.numBuckets - 1);
  }

  /**
   * Alternate index using partial-key cuckoo hashing.
   * Must work with any fingerprint value.
   */
  _altIndex(index, fp) {
    const h = AdaptiveCuckooFilter._fnv1a(String(fp));
    return (index ^ h) & (this.numBuckets - 1);
  }

  /**
   * Insert a value into the filter.
   * @returns {boolean} true if successfully inserted.
   */
  add(value) {
    const fpSize = this.initialFingerprintSize;
    const fp = this._fingerprint(value, fpSize);
    const i1 = this._indexHash(value);
    const i2 = this._altIndex(i1, fp);

    if (this.buckets[i1].length < this.bucketSize) {
      this.buckets[i1].push({ fp, fpSize });
      this.count++;
      return true;
    }
    if (this.buckets[i2].length < this.bucketSize) {
      this.buckets[i2].push({ fp, fpSize });
      this.count++;
      return true;
    }

    // Cuckoo eviction
    let idx = Math.random() < 0.5 ? i1 : i2;
    let curEntry = { fp, fpSize };

    for (let n = 0; n < this.maxKicks; n++) {
      const evictIdx = Math.floor(Math.random() * this.bucketSize);
      const evicted = this.buckets[idx][evictIdx];
      this.buckets[idx][evictIdx] = curEntry;
      curEntry = evicted;
      idx = this._altIndex(idx, curEntry.fp);
      if (this.buckets[idx].length < this.bucketSize) {
        this.buckets[idx].push(curEntry);
        this.count++;
        return true;
      }
    }
    return false;
  }

  /**
   * Lookup a value - checks if the fingerprint at any stored size matches.
   * @returns {boolean}
   */
  lookup(value) {
    const i1 = this._indexHash(value);
    // Check all fingerprint sizes that might be stored
    // For each entry in bucket, compute fp of value at that entry's fpSize and compare
    for (const entry of this.buckets[i1]) {
      const fp = this._fingerprint(value, entry.fpSize);
      if (entry.fp === fp) return true;
    }
    // Check alternate bucket for each possible fingerprint size
    // We need to check all potential alternate indices
    const checked = new Set();
    checked.add(i1);
    // Compute alt index for each possible fingerprint size
    for (let fpSize = this.initialFingerprintSize; fpSize <= this.maxFingerprintSize; fpSize++) {
      const fp = this._fingerprint(value, fpSize);
      const i2 = this._altIndex(i1, fp);
      if (!checked.has(i2)) {
        checked.add(i2);
        for (const entry of this.buckets[i2]) {
          if (entry.fpSize === fpSize && entry.fp === fp) return true;
        }
      }
    }
    return false;
  }

  /**
   * Adapt/strengthen a fingerprint after a false positive is detected.
   * Given a value that was a false positive, find the offending entry
   * and increase its fingerprint size so it no longer matches.
   *
   * @param {*} falsePositiveValue - the value that caused a false positive
   * @returns {boolean} true if adaptation was successful
   */
  adaptFalsePositive(falsePositiveValue) {
    const i1 = this._indexHash(falsePositiveValue);

    // Try to find and adapt in primary bucket
    if (this._tryAdaptInBucket(i1, falsePositiveValue)) return true;

    // Try alternate buckets for each fp size
    for (let fpSize = this.initialFingerprintSize; fpSize <= this.maxFingerprintSize; fpSize++) {
      const fp = this._fingerprint(falsePositiveValue, fpSize);
      const i2 = this._altIndex(i1, fp);
      if (i2 !== i1 && this._tryAdaptInBucket(i2, falsePositiveValue)) return true;
    }
    return false;
  }

  _tryAdaptInBucket(bucketIdx, falsePositiveValue) {
    const bucket = this.buckets[bucketIdx];
    for (let j = 0; j < bucket.length; j++) {
      const entry = bucket[j];
      const fp = this._fingerprint(falsePositiveValue, entry.fpSize);
      if (entry.fp === fp && entry.fpSize < this.maxFingerprintSize) {
        // Increase fingerprint size
        const newFpSize = Math.min(entry.fpSize + 4, this.maxFingerprintSize);
        // Recompute the fingerprint for the ORIGINAL element at the new size.
        // Since we don't know the original value, we extend using the existing fp
        // In practice, we generate a new, longer fingerprint from the existing data.
        // We use a secondary hash derived from the old fingerprint and bucket index.
        const extHash = AdaptiveCuckooFilter._fnv1a('ext:' + entry.fp + ':' + bucketIdx + ':' + j);
        const newMask = (1 << newFpSize) - 1;
        const newFp = (extHash & newMask) || 1;
        bucket[j] = { fp: newFp, fpSize: newFpSize };
        this.adaptationCount++;
        return true;
      }
    }
    return false;
  }

  /**
   * Estimate memory usage in bytes.
   */
  memoryUsage() {
    let totalBits = 0;
    let entryCount = 0;
    for (let i = 0; i < this.numBuckets; i++) {
      for (const entry of this.buckets[i]) {
        totalBits += entry.fpSize;
        entryCount++;
      }
    }
    // Account for empty slots at initialFingerprintSize
    const emptySlots = this.numBuckets * this.bucketSize - entryCount;
    totalBits += emptySlots * this.initialFingerprintSize;
    const effectiveBytes = Math.ceil(totalBits / 8);
    // JS overhead
    const jsOverhead = this.numBuckets * 64 + entryCount * 32 + 128;
    return effectiveBytes + jsOverhead;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = AdaptiveCuckooFilter;
}
