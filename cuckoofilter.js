/**
 * Cuckoo Filter implementation.
 *
 * A Cuckoo filter is a space-efficient probabilistic data structure for
 * approximate set membership testing. It supports adding, lookup, and
 * deletion of elements. Uses cuckoo hashing with fingerprints stored
 * in a bucket table.
 *
 * Reference: "Cuckoo Filter: Practically Better Than Bloom" (Fan et al., 2014)
 */
class CuckooFilter {
  /**
   * @param {number} capacity - total number of entries (rounded up to fit buckets)
   * @param {number} bucketSize - number of fingerprint slots per bucket (default 4)
   * @param {number} fingerprintSize - fingerprint size in bits (default 8)
   * @param {number} maxKicks - max relocations during insert before failure (default 500)
   */
  constructor(capacity, bucketSize = 4, fingerprintSize = 8, maxKicks = 500) {
    this.bucketSize = bucketSize;
    this.fingerprintSize = fingerprintSize;
    this.maxKicks = maxKicks;
    // Number of buckets (power of 2 for fast modulo)
    this.numBuckets = CuckooFilter._nextPow2(Math.ceil(capacity / bucketSize));
    // 2D array: buckets[i] is an array of fingerprints
    this.buckets = new Array(this.numBuckets);
    for (let i = 0; i < this.numBuckets; i++) {
      this.buckets[i] = [];
    }
    this.count = 0;
  }

  static _nextPow2(v) {
    let p = 1;
    while (p < v) p <<= 1;
    return Math.max(p, 1);
  }

  /**
   * FNV-1a hash returning a 32-bit unsigned integer.
   */
  static _fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  /**
   * Compute a fingerprint for a value (non-zero).
   */
  _fingerprint(value) {
    const h = CuckooFilter._fnv1a('fp:' + String(value));
    const mask = (1 << this.fingerprintSize) - 1;
    // Ensure fingerprint is never zero
    return (h & mask) || 1;
  }

  /**
   * Primary bucket index for a value.
   */
  _indexHash(value) {
    return CuckooFilter._fnv1a(String(value)) & (this.numBuckets - 1);
  }

  /**
   * Alternate bucket index given a bucket index and fingerprint.
   * altIndex = index XOR hash(fingerprint)
   */
  _altIndex(index, fingerprint) {
    const h = CuckooFilter._fnv1a(String(fingerprint));
    return (index ^ h) & (this.numBuckets - 1);
  }

  /**
   * Insert an element.
   * @returns {boolean} true if inserted, false if filter is full.
   */
  add(value) {
    const fp = this._fingerprint(value);
    const i1 = this._indexHash(value);
    const i2 = this._altIndex(i1, fp);

    // Try primary bucket
    if (this.buckets[i1].length < this.bucketSize) {
      this.buckets[i1].push(fp);
      this.count++;
      return true;
    }
    // Try alternate bucket
    if (this.buckets[i2].length < this.bucketSize) {
      this.buckets[i2].push(fp);
      this.count++;
      return true;
    }

    // Must relocate existing items (cuckoo eviction)
    let idx = Math.random() < 0.5 ? i1 : i2;
    let curFp = fp;
    for (let n = 0; n < this.maxKicks; n++) {
      // Pick a random entry in the bucket to evict
      const evictIdx = Math.floor(Math.random() * this.bucketSize);
      const evictedFp = this.buckets[idx][evictIdx];
      this.buckets[idx][evictIdx] = curFp;
      curFp = evictedFp;
      idx = this._altIndex(idx, curFp);
      if (this.buckets[idx].length < this.bucketSize) {
        this.buckets[idx].push(curFp);
        this.count++;
        return true;
      }
    }
    // Filter is considered full
    return false;
  }

  /**
   * Lookup whether a value might be in the filter.
   * @returns {boolean}
   */
  lookup(value) {
    const fp = this._fingerprint(value);
    const i1 = this._indexHash(value);
    const i2 = this._altIndex(i1, fp);
    return this.buckets[i1].includes(fp) || this.buckets[i2].includes(fp);
  }

  /**
   * Delete an element from the filter.
   * @returns {boolean} true if deleted, false if not found.
   */
  delete(value) {
    const fp = this._fingerprint(value);
    const i1 = this._indexHash(value);
    const i2 = this._altIndex(i1, fp);

    let pos = this.buckets[i1].indexOf(fp);
    if (pos !== -1) {
      this.buckets[i1].splice(pos, 1);
      this.count--;
      return true;
    }
    pos = this.buckets[i2].indexOf(fp);
    if (pos !== -1) {
      this.buckets[i2].splice(pos, 1);
      this.count--;
      return true;
    }
    return false;
  }

  /**
   * Estimate memory usage in bytes.
   */
  memoryUsage() {
    // Each fingerprint is stored as a JS number (~8 bytes) in an array
    // Each bucket array has overhead; entries are fingerprintSize bits but stored as numbers
    const bitsPerFp = this.fingerprintSize;
    const totalFpSlots = this.numBuckets * this.bucketSize;
    // Effective bit usage
    const effectiveBytes = Math.ceil((totalFpSlots * bitsPerFp) / 8);
    // JS overhead: array objects, pointers, etc.
    const jsOverhead = this.numBuckets * 64 + 128;
    return effectiveBytes + jsOverhead;
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = CuckooFilter;
}
