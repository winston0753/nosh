"""The seven food limits of onboarding, and what a dish must not show (D063).

A dish is hidden if its catalog facts or the restaurant's own menu wording show
the item.  Words are matched loosely on purpose: hiding a dish that would have
been fine is acceptable, showing one that is not is a failure.  This is not an
allergy check and must never be described as one.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Collection, Iterable
from dataclasses import dataclass
from typing import Final, Literal, get_args

FoodLimit = Literal["meat_and_fish", "pork", "beef", "fish", "shellfish", "dairy", "spicy"]
FOOD_LIMITS: Final[tuple[FoodLimit, ...]] = get_args(FoodLimit)

# "Medium" on the catalog's scale of 0 to 3.
SPICY_FROM: Final = 2
MEATLESS_PROTEINS: Final = frozenset({"cheese", "egg", "legume", "none", "tofu"})

# Phrases that name a food by another one.  Only sure ones: "vegetarian chicken"
# still counts as chicken.  A comma between the words keeps them apart.
_FALSE_FRIENDS: Final = {
    # A burger or patty is beef unless the words right before it name something else.
    **{
        f"{other} {shape}": other
        for other in (
            *("turkey", "chicken", "fish", "salmon", "tuna", "shrimp", "crab", "lamb", "pork"),
            *("veggie", "vegetarian", "vegetable", "vegan", "garden", "black bean", "falafel"),
        )
        for shape in ("burger", "patty", "patties")
    },
    "oyster mushroom": "mushroom",
    "beefsteak tomato": "tomato",
    "beef tomato": "tomato",
    "crab apple": "apple",
    "crab meat": "crab",
    "goat cheese": "cheese",
    "buffalo mozzarella": "mozzarella",
    "kidney bean": "bean",
    "bean curd": "tofu",
    "hamburger bun": "bun",
    "burger bun": "bun",
    "hot dog bun": "bun",
    "steak fries": "fries",
    "duck sauce": "sauce",
    "gai lan": "greens",
    "kai lan": "greens",
    "gai choy": "greens",
    "swiss chard": "chard",
    "jack fruit": "fruit",
    "coconut milk": "coconut",
    "coconut cream": "coconut",
    "soy milk": "soy",
    "almond milk": "almond",
    "oat milk": "oat",
    "peanut butter": "peanut",
    "almond butter": "almond",
    "butter bean": "bean",
    "butter lettuce": "lettuce",
    "vegetable broth": "vegetable",
    "vegetable stock": "vegetable",
    "vegetable egg roll": "vegetable",
    "veggie egg roll": "vegetable",
}

# Each word also matches its plural.  An asterisk stands for any letters.
# Meat that menus and the catalog do not say the animal of.
_UNNAMED_MEAT: Final = """
    meat, meatball, meatloaf, mincemeat, sausage, hot dog, hotdog, corn dog, corndog, chili dog,
    frankfurter, frank, wiener, vienna, brat, bratwurst, wurst, knockwurst, bologna, baloney,
    salami, salame, salumi, salume, salchicha, salchipapa, salchichon, saucisse, saucisson,
    cervelat, leberkase, haggis, scrapple, hot link, jerky, cold cut, charcuterie, embutido,
    pate, terrine, rillette, boudin, cassoulet, patty, patties, slider, bolognese, ragu, ragout,
    demi glace, *rib, *loin, chops, cheek, shank, trotter, gelatin, gelatine, marshmallow,
    panna cotta, carne, carnes, birria, quesabirria, barbacoa, doner, donair, lomo, costilla,
    albondiga, picadillo, giniling, menudo, pozole, posole, alambre, campechano, discada,
    polpette, polpetta, polpettone, mapo, ma po, rou, combination, mixed grill, dolma, cabbage roll,
    bangers, shepherds pie, cottage pie, sloppy joe
