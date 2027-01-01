# Statistical methods • StatLens Core web 2.0, engine 1

## Eligibility and denominators

The source contains every accepted logical record in original order. Explicit exclusions and all row filters form one excluded set. Each variable uses its own valid observations among the remaining (considered) rows. Invalid values take precedence over missing values for pairs. A pair must have two valid numbers. A missing grouping value is kept as a separate group. Potential outliers are included. Percent of valid uses only valid observations, percent of considered uses all remaining records.

For categories we count exact post-preparation strings. Each row contains its frequency, 100 × frequency / valid count and 100 × frequency / considered count. We sort by descending frequency, breaking ties by UTF-16 code unit order for consistency across locales. The summary and CSV retain every category even if the bar chart shows only the first 12. Missing and invalid grouping keys occupy separate groups. Display labels receive suffixes when a real category already uses the same text.

## Estimators

Empty numeric series have no defined location or spread. For n ≥ 1 the sum is Σxᵢ, the arithmetic mean is Σxᵢ/n and the range is maximum minus minimum. Variance is the centered sum of squares divided by n − 1 (sample, n ≥ 2) or n (population, n ≥ 1). Standard deviations are the corresponding square roots. Each group uses these same definitions. The engine records an unavailable measure as a null value with a separate reason.

Sorted, zero-indexed quantiles use Hyndman–Fan type 7. For 0 ≤ p ≤ 1 take h = (n − 1)p and interpolate with weight h − floor(h) from x[floor(h)] to x[ceil(h)]. Median is p = .5, quartiles .25 and .75. IQR = Q3 − Q1. MAD is the unscaled median absolute deviation from the median. Modes retain all repeated ties at maximum frequency, without rounding. Unique values have no repeated mode.

For centered moments mᵣ = Σ(xᵢ − mean)ʳ / n and positive variance, adjusted Fisher–Pearson skewness is √(n(n−1))/(n−2) × m₃/m₂^1.5 for n ≥ 3. Bias-corrected Fisher excess kurtosis is (n−1)/((n−2)(n−3)) × ((n+1)(m₄/m₂² − 3) + 6) for n ≥ 4. Neither statistic establishes normality. Pearson r is the centered cross-product divided by the square root of the product of centered sums of squares for at least two complete pairs with variation in both columns. No inferential or causal claims are made.

## Charts

Whiskers are observed extremes inside the inclusive fences Q1 − 1.5 IQR and Q3 + 1.5 IQR. Points strictly outside are flagged, even with zero IQR. Repeated outlying observations are counted individually. An ECDF step at x has height count(X ≤ x) / n, so ties produce a single jump. The scatter plot displays at most 2,500 pairs, taking zero-based indices floor(i × pair count / 2,500) in source order when necessary. Pearson r always uses the full set of eligible pairs.

For an automatic histogram with n ≥ 4 the Freedman–Diaconis target width is 2 IQR / ∛n. The requested bin count is the ceiling of the observed range divided by that width. For n < 4, a zero or unusable width, or an unrepresentable range, the fallback is Sturges’ rule, 1 + ceil(log₂ n). A manual count overrides these rules. To keep bars legible, the chart caps the count at 100 and discloses any reduction. Empty series have no bins. Constant data use one closed bin [x, x].

For k bins the edges interpolate between the observed minimum and maximum at fractions i/k, i = 0,…,k. Intervals are left-closed and right-open except the final bin, which includes its right edge. The counts include empty bins. Adjacent edges that round to the same binary64 value are merged with a warning. A restored edge array must match the deterministic result exactly. A mismatch triggers a warning and the fresh edges take precedence. The cache does not participate in the analysis identity.

## Numerical limits and verification

Calculations use binary64 arithmetic with no display rounding until formatting. The import layer treats nonfinite values, unsafe integers and nonzero tokens rounded to zero as invalid numeric observations. The numerical engine accepts only finite eligible observations and validates percentile probabilities before use.

Neumaier compensated summation reduces cancellation. The sum alternates signs where possible, then the mean uses a scaled fallback if the sum overflows. A shared offset and scale keep residuals small before computing powers and products. The standard deviations restore scale separately, so they can remain available if variance overflows or underflows. Pearson r is clamped to [−1, 1] for rounding drift. When a fence exceeds the finite range, every finite point lies inside that side of the boxplot.

An overflowed measure or a nonzero spread or mean detected to have rounded to zero receives a numerical-range warning and an unavailable reason. Interpolation, extremely skewed scales, subnormal values and differences near a single representable step can still lose low-order precision. Visual formatting never changes modal ties or calculations. The golden tests use absolute plus relative error bounds, ordinarily 10⁻¹³ + 10⁻¹² × |reference|. Extremely small reference values use a zero absolute tolerance. The checked-in fixtures in `src/stats.test.ts` include handwritten examples and independent NumPy 2.3.5 and SciPy 1.17.0 results with estimator options. The application has no Python dependency.

## References

- [R quantile definitions](https://stat.ethz.ch/R-manual/R-devel/library/stats/html/quantile.html)
- [NIST measures of skewness and kurtosis](https://www.itl.nist.gov/div898/handbook/eda/section3/eda35b.htm)
- [SciPy skew](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.skew.html) and [kurtosis](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.kurtosis.html)
- [Pearson product-moment correlation](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.pearsonr.html)
- [R histogram breaks](https://stat.ethz.ch/R-manual/R-devel/library/grDevices/html/nclass.html)
- [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180)
