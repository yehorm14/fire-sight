"""How many engines the stations of nine English fire services have, and how fast those services are (docs/ARRIVALS.md).

There is no open national list of engines by station. SERVICES holds what each service itself has published, read by hand on
2026-12-29 or 2026-12-31, as id: the service's name in the Home Office's tables, its `area` in words, where the numbers stand, `day_hours` and the stations by crew:

    full-time     at the station day and night
    on-call       comes in from home or work first
    day           at the station in the hours `day_hours`, and counted as away at night
    day-on-call   at the station in the hours `day_hours`, on call at night

`day_hours` is [from, until) in whole hours, the hours at which every day crew of the service is in for sure. Special vehicles are not
counted, nor the small response vehicles of the West Midlands. BESIDE says what a source leaves open and how it was read.
"""

import numpy as np
import pandas as pd
import shapely
from learn import BANDS, SHAPES, YEARS, average, fires_by_area, sheet, shapes_by_area, station_key, typical_seen, weighted_median
from roads import TO_METRES

SERVICES = {
    "birmingham": {
        "service": "West Midlands", "area": "the West Midlands", "source": "West Midlands Fire Service, fleet list by station, 2026-11-02, without the engines marked as reserve", "url": "https://www.wmfs.net/wp-content/uploads/2026/11/WMFS-Fleet-List-2.11.26-1.xls", "day_hours": (10, 22),
        "full-time": {**dict.fromkeys((
            "Aldridge", "Aston", "Bickenhill", "Billesley", "Bilston", "Binley", "Bloxwich", "Bournbrook", "Brierley Hill", "Canley", "Dudley", "Erdington",
            "Fallings Park", "Foleshill", "Haden Cross", "Handsworth", "Hay Mills", "Kings Norton", "Ladywood", "Northfield", "Oldbury", "Perry Barr", "Sheldon",
            "Smethwick", "Solihull", "Stourbridge", "Sutton Coldfield", "Tipton", "Ward End", "Wednesbury", "West Bromwich", "Willenhall", "Wolverhampton",
            "Woodgate Valley"), 1), "Coventry": 2, "Highgate": 2, "Walsall": 2},
        "day": {"Tettenhall": 1},
    },
    "bristol": {
        "service": "Avon", "area": "Bristol, Bath and around", "source": "Avon Fire & Rescue Service, Response Strategy, April 2025",
        "url": "https://www.avonfire.gov.uk/wp-content/uploads/2025/04/Avon-Fire-Rescue-Service-Response-Strategy.pdf", "day_hours": None,
        "full-time": {"Avonmouth": 2, "Bath": 1, "Bedminster": 2, "Hicks Gate": 1, "Kingswood": 2, "Patchway": 2, "Southmead": 1, "Temple": 2, "Weston-super-Mare": 2, "Yate": 1},
        "on-call": {"Bath": 2, "Blagdon": 1, "Chew Magna": 1, "Clevedon": 2, "Nailsea": 2, "Paulton": 1, "Pill": 1, "Portishead": 2, "Radstock": 1, "Thornbury": 2,
                    "Weston-super-Mare": 1, "Winscombe": 1, "Yate": 1, "Yatton": 1},
    },
    "leeds": {
        "service": "West Yorkshire", "area": "West Yorkshire", "source": "West Yorkshire Fire and Rescue Service, plans of its five districts 2025-26, station pages, and Statement of Assurance 2025-26",
        "url": "https://www.westyorksfire.gov.uk/sites/default/files/2025-07/Leeds%20District%20Plan%202025-26.pdf", "day_hours": (10, 17),
        "full-time": {**dict.fromkeys((
            "Bingley", "Cookridge", "Fairweather Green", "Halifax", "Illingworth", "Keighley", "Moortown", "Odsal", "Ossett", "Pontefract", "Rastrick", "Shipley", "Spen Valley",
            "Stanningley", "Wakefield"), 1), **dict.fromkeys(("Bradford", "Dewsbury", "Huddersfield", "Hunslet", "Killingbeck", "Leeds"), 2)},
        "day-on-call": dict.fromkeys(("Castleford", "Garforth", "Morley", "Normanton", "Rawdon", "Rothwell", "South Kirkby", "Todmorden", "Wetherby"), 1),
        "on-call": dict.fromkeys(("Featherstone", "Holmfirth", "Ilkley", "Meltham", "Mirfield", "Mytholmroyd", "Otley", "Silsden", "Skelmanthorpe", "Slaithwaite"), 1),
    },
    "leicester": {
        "service": "Leicestershire", "area": "Leicestershire and Rutland", "source": "Leicestershire Fire and Rescue Service, Community Risk Management Plan 2024 to 2028",
        "url": "https://leics-fire.gov.uk/uploads/2_669a4bf6b8b92124290967.pdf", "day_hours": (10, 17),
        "full-time": {**dict.fromkeys(("Birstall", "Castle Donington", "Coalville", "Hinckley", "Oakham", "Southern", "Western", "Wigston"), 1), "Central": 2, "Eastern": 2, "Loughborough": 2},
        "day-on-call": {"Lutterworth": 1, "Market Harborough": 1, "Melton Mowbray": 1},
        "on-call": dict.fromkeys(("Ashby", "Billesdon", "Coalville", "Hinckley", "Kibworth", "Market Bosworth", "Market Harborough", "Melton Mowbray", "Oakham", "Shepshed", "Uppingham", "Wigston"), 1),
    },
    "liverpool": {
        "service": "Merseyside", "area": "Merseyside", "source": "Merseyside Fire and Rescue Service, Community Risk Management Plan 2024 to 2027, page 70",
        "url": "https://www.merseyfire.gov.uk/media/pn4ft0lo/community-risk-management-plan-crmp-2024-27.pdf", "day_hours": (10, 20),
        "full-time": {**dict.fromkeys((
            "Aintree", "Birkenhead", "Bootle and Netherton", "Bromborough", "Kirkby", "Kirkdale", "Liverpool City", "Old Swan", "Prescot", "Saughall Massie",
            "Speke and Garston", "St Helens", "Toxteth", "Wallasey"), 1), "Southport": 2},
        "day": {"Aintree": 1, "Crosby": 1, "Kensington": 1, "Kirkdale": 1, "St Helens": 1, "Wallasey": 1},
        "day-on-call": {"Belle Vale": 1, "Formby": 1, "Heswall": 1, "Newton-le-Willows": 1},
    },
    "manchester": {
        "service": "Greater Manchester", "area": "Greater Manchester", "source": "Greater Manchester Fire and Rescue Service, Annual Delivery Plan 2025/26, page 19, and its news of 2025-09-20",
        "url": "https://manchesterfire.gov.uk/media/4inf5o40/adp-2025-v6-accessible-ver-v3.pdf", "day_hours": (9, 18),
        "full-time": {**dict.fromkeys((
            "Agecroft", "Altrincham", "Ashton", "Atherton", "Blackley", "Bolton North", "Broughton", "Bury", "Chadderton", "Cheadle", "Eccles", "Heywood", "Hindley",
            "Hollins", "Hyde", "Leigh", "Offerton", "Oldham", "Philips Park", "Sale", "Stalybridge", "Stockport", "Stretford", "Whitefield", "Whitehill", "Withington"), 1),
            **dict.fromkeys(("Bolton Central", "Farnworth", "Gorton", "Manchester Central", "Moss Side", "Rochdale", "Salford", "Wigan", "Wythenshawe"), 2)},
        "day-on-call": dict.fromkeys(("Horwich", "Irlam", "Littleborough", "Marple", "Mossley", "Ramsbottom"), 1),
    },
    "newcastle": {
        "service": "Tyne and Wear", "area": "Tyne and Wear", "source": "Tyne and Wear Fire and Rescue Service, Community Risk Management Plan 2024 to 2027, page 7, and Statement of Assurance 2024/25",
        "url": "https://www.twfire.gov.uk/wp-content/uploads/2025/10/Statement-of-Assurance-2024-2025.pdf", "day_hours": (8, 20),
        "full-time": {**dict.fromkeys(("Gosforth", "Hebburn", "Marley Park", "Rainton Bridge", "Swalwell", "Washington"), 1),
                      **dict.fromkeys(("Byker", "Farringdon", "Gateshead", "Newcastle Central", "South Shields", "Sunderland Central", "Tynemouth", "West Denton"), 2)},
        "day": {"Birtley": 1, "Wallsend": 1},
        "on-call": {"Chopwell": 1},
    },
    "nottingham": {
        "service": "Nottinghamshire", "area": "Nottinghamshire", "source": "Nottinghamshire Fire and Rescue Service, Community Risk Review and Assessment of Risk 2024, with the totals of its Statement of Assurance 2024/25",
        "url": "https://www.notts-fire.gov.uk/media/d54o1rsw/nfrs-fire-cover-review-2024-community-risk-review-and-assessment-of-risk.pdf", "day_hours": (8, 20),
        "full-time": {**dict.fromkeys(("Arnold", "Ashfield", "Carlton", "Edwinstowe", "Highfields", "Mansfield", "Newark", "West Bridgford", "Worksop"), 1), "London Road": 2, "Stockhill": 2},
        "day": {"Retford": 1},
        "on-call": dict.fromkeys(("Ashfield", "Bingham", "Blidworth", "Collingham", "East Leake", "Eastwood", "Harworth", "Hucknall", "Misterton", "Newark", "Retford",
                                  "Southwell", "Stapleford", "Tuxford", "Warsop", "Worksop"), 1),
    },
    "sheffield": {
        "service": "South Yorkshire", "area": "South Yorkshire", "source": "South Yorkshire Fire and Rescue, Community Risk Management Plan 2025 to 2028",
        "url": "https://www.syfire.gov.uk/community-risk-management-plan", "day_hours": (9, 18),
        "full-time": {**dict.fromkeys((
            "Adwick", "Aston Park", "Barnsley", "Birley Moor", "Cudworth", "Dearne", "Edlington", "Elm Lane", "Lowedges", "Maltby", "Parkway", "Rivelin", "Rotherham",
            "Tankersley", "Thorne"), 1), "Doncaster": 2, "Sheffield Central": 2},
        "day": {"Barnsley": 1, "Rotherham": 1},
        "on-call": dict.fromkeys(("Askern", "Birley Moor", "Dearne", "Penistone", "Rossington", "Stocksbridge"), 1),
    },
}
ALSO_CALLED = {"Ashton": "Ashton-Under-Lyne", "Kensington": "Kensington Community", "Melton Mowbray": "Melton", "Neath": "Neath- Cimla", "Spen Valley": "Cleckheaton", "Sheffield Central": "Central", "Speke and Garston": "Speke/Garston", "West Bridgford": "W. Bridgford"}
BESIDE = [
    "Greater Manchester says it has 52 engines; its map and its news place 51 of them, with a third at Manchester Central.",
    "Avon does not say how many of Bath's three engines and Yate's two have full-time crews: one each is counted, the others as on call.",
    "Merseyside counts engines that are ready only within 30 minutes; they are left out. The hours of its day crews and of South Yorkshire's are not published to the hour.",
    "Retford's day crew is counted as away at night; whether its engine is then on call beside the other one there is not clear from the source.",
    "In Tyne and Wear small vehicles stand in for two engines from 18:00 to 00:00, at stations that are not named; the engines are counted.",
    "West Yorkshire gives the engines of each district and says of Bradford, Hunslet and Killingbeck that they have two. Leeds, Dewsbury and Huddersfield are counted with two as well: they have as many firefighters, and the service's 46 engines are then all placed. Kirklees counts one vehicle more than that.",
    "The hours of day crews in West Yorkshire and Leicestershire are not published to the hour, and are taken as 10:00 to 17:00. Castle Donington may have changed to a day crew since its plan was written.",
    "Engines of the services next door are only known between these nine. Near a border one that is not known may be there sooner.",
]
STEP = 0.005
LIMITS = (5, 8, 10)