"""
_PORK: Final = """
    pork*, belly, ham, *bacon*, blt, cobb, club sandwich, benedict, prosciutto, pancetta, guanciale,
    speck, lardon, lardo, lard, manteca, chorizo, pepperoni, soppressata, sopressata, mortadella,
    capicola, capicollo, capocollo, coppa, finocchiona, nduja, andouille, andouillette, linguica,
    longganisa, longanisa, longaniza, longsilog, kielbasa, cotechino, botifarra, butifarra,
    morcilla, sobrasada, polony, carnitas, al pastor, adobada, tocino, tocilog, pernil, cochinita,
    cochinillo, pibil, chuleta, cueritos, buche, cuban sandwich, cubano, medianoche, char siu,
    cha siu, char siew, charsiu, chashu, cha shu, siu yuk, siew yuk, lap cheong, lup cheong,
    lap cheung, lup cheung, lap chong, lop cheong, siu mai, shumai, shu mai, shaomai, siomai,
    xiao long bao, xiaolongbao, xlb, soup dumpling, wonton, won ton, potsticker, pot sticker,
    gyoza, egg roll, eggroll, lions head, dongpo, dong po, roujiamo, chinese hamburger,
    chinese burger, dan dan, dandan, zha jiang, zhajiang, jajangmyeon, jjajangmyeon, jajangmyun,
    jjajang, moo shu, mu shu, yangzhou, yang chow, yeung chow, young chow, cha lua, gio lua, thit,
    nem, heo, suon, xa xiu, com tam, bun cha, cha gio, banh xeo, tonkotsu, tonkatsu, donkatsu,
    katsudon, tonjiru, buta, butadon, kakuni, okonomiyaki, kurobuta, iberico, jamon, jambon,
    serrano ham, spam, musubi, chicharron, chicharon, lechon, liempo, baboy, sisig, pata, bagnet,
    dinuguan, adobo, adobong, lumpia, lumpiang, pancit, pansit, sinigang, pinakbet, bicol express,
    batchoy, samgyeopsal, samgyupsal, jeyuk, dwaeji, bossam, jokbal, gamjatang, soondae,
    tangsuyuk, budae, moo, muu, mu krob, mu ping, sai ua, sai oua, sai krok, naem, porchetta,
    maiale, amatriciana, gricia, norcina, salsiccia, salsicce, muffuletta, muffaletta,
    capricciosa, quattro stagioni, diavola, hawaiian pizza, italian sub, saltimbocca, porc,
    porco, choucroute, tartiflette, croque, lorraine, gammon, carbonara, pig, piglet, hog, sow,
    puerco, cerdo, sorpotel, pupusa, larb, laab, laap, lahb
"""
_BEEF: Final = """
    beef*, *steak*, *burger, whopper, brisket, *ribeye, filet mignon, filet, tri tip, chuck, flank,
    porterhouse, t bone, tomahawk, new york strip, ny strip, flat iron, london broil,
    chateaubriand, pot roast, prime rib, corned, reuben, french dip, au jus, philly,
    salisbury, stroganoff, wellington, bourguignon, bourguignonne, surf and turf, surf n turf,
    surf & turf, angus, wagyu, kobe, bulgogi, bulgoki, galbi, kalbi, galbitang, galbijjim,
    yukgaejang, yukhoe, seolleongtang, sullungtang, gomtang, chadol, chadolbagi, naengmyeon,
    naengmyun, gopchang, gyudon, gyu, gyutan, negimaki, sukiyaki, shabu, yakiniku, nikujaga,
    niku, pho bo, bo kho, bo luc lac, bun bo, bo vien, bo tai, nua, neua, nuea, bistek, tapsilog,
    bulalo, kare kare, kaldereta, caldereta, mechado, salpicao, pares, pastrami, pastirma,
    basturma, bresaola, carpaccio, tartare, sucuk, sujuk, soujouk, oxtail, ox, cow, calf, veal,
    tallow, suet, marrow, asada, asado, bistec, bisteca, bistecca, res, ternera, arrachera,
    entrana, suadero, cecina, machaca, matambre, milanesa, churrasco, picanha, ropa vieja,
    vaca, anticucho, boeuf, entrecote, onglet, bavette, tournedos, veau, manzo, vitello,
    osso buco, ossobuco, braciole, tagliata, boerewors, biltong, kebab, kabob, kebap, kabab, kofta,
    kofte, kafta, kefta, keftedes, koobideh, kubideh, kibbeh, kibbe, kibbi, adana, iskender,
    lahmacun, lahmajoun, lahmajun, sfiha, arayes, moussaka, pastitsio, keema, kheema, qeema,
    nihari, haleem, chapli, rendang, empanada
