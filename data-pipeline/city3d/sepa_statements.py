"""SEPA's data attribution statements for the flood maps, copied word for word from SEPA's own guidance documents.

The documents are in SEPA_Coastal_Flood_Maps_v3_0.zip ("Guidance Documents/"), pinned below. SEPA says the
statements "must be included when reusing the SEPA Products" (Data Attribution Statement, page 1) and that "an
attribution statement should be clearly visible where data from SEPA has been included" (Dataset Documentation,
page 2). Each entry is (holder, PDF page or pages, paragraphs): a paragraph is one line of SEPA's text, never reworded.
Where the PDF breaks a line, the words are joined with one space. `pdf_words.py` and
`backend/tests/test_city3d_statements.py` check every paragraph against the PDFs when they are in the cache.

Not carried as statements: the running page headers and footers, the placeholder "<Report date here (month, year)>"
that SEPA left on page 6 of the all-sources document, and the document's accessibility notes.
"""

# The download the owner approved on 2026-12-23 (SEPA's open data service names it SEPA_Coastal_Flood_Maps_v3_0.zip).
ZIP = {
    "name": "SEPA_Coastal_Flood_Maps_v3_0.zip",
    "url": "https://map.sepa.org.uk/atom/flood/SEPA_Coastal_Flood_Maps_v3_0.zip",
    "bytes": 164_170_697,
    "sha256": "49b16e366146f2b3d416324c0f96e7e46f9cd81d41b2ceff99e8995fb7f87c34",
    "retrieved_on": "2026-12-23",
}
FOLDER = "Guidance Documents"
# member name -> SHA-256 of the PDF
DOCUMENTS = {
    "Coastal Flood Maps v3.0 - Data Attribution Statement.pdf":
        "dd1d535e2692077845ba5d7463d5d0a80c6ec1f399dda59b181e0d07e6733774",
    "Flood Map v3.0 - Data Attribution Statements (All Sources).pdf":
        "1b4ae64952acce8ce6899ff6a25a75b6b657622bca1f11b97544356673b7ba00",
    "Coastal Flood Map v3.0 - Dataset Documentation.pdf":
        "7f39980ef4c10a1d6461cf183f5f1de3a4aeabee171a80a615ff29904ae5bc70",
    "Flood Map Version 3.0 Release Notes.pdf": "caeba3263121239a52d6e4db8e41f25fdbf25fdeeb5f2030ddf23a957a57af6d",
}

# SEPA's required line, the same in every document (Data Attribution Statement, page 1).
REQUIRED = "©SEPA 2025; this SEPA product is licenced under the Open Government Licence 3.0."

COASTAL_DOCUMENT = "Coastal Flood Maps v3.0 - Data Attribution Statement.pdf"
ALL_SOURCES_DOCUMENT = "Flood Map v3.0 - Data Attribution Statements (All Sources).pdf"
DOCUMENT_DATES = {COASTAL_DOCUMENT: "2025-02-25", ALL_SOURCES_DOCUMENT: "2025-02-05"}
# The documents the page hosts and links, byte for byte as SEPA issued them (Dataset Documentation, section 4: the
# statements "must also be linked to as a locally hosted copy"). document -> name under OUT/floods/statements/
HOSTED = {
    COASTAL_DOCUMENT: "coastal-flood-maps-v3.0-data-attribution-statement.pdf",
    ALL_SOURCES_DOCUMENT: "flood-map-v3.0-data-attribution-statements-all-sources.pdf",
}
HOSTED_URL = "/data/city3d/floods/statements/"

