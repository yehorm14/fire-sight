# Rules

Small models of the parts that must never go wrong, checked by machine.

| File | Says | Checked against the code |
|---|---|---|
| `Learn.tla` | No forecast after its answers are known; a broken file teaches nothing; nothing goes live without the gate and the owner's yes; it never gets stuck | `compare.py`: `learn.py` takes exactly the same steps. In CI |
| `Release.tla` | A reader never mixes two releases; `current.json` never names an incomplete one | `test_a_release_is_whole_at_every_moment` looks at the disk before and after every write |
| `Points.lean` | Proofs for the adjustable points: the score stays in 0 to 100, moves by 15 at most, raising points never lowers a score | `points-examples.json`: 400 made-up settings with the answer Lean gives. Any program that shows points has to give the same |

`learn-good.cfg` and `release-good.cfg` are how it is built. The other settings break one rule each on purpose, and the check must notice.

```bash
TLA=/path/to/tla2tools.jar bash data-pipeline/uk_risk/rules/check.sh    # needs Java, TLA+ 1.7 and Lean 4
```