"""
_FISH: Final = """
    *fish*, seafood*, salmon*, tuna*, albacore, bluefin, bigeye, cod, lingcod, scrod, halibut,
    trout, steelhead, arctic char, *bass, tilapia, mackerel, sardine, sardina, sarde, anchovy,
    anchovies, anchoa, acciughe, alici, boqueron, herring, kipper, kippered, sole, flounder,
    snapper, grouper, haddock, pollock, hake, eel, unagi, unadon, unakyu, anago, hamachi,
    yellowtail, amberjack, kanpachi, kampachi, maguro, toro, chutoro, otoro, negitoro, ahi, mahi,
    mahimahi,
    wahoo, opah, cobia, escolar, saba, iwashi, sanma, hirame, engawa, katsuo, shima aji, madai,
    tai nigiri, aji nigiri, sake nigiri, sake maki, sake roll, sake sashimi, sake don, sake kama,
    branzino, bronzino, carp, pike, perch, sturgeon, caviar, roe, ikura, tobiko, masago,
    mentaiko, tarako, ankimo, shirasu, bottarga, surimi, krab, kanikama, crab stick,
    california roll, rainbow roll, dragon roll, philadelphia roll, kamaboko, naruto, narutomaki,
    chikuwa, oden, eomuk, odeng, odaeng, bonito, katsuobushi, takoyaki, okonomiyaki, dashi,
    furikake, ponzu, worcestershire, caesar, puttanesca, nicoise, bagna cauda, tonnato, nuoc mam,
    nuoc cham, mam, cha ca, ca kho, ca chien, ca hoi, pla, nam jim, tom yum, tom yam, som tum,
    som tam, papaya salad, talay, larb, laab, laap, lahb, budu, colatura, patis, bagoong,
    curry paste, kimchi, kimchee, lox, nova, gravlax, gravadlax, gefilte, poke, sushi, nigiri,
    sashimi, chirashi, omakase, tataki, tartare, carpaccio, crudo, ceviche, cebiche, tiradito,
    leche de tigre, bream, barramundi, basa, swai, pangasius, roughy, john dory, saury, sprat,
    smelt, skate, shark, stingray, marlin, mullet, turbot, plaice, pomfret, hilsa, ilish, rohu,
    surmai, machli, machhi, macchi, meen, macher, shad, bacalao, bacalhau, baccala, brandade,
    morue, pescado, pescador, pescaito, pesce, pescatore, pescatora, poisson, saumon, salmone,
    thon, tonno, atun, trucha, mojarra, huachinango, robalo, dorado, pargo, merluza, corvina,
    lenguado, meuniere, loup de mer, orata, isda, bangus, daing, tuyo, tinapa, galunggong,
    dilis, ikan, otak otak, saengseon, hoedeopbap, maeuntang, meuntang, myeolchi, whitebait,
    walleye, loach, gourami, dace, croaker, snakehead, snoek, kingklip, kapenta, vendace,
    bocachico, tambaqui, sand dab, kokotxa, marisco, mariscada, frutti di mare, fruits de mer,
    cioppino, bouillabaisse, paella, laksa, escabeche
