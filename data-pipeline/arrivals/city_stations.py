"""The fire stations in and around the larger cities whose service does not say how many engines each of its stations has (docs/ARRIVALS.md).

What these services do publish is which stations are staffed day and night and which are on call. That is enough for the first engine
to a fire, and not for the second: where `counted` is False the page shows the first one only, and each station counts as one engine.
PLACES is id: the `service` in the Home Office's tables, or None in Wales, whose time to answer a call is then England's average; the
`sources`, read by hand on 2026-12-31; the crews as in english_services.py; and `at`, places of stations that the map has no sign for: the centre of
the postcode, or Overture's. Mid and West Wales names its stations with a full-time or day crew; the others are read as on call.

Only the city itself is covered, not the area of the service, so nothing can be fitted to the service's averages, which are for all
its area. The times rest on London's trips and the mean correction of six other cities, as those of Scotland do. Stations close by
whose crew is not known are left out: they are named in `unknown`.
"""

PLACES = {
    "brighton": {
        "service": "East Sussex", "counted": False, "day_hours": (7, 19),
        "sources": ["https://esfrs.moderngov.co.uk/documents/s3296/250904%20CFA%20CRMP%202025-2030%20APPENDIX%201.pdf",
                    "https://esfrs.moderngov.co.uk/documents/s1188/200903%20Draft%20Integrated%20Risk%20Management%20Plan%20IRMP%202020-2025%20REPORT.pdf",
                    "https://www.westsussex.gov.uk/news/immediate-response-cover-extended-in-burgess-hill-east-grinstead-haywards-heath-and-shoreham/"],
        "full-time": {"Hove": 1, "Preston Circus": 1, "Roedean": 1}, "day-on-call": {"Shoreham": 1}, "unknown": [],
    },
    "cardiff": {
        "service": None, "counted": False,
        "sources": ["https://www.southwales-fire.gov.uk/app/uploads/2025/10/MC000972-Annual-Improvement-Plan-2025-2026_E_compressed.pdf"],
        "full-time": dict.fromkeys(("Caerphilly", "Cardiff Central", "Ely", "Penarth", "Pontypridd", "Roath", "Whitchurch"), 1), "on-call": {"Pontyclun": 1}, "unknown": [],
    },
    "derby": {
        "service": "Derbyshire", "counted": False,
        "sources": [f"https://www.derbys-fire.gov.uk/community/your-area/fire-stations/{name}" for name in ("ascot-drive", "kingsway", "nottingham-road")],
        "full-time": {"Ascot Drive": 1, "Kingsway": 1, "Nottingham Road": 1}, "unknown": ["Duffield", "Melbourne"],
    },
    "hull": {
        "service": "Humberside", "counted": True,
        "sources": [f"https://humbersidefire.gov.uk/your-local-area/{name}" for name in (
            "hull-2/bransholme", "hull-2/calvert-lane", "hull-2/clough-road", "hull-2/east-hull", "hull-2/hull-central", "east-riding-of-yorkshire/preston", "north-lincolnshire/barton")],
        "full-time": {"Bransholme": 1, "Calvert Lane": 2, "Clough Road": 1, "East Hull": 1, "Hull Central": 1}, "on-call": {"Barton": 1, "Preston": 1}, "unknown": [],
    },
    "miltonkeynes": {
        "service": "Buckinghamshire", "counted": False,
        "sources": ["https://bucksfire.gov.uk/wp-content/uploads/2025/11/OIP-Consultation-Evidence-Pack-V1.2.pdf", "https://bucksfire.gov.uk/stations/broughton"],
        "full-time": {"Broughton": 1, "Newport Pagnell": 1, "West Ashland": 1}, "on-call": {"Olney": 1}, "unknown": ["Harrold", "Woburn"],
    },
    "peterborough": {
        "service": "Cambridgeshire", "counted": False, "sources": ["https://www.cambsfire.gov.uk/find-a-fire-station"],
        "full-time": {"Dogsthorpe": 1, "Stanground": 1}, "on-call": {"Peterborough Volunteer": 1, "Thorney": 1, "Whittlesey": 1, "Yaxley": 1},
        "unknown": ["Crowland", "Market Deeping", "Stamford"],
    },
    "plymouth": {
        "service": "Devon and Somerset", "counted": False,
        "sources": [*(f"https://www.dsfire.gov.uk/about-us/fire-stations/{name}-fire-station" for name in ("camels-head", "crownhill", "greenbank", "plympton", "plymstock")),
                    *(f"https://www.cornwall.gov.uk/fire-and-rescue-service/your-local-fire-station/{name}-community-fire-station/" for name in ("saltash", "torpoint"))],
        "full-time": {"Camels Head": 1, "Crownhill": 1, "Greenbank": 1}, "on-call": {"Plympton": 1, "Plymstock": 1, "Saltash": 1, "Torpoint": 1}, "unknown": [],
    },
    "portsmouth": {
        "service": "Hampshire and Isle of Wight", "counted": False, "sources": ["https://www.hantsfire.gov.uk/wp-content/uploads/2024/12/HIWFRS-FOI-162-Data.pdf"],
        "full-time": dict.fromkeys(("Cosham", "Fareham", "Gosport", "Havant", "Southsea"), 1), "on-call": {"Hayling Island": 1, "Portchester": 1, "Waterlooville": 1}, "unknown": [],
    },
    "southampton": {
        "service": "Hampshire and Isle of Wight", "counted": False, "sources": ["https://www.hantsfire.gov.uk/wp-content/uploads/2024/12/HIWFRS-FOI-162-Data.pdf"],
        "full-time": {"Eastleigh": 1, "Hightown": 1, "Redbridge": 1, "St Marys": 1}, "on-call": dict.fromkeys(("Botley", "Hamble", "Hardley", "Hythe", "Totton"), 1), "unknown": [],
    },
    "stoke": {
        "service": "Staffordshire", "counted": False,
        "sources": [f"https://www.staffordshirefire.gov.uk/fire-stations/{name}/" for name in ("biddulph", "burslem", "hanley", "kidsgrove", "longton", "newcastle", "sandyford")],
        "full-time": {"Hanley": 1, "Longton": 1, "Newcastle": 1, "Sandyford": 1}, "on-call": {"Biddulph": 1, "Burslem": 1, "Kidsgrove": 1}, "unknown": ["Alsager"],
    },
    "swansea": {
        "service": None, "counted": False, "day_hours": (10, 17),
        "sources": ["https://www.mawwfire.gov.uk/media/gcxp0jyk/jr1862-wholetime-recruitment-handbook.pdf", "https://www.mawwfire.gov.uk/eng/your-area/southern-division/"],
        "full-time": dict.fromkeys(("Llanelli", "Morriston", "Neath", "Swansea Central", "Swansea West"), 1), "day-on-call": {"Pontardawe": 1},
        "on-call": {"Gorseinon": 1, "Pontarddulais": 1}, "unknown": ["Reynoldston"], "at": {"Swansea Central": (-3.9394, 51.6252), "Pontarddulais": (-4.0435, 51.7152)},
    },
    "york": {
        "service": "North Yorkshire", "counted": True,
        "sources": ["https://www.northyorksfire.gov.uk/about-us/our-fire-stations", "https://www.northyorkshire-pfcc.gov.uk/rrm/consultation/3-response-resource-in-the-york-area/"],
        "full-time": {"Acomb": 1, "York": 1}, "on-call": {"Acomb": 1, "Huntington": 1}, "unknown": [],
    },
}
