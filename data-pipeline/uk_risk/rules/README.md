# Rules

Small models of the parts that must never go wrong, checked by machine.

| File | Says | Checked against the code |
|---|---|---|
| `Learn.tla` | No forecast after its answers are known; a broken file teaches nothing; nothing goes live without the gate and the owner's yes; it never gets stuck | `compare.py`: `learn.py` takes exactly the same steps. In CI |
| `Release.tla` | A reader never mixes two releases; `current.json` never names an incomplete one | `test_a_release_is_whole_at_every_moment` looks at the disk before and after every write |

`learn-good.cfg` and `release-good.cfg` are how it is built. The other settings break one rule each on purpose, and the check must notice.

```bash
TLA=/path/to/tla2tools.jar bash data-pipeline/uk_risk/rules/check.sh    # needs Java and TLA+ 1.7
```
