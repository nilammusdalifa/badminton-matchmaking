# Scorecard: free courts share one partition

100 nights per case, defaults, roster shuffled, results follow true tier (same as `final2.md`). `final2.md` is the before.

## After

| Case | Uneven (confirmed) | Uneven (2 newcomers, confirmed after 1) | Newcomer 1st match uneven | Longest wait min (p90) | Longest wait matches | Games gap | Most in a row | Avoidable 3rd in a row | Foursomes avg (worst) | Matches avg | Court 2 changes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 on 2 courts | 4.8% | 14.6% | 32.0% | 9 (9) | 1 | 0 | 9 | 0 | 17.1 (14) | 17.2 | 0 |
| 10 on 2 courts | 10.4% | 16.5% | 30.0% | 23 (21) | 2 | 3 | 5 | 454 | 17.0 (15) | 18.8 | 0 |
| 11 on 2 courts (5A/3B/3C) | 9.5% | 11.4% | 37.5% | 28 (23) | 3 | 2 | 3 | 0 | 18.6 (17) | 18.6 | 0 |
| 12 on 2 courts | 4.3% | 10.3% | 33.0% | 34 (25) | 3 | 2 | 2 | 0 | 17.9 (14) | 18.8 | 0 |
| 16 on 2 courts | 3.7% | 8.2% | 28.0% | 44 (39) | 4 | 2 | 2 | 0 | 18.6 (16) | 18.8 | 0 |
| 12 on 3 courts | 6.3% | 14.6% | 37.5% | 10 (9) | 2 | 2 | 9 | 0 | 17.9 (7) | 24.9 | 0 |
| 20 on 3 courts | 2.9% | 7.0% | 31.5% | 37 (28) | 5 | 2 | 3 | 2 | 25.9 (23) | 26.5 | 0 |

## Before (`final2.md`, branch claude/matchmaking-audit-fixes at 1342d5f)

| Case | Uneven (confirmed) | Uneven (2 newcomers, confirmed after 1) | Newcomer 1st match uneven | Longest wait min (p90) | Longest wait matches | Games gap | Most in a row | Avoidable 3rd in a row | Foursomes avg (worst) | Matches avg | Court 2 changes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 on 2 courts | 9.6% | 20.5% | 32.0% | 9 (9) | 1 | 0 | 9 | 0 | 17.0 (16) | 17.2 | 0 |
| 10 on 2 courts | 10.5% | 16.7% | 30.0% | 23 (21) | 2 | 3 | 5 | 453 | 17.0 (15) | 18.8 | 0 |
| 11 on 2 courts (5A/3B/3C) | 9.6% | 11.5% | 37.5% | 28 (23) | 3 | 2 | 3 | 0 | 18.6 (17) | 18.6 | 0 |
| 12 on 2 courts | 4.4% | 10.5% | 33.0% | 34 (24) | 3 | 2 | 2 | 0 | 17.9 (14) | 18.8 | 0 |
| 16 on 2 courts | 3.7% | 8.2% | 28.0% | 44 (39) | 4 | 2 | 2 | 0 | 18.6 (16) | 18.8 | 0 |
| 12 on 3 courts | 9.5% | 16.2% | 37.5% | 10 (9) | 2 | 2 | 9 | 0 | 17.8 (7) | 24.9 | 0 |
| 20 on 3 courts | 2.9% | 7.0% | 31.5% | 37 (28) | 5 | 2 | 3 | 2 | 25.9 (23) | 26.5 | 0 |

## Same comparison over 500 nights (`SCORECARD_NIGHTS=500`)

The worst-of-100-nights columns (longest wait in matches, most in a row, avoidable 3rd in a row) are decided by one rare night, so they can move by one night in either direction whenever the opening partition changes. 500 nights show whether the rates moved.

Before:

| Case | Uneven (confirmed) | Uneven (2 newcomers, confirmed after 1) | Newcomer 1st match uneven | Longest wait min (p90) | Longest wait matches | Games gap | Most in a row | Avoidable 3rd in a row | Foursomes avg (worst) | Matches avg | Court 2 changes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 on 2 courts | 9.9% | 22.7% | 36.6% | 9 (9) | 1 | 0 | 10 | 0 | 17.1 (16) | 17.4 | 0 |
| 10 on 2 courts | 10.4% | 18.2% | 37.8% | 23 (21) | 2 | 4 | 5 | 2242 | 16.8 (13) | 18.8 | 0 |
| 11 on 2 courts (5A/3B/3C) | 9.6% | 13.1% | 36.9% | 30 (23) | 3 | 3 | 4 | 9 | 18.7 (17) | 18.7 | 0 |
| 12 on 2 courts | 3.8% | 9.7% | 32.4% | 42 (24) | 4 | 3 | 2 | 0 | 18.1 (13) | 18.8 | 0 |
| 16 on 2 courts | 3.4% | 7.5% | 30.0% | 46 (40) | 4 | 2 | 2 | 0 | 18.7 (16) | 18.8 | 0 |
| 12 on 3 courts | 9.7% | 15.6% | 31.1% | 10 (9) | 2 | 2 | 10 | 0 | 17.8 (5) | 25.2 | 0 |
| 20 on 3 courts | 3.0% | 6.6% | 30.3% | 38 (27) | 5 | 3 | 3 | 6 | 26.0 (22) | 26.6 | 0 |

After:

| Case | Uneven (confirmed) | Uneven (2 newcomers, confirmed after 1) | Newcomer 1st match uneven | Longest wait min (p90) | Longest wait matches | Games gap | Most in a row | Avoidable 3rd in a row | Foursomes avg (worst) | Matches avg | Court 2 changes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 8 on 2 courts | 5.1% | 17.1% | 36.6% | 9 (9) | 1 | 0 | 10 | 0 | 17.3 (14) | 17.4 | 0 |
| 10 on 2 courts | 10.3% | 18.0% | 37.8% | 23 (21) | 3 | 4 | 5 | 2244 | 16.8 (13) | 18.8 | 0 |
| 11 on 2 courts (5A/3B/3C) | 9.3% | 12.9% | 36.9% | 35 (23) | 3 | 3 | 4 | 9 | 18.7 (17) | 18.7 | 0 |
| 12 on 2 courts | 3.8% | 9.6% | 32.4% | 42 (25) | 4 | 3 | 2 | 0 | 18.1 (13) | 18.8 | 0 |
| 16 on 2 courts | 3.4% | 7.5% | 30.0% | 46 (40) | 4 | 2 | 2 | 0 | 18.7 (16) | 18.8 | 0 |
| 12 on 3 courts | 6.7% | 12.9% | 30.3% | 10 (9) | 2 | 2 | 10 | 0 | 17.8 (5) | 25.2 | 0 |
| 20 on 3 courts | 3.0% | 6.6% | 30.3% | 38 (27) | 5 | 3 | 3 | 6 | 26.0 (22) | 26.6 | 0 |
