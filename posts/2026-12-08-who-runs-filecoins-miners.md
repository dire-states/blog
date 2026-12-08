---
title: Who runs Filecoin's miners
description: 422 miners belong to 258 owner addresses, and the links between those owners leave between 234 and 165 groups. Six of them may hold half the network.
tags: [operators]
draft: true
---

Filecoin mainnet has 422 miners with live sectors. A miner is an ID on chain, not a company, and one operator can run many. This post counts how many operators the chain lets us tell apart, in steps, from the firmest evidence to the loosest. The capacity figures are those of the [week 50 capacity report](2026-12-07-miner-capacity-2026-w50.md): 1,122.8 PiB of registered raw capacity.

## 258 owners

Every miner has an owner address, the one that can withdraw its funds and change its keys. The 422 miners have 258 distinct owners.

217 owners run a single miner. The other 41 run 205 miners between them and hold 64.2% of the capacity. The largest miner ID has 16.1 PiB, 1.4% of the network; the largest owner has 97.0 PiB, 8.6%.

| Owner | Kind | Miners | Raw capacity | Share |
| --- | --- | ---: | ---: | ---: |
| f03338164 | Multisig | 14 | 97.0 PiB | 8.6% |
| f03747931 | Wallet | 15 | 69.8 PiB | 6.2% |
| f03684197 | Contract | 10 | 67.5 PiB | 6.0% |
| f03650877 | Wallet | 11 | 44.2 PiB | 3.9% |
| f03651979 | Wallet | 16 | 35.8 PiB | 3.2% |

Counted by miner ID, it takes 92 miners to hold half of the capacity. Counted by owner, it takes 19.

## What the owners are

| Kind of owner | Owners | Miners | Raw capacity | Share |
| --- | ---: | ---: | ---: | ---: |
| Wallet | 197 | 292 | 710.1 PiB | 63.2% |
| Multisig | 34 | 53 | 168.1 PiB | 15.0% |
| Smart contract | 27 | 77 | 244.6 PiB | 21.8% |

A wallet is one key. A multisig needs several signers to agree; 22 of the 34 are 2-of-3. The contracts are the interesting part: 25 of the 27 are instances of one contract.

## The lender behind a fifth of the network

Those 25 contracts are GLIF Agents. A storage provider that borrows FIL from GLIF's Infinity Pool hands ownership of its miners to an Agent contract, so that withdrawals go through the contract while the loan is open. On chain, the owner of such a miner is the lending protocol's contract, not the operator's wallet.

- **Capacity:** the 25 Agents own 75 miners with 237.7 PiB, 21.2% of the network.
- **Loans:** the pool holds 20.0 million FIL and has lent out 7.68 million of it. 7.53 million is owed by these 25 Agents.
- **One borrower:** Agent 244 (owner f03684197) owns 10 miners with 67.5 PiB and owes 2.9 million FIL, 37.8% of everything the pool has lent.

| Agent | Miners | Raw capacity | Borrowed |
| --- | ---: | ---: | ---: |
| 244 | 10 | 67.5 PiB | 2,905,114 FIL |
| 186 | 3 | 21.6 PiB | 769,815 FIL |
| 133 | 3 | 19.9 PiB | 452,576 FIL |
| 221 | 5 | 17.7 PiB | 733,986 FIL |
| 92 | 5 | 15.7 PiB | 447,043 FIL |
| 75 | 6 | 15.0 PiB | 494,338 FIL |

GLIF has created 250 Agents in all, and 85 of them have miners registered, 216 miners in total. Most of those miners have no live sectors any more.

Each Agent is controlled by its own owner key, so the Agents are 25 borrowers, not one operator. What they share is a creditor: one pool has a claim on the miners behind a fifth of the network's capacity.

## Merging owners

An operator that uses a different owner address per miner still leaves traces. Three kinds of link are on chain, and each is weaker evidence than the one before.

