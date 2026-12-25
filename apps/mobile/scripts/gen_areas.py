"""Build src/personal/area/areas.json: the named areas a phone location can become (D069).

Each area is a set of cities, or of neighbourhoods in San Francisco, San Jose and
Oakland.  The phone does not carry the outlines: it gets a few points per area and
takes the area of the nearest one, so nothing is looked up over the network.  An area
with a radius is a circle inside another one, and is looked at first.

    python3 scripts/gen_areas.py CACHE_DIR      (needs shapely, scipy, numpy)

Outlines are downloaded into CACHE_DIR: cities from the US Census Bureau (public
domain, copy at github.com/generalpiston/geojson-us-city-boundaries), and
neighbourhoods from github.com/codeforgermany/click_that_hood.
"""

import json
import os
import sys
import urllib.request

import numpy as np
from scipy.cluster.vq import kmeans2
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import shape
from shapely.ops import unary_union

CITY = "https://raw.githubusercontent.com/generalpiston/geojson-us-city-boundaries/master/cities/ca/{}.json"
HOODS = "https://raw.githubusercontent.com/codeforgermany/click_that_hood/main/public/data/{}.geojson"
OUT = os.path.join(os.path.dirname(__file__), "..", "src", "personal", "area", "areas.json")
# Some cities share a name with a place elsewhere in California: longitudes, then latitudes, of the Bay Area.
BAY = (-123.7, -121.2), (36.8, 39.0)
# For some names the source has only another place: Mountain View near Martinez, El Cerrito in Riverside County.
# These points were placed by hand, from the towns' streets and parks.
WRONG_OUTLINE = {"mountain-view"}
BY_HAND = {
    "mountain-view": [
        [37.394, -122.079], [37.402, -122.11], [37.422, -122.084], [37.409, -122.101], [37.401, -122.06], [37.369, -122.08], [37.362, -122.075],
        [37.427, -122.074], [37.383, -122.092], [37.425, -122.097], [37.38, -122.073], [37.405, -122.078], [37.392, -122.096],
    ],
    "albany-el-cerrito": [[37.925, -122.317], [37.915, -122.308], [37.904, -122.301], [37.918, -122.296]],
}
KX, KY = 88.2, 111.0  # km per degree of longitude and latitude near 37.6 N

