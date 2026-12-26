"""Culinary regions: which part of the world a dish's home country cooks like (D064).

Used to suggest something from a region the user has not tried, and to mix the
dishes shown in onboarding.  A region never unlocks anything (D039, D046).
"""

from __future__ import annotations

from typing import Final

_COUNTRIES_BY_REGION: Final[dict[str, tuple[str, ...]]] = {
    "United States and Canada": ("Canada", "United States"),
    "Mexico and Central America": (
        *("Belize", "Costa Rica", "El Salvador", "Guatemala", "Honduras", "Mexico", "Nicaragua"),
        "Panama",
    ),
    "Caribbean": (
        *("Antigua and Barbuda", "Aruba", "Bahamas", "Barbados", "Bermuda", "Cayman Islands"),
        *("Cuba", "Curaçao", "Dominica", "Dominican Republic", "Grenada", "Guadeloupe", "Haiti"),
        *("Jamaica", "Martinique", "Montserrat", "Puerto Rico", "Saint Kitts and Nevis"),
        *("Saint Lucia", "Saint Vincent and the Grenadines", "Trinidad and Tobago"),
        "US Virgin Islands",
    ),
    "South America": (
        *("Argentina", "Bolivia", "Brazil", "Chile", "Colombia", "Ecuador", "French Guiana"),
        *("Guyana", "Paraguay", "Peru", "Suriname", "Uruguay", "Venezuela"),
    ),
    "Northern Europe": (
        *("Denmark", "Estonia", "Finland", "Iceland", "Ireland", "Latvia", "Lithuania", "Norway"),
        *("Sweden", "United Kingdom"),
    ),
    "Western Europe": (
        *("Austria", "Belgium", "France", "Germany", "Luxembourg", "Monaco", "Netherlands"),
        "Switzerland",
    ),
    "Southern Europe": (*("Andorra", "Cyprus", "Greece", "Italy", "Malta", "Portugal", "Spain"),),
    "Eastern Europe": (
        *("Albania", "Belarus", "Bosnia and Herzegovina", "Bulgaria", "Croatia", "Czechia"),
        *("Hungary", "Kosovo", "Moldova", "Montenegro", "North Macedonia", "Poland", "Romania"),
        *("Russia", "Serbia", "Slovakia", "Slovenia", "Ukraine"),
    ),
    "Caucasus and Central Asia": (
        *("Afghanistan", "Armenia", "Azerbaijan", "Georgia", "Kazakhstan", "Kyrgyzstan"),
        *("Mongolia", "Tajikistan", "Turkmenistan", "Uzbekistan"),
    ),
    "Middle East and North Africa": (
        *("Algeria", "Bahrain", "Egypt", "Iran", "Iraq", "Israel", "Jordan", "Kuwait", "Lebanon"),
        *("Libya", "Morocco", "Oman", "Palestine", "Qatar", "Saudi Arabia", "Syria", "Tunisia"),
        *("Turkey", "United Arab Emirates", "Yemen"),
    ),
    "West and Central Africa": (
        *("Benin", "Burkina Faso", "Cameroon", "Cape Verde", "Central African Republic", "Chad"),
        *("Côte d'Ivoire", "DR Congo", "Democratic Republic of the Congo", "Equatorial Guinea"),
        *("Gabon", "Gambia", "Ghana", "Guinea", "Guinea-Bissau", "Ivory Coast", "Liberia", "Mali"),
        *("Mauritania", "Niger", "Nigeria", "Republic of the Congo", "Senegal", "Sierra Leone"),
        *("São Tomé and Príncipe", "Togo"),
    ),
    "East and Southern Africa": (
        *("Angola", "Botswana", "Burundi", "Comoros", "Djibouti", "Eritrea", "Ethiopia", "Kenya"),
        *("Madagascar", "Malawi", "Mauritius", "Mozambique", "Namibia", "Rwanda", "Réunion"),
        *("Seychelles", "Somalia", "South Africa", "South Sudan", "Sudan", "Tanzania", "Uganda"),
        *("Zambia", "Zimbabwe"),
    ),
    "South Asia": (
        *("Bangladesh", "Bhutan", "India", "Maldives", "Nepal", "Pakistan", "Sri Lanka", "Tibet"),
    ),
    "East Asia": (
        *("China", "Hong Kong", "Japan", "Macau", "North Korea", "South Korea", "Taiwan"),
    ),
    "Southeast Asia": (
        *("Brunei", "Cambodia", "Indonesia", "Laos", "Malaysia", "Myanmar", "Philippines"),
        *("Singapore", "Thailand", "Timor-Leste", "Vietnam"),
    ),
    "Oceania": (
        *("Australia", "Cook Islands", "Fiji", "French Polynesia", "Guam", "Marshall Islands"),
        *("New Caledonia", "New Zealand", "Papua New Guinea", "Samoa", "Tonga", "Vanuatu"),
    ),
}
REGIONS: Final[dict[str, str]] = {
    country: region for region, countries in _COUNTRIES_BY_REGION.items() for country in countries
}