_COASTAL = (
    ("Airbus", 1, ("IR Aerial Photography-©GeoPerspectives. • Digital Terrain/Surface Model- ©GeoPerspectives. • "
                   "Lidar Digital Terrain Models and Digital Surface Models- ©Infoterra Ltd.",)),
    ("Caledonian Maritime Assets Ltd", 1, ("Tide gauge data supplied by Caledonian Maritime Assets Ltd",)),
    ("Centre for Environment, Fisheries and Aquaculture Science", 1, ("© Crown copyright, 2015",)),
    ("Environment Agency", 1, (
        "© Environment Agency May 2010",
        "Environment Agency copyright and/or database right 2016. All rights reserved.",
        "This study uses data from Environment Agency provided by the British Oceanographic Data Centre and funded "
        "by UKCFF.",
        "© Environment Agency May 2019")),
    ("European Marine Energy Centre", 2, ("Wave buoy data supplied by European Marine Energy Centre Ltd",)),
    ("Geoinformation Group", 2, ("© Cities Revealed Lidar copyright, the Geoinformation Group.",)),
    ("Getmapping", 2, ("© Bluesky International Ltd and Getmapping Plc 2025",)),
    ("Intermap", 2, ("Nextmap © Intermap",)),
    ("Marine Scotland", 2, ("O'Hara Murray, R., Campbell, L. 2021. East Coast of Lewis and Harris Climatology 1.02. "
                            "https://doi.org/10.7489/12042-1",)),
    ("Met Office", 2, ("© Crown copyright 2023, Met Office",)),
    ("Met Office Hadley Centre", 2, (
        "Hadley Centre for Climate Prediction and Research (2017): UKCP09: Land and marine past climate and future "
        "scenario projections data for the UK. Centre for Environmental Data Analysis, 2012",
        "Met Office Hadley Centre (2018): UKCP18 Time-mean Sea Level Projections. Centre for Environmental Data "
        "Analysis, 2021.")),
    ("OceanWise", 2, ("© British Crown and OceanWise, 2025. All rights reserved. License No. EK001-20140401.",)),
    ("Ordnance Survey", 3, ("© Crown copyright and database rights 2025 OS PSGA Member Licence.",)),
    ("Scottish Environment Protection Agency", 3, ("© SEPA (2019)",)),
    ("Scottish Government", 3, ("Crown Copyright Scottish Government, SEPA and Scottish Water (2012)",
                                "Crown Copyright Scottish Government and SEPA (2014)")),
    ("Scottish Natural Heritage", 3, ("Scottish Natural Heritage 2005",)),
    ("UK Government", 3, ("© Crown copyright, 2015",)),
    ("UK Hydrographic Office", 3, (
        "Tidal data provided by the UKHO has been used under licence. ©Crown Copyright 2021, UKHO and the Keeper of "
        "Public Records.",
        "Maps derived from UKHO’s raw VORF data - © Crown Copyright and/or database rights. Reproduced by permission "
        "of the Keeper of Public Records and the UK Hydrographic Office (www.ukho.gov.uk/copyright)")),
)

_RIVER = (
    ("Aberdeen Harbour Master", 4, ("©Aberdeen Harbour Board (2014)",)),
    ("Aberdeenshire Lidar", 4, ("Aberdeenshire Council, Aberdeen City Council, James Hutton Institute, Scottish "
                                "Environment Protection Agency (2016)",)),
    ("Airbus", 4, ("IR Aerial Photography-©GeoPerspectives. • Digital Terrain/Surface Model- ©GeoPerspectives. • "
                   "Lidar Digital Terrain Models and Digital Surface Models- ©Infoterra Ltd.",)),
    ("UK Centre for Ecology & Hydrology", 4, (
        "Some features of this map are based on digital spatial data licensed from the UK Centre for Ecology & "
        "Hydrology © UKCEH. Defra, Met Office and Department for Infrastructure © Crown copyright © Cranfield "
        "University. © James Hutton Institute. Ordnance Survey data © Crown copyright and database right 2025.",)),
    ("Environment Agency", 4, (
        "Environment Agency copyright and/or database right 2016. All rights reserved.",
        "This study uses data from Environment Agency provided by the British Oceanographic Data Centre and funded "
        "by UKCFF.")),
    ("Geoinformation Group", 4, ("© Cities Revealed Lidar copyright, the Geoinformation Group.",)),
    ("Getmapping", 4, ("© Bluesky International Ltd and Getmapping Plc 2025",)),
    ("Intermap", 5, ("Nextmap © Intermap",)),
    ("National River Flow Archive", 5, ("Data from the UK National River Flow Archive",)),
    ("Ordnance Survey", 5, ("© Crown copyright and database rights 2025 OS PSGA Member Licence.",)),
    ("Scottish Forestry", 5, ("Contains Scottish Forestry information licensed under the Open Government Licence "
                              "v3.0",)),
    ("Scottish Government", 5, ("Crown Copyright Scottish Government, SEPA and Scottish Water (2012)",
                                "Crown Copyright Scottish Government and SEPA (2014)")),
    ("Transport Scotland", 5, ("This information is published under an OGL licence. Some data is derived from "
                               "information provided by Transport Scotland under an OGL.",)),
    ("UK Hydrographic Office", 5, ("Tidal data provided by the UKHO has been used under licence. ©Crown Copyright "
                                   "2021, UKHO and the Keeper of Public Records.",)),
)

