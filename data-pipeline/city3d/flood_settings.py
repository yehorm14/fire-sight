"""The one switch floods.py and wards_text.py share."""

# On: SEPA's coastal guidance documents hold no term that conflicts with reusing the extents under the Open Government
# Licence (see docs/CITY3D.md). Set this to False and rerun floods.py, then wards_text.py, to leave coastal flooding out
# of the tiles, floods.json, both source records, the coastal attribution statements and the ward text.
INCLUDE_COASTAL = True


def sources() -> tuple[str, ...]:
    """The flood sources to publish, also the order of the layers in a tile."""
    return ("river", "surface-water", *(("coastal",) if INCLUDE_COASTAL else ()))