def stations_of(signs: list[dict], boxes: dict, services=SERVICES) -> list[dict]:
    """The stations of all `services` as {name, at, engines, crew, service}, at the places of `signs`, the checked signs on the map. A station with two kinds of crew comes twice."""
    names = pd.Series([item["properties"]["name"] for item in signs]).str.replace(r"^[A-Z][a-z]{2} - ", "", regex=True)
    keys = station_key(names)
    found = []
    for region, service in services.items():
        west, south, east, north = boxes[region]
        places = {key: item["geometry"]["coordinates"] for key, item in zip(keys, signs)
                  if west < item["geometry"]["coordinates"][0] < east and south < item["geometry"]["coordinates"][1] < north}
        places |= {key: list(at) for key, at in zip(station_key(pd.Series(list(service.get("at", {})), dtype=str)), service.get("at", {}).values())}
        for crew in ("full-time", "on-call", "day", "day-on-call"):
            for name, engines in service.get(crew, {}).items():
                [key] = station_key(pd.Series([ALSO_CALLED.get(name, name)]))
                found.append({"name": name, "at": places[key], "engines": engines, "crew": crew, "service": region})
    return found


class Records:
    """What the Home Office publishes about home fires, for fitting a service."""

    def __init__(self, folder):
        parts = sheet(folder / "response-times-england.xlsx", "Data - annual")
        self.parts = parts[parts.FINANCIAL_YEAR.isin(YEARS) & (parts.FIRE_TYPE == "Dwellings")]
        fires = sheet(folder / "home-fires-england.ods", "datasheet")
        self.fires = fires[fires.RESPONSE_TIME.isin(BANDS) & (fires.LATE_CALL != "yes")]
        self.counts = fires_by_area(folder)
        self.shapes = shapes_by_area(SHAPES)

    def by_middle(self, service, middles, usable):
        """How many home fires each street stands for: those of its small area, shared between the streets with their middle in it."""
        tree = shapely.STRtree(shapely.points(middles[usable]))
        weight = np.zeros(len(middles))
        numbers = np.flatnonzero(usable)
        for (name, area), count in self.counts.items():
            if name != service or area not in self.shapes:
                continue
            shape = shapely.transform(shapely.make_valid(shapely.geometry.shape(self.shapes[area])), lambda at: np.column_stack(TO_METRES.transform(*at.T)))
            inside = tree.query(shape, predicate="contains")
            inside = inside if len(inside) else np.array([tree.nearest(shape.centroid)])
            np.add.at(weight, numbers[inside], count / len(inside))
        return weight