"""
_SHELLFISH: Final = """
    shellfish, seafood*, *shrimp*, *prawn*, *crab*, krab, *lobster*, langoustine, langouste,
    langostino, langosta, crawfish, crayfish, crawdad, clam*, geoduck, mussel, *oyster*, scallop,
    squid*, calamari, calamar, calamares, octopus, cuttlefish, conch, scungilli, abalone, whelk,
    periwinkle, cockle, razor clam, urchin, uni, sea cucumber, sea snail, snail, escargot, ebi*,
    amaebi, kani, tako*, ika, hotate, hokkigai, mirugai, akagai, awabi, asari, kaki fry, kakiage,
    california roll, rainbow roll, dragon roll, spider roll, sushi, nigiri, sashimi, chirashi,
    omakase, scampi, camaron, camarones, gamba, gambero, gamberi, gamberetti, vongole, vongola,
    cozze, polpo, seppia, aragosta, astice, capesante, granchio, frutti di mare, fruits de mer,
    pescatore, pescatora, pulpo, chipiron, mejillon, almeja, ostion, ostra, jaiba, cangrejo,
    vieira, callo de hacha, choros, choritos, conchas negras, sepia, marisco, mariscada,
    campechana, aguachile, ceviche, cebiche, leche de tigre, jalea, crevette, homard, moule,
    huitre, coquille, saint jacques, st jacques, crabe, poulpe, thermidor, cioppino, bouillabaisse,
    paella, gumbo, jambalaya, etouffee, po boy, poboy, chowder, bisque, rangoon, surf and turf,
    surf n turf, surf & turf, combination, siu mai, shumai, shu mai, shaomai, siomai, har gow,
    har gau, ha gow, wonton, won ton, yangzhou, yang chow, yeung chow, young chow, belacan,
    terasi, xo sauce, shacha, sa cha, sambal, shito, laksa, nam prik, nam prik pao, curry paste,
    goong, gung, koong, tom yum, tom yam, som tum, som tam, papaya salad, talay, hoi tod, hoi jor,
    pla muk, poo pad, pu pad, tom thit, chao tom, bun tom, mam tom, mam ruoc, muc, cha gio,
    goi cuon, banh xeo, hipon, pusit, tahong, alimango, alimasag, sugpo, alamang, okoy, ukoy,
    pancit, pansit, palabok, pinakbet, bicol express, bagoong, kimchi, kimchee, haemul, saeu,
    ojingeo, nakji, jjukkumi, gejang, jjamppong, jjampong, champon, sundubu, soondubu, soon tofu,
    jhinga, jheenga, chingri, balchao, krupuk
"""
_OTHER_MEAT: Final = """
    *meat, chicken*, hen, cornish, poussin, poultry, fowl, turkey*, duck*, goose, geese, quail,
    pheasant, partridge, pigeon, squab, ostrich, emu, lamb*, mutton, goat, venison, elk, rabbit,
    bison, buffalo, boar, horse, donkey, reindeer, moose, kangaroo, llama, alligator, gator,
    crocodile, turtle, frog, snake, snail, escargot, grasshopper, chapulines, worm, silkworm,
    wing, drumstick, drumette, thigh, breast, tenders, nugget, giblet, cutlet, schnitzel, fillet,
    foie gras, liver, kidney, gizzard, tripe, tongue, intestine, sweetbread, spleen, brain, offal,
    blood, trotter, bone, broth, stock, bouillon, consomme, gravy, dripping, schmaltz, aspic,
    merguez, gyro, shawarma, shawerma, shwarma, schwarma, souvlaki, tawook, taouk, joojeh, mansaf,
    kabsa, mandi, curry roux, animal fat, soup mix, cream of chicken, skewer, brochette, satay,
    sate, momo, yakitori, kushiyaki, kushikatsu, teppanyaki, karaage, katsu, tori, oyakodon,
    tsukune, tebasaki, dak, dakgalbi, samgyetang, gai, kai, khao soi, ped, pho ga, com ga, bun ga,
    vit quay, manok, tinola, inasal, arroz caldo, bopis, isaw, papaitan, goto, murgh, murg, kozhi,
    gosht, ghosht, boti, seekh, sheekh, shami, galouti, raan, paya, rogan josh, maas, pollo*,
    pavo, gallina, pato, cordero, cabrito, chivo, borrego, conejo, cuy, tinga, lengua, cabeza,
    tripa, tripitas, mondongo, higado, molleja, sesos, poulet, coq, volaille, canard, magret,
    agneau, gigot, lapin, agnello, coniglio, cinghiale, anatra, fegato, trippa, cacciatore,
    piccata, marsala, guinea pig