# id, name, [cities]. The first city is the one written in an address link.
CITIES = {
    "San Mateo County": [
        ("san-mateo", "San Mateo", ["San Mateo", "Hillsborough"]),
        ("burlingame-millbrae", "Burlingame and Millbrae", ["Burlingame", "Millbrae"]),
        ("daly-city", "Daly City and Colma", ["Daly City", "Colma", "Broadmoor"]),
        ("south-san-francisco", "South San Francisco", ["South San Francisco", "Brisbane"]),
        ("san-bruno", "San Bruno", ["San Bruno"]),
        ("pacifica", "Pacifica", ["Pacifica"]),
        ("half-moon-bay", "Half Moon Bay and Montara", ["Half Moon Bay", "Montara", "El Granada", "Moss Beach"]),
        ("foster-city", "Foster City", ["Foster City"]),
        ("san-carlos-belmont", "San Carlos and Belmont", ["San Carlos", "Belmont"]),
        ("redwood-city", "Redwood City", ["Redwood City", "Emerald Lake Hills", "North Fair Oaks"]),
        ("menlo-park", "Menlo Park and Atherton", ["Menlo Park", "Atherton", "Portola Valley", "Woodside"]),
    ],
    "Santa Clara County": [
        ("palo-alto", "Palo Alto and Stanford", ["Palo Alto", "East Palo Alto", "Stanford"]),
        ("mountain-view", "Mountain View", ["Mountain View"]),
        ("los-altos", "Los Altos", ["Los Altos", "Los Altos Hills"]),
        ("sunnyvale", "Sunnyvale", ["Sunnyvale"]),
        ("cupertino", "Cupertino", ["Cupertino"]),
        ("santa-clara", "Santa Clara", ["Santa Clara"]),
        ("campbell", "Campbell", ["Campbell"]),
        ("los-gatos-saratoga", "Los Gatos and Saratoga", ["Los Gatos", "Saratoga", "Monte Sereno"]),
        ("milpitas", "Milpitas", ["Milpitas"]),
        ("morgan-hill", "Morgan Hill", ["Morgan Hill", "San Martin"]),
        ("gilroy", "Gilroy", ["Gilroy"]),
    ],
    "Alameda County": [
        ("berkeley", "Berkeley", ["Berkeley", "Kensington"]),
        ("albany-el-cerrito", "Albany and El Cerrito", ["Albany", "El Cerrito"]),
        ("emeryville", "Emeryville", ["Emeryville"]),
        ("alameda", "Alameda", ["Alameda"]),
        ("san-leandro", "San Leandro", ["San Leandro", "San Lorenzo", "Ashland"]),
        ("hayward", "Hayward", ["Hayward", "Cherryland", "Fairview"]),
        ("castro-valley", "Castro Valley", ["Castro Valley"]),
        ("union-city", "Union City", ["Union City"]),
        ("fremont", "Fremont", ["Fremont"]),
        ("newark", "Newark", ["Newark"]),
        ("dublin", "Dublin", ["Dublin"]),
        ("pleasanton", "Pleasanton", ["Pleasanton", "Sunol"]),
        ("livermore", "Livermore", ["Livermore"]),
    ],
    "Contra Costa County": [
        ("richmond-san-pablo", "Richmond and San Pablo", ["Richmond", "San Pablo", "El Sobrante", "Point Richmond"]),
        ("pinole-hercules", "Pinole and Hercules", ["Pinole", "Hercules", "Rodeo", "Crockett"]),
        ("martinez", "Martinez", ["Martinez"]),
        ("concord", "Concord", ["Concord", "Clayton", "Pacheco"]),
        ("pleasant-hill", "Pleasant Hill", ["Pleasant Hill"]),
        ("walnut-creek", "Walnut Creek", ["Walnut Creek"]),
        ("lafayette-orinda", "Lafayette and Orinda", ["Lafayette", "Orinda", "Moraga"]),
        ("danville-alamo", "Danville and Alamo", ["Danville", "Alamo", "Diablo", "Blackhawk"]),
        ("san-ramon", "San Ramon", ["San Ramon"]),
        ("pittsburg", "Pittsburg", ["Pittsburg", "Bay Point"]),
        ("antioch", "Antioch", ["Antioch"]),
        ("brentwood-oakley", "Brentwood and Oakley", ["Brentwood", "Oakley", "Discovery Bay", "Byron"]),
    ],
    "Marin County": [
        ("sausalito-mill-valley", "Sausalito and Mill Valley", ["Mill Valley", "Sausalito", "Tiburon", "Belvedere", "Belvedere Tiburon", "Marin City", "Strawberry"]),
        ("corte-madera-larkspur", "Corte Madera and Larkspur", ["Larkspur", "Corte Madera", "Kentfield"]),
        ("san-rafael", "San Rafael", ["San Rafael"]),
        ("san-anselmo-fairfax", "San Anselmo and Fairfax", ["San Anselmo", "Fairfax", "Ross", "Lagunitas"]),
        ("novato", "Novato", ["Novato"]),
    ],
    "Sonoma, Napa and Solano": [
        ("petaluma", "Petaluma", ["Petaluma"]),
        ("rohnert-park-cotati", "Rohnert Park and Cotati", ["Rohnert Park", "Cotati"]),
        ("santa-rosa", "Santa Rosa", ["Santa Rosa"]),
        ("sebastopol", "Sebastopol", ["Sebastopol"]),
        ("windsor-healdsburg", "Windsor and Healdsburg", ["Healdsburg", "Windsor"]),
        ("sonoma", "Sonoma", ["Sonoma", "Boyes Hot Springs", "El Verano"]),
        ("napa", "Napa", ["Napa"]),
        ("yountville-st-helena", "Yountville and St. Helena", ["St. Helena", "Yountville", "Calistoga"]),
        ("american-canyon", "American Canyon", ["American Canyon"]),
        ("vallejo", "Vallejo", ["Vallejo"]),
        ("benicia", "Benicia", ["Benicia"]),
        ("fairfield-suisun", "Fairfield and Suisun City", ["Fairfield", "Suisun City"]),
        ("vacaville", "Vacaville", ["Vacaville"]),
        ("dixon", "Dixon", ["Dixon"]),
    ],
}
# group, city, file, [(id, name, [neighbourhoods])].  A last entry of None takes the ones left over.
SPLIT = [
    ("San Francisco", "San Francisco", "san-francisco", [
        ("sf-financial-district", "Financial District and Chinatown", ["Financial District", "Chinatown"]),
        ("sf-north-beach", "North Beach and Russian Hill", ["North Beach", "Russian Hill"]),
        ("sf-downtown", "Union Square and Civic Center", ["Downtown/Civic Center", "Nob Hill"]),
        ("sf-soma", "SoMa and Mission Bay", ["South of Market"]),
        ("sf-marina", "Marina and Pacific Heights", ["Marina", "Pacific Heights", "Presidio Heights", "Presidio"]),
        ("sf-hayes-valley", "Hayes Valley and the Haight", ["Western Addition", "Haight Ashbury"]),
        ("sf-mission", "Mission and Bernal Heights", ["Mission", "Bernal Heights"]),
        ("sf-castro", "Castro and Noe Valley", ["Castro/Upper Market", "Noe Valley", "Twin Peaks", "Diamond Heights", "Glen Park"]),
        ("sf-potrero", "Potrero Hill and Dogpatch", ["Potrero Hill"]),
        ("sf-richmond", "Richmond District", ["Inner Richmond", "Outer Richmond", "Seacliff"]),
        ("sf-sunset", "Sunset District", ["Inner Sunset", "Outer Sunset", "Parkside", "Golden Gate Park"]),
        ("sf-west-portal", "West Portal and Lakeshore", ["West of Twin Peaks", "Lakeshore"]),
        ("sf-excelsior", "Excelsior and Ingleside", ["Excelsior", "Outer Mission", "Crocker Amazon", "Ocean View"]),
        ("sf-bayview", "Bayview and Visitacion Valley", ["Bayview", "Visitacion Valley"]),
        ("sf-treasure-island", "Treasure Island", ["Treasure Island/YBI"]),
    ]),
    ("Santa Clara County", "San Jose", "san-jose", [
        ("san-jose-downtown", "Downtown San Jose", ["Downtown", "Rose Garden", "Burbank", "Buena Vista"]),
        ("san-jose-north", "North San Jose and Berryessa", ["North San Jose", "North Valley", "Berryessa"]),
        ("san-jose-east", "East San Jose and Evergreen", ["Alum Rock-East Foothills", "East San Jose", "Evergreen", "Fairgrounds"]),
        ("san-jose-west", "West San Jose", ["West San Jose"]),
        ("san-jose-willow-glen", "Willow Glen and Cambrian", ["Willow Glen", "Cambrian Park"]),
        ("san-jose-south", "South San Jose", ["Almaden Valley", "Blossom Valley", "Santa Teresa", "Edenvale-Seven Trees"]),
    ]),
    ("Alameda County", "Oakland", "oakland", [
        ("oakland-downtown", "Downtown Oakland", [
            "Downtown", "Civic Center", "Chinatown", "Old City-Produce And Waterfront", "Produce And Waterfront",
            "Merritt", "Lake Merritt", "Northgate", "Lakewide", "Adams Point", "Ralph Bunche", "Oak Center", "Prescott",
            "South Prescott", "Acorn-Acorn Industrial", "McClymonds", "Clawson", "Hoover-Foster", "Peralta-Laney",
            "Cleveland Heights", "Grand Lake", "Lakeshore", "Trestle Glen", "Crocker Highland", "Waverly", "Oakland Ave-Harrison St", "San Pablo Gateway",
        ]),
        ("oakland-temescal", "Temescal and Rockridge", [
            "Temescal", "Rockridge", "Upper Rockridge", "Piedmont Avenue", "Mosswood", "Pill Hill", "Longfellow", "Bushrod",
            "Santa Fe", "Golden Gate", "Gaskill", "Paradise Park", "Fairview Park", "Shafter", "Claremont", "Mountain View Cemetery",
            "Hiller Highlands", "Panoramic Hill", "Glen Highlands", "Merriwood", "Piedmont",
        ]),
        ("oakland-east", "East Oakland", None),
    ]),
]