_SURFACE_WATER = (
    ("Aberdeenshire LiDAR", 6, ("Aberdeenshire Council, Aberdeen City Council, James Hutton Institute, Scottish "
                                "Environment Protection Agency (2016)",)),
    ("Airbus", 6, ("IR Aerial Photography-©GeoPerspectives. • Digital Terrain/Surface Model- ©GeoPerspectives. • "
                   "Lidar Digital Terrain Models and Digital Surface Models- ©Infoterra Ltd.",)),
    ("Channel Coastal Observatory", 6, ("Image courtesy of Channel Coastal Observatory",)),
    ("Environment Agency", 6, (
        "© Environment Agency copyright and/or database right 2015. All rights reserved.",
        "Contains public sector information licenced under the Open Government Licence v3.0")),
    ("GetMapping", 6, ("© Bluesky International Ltd and Getmapping Plc (2021)",)),
    ("Glasgow City Council", 6, ("© Glasgow City Council (2019)",)),
    ("Historic Environment Scotland", 6, (
        "This data is Crown Copyright and is reproduced with the permission of Historic Environment Scotland (HES), "
        "under delegated authority from The Keeper of Public Records. www.historicenvironment.scot",
        "All intellectual property rights in this data is owned by Historic Environment Scotland (HES), and is "
        "reproduced with the permission of HES, www.historicenvironment.scot")),
    ("Met Office Hadley Centre", 7, ("© Copyright 2018, UKCP-Data. All rights reserved.",)),
    ("NERC EDS Centre for Environmental Data Analysis", 7, (
        "Chan, S.C.; Dale, M.; Fowler, H.J.; Kendon, E.J. (2022): Extreme precipitation return level changes at 1, 3, "
        "6, 12, 24 hours for 2050 and 2070, derived from UKCP Local Projections on a 5km grid for the "
        "FUTURE-DRAINAGE Project. NERC EDS Centre for Environmental Data Analysis, 31 October 2022. "
        "https://dx.doi.org/10.5285/18f83caf9bdf4cb4803484d8dce19eef",)),
    ("Ordnance Survey", 7, ("© Crown copyright and database rights 2025 OS PSGA Member Licence.",
                            "Contains OS data © Crown copyright and database right 2021")),
    ("Scottish Borders Council", 7, ("Contains information supplied by Scottish Borders Council (2017)",)),
    ("Scottish Canals", 7, ("Contains Scottish Canals information licensed under the Open Government Licence v3.0",)),
    ("Scottish Environment Protection Agency", 7, (
        "© SEPA (2019)",
        "Contains SEPA data © Scottish Environment Protection Agency and database right 2021. All rights reserved © "
        "Crown copyright and database rights 2021 OS AC000825128")),
    ("Scottish Government", (7, 8), ("Crown Copyright Scottish Government, SEPA and Scottish Water (2012)",
                                     "Crown Copyright Scottish Government and SEPA (2014)",
                                     "Crown Copyright Scottish Government and Furgo (2020)",
                                     "Crown Copyright Scottish Government and Furgo (2021)")),
    ("Scottish Local Authorities", 8, ("Based on data supplied by Scottish Local Authorities",)),
    ("Scottish Natural Heritage (Nature Scot)", 8, (
        "© Scottish Natural Heritage (2005)",
        "Contains public sector information licensed under the Open Government Licence v3.0")),
    ("Scottish Water", 8, ("© Scottish Water (2021)",)),
    ("Transport Scotland", 8, (
        "© Transport Scotland (2021)",
        "This information is published under an OGL licence. Some data is derived from information provided by "
        "Transport Scotland under an OGL.")),
    ("UK Centre for Ecology & Hydrology", 8, (
        "Some features of this map are based on digital spatial data licensed from the UK Centre for Ecology & "
        "Hydrology, © UKCEH. Contains OS data © Crown copyright and database right 2020",)),
    ("Wallingford HydroSolutions", 8, (
        "Some features of this map are based on digital spatial data licenced from Wallingford HydroSolutions, © "
        "Wallingford HydroSolutions 2017",)),
)