"""
_DAIRY: Final = """
    dairy, *milk, milky, milkshake, shake, *cream, creamy, creamed, creme, crema, chantilly, butter,
    buttery, buttered, butterscotch, toffee, *cheese*, cheesy, cheez, *cheesesteak, yogurt,
    yoghurt, yoghourt, ghee, kefir, whey, casein, curd, custard, flan, brulee, gelato, sundae,
    parfait, panna, tiramisu, cannoli, queso*, quesa*, quesillo, queijo, fromage, formaggio,
    formaggi, paneer, panir, khoya, khoa, rabri, rabdi, chhena, barfi, burfi, ras malai,
    rasmalai, gulab jamun, kheer, dahi, labneh, labne, lebneh, laban, ayran, doogh, skyr, kashk,
    kishk, tarhana, jameed, kajmak, smen, niter kibbeh, malai, makhani, makhanwala, korma, shahi,
    tikka, tandoori, naan, kulfi, ashta, knafeh, kunafa, kanafeh, alfredo, bechamel, besciamella,
    mornay, gratin, dauphinois, dauphinoise, beurre, meuniere, hollandaise, benedict, bearnaise,
    tzatziki, tzaziki, raita, lassi, ranch, caesar, pesto, vodka sauce, alla vodka, white sauce,
    carbonara, cacio, lasagna, lasagne, risotto, stroganoff, chowder, bisque, mashed potato,
    croque, quiche, souffle, croissant, brioche, biscuit, poutine, rangoon, melt, nacho,
    enchilada, relleno, elote, esquite, suizas, tres leches, leche, lechera, cajeta, horchata,
    requeson, latte, cappuccino, macchiato, mocha, au lait, thai tea, fondue, raclette, parmesan,
    parm, parmigiana, parmigiano, reggiano, grana, padano, mozzarella, mozz, bocconcini,
    stracciatella, scamorza, caciocavallo, caprese, cheddar, colby, jack, pepperjack, swiss,
    ricotta, feta, gruyere, emmental, emmentaler, emmenthal, comte, jarlsberg, provolone, provola,
    pecorino, romano, mascarpone, burrata, brie, camembert, chevre, roquefort, bleu, stilton,
    boursin, munster, muenster, reblochon, gouda, edam, fontina, gorgonzola, asiago, manchego,
    cotija, oaxaca, asadero, halloumi, haloumi, saganaki, kasseri, kashkaval, akkawi, monterey,
    pepper jack, havarti, stracchino, taleggio, robiola, velveeta, philadelphia, philly
