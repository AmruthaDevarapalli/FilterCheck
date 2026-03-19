# Filter Check

Filter Check is a benchmark tool to compare three research paper based probablistic data structures -
1. Bloom Filter ([paper link](https://gist.github.com/arnab-ray/e6312f6928acd2663c80307df5427774))
2. Cuckoo Filter ([paper link](https://drops.dagstuhl.de/entities/document/10.4230/LIPIcs.SWAT.2016.8))
3. Adaptive Cuckoo Filter ([paper link](https://arxiv.org/abs/2105.10622))

This is a static HTML/JS based webpage where you can run the benchmark tool. The data structures have been implemented in JS.

# Observations

- Cuckoo filter and Adaptive Cuckoo filter win when capacity is limited -

![alt text](assets/obs1.png)

- Adaptive Cuckoo Filter wins when workload is repetitive (the 2nd button was clicked here) -

![alt text](assets/obs2.png)

- Bloom filter wins when capacity is oversized.

![alt text](assets/obs3.png)