# source slug -> (document, heading of the section, entries)
SOURCES = {
    "coastal": (COASTAL_DOCUMENT, "Flood Map Version 3.0 - Coastal Dataset", _COASTAL),
    "river": (ALL_SOURCES_DOCUMENT, "River Flood Maps", _RIVER),
    "surface-water": (ALL_SOURCES_DOCUMENT, "Surface Water & Small Watercourses", _SURFACE_WATER),
}
TITLES = {
    "coastal": "Coastal Flood Maps",
    "river": "River Flood Maps",
    "surface-water": "Surface Water & Small Watercourses Flood Maps",
}
# The all-sources document (5 February 2025) has its own coastal section. It differs from the coastal document
# (25 February 2025) in two places: this holder's line says 2015 there and 2005 here, and it has no entry for the
# second holder below, which the coastal document has.
COASTAL_DIFFERENCE = ("Scottish Natural Heritage", "Scottish Natural Heritage 2015")
COASTAL_ONLY_HOLDER = "UK Government"


def statements(source: str) -> dict:
    """What a page shows for one flood source: where the statements come from and every entry, word for word."""
    document, heading, entries = SOURCES[source]
    return {
        "title": TITLES[source],
        "document": document,
        "url": HOSTED_URL + HOSTED[document],
        "document_date": DOCUMENT_DATES[document],
        "section": heading,
        "required": REQUIRED,
        "entries": [{"holder": holder, "pages": [page] if isinstance(page, int) else list(page), "text": list(text)}
                    for holder, page, text in entries],
    }


def documents(sources: tuple[str, ...]) -> list[dict]:
    """The hosted documents that apply to these flood sources, each once: what to call it and where it is served."""
    names = dict.fromkeys(SOURCES[source][0] for source in sources)
    return [{"name": f"{name.removesuffix('.pdf')}, {DOCUMENT_DATES[name]} (PDF)", "url": HOSTED_URL + HOSTED[name]}
            for name in names]


def flat(source: str) -> str:
    """The statements of one source as one run of text, for a record's `attribution`.

    Entries are separated by "; " and a holder's paragraphs by a space, so no statement is reworded. The run ends with
    a full stop only if SEPA's last words do not.
    """
    info = statements(source)
    head = f"{info['title']} (SEPA's {info['document'].removesuffix('.pdf')}, {info['document_date']}):"
    body = "; ".join(f"{entry['holder']}: {' '.join(entry['text'])}" for entry in info["entries"])
    return f"{head} {body}" + ("" if body.endswith(".") else ".")