"""
_SPICY: Final = """
    spicy, spicey, spiciest, extra hot, very hot, hot and spicy, hot & spicy, hot and sour,
    hot & sour, hot and sweet, hot & sweet, hot sauce, hot chili, hot pepper, hot oil, hot honey,
    hot mustard, hot salsa,
    hot curry, hot spice, hot wing, hot link, hot chicken, hot cheeto, flamin hot, flaming hot,
    red hot, redhot, chili, chile, chilli, pepper flake, crushed red pepper,
    crushed pepper, cayenne, chipotle, habanero, jalapeno, halapeno, serrano, arbol, guajillo,
    poblano, calabrian, aleppo, ghost pepper, reaper, scotch bonnet, birds eye, thai pepper,
    pepperoncini, peperoncino, aji amarillo, aji panca, rocoto, togarashi, shichimi, gochujang,
    gochugaru, buldak, tteokbokki, ddukbokki, dukbokki, jjamppong, jjampong, yukgaejang, kimchi,
    kimchee, sriracha, siracha, tabasco, tapatio, cholula, valentina, sambal, balado, rendang,
    laksa, harissa, zhug, zhoug, schug, shatta, shakshuka, berbere, peri peri, piri piri, jerk,
    cajun, creole, blackened, jambalaya, fiery, picante, picosa, picoso, enchilado, diabla, diablo,
    diavola, diavolo, aguachile, arrabbiata, arrabiata, nduja, vindaloo, madras, jalfrezi,
    phaal, chettinad, kolhapuri, andhra, schezwan, mirchi, mala, numbing, szechuan, szechwan,
    sichuan, hunan, doubanjiang, mapo, ma po, kung pao, dan dan, dandan, tom yum, tom yam, som tum,
    som tam, papaya salad, larb, laab, laap, lahb, prik, kra pow, kra pao, kaprow, krapow, kapow,
    nam tok, jungle curry, bun bo hue, bicol express, wasabi, horseradish, buffalo, nashville,
    volcano, firecracker, dynamite, inferno, angry
"""


# Letters that Unicode does not take apart, and apostrophes: "bird's" is "birds".
_LETTERS: Final = str.maketrans(
    {"œ": "oe", "æ": "ae", "ø": "o", "đ": "d", "ł": "l", "ı": "i", "'": "", "\u2019": "", "`": ""}
)


def _fold(text: str) -> str:
    """Lower case and without accents.  Korean syllables come apart into letters."""
    text = unicodedata.normalize("NFKD", text).casefold().translate(_LETTERS)
    return "".join(c for c in text if not unicodedata.combining(c))


@dataclass(frozen=True)
class _Rule:
    proteins: frozenset[str]
    contains: frozenset[str]
    words: re.Pattern[str]
    # Chinese menus put no spaces between words, so one character is enough.
    characters: frozenset[str]


def _words(pattern: str) -> re.Pattern[str]:
    """Match whole words.  Not by ``\\b``, which sees none in "叉燒pork"."""
    return re.compile(rf"(?<![a-z]){pattern}(?![a-z])")


def _rule(item: Collection[str], words: str, characters: str) -> _Rule:
    parts = sorted({re.escape(" ".join(word.split())) for word in words.split(",")})
    pattern = "|".join(part.replace(r"\*", "[a-z]*") for part in parts)
    named = frozenset(item)
    return _Rule(
        named, named, _words(rf"(?:{pattern})(?:s|es)?"), frozenset(_fold(characters).split())
    )


_PORK_CHARACTERS: Final = """
    肉 豬 猪 豚 叉燒 叉烧 排骨 培根 火腿 香腸 香肠 臘 腊 肥腸 肥肠 腩 蹄 燒賣 烧卖 小籠 小笼
    餛飩 馄饨 雲吞 云吞 獅子頭 狮子头 炸醬 炸酱 担担 擔擔 베이컨 돼지 삼겹
"""
_BEEF_CHARACTERS: Final = "肉 牛 腩 香腸 香肠 소고기 쇠고기 불고기 갈비"
_FISH_CHARACTERS: Final = """
    魚 鱼 鰻 鳗 鱔 鳝 鮭 鲑 吞拿 鮪 鲔 鱈 鳕 鯖 鲭 鯛 鲷 鱸 鲈 鯉 鲤 鰹 鲣 刺身 寿司 壽司
    海鮮 海鲜 생선 연어 참치 해물
"""
_SHELLFISH_CHARACTERS: Final = """
    蝦 虾 海老 蟹 蠔 蚝 蚵 牡蠣 牡蛎 蛤 蜆 蚬 蟶 蛏 螺 鮑 鲍 貝 贝 帶子 带子 帆立 青口 海參 海参
    海膽 海胆 魷 鱿 烏賊 乌贼 墨魚 墨鱼 章魚 章鱼 八爪 花枝 海鮮 海鲜 寿司 壽司 雲吞 云吞 燒賣 烧卖
    새우 오징어 낙지 해물