1. **Worker and control keys.** The keys that sign a miner's proofs and messages. Two miners with different owners and the same key are run by whoever holds that key.
2. **Peer ID.** The identity of the miner's node on the network. The same peer ID on two miners means one node speaks for both.
3. **Announced address.** The public IP address or DNS name a miner publishes for deals. Two miners on one address are at one site, or behind one hosting service. That is not proof of one operator, and the link chains: if A shares with B and B with C, all three land in one group.

| Miners grouped by | Groups | Largest group | Half held by | 90% held by |
| --- | ---: | ---: | ---: | ---: |
| Miner ID | 422 | 16.1 PiB (1.4%) | 92 | 252 |
| Owner address | 258 | 97.0 PiB (8.6%) | 19 | 111 |
| + shared worker or control key | 242 | 97.0 PiB (8.6%) | 17 | 105 |
| + same peer ID | 234 | 110.0 PiB (9.8%) | 16 | 101 |
| + same announced address | 165 | 155.1 PiB (13.8%) | 6 | 50 |

![Number of groups of miners: 422 by miner ID, 258 by owner, 242 with shared keys, 234 with peer IDs, 165 with announced addresses](images/operators/2026-12-07-groups.svg)

### The firm count: 234

Keys and peer IDs take the 258 owners down to 234 groups. Two of the merges involve the largest owners:

- The largest owner, the multisig f03338164, shares a peer ID with a miner of GLIF Agent 10. Together they are 17 miners and 110.0 PiB, 9.8% of the network.
- Agent 244, the pool's largest borrower, shares a key with a miner owned by a multisig.

Other links were checked and change nothing. Ten of the multisigs share a signer with another multisig, but all of them are already joined by a shared key. Six miners have a beneficiary that is not their owner, and none of those connects two owners.

### The loose count: 165

390 of the 422 miners announce a public address. 51 of those addresses are used by miners of more than one owner, and one is used by miners of 11 owners. Following these links leaves 165 groups, and the largest ones grow a great deal:

| Group | Miners | Owners | Raw capacity | Share |
| --- | ---: | ---: | ---: | ---: |
| 1 | 32 | 5 | 155.1 PiB | 13.8% |
| 2 | 50 | 10 | 147.1 PiB | 13.1% |
| 3 | 17 | 2 | 110.0 PiB | 9.8% |
| 4 | 15 | 7 | 58.7 PiB | 5.2% |
| 5 | 19 | 15 | 56.1 PiB | 5.0% |

Group 1 contains three GLIF Agents, among them Agent 244, plus a wallet and a multisig. Its Agents owe the pool 3.4 million FIL, 44% of the pool's loans. Group 2 is 50 miners spread over 10 wallets. Group 3 is the firm group from above; addresses add nothing to it.

The five largest groups hold 46.9% of the capacity. The five largest owners hold 28.0%.

![Number of groups that hold half of the registered capacity: 92 by miner ID, 19 by owner, 17 with shared keys, 16 with peer IDs, 6 with announced addresses](images/operators/2026-12-07-half.svg)

## How many operators, then

At most 16 groups, and perhaps as few as 6, hold half of Filecoin's registered capacity. The network's 422 miners are at most 234 operators on firm evidence. If a shared address means a shared operator, they are 165.

The truth is somewhere between, and probably below 234: an operator that keeps separate keys, separate nodes and separate addresses for each owner is invisible to all of this. More evidence can only lower the firm count.

---

Method: the miners and their capacity are those of the capacity snapshot at height 6,610,815 (7 December 2026). Owners, keys, peer IDs, announced addresses and the GLIF contracts were read a day later, at height 6,613,588, from a public node. Private and loopback addresses are ignored. Peer IDs and network addresses were only compared and are not published; the [data file](https://github.com/dire-states/blog/blob/main/data/operators/2026-12-07.json) lists each miner's owner, its group at every level, and each Agent's miners and debt. The GLIF contract addresses are from [glifio/go-pools](https://github.com/glifio/go-pools/blob/main/deploy/deploy.go). The script is `reports/operators.mjs` in the blog's repository.
