# Reproducing the algorithms, experiments and capacity analysis in Sections 3–5

The [main study](jco/README.md) includes the binary census, matched capacity profiles, exact minimax choices, independent profile checks, sensitivity to ties and off-recipe arrivals, timing experiments for large recipes and service thresholds. Its [comparison results](jco/data/comparison.csv), [minimum-regret packings](jco/data/minimax.csv), [tables](jco/data/evaluation.tex), [gain curves](jco/data/curves.dat) and [service curves](jco/data/service-curves.dat) are included. This directory also contains the four-part supplementary experiment for Section 5 and the historical short-batch and timing results.

All batches are synthetic. Each policy sees the same original positions and recipe. The advance policies must choose their complete blocks before seeing the tray count. A part marked X has zero recipe budget. The scripts require only Node.js and its standard library. The reported run used Node.js 24.13.1 on Windows 11 Pro. See [the run environment](data/machine.json) for the processor and runtime versions.

## Rebuild the current tables and figures

For Table 7, the [advance results](jco/data/advance-results.csv) compare the default four packings, the same four with the best tie for the maximum-score packing, and unrestricted minimax. The [paired results](jco/data/paired-results.csv) give the additional one-part guarantees by recipe size and type count. See the [tie comparisons](jco/README.md#reallocation-ties-and-timing-before-the-tray-count-is-known) for the calculations from individual batches.

Run the following from the project root.

```sh
node experiments/jco/report.mjs experiments/jco/data
node experiments/jco/decisions.mjs experiments/jco/data
node experiments/jco/verify-advance.mjs experiments/jco/data --write
node experiments/jco/compare.mjs experiments/jco/data
node experiments/jco/report-advance.mjs experiments/jco/data
node experiments/jco/census-check.mjs experiments/jco/data
node experiments/jco/frontier-check.mjs experiments/jco/data
node experiments/jco/separators.mjs experiments/jco/data
node experiments/jco/check-scale.mjs experiments/jco/data
node experiments/jco/report-followup.mjs experiments/jco/data
node experiments/report.mjs experiments/data
```

The first ten commands recheck the census, recompute advance decisions and matched separator variants, verify packings and rebuild the study tables using recorded timings. The [follow-up guide](jco/README.md#follow-up-experiments-in-section-4) explains the large-recipe search limit and which exact values remain open. The last command reads the five original CSV files and checks the four-part reference, including the sizing example in Section 5. It writes [the reference table rows](data/tables.tex) and [the original plot data](data/capacity.dat). The manuscript can be built from the supplied results without running Node.js.

The manuscript is supplied separately in `source.zip`. Extract it to its own directory and follow the journal package's `README.md`. The Springer JCO edition uses pdfLaTeX, BibTeX (`bibtex main`) and three more pdfLaTeX passes. The Elsevier C&IE edition uses pdfLaTeX, Biber (`biber main`) and two more pdfLaTeX passes. Both source archives include their vector figures and table rows.

## Repeat the reference experiments in a separate folder

```sh
node experiments/validate.mjs
node experiments/validate-structure.mjs
node experiments/recovery.mjs run
node experiments/timing.mjs run
node experiments/report.mjs run
```

The last three commands use the given output directory, which defaults to `run`. They leave the reported measurements in `experiments/data` untouched. A repeat of the recovery experiment should reproduce all four recovery CSV files. Wall times will vary. Run timing separately from other CPU-intensive work. To update the paper after a new run, check the numerical statements in the prose and the machine description as well as the generated table rows.

## Verifying the structural results

[The structural checks](validate-structure.mjs) implement the short-recipe cover in Algorithm 1, the minimum-capacity scan in Algorithm 4 and the linear-space reconstruction in Algorithm 5. They use the general solver's capacity profile as a reference and check the returned intervals for feasibility. Running `node experiments/validate-structure.mjs` writes no files.

The test set contains every string of length zero through five over ABCDX for ten recipes, seven targeted cases and 1,500 pseudorandom instances generated from seed 412197. This gives 40,567 batch–recipe pairs. The script checks 40,567 minimum capacities, 272,718 reconstructed plans and 239,781 plans for recipes of up to four parts. The plan counts include repeated capacities on a batch. These checks are separate from the timing measurements.

## Solvers and comparisons in the reference experiments

[The timed solvers](solvers.mjs) implement Algorithms 2 and 3 and their fixed-packing counterparts on byte arrays. Plans list zero-based inclusive endpoints. The greedy baseline fixes the earliest-finishing complete blocks and still optimizes the allocation of the full tray budget across all free runs. The jumps in the prefix count F identify the ends of the fixed blocks. For each covered position the program empties the partial interval window. In free runs the previous jump is the boundary after the last fixed kit. Forcing those positions to be skipped in the residual dynamic program prevents any partial from crossing a complete block.

The default solver constructs a plan. The coverage experiment records the final entry in each row to obtain all tray limits in one pass, with two value rows and a deque. It cross-checks the one-tray scan and reconstructs plans at 750 trays in the conveyor study. The timed solver includes reconstruction in every call. A predecessor code of 0 skips a part, 1 ends a complete kit and a code of d + 1 ends a partial of length d. All timed recipes fit in one byte per predecessor. That table accounts for n times q bytes in the multi-tray runs, excluding other arrays, output intervals and JavaScript overhead.

[The checks](validate.mjs) enumerate every disjoint selection, including the empty plan. The second tally restricts solutions to the earliest-finish packing. The enumeration covers 87,381 batches for AABC and 3,906 for each of six other recipes. This gives 110,817 batch–recipe pairs or 443,268 paired policy comparisons for capacities 0 through 3. Another check uses a suffix dynamic program with explicit lengths and a lexicographic objective on 1,000 seeded random pairs. The independent programs check the optimized values. The plan checks verify classifications, counts, disjointness, endpoints and capacity.

For Section 5.4, the same checks compare the coverage increase from one more tray with the stated bounds. They find the first capacity that attains each coverage value and verify the minimum occupied-tray formula. They also reconstruct a plan at the smallest capacity that achieves the final tested coverage and count its occupied trays. The optional tie-break leaves the original timing protocol unchanged.

## Reference inputs and measurements

[The generators](inputs.mjs) use explicit 32-bit integer arithmetic and Fisher–Yates shuffling. [The recovery experiment](recovery.mjs) assigns a separate integer seed to each batch. The grouped, local and global orders within a replicate share one inventory. Capacities on one batch are repeated measurements of that batch.

| File | Unit and fields |
| --- | --- |
| [conveyor.csv](data/conveyor.csv) | One row per seed, order and saved capacity. There are 100 seeds starting at 20261218, three orders, and 62 capacities including 0, 1 and multiples of 25 through 1500. K is the number of complete kits, u counts usable parts outside them, greedy and joint are partial coverage, bound is the inventory bound, and gain is joint minus greedy. |
| [slots.csv](data/slots.csv) | First integer capacity attaining u for each policy, found using every row up to u before subsampling the curves. The grouped control has u = 0 and needs no trays. |
| [directions.csv](data/directions.csv) | At q = 750, earliest and latest give the optimized partial coverages after fixing complete kits from the left or right. The last column measures the gain over the better feasible plan of the two. |
| [short.csv](data/short.csv) | One row per short batch, with g1 and j1 for a single tray and greedy and joint for q = n/8. The 24,000 seeds start at 30000000, with recipe outermost, length next and trial innermost. |
| [timing.csv](data/timing.csv) | One measured pair per length, capacity and seed. The `first` column records the policy timed first. Elapsed times are in nanoseconds. Each of the 17 settings has 11 timed replicates. |

## Supplementary four-part experiment

Each of 100 batches contains 1,000 copies of AABC and 100 off-recipe parts. The grouped order yields all 1,000 complete kits. The local and global shuffles yield means of 495.92 and 395.58 complete kits. The table reports mean partial coverage at each capacity and is reproduced by the RecoveryRows block in [tables.tex](data/tables.tex). The bound gap is the mean inventory upper bound less joint coverage.

| Shuffle | Trays | Earliest | Joint | Gain ± SD | Bound gap | Sorting reduction (%) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Local | 250 | 750.00 | 750.00 | 0.00 ± 0.00 | 0.00 | 0.00 |
| Local | 500 | 1363.35 | 1394.56 | 31.21 ± 5.63 | 105.44 | 4.14 |
| Local | 750 | 1756.83 | 1794.98 | 38.15 ± 5.87 | 221.34 | 10.61 |
| Local | 1000 | 2000.55 | 2013.90 | 13.35 ± 15.07 | 2.42 | 11.53 |
| Local | 1250 | 2016.32 | 2016.32 | 0.00 ± 0.00 | 0.00 | 0.00 |
| Local | 1500 | 2016.32 | 2016.32 | 0.00 ± 0.00 | 0.00 | 0.00 |
| Global | 250 | 750.00 | 750.00 | 0.00 ± 0.00 | 0.00 | 0.00 |
| Global | 500 | 1416.94 | 1441.06 | 24.12 ± 5.58 | 58.94 | 2.19 |
| Global | 750 | 1914.80 | 1940.12 | 25.32 ± 6.09 | 309.88 | 4.20 |
| Global | 1000 | 2184.23 | 2214.95 | 30.72 ± 4.79 | 202.73 | 9.21 |
| Global | 1250 | 2413.24 | 2417.26 | 4.02 ± 8.66 | 0.42 | 3.85 |
| Global | 1500 | 2417.68 | 2417.68 | 0.00 ± 0.00 | 0.00 | 0.00 |

The four-part reference table uses the sample standard deviation of within-batch gains. The sorting reduction is 100 times the sum of gains divided by the sum of n minus 4K minus greedy coverage. The denominator includes every off-recipe part. The archived short-batch summary gives the percentage of strict improvements among 2,000 batches per cell. Timing quartiles use linear interpolation at fractional zero-based rank p times (N minus 1) in an ordered sample of size N.

For the archived four-part sizing results the unit is one batch. Full recovery means that all usable parts enter complete or partial kits. The 100 off-recipe parts still go to secondary sorting. For each shuffle and policy, sort the 100 capacity requirements in [slots.csv](data/slots.csv) in ascending order. For a target of at least k fully recovered batches, take the kth entry, counting from 1, without interpolation. The script checks that this number of trays meets the target and that one fewer misses it. It also cross-checks recovery at 1,000 trays against the per-batch coverage in [conveyor.csv](data/conveyor.csv). The reported saving is the difference between the two policy thresholds for the same target. These are descriptive thresholds for the simulated sample.

[The timing protocol](timing.mjs) exercises both single-tray and multi-tray code paths before three warm-up rounds. In each measured round it shuffles the test settings and alternates the first policy between rounds. Each main timing batch is a permutation of n/4 AABC copies, shared across capacities at that length. The additional 4,100-arrival setting uses the global conveyor order with 100 off-recipe parts and 750 trays. Measured seeds are 40000000 + 100n + r for r from 0 through 10. The high-resolution timer covers the call that returns the plan. It excludes input generation, correctness checks and file output. These are offline solver measurements on one machine.