"""
_OTHER_CHARACTERS: Final = """
    雞 鸡 鶏 鴨 鸭 鵝 鹅 鴿 鸽 鵪 鹌 羊 兔 鹿 蛙 田雞 鳳爪 凤爪 翅 肝 肚 腰花 雜碎 杂碎 骨 血 蛇
    上湯 上汤 高湯 高汤 닭 치킨
"""
_RULES: Final[dict[FoodLimit, _Rule]] = {
    "meat_and_fish": _rule(
        {"beef", "pork", "fish", "shellfish"},
        ",".join((_UNNAMED_MEAT, _PORK, _BEEF, _FISH, _SHELLFISH, _OTHER_MEAT)),
        _PORK_CHARACTERS
        + _BEEF_CHARACTERS
        + _FISH_CHARACTERS
        + _SHELLFISH_CHARACTERS
        + _OTHER_CHARACTERS,
    ),
    "pork": _rule({"pork"}, _PORK + "," + _UNNAMED_MEAT, _PORK_CHARACTERS),
    "beef": _rule({"beef", "veal"}, _BEEF + "," + _UNNAMED_MEAT, _BEEF_CHARACTERS),
    "fish": _rule({"fish"}, _FISH, _FISH_CHARACTERS),
    "shellfish": _rule({"shellfish"}, _SHELLFISH, _SHELLFISH_CHARACTERS),
    "dairy": _rule(
        {"dairy", "cheese"}, _DAIRY, "奶 芝士 起司 酪 忌廉 牛油 黃油 黄油 煉乳 炼乳 鮮乳 鲜乳 치즈"
    ),
    "spicy": _rule(
        (),
        _SPICY,
        """
        辣 麻婆 椒鹽 椒盐 剁椒 泡椒 花椒 宮保 宫保 四川 川味 湖南 水煮 担担 擔擔
        泡菜 매운 김치 \U0001f336
        """,
    ),
}
_FRIENDS: Final = re.compile(rf"(?<![a-z])({'|'.join(_FALSE_FRIENDS)})(?=s?(?![a-z]))")


@dataclass(frozen=True)
class CatalogFacts:
    """What the catalog says about how the dish is usually made."""

    texts: tuple[str, ...]  # its name, description and ingredients
    proteins: frozenset[str]
    contains: frozenset[str]
    spice: int


def _plain(texts: Iterable[str]) -> str:
    """Lower case, without accents, one text per line, false friends replaced."""
    text = re.sub(r"[^\S\n]+", " ", re.sub("[-_\u2010-\u2013]", " ", _fold("\n".join(texts))))
    return _FRIENDS.sub(lambda match: _FALSE_FRIENDS[match[1]], text)


def shows_limited_food(
    limits: Collection[FoodLimit], facts: CatalogFacts, menu_texts: Iterable[str]
) -> bool:
    """Tell whether the catalog or the menu shows anything the user does not eat."""
    if not limits:
        return False
    menu = _plain(menu_texts)
    everything = menu + "\n" + _plain(facts.texts)
    for limit in limits:
        rule = _RULES[limit]
        if limit == "spicy":
            # The catalog has a level for this, so its wording is not searched.
            if facts.spice >= SPICY_FROM or _mentions(rule, menu):
                return True
            continue
        if limit == "meat_and_fish" and not facts.proteins <= MEATLESS_PROTEINS:
            return True
        if (
            facts.proteins & rule.proteins
            or facts.contains & rule.contains
            or _mentions(rule, everything)
        ):
            return True
    return False


def _mentions(rule: _Rule, text: str) -> bool:
    return rule.words.search(text) is not None or any(c in text for c in rule.characters)