def fit(records: Records, region: str, london: dict, weight, first, waits, at_night) -> dict:
    """The service's own `call_s`, crew factor and drive factor, so that the model gives its published averages and its usual time.

    `first` and `waits` are the seconds to each street of the first engine, and how much of them is waiting for an on-call crew, by
    day and by night. `at_night` says of each hour of the model whether night counts. The shares of fires reached within LIMITS
    minutes are not fitted: they test how the model spreads, against the Home Office's bands of a minute.
    """
    service = SERVICES[region]["service"]
    hours = np.array(london["home_fires_by_cell"], float)
    turnout, slower = np.array(london["turnout_s"]), np.array(london["slower"])
    base, slope = london["lines"]["first"]["0.5"]
    share_night = hours[at_night].sum() / hours.sum()
    waiting = sum(share * np.average(wait, weights=weight) for share, wait in zip((1 - share_night, share_night), waits))
    crew = (average(records.parts, service, "CREW_TURNOUT_TIME") - waiting) / average(records.parts, "Greater London", "CREW_TURNOUT_TIME")
    call = average(records.parts, service, "CALL_HANDLING_TIME")
    target = typical_seen(records.fires, service)
    used = weight > 0
    drives = np.stack([first[int(night)][used] for night in at_night])
    weights = (hours[:, None] * weight[used][None]).ravel()

    def usual(factor):
        return call + weighted_median((base + slope * (turnout[:, None] * crew + factor * slower[:, None] * (london["lost_s"] + drives))).ravel(), weights)

    low, high = 0.5, 1.8
    while high - low > STEP:
        middle = (low + high) / 2
        low, high = (middle, high) if usual(middle) < target else (low, middle)
    factor = (low + high) / 2
    guess = turnout[:, None] * crew + factor * slower[:, None] * (london["lost_s"] + drives)
    ways = [call + a + b * guess for a, b in (london["lines"]["first"][q] for q in ("0.1", "0.5", "0.9"))]
    starts = records.fires[records.fires.FRS_TERRITORY == service].RESPONSE_TIME.map(lambda band: BANDS[band][0])
    return {"call_s": round(call), "crew_factor": round(float(crew), 3), "drive_factor": round(factor, 3), "home_fires": int(weight.sum()),
            "typical_seen_s": round(target), "typical_model_s": round(usual(factor)),
            "seen_within_min": {limit: round(float((starts < limit).mean()), 3) for limit in LIMITS},
            "model_within_min": {limit: round(float(np.average(share_within(limit * 60, *ways).ravel(), weights=weights)), 3) for limit in LIMITS}}


def share_within(seconds, low, middle, high):
    """The share of fires reached by then, where one in ten is reached by `low`, half by `middle` and nine in ten by `high`, on straight lines between and beyond."""
    below = 0.5 - 0.4 * (middle - seconds) / (middle - low)
    above = 0.5 + 0.4 * (seconds - middle) / (high - middle)
    return np.clip(np.where(seconds < middle, below, above), 0, 1)
