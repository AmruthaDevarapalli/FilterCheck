/* ── Benchmark Application Logic ── */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);

  // ── Chart setup ──
  const COLORS = {
    bloom:    { line: '#5b7ff7', fill: 'rgba(91,127,247,.12)' },
    cuckoo:  { line: '#f7a35b', fill: 'rgba(247,163,91,.12)' },
    adaptive:{ line: '#5bf7a3', fill: 'rgba(91,247,163,.12)' },
  };

  function makeDataset(label, color) {
    return {
      label,
      data: [],
      borderColor: color.line,
      backgroundColor: color.fill,
      borderWidth: 2,
      pointRadius: 0,
      tension: 0.3,
      fill: false,
    };
  }

  const chartDefaults = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { labels: { color: '#c0c4d8', font: { size: 12 } } },
    },
    scales: {
      x: {
        title: { display: true, text: 'Test Samples Processed', color: '#8a8fa8' },
        ticks: { color: '#6b6f88', maxTicksLimit: 12 },
        grid: { color: 'rgba(255,255,255,.04)' },
      },
      y: {
        ticks: { color: '#6b6f88' },
        grid: { color: 'rgba(255,255,255,.04)' },
      },
    },
  };

  const fprChart = new Chart($('fprChart'), {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        makeDataset('Bloom Filter', COLORS.bloom),
        makeDataset('Cuckoo Filter', COLORS.cuckoo),
        makeDataset('Adaptive Cuckoo Filter', COLORS.adaptive),
      ],
    },
    options: {
      ...chartDefaults,
      scales: {
        ...chartDefaults.scales,
        y: {
          ...chartDefaults.scales.y,
          title: { display: true, text: 'False Positive Rate (%)', color: '#8a8fa8' },
          beginAtZero: true,
        },
      },
    },
  });

  const memChart = new Chart($('memChart'), {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        makeDataset('Bloom Filter', COLORS.bloom),
        makeDataset('Cuckoo Filter', COLORS.cuckoo),
        makeDataset('Adaptive Cuckoo Filter', COLORS.adaptive),
      ],
    },
    options: {
      ...chartDefaults,
      scales: {
        ...chartDefaults.scales,
        y: {
          ...chartDefaults.scales.y,
          title: { display: true, text: 'Memory (bytes)', color: '#8a8fa8' },
          beginAtZero: true,
        },
      },
    },
  });

  // ── Helpers ──
  function randInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  function generateRandomArray(min, max, size) {
    const arr = new Array(size);
    for (let i = 0; i < size; i++) arr[i] = randInt(min, max);
    return arr;
  }

  function generateRepetitiveArray(min, max, size) {
    const arr = [];
    while (arr.length < size) {
      const val = randInt(min, max);
      const repeats = randInt(2, 10);
      for (let r = 0; r < repeats && arr.length < size; r++) {
        arr.push(val);
      }
    }
    return arr;
  }

  // ── Benchmark runner ──
  async function runBenchmark(repetitive) {
    const minVal    = parseInt($('minVal').value, 10);
    const maxVal    = parseInt($('maxVal').value, 10);
    const initSize  = parseInt($('initSize').value, 10);
    const testSize  = parseInt($('testSize').value, 10);
    const filterCap = parseInt($('filterCap').value, 10);

    if (isNaN(minVal) || isNaN(maxVal) || isNaN(initSize) || isNaN(testSize) || isNaN(filterCap)) {
      $('status').textContent = 'Please fill in all fields with valid integers.';
      return;
    }
    if (minVal >= maxVal) {
      $('status').textContent = 'Min value must be less than Max value.';
      return;
    }
    if (initSize < 1 || testSize < 1 || filterCap < 1) {
      $('status').textContent = 'Sample sizes and filter capacity must be at least 1.';
      return;
    }

    const btnR = $('runRandomBtn');
    const btnP = $('runRepeatBtn');
    btnR.disabled = true;
    btnP.disabled = true;
    $('status').textContent = 'Generating initial data…';

    // Yield to the browser so the UI updates
    await sleep(20);

    // 1. Generate initial data set
    const initData = generateRandomArray(minVal, maxVal, initSize);
    const initSet  = new Set(initData); // ground truth

    $('status').textContent = 'Creating filters…';
    await sleep(10);

    // 2. Create filters
    const bloom    = new BloomFilter(filterCap, 0.01);
    const cuckoo   = new CuckooFilter(filterCap, 4, 8, 500);
    const adaptive = new AdaptiveCuckooFilter(filterCap, 4, 8, 16, 500);

    // Insert initial data
    for (let i = 0; i < initData.length; i++) {
      bloom.add(initData[i]);
      cuckoo.add(initData[i]);
      adaptive.add(initData[i]);
    }

    $('status').textContent = 'Generating test data…';
    await sleep(10);

    // 3. Generate test data
    const testData = repetitive
      ? generateRepetitiveArray(minVal, maxVal, testSize)
      : generateRandomArray(minVal, maxVal, testSize);

    // 4. Clear charts
    resetChart(fprChart, testSize);
    resetChart(memChart, testSize);

    $('status').textContent = 'Running benchmark…';
    await sleep(10);

    // 5. Run lookup tests in batches, charting as we go
    let fpBloom = 0, fpCuckoo = 0, fpAdaptive = 0;
    let negBloom = 0, negCuckoo = 0, negAdaptive = 0;

    // Decide how many data-points to plot (cap at ~500 for perf)
    const maxPoints = Math.min(testSize, 500);
    const stride    = Math.max(1, Math.floor(testSize / maxPoints));

    for (let i = 0; i < testSize; i++) {
      const val    = testData[i];
      const actual = initSet.has(val);

      const bRes = bloom.lookup(val);
      const cRes = cuckoo.lookup(val);
      const aRes = adaptive.lookup(val);

      if (!actual) {
        negBloom++;
        negCuckoo++;
        negAdaptive++;
        if (bRes) fpBloom++;
        if (cRes) fpCuckoo++;
        if (aRes) {
          fpAdaptive++;
          // Adapt: provide negative feedback to the adaptive filter
          adaptive.adaptFalsePositive(val);
        }
      }

      // Record a data-point at every 'stride' interval and at the end
      if (i % stride === 0 || i === testSize - 1) {
        const idx = fprChart.data.labels.length;
        fprChart.data.labels.push(i + 1);
        memChart.data.labels.push(i + 1);

        const fprB = negBloom    > 0 ? (fpBloom    / negBloom)    * 100 : 0;
        const fprC = negCuckoo   > 0 ? (fpCuckoo   / negCuckoo)  * 100 : 0;
        const fprA = negAdaptive > 0 ? (fpAdaptive  / negAdaptive)* 100 : 0;

        fprChart.data.datasets[0].data.push(fprB);
        fprChart.data.datasets[1].data.push(fprC);
        fprChart.data.datasets[2].data.push(fprA);

        memChart.data.datasets[0].data.push(bloom.memoryUsage());
        memChart.data.datasets[1].data.push(cuckoo.memoryUsage());
        memChart.data.datasets[2].data.push(adaptive.memoryUsage());
      }

      // Yield every 2000 iterations to keep UI responsive
      if (i % 2000 === 0 && i > 0) {
        fprChart.update('none');
        memChart.update('none');
        $('status').textContent = `Testing… ${i + 1} / ${testSize}`;
        await sleep(0);
      }
    }

    fprChart.update();
    memChart.update();

    $('status').textContent =
      `Done — ${testSize} tests complete. ` +
      `FP rates: Bloom ${(negBloom ? (fpBloom/negBloom)*100 : 0).toFixed(2)}%, ` +
      `Cuckoo ${(negCuckoo ? (fpCuckoo/negCuckoo)*100 : 0).toFixed(2)}%, ` +
      `Adaptive ${(negAdaptive ? (fpAdaptive/negAdaptive)*100 : 0).toFixed(2)}%`;

    btnR.disabled = false;
    btnP.disabled = false;
  }

  function resetChart(chart) {
    chart.data.labels = [];
    chart.data.datasets.forEach((ds) => (ds.data = []));
    chart.update('none');
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  // ── Wire up ──
  $('runRandomBtn').addEventListener('click', () => runBenchmark(false));
  $('runRepeatBtn').addEventListener('click', () => runBenchmark(true));
})();