def fetch(cache, url):
    path = os.path.join(cache, url.rsplit("/", 1)[1])
    if not os.path.exists(path):
        try:
            with urllib.request.urlopen(url) as r, open(path + ".part", "wb") as w:
                w.write(r.read())
            os.rename(path + ".part", path)
        except urllib.error.HTTPError:
            return None
    with open(path) as f:
        return json.load(f)["features"]


def outline(features):
    return unary_union([shape(f["geometry"]).buffer(0) for f in features])


def inside(poly, n, rng):
    """n random points in the outline, as km."""
    x0, y0, x1, y1 = poly.bounds
    out = np.empty((0, 2))
    while len(out) < n:
        p = rng.uniform((x0, y0), (x1, y1), (n * 4, 2))
        out = np.vstack([out, p[contains_xy(poly, p[:, 0], p[:, 1])]])
    return out[:n] * (KX, KY)


def main():
    cache = sys.argv[1]
    os.makedirs(cache, exist_ok=True)
    rng = np.random.default_rng(1)
    areas = []
    for group, rows in CITIES.items():
        for slug, name, cities in rows:
            polys = []
            for c in cities:
                f = fetch(cache, CITY.format(c.lower().replace(" ", "-")))
                if f is None:
                    print("no outline:", c)
                else:
                    polys.append(outline(f))
            areas.append((slug, name, group, cities[0], cities, unary_union(polys)))
    for group, city, file, rows in SPLIT:
        features = fetch(cache, HOODS.format(file))
        left = {f["properties"]["name"] for f in features}
        for slug, name, hoods in rows:
            hoods = sorted(left) if hoods is None else hoods
            missing = set(hoods) - {f["properties"]["name"] for f in features}
            if missing:
                print("unknown neighbourhoods:", slug, missing)
            left -= set(hoods)
            areas.append((slug, name, group, city, [city], outline([f for f in features if f["properties"]["name"] in hoods])))
        if left:
            print("left over in", city, left)

    out, seeds, owner = [], [], []
    for i, (slug, name, group, city, cities, poly) in enumerate(areas):
        km2 = poly.area * KX * KY
        k = int(np.clip(round(km2 / 3), 4, 30))
        pts = inside(poly, 2000, rng)
        c, _ = kmeans2(pts, k, seed=2, minit="++")
        points = [[round(y / KY, 3), round(x / KX, 3)] for x, y in c]
        points = [p for p in points if BAY[0][0] < p[1] < BAY[0][1] and BAY[1][0] < p[0] < BAY[1][1]]
        points = ([] if slug in WRONG_OUTLINE else points) + BY_HAND.get(slug, [])
        out.append({"id": slug, "name": name, "group": group, "city": city, "cities": cities, "points": points})
        seeds += [(lon * KX, lat * KY) for lat, lon in out[-1]["points"]]
        owner += [i] * len(points)
    # How often the nearest point names the outline the person is in.
    tree, owner = cKDTree(seeds), np.array(owner)
    total = 0
    for i, a in enumerate(areas):
        d, near = tree.query(inside(a[5], 2000, rng))
        right = float((owner[near] == i).mean())
        total += right
        if right < 0.85 or d.max() > 6:
            print(f"{a[0]:26} {right:.0%} right, farthest {d.max():.1f} km")
    print(f"{len(areas)} areas, {len(seeds)} points, {total / len(areas):.1%} right on average")

    # Downtown San Mateo is the first area with dishes, inside the city's area: a circle, looked at first.
    out.insert(0, {"id": "san-mateo-downtown", "name": "Downtown San Mateo", "group": "San Mateo County", "city": "San Mateo",
                   "cities": ["San Mateo"], "points": [[37.566, -122.324]], "radius_km": 0.9})
    with open(OUT, "w") as f:
        f.write("[\n" + ",\n".join(json.dumps(a) for a in out) + "\n]\n")


if __name__ == "__main__":
    main()
