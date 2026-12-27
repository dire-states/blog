---
title: How the two largest miners left
description: Between 18 and 26 December, f01518369 and f01889668 terminated all 747,451 of their sectors, 29.5 PiB, in 16,946 messages. It cost them 126,113 FIL, almost all of it in termination penalties, and freed 1.53 million FIL of pledge.
tags: [filecoin, sectors, terminations]
---

In the capacity snapshot of 15 December, the two largest miners on Filecoin mainnet were f01518369 with 16.1 PiB and f01889668 with 13.4 PiB. Eleven days later both have zero power. They did not let their sectors expire: the last of them would have run until June 2029. They terminated every sector early, by sending messages to the chain for a week.

| | f01518369 | f01889668 | Both |
| --- | ---: | ---: | ---: |
| Sector size | 32 GiB | 64 GiB | |
| Sectors terminated | 528,174 | 219,277 | 747,451 |
| Raw capacity | 16.1 PiB | 13.4 PiB | 29.5 PiB |
| Quality-adjusted power | 161.1 PiB | 133.8 PiB | 294.9 PiB |
| First message (UTC) | 18 Dec 12:44 | 20 Dec 05:35 | |
| Last message (UTC) | 26 Dec 02:33 | 25 Dec 20:25 | |

The two miners were 2.7% of the network's raw capacity and 2.8% of its quality-adjusted power. Almost all of their sectors held verified deals, which is why their quality-adjusted power is ten times their raw capacity.

## 16,946 messages

A miner terminates sectors with the `TerminateSectors` method, one message at a time, naming the sectors it wants to end. Nothing in the method limits the number of sectors. What limits it is gas: a message can use at most 10 billion gas, the gas limit of a whole block, and each sector terminated costs gas.

| | f01518369 | f01889668 |
| --- | ---: | ---: |
| Messages executed | 11,169 | 5,777 |
| Failed | 1 | 63 |
| Sectors per message, median | 50 | 39 |
| Gas used per message, median | 6.7 billion | 9.9 billion |
| Gas limit per message, median | 8.4 billion | 10.0 billion |

f01518369 sent 50 sectors per message and stayed well under the limit. f01889668 put 37 to 44 of its larger sectors in each message and set every gas limit to the maximum. That was close enough to the edge that 62 of its messages ran out of gas. They terminated nothing and were paid for anyway. One more failed with an illegal argument. f01518369 lost a single message to gas.

Each miner had one sender, its worker key, and its nonces ran without a gap: 18,478 to 29,646 for f01518369, 8,237 to 14,013 for f01889668. A message that nearly fills a block's gas limit leaves room for nothing else in that block, so the pace was about one message per miner per tipset. Their messages were in 13,139 of the 21,817 tipsets between the first and the last.

Most messages were also included by more than one block of the same tipset: a median of three blocks for f01518369 and two for f01889668, 55,535 block inclusions for 16,946 messages. A copy is executed only once, but it takes up its block's gas limit all the same.

![Raw capacity terminated each day: 1.4 PiB on 19 December, then 4.1 to 5.3 PiB a day until 25 December](images/terminations/2026-12-capacity.svg)

At about 4.5 PiB a day, the two miners together took a week. f01518369 sent two messages on 18 December with 47 sectors and began in earnest at 09:07 UTC the next day; its last message was on 26 December with 50 sectors. Those days are left out of the chart.

## What it cost

| FIL | f01518369 | f01889668 | Both |
| --- | ---: | ---: | ---: |
| Base fee burned | 276.0 | 241.5 | 517.4 |
| Overestimation burned | 8.2 | 0.0 | 8.2 |
| Tips to block producers | 53.1 | 62.4 | 115.5 |
| **Gas, total** | **337.2** | **303.9** | **641.1** |
| Termination penalties | 67,156.8 | 53,585.5 | 120,742.4 |
| Deal collateral burned | 2,218.9 | 2,389.2 | 4,608.0 |
| Burned at deadline ends | 57.6 | 14.6 | 72.3 |
| Disputed window PoSt | | 49.3 | 49.3 |
| **Total** | **69,770.6** | **56,342.5** | **126,113.1** |

**Gas was the small part.** 641 FIL for almost 17,000 messages, 0.5% of the total. The worker keys paid it.

**Termination penalties were 96% of the cost.** The penalty is burned from the miner's balance in the same message that ends the sector. Since FIP-0098 it is a fixed share of the sector's initial pledge, 8.5%. f01889668 paid exactly that, 8.50% of its 630,418 FIL of pledge. f01518369 paid 7.47% of 899,201 FIL. The penalties were taken first from the block rewards still vesting on each miner, 48,465 and 44,002 FIL, which were gone by 24 and 25 December. The rest came from the miners' balances.

**Deal collateral.** A deal cut short loses the collateral the provider locked for it in the market actor, f05. In the same messages, f05 burned 4,608 FIL of the two miners' deal collateral.

**Smaller items.** At the end of each 30-minute proving deadline the miners' balances were charged small burns with no message of their own, 72 FIL over the week. These burns were there before the terminations too, and shrank as the sectors went; none of the sectors were faulty. At 21:10 UTC on 25 December a third party disputed one of f01889668's window PoSts and won: 45.3 FIL was burned and 4 FIL went to the disputer. Two other disputes in the same epoch failed.

Per sector, f01518369 paid 0.13 FIL and f01889668 0.26 FIL. Per PiB of raw capacity, the two came out close: 4,328 and 4,210 FIL.

## Where the pledge went

Terminating a sector releases its initial pledge. Between 18 and 26 December the pledge locked on the two miners fell from 1,529,619 FIL to zero.

| FIL | f01518369 | f01889668 |
| --- | ---: | ---: |
| Balance, 18 Dec | 949,429 | 676,329 |
| of which pledge | 899,201 | 630,418 |
| of which vesting rewards | 48,465 | 44,002 |
| Balance, 26 Dec | 885,252 | 625,235 |
| of which available to withdraw | 885,252 | 625,235 |

The money has not left. 1,510,487 FIL sits on the two miners, free to withdraw, and the owners have taken out only 550 FIL each during the run.

That 550 FIL tells us something else. Each owner withdrew 150 FIL and then 400 FIL at the same heights, within a dozen epochs of the other (6,650,355 and 6,650,367; 6,656,726 and 6,656,735), and passed it to its worker key to pay for gas. On 15 December, three days before the first termination, the owners had already emptied the miners' available balances, 28,730 and 9,280 FIL, and both sent the money on to the same address, f1wr3cvyb2ydptfhq7nauhoor75oym5ieutcpcifq. These are two miners of one operator. In [Who runs Filecoin's miners](2026-12-09-who-runs-filecoins-miners.md) they landed in different groups: keys, peer IDs and announced addresses did not link them. Where their money goes does.

## What the network saw

The two miners were the network's largest, but 29.5 PiB is a small part of it. Raw capacity was 1,103.3 PiB on 15 December and is 1,066.2 PiB now.

The base fee moved more. On 18 December it was at its floor of 100 attoFIL. In the epoch after f01518369 started its run on 19 December it began to rise, at first by the maximum 12.5% per epoch, and for the rest of the week the daily median at the two miners' messages was 1 to 4 million attoFIL, with peaks above 70 million. By f01518369's last message it was back at 100 attoFIL.

![Median base fee at the two miners' termination messages: 0.92 million attoFIL on 19 December, 4.33 million on 22 December, 2.98 million on 25 December](images/terminations/2026-12-base-fee.svg)

A million attoFIL per unit of gas is still cheap: it puts a 10-billion-gas message at 0.01 FIL. It is a 30,000-fold rise all the same, and every other message on the network paid it.

---

Method: the messages, their receipts, gas costs and transfers are from the public [Filfox](https://filfox.info) API: every `TerminateSectors` message sent to the two miners from height 6,600,000 on. Where two entries carry the same nonce, they were counted once. The sectors were decoded from each message's parameters and add up to [sector-spiegel](https://github.com/dire-states/filecoin-sector-spiegel)'s count of terminated sectors for each miner, 528,174 and 219,277 (18 sectors were named in two messages). Balances, pledge and vesting rewards are Filfox's daily balance history; the burns at deadline ends are the miners' burns with no message. Receipts were spot-checked against a Lotus node at GLIF. Capacity on 15 December is the [capacity snapshot](https://github.com/dire-states/blog/blob/main/data/capacity/2026-12-15.json); the current figures are from Filfox. All amounts are in FIL.
