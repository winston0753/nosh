/** Everything the map risk test draws, in one Skia canvas (taste map milestone 0). */

import { YoungSerif_400Regular } from '@expo-google-fonts/young-serif';
import {
  Circle,
  ColorMatrix,
  DashPathEffect,
  Fill,
  Group,
  Image,
  Path,
  rect,
  rrect,
  RoundedRect,
  Text,
  useFont,
  useImage,
  type DataSourceParam,
  type SkFont,
  type SkImage,
} from '@shopify/react-native-skia';
import React, { memo, useEffect } from 'react';
import { useDerivedValue, useSharedValue, withDelay, withTiming, type SharedValue } from 'react-native-reanimated';
import { dishImage } from '../dishImages';
import { todayAmount, type Camera, type MapPoint, type Screen } from './camera';
import {
  REGION_LABELS,
  REGION_SHAPES,
  REGIONS,
  ROAD_LIST,
  type MapDay,
  type RegionName,
  type Road,
  type Town,
} from './testMap';

const ORANGE = '#ff5a1f';
const PAPER = '#fffaf2';
const INK = '#2a1f17';
const SOFT = '#6b5a4b';
const R = 85;
const PICTURE = R - 6;
const FACE = rect(-PICTURE, -PICTURE, PICTURE * 2, PICTURE * 2);
const FACE_CLIP = rrect(FACE, PICTURE, PICTURE);
/** Pencil: grey the painting and lift it toward the paper. */
const PENCIL = [
  0.21, 0.72, 0.07, 0, 0.08,
  0.21, 0.72, 0.07, 0, 0.07,
  0.21, 0.72, 0.07, 0, 0.05,
  0, 0, 0, 1, 0,
];

/** Shared values that every part of the map reads. */
export interface MapMotion {
  camera: SharedValue<Camera>;
  tab: SharedValue<number>;
  hop: SharedValue<number>;
  /** Which of the three picks Today shows, and which it glides to next. */
  from: SharedValue<number>;
  to: SharedValue<number>;
}

interface SceneProps {
  screen: Screen;
  motion: MapMotion;
  day: MapDay;
  before: MapDay | null;
  regionCounts: Record<RegionName, number>;
  selected: string | null;
}

export const MapScene = memo(function MapScene({ screen, motion, day, before, regionCounts, selected }: SceneProps) {
  const { camera, tab, hop } = motion;
  const font = useFont(YoungSerif_400Regular, 13);
  const regionFont = useFont(YoungSerif_400Regular, 15);

  const transform = useDerivedValue(() => {
    const c = camera.get();
    return [
      { translateX: screen.w / 2 },
      { translateY: screen.h / 2 },
      { scale: c.s },
      { translateX: -c.x },
      { translateY: -c.y },
    ];
  });
  /** Labels keep their size on screen while the map zooms. */
  const labelScale = useDerivedValue(() => 1 / camera.get().s);
  /** Today hides the other towns, and shows them again mid-hop. */
  const mapShown = useDerivedValue(
    () => 1 - todayAmount(tab.get()) * (1 - Math.sin(Math.PI * hop.get())),
  );

  const here = new Set(day.towns.map((t) => t.id));
  // Yesterday's leavers stay mounted for a day so that they can fade out.
  const now = new Set(day.towns.map((t) => t.dishId));
  const leaving = (before?.towns ?? []).filter((t) => !now.has(t.dishId));
  const drawn = [...leaving.map((town) => ({ town, shown: false })), ...day.towns.map((town) => ({ town, shown: true }))];
  const picks = day.picks.flatMap((id) => day.towns.filter((t) => t.id === id));

  return (
    <Group transform={transform}>
      <Fill color={REGIONS['Char and grill'].fill} />
      {REGION_SHAPES.map((r) => (
        <Group key={r.region}>
          <Path path={r.path} color={REGIONS[r.region].fill} />
          <Path path={r.path} color={PAPER} style="stroke" strokeWidth={13} />
        </Group>
      ))}
      {ROAD_LIST.map((road) => (
        <RoadLine key={road.path} road={road} shown={here.has(road.a) && here.has(road.b)} />
      ))}
      {picks.map((town, i) => (
        <Flood key={town.id} town={town} index={i} screen={screen} motion={motion} />
      ))}
      {drawn.map(({ town, shown }) => (
        <TownMark
          key={town.dishId}
          town={town}
          shown={shown}
          pick={shown ? day.picks.indexOf(town.id) : -1}
          selected={shown && selected === town.id}
          motion={motion}
          mapShown={mapShown}
          labelScale={labelScale}
          font={font}
        />
      ))}
      {regionFont &&
        font &&
        REGION_LABELS.map((label) => (
          <RegionLabel
            key={label.region}
            label={label}
            count={regionCounts[label.region]}
            font={regionFont}
            small={font}
            mapShown={mapShown}
            labelScale={labelScale}
          />
        ))}
    </Group>
  );
});

/** 1 while shown, fading on change; arrivals wait for the leavers to go. */
function useFade(shown: boolean) {
  const fade = useSharedValue(0);
  useEffect(() => {
    fade.set(shown ? withDelay(400, withTiming(1, { duration: 400 })) : withTiming(0, { duration: 300 }));
  }, [fade, shown]);
  return fade;
}

/** How much pick `index` is Today's big town right now, 0 to 1. */
function useHero(motion: MapMotion, index: number) {
  const { tab, hop, from, to } = motion;
  return useDerivedValue(() => {
    if (index < 0) return 0;
    const share = (from.get() === index ? 1 - hop.get() : 0) + (to.get() === index ? hop.get() : 0);
    return todayAmount(tab.get()) * share;
  });
}

function RoadLine({ road, shown }: { road: Road; shown: boolean }) {
  const fade = useFade(shown);
  return (
    <Group opacity={fade} style="stroke" strokeCap="round">
      <Path path={road.path} color={PAPER} strokeWidth={22} />
      {road.solid ? (
        <Path path={road.path} color={ORANGE} strokeWidth={9} />
      ) : (
        <Path path={road.path} color={SOFT} strokeWidth={6}>
          <DashPathEffect intervals={[2, 15]} />
        </Path>
      )}
    </Group>
  );
}

/** The region's color spreading from the town until it fills the screen, with the road in. */
function Flood({ town, index, screen, motion }: { town: Town; index: number; screen: Screen; motion: MapMotion }) {
  const hero = useHero(motion, index);
  const { camera } = motion;
  const radius = useDerivedValue(() => {
    const h = hero.get();
    // Reaches every corner of the screen at the current zoom when fully open.
    return h * h * (3 - 2 * h) * ((Math.hypot(screen.w, screen.h) * 0.75) / camera.get().s);
  });
  const ring1 = useDerivedValue(() => radius.get() * 0.4);
  const ring2 = useDerivedValue(() => radius.get() * 0.6);
  const ring3 = useDerivedValue(() => radius.get() * 0.8);
  const road = ROAD_LIST.find((r) => !r.solid && (r.a === town.id || r.b === town.id));
  return (
    <Group>
      <Group transform={[{ translateX: town.x }, { translateY: town.y }]}>
        <Circle r={radius} color={REGIONS[town.region].flood} />
        <Group style="stroke" strokeWidth={2.5} color="#000000" opacity={0.12}>
          <Circle r={ring1} />
          <Circle r={ring2} />
          <Circle r={ring3} />
        </Group>
      </Group>
      {road && (
        <Group opacity={hero} style="stroke">
          <Path path={road.path} color={PAPER} strokeWidth={34} />
          <Path path={road.path} color={ORANGE} strokeWidth={12} strokeCap="round">
            <DashPathEffect intervals={[10, 26]} />
          </Path>
        </Group>
      )}
    </Group>
  );
}

interface TownMarkProps {
  town: Town;
  shown: boolean;
  pick: number;
  selected: boolean;
  motion: MapMotion;
  mapShown: SharedValue<number>;
  labelScale: SharedValue<number>;
  font: SkFont | null;
}

function TownMark({ town, shown, pick, selected, motion, mapShown, labelScale, font }: TownMarkProps) {
  const fade = useFade(shown);
  const hero = useHero(motion, pick);
  // Expo's `require` gives a number, which is what Skia loads.
  const picture = useImage(dishImage(town.dishId) as DataSourceParam);
  const size = town.tried ? 1 : 0.92;

  const place = useDerivedValue(() => [
    { translateX: town.x },
    { translateY: town.y },
    { scale: (size + (1.1 - size) * hero.get()) * (0.6 + 0.4 * fade.get()) },
  ]);
  const opacity = useDerivedValue(() => fade.get() * Math.max(mapShown.get(), hero.get()));
  const pencilRim = useDerivedValue(() => 1 - hero.get());
  const shadow = useDerivedValue(() => (town.tried ? 1 : hero.get() * 0.4));

  return (
    <>
      <Group transform={place} opacity={opacity}>
        <Circle cx={9} cy={13} r={R} color={town.tried ? REGIONS[town.region].pool : '#000000'} opacity={shadow} />
        <Circle r={R} color={PAPER} />
        <Group clip={FACE_CLIP}>
          <Face picture={picture} tried={town.tried} hero={hero} />
        </Group>
        {!town.tried && (
          <Circle
            r={R - 3}
            style="stroke"
            strokeWidth={pick >= 0 ? 9 : 5}
            color={pick >= 0 ? ORANGE : SOFT}
            opacity={pencilRim}
          >
            <DashPathEffect intervals={[14, 10]} />
          </Circle>
        )}
        {selected && <Circle r={R + 8} style="stroke" strokeWidth={12} color={INK} />}
      </Group>
      {font && (
        <TownLabel
          town={town}
          pick={pick >= 0}
          fade={fade}
          mapShown={mapShown}
          labelScale={labelScale}
          font={font}
        />
      )}
    </>
  );
}

/** The painting in color or pencil; a drawn bowl for a dish with no painting. */
function Face({ picture, tried, hero }: { picture: SkImage | null; tried: boolean; hero: SharedValue<number> }) {
  if (!picture) return <Bowl />;
  if (tried) return <Image image={picture} rect={FACE} fit="cover" />;
  return (
    <>
      <Image image={picture} rect={FACE} fit="cover" opacity={0.6}>
        <ColorMatrix matrix={PENCIL} />
      </Image>
      <Image image={picture} rect={FACE} fit="cover" opacity={hero} />
    </>
  );
}

function Bowl() {
  return (
    <Group style="stroke" strokeWidth={4} strokeCap="round" strokeJoin="round" color={INK} opacity={0.6}>
      <Path path="M-48 -4C-46 30 -26 50 0 50C26 50 46 30 48 -4" />
      <Path path="M-48 -4A48 18 0 0 1 48 -4A48 18 0 0 1 -48 -4Z" />
      <Path path="M-14 -34c-6 -6 6 -11 0 -19M12 -34c-6 -6 6 -11 0 -19" />
    </Group>
  );
}

function shorten(name: string | undefined): string {
  if (!name) return '';
  return name.length > 17 ? `${name.slice(0, 16).trimEnd()}…` : name;
}

interface TownLabelProps {
  town: Town;
  pick: boolean;
  fade: SharedValue<number>;
  mapShown: SharedValue<number>;
  labelScale: SharedValue<number>;
  font: SkFont;
}

function TownLabel({ town, pick, fade, mapShown, labelScale, font }: TownLabelProps) {
  const text = shorten(town.name);
  const width = font.measureText(text).width;
  const place = useDerivedValue(() => [
    { translateX: town.x },
    { translateY: town.y + R },
    { scale: labelScale.get() },
  ]);
  const opacity = useDerivedValue(() => fade.get() * mapShown.get());
  return (
    <Group transform={place} opacity={opacity}>
      <RoundedRect x={-width / 2 - 6} y={4} width={width + 12} height={20} r={6} color={PAPER} />
      {pick && (
        <RoundedRect
          x={-width / 2 - 6}
          y={4}
          width={width + 12}
          height={20}
          r={6}
          color={ORANGE}
          style="stroke"
          strokeWidth={2}
        />
      )}
      <Text x={-width / 2} y={18.5} text={text} font={font} color={town.tried || pick ? INK : SOFT} />
    </Group>
  );
}

interface RegionLabelProps {
  label: MapPoint & { region: RegionName };
  count: number;
  font: SkFont;
  small: SkFont;
  mapShown: SharedValue<number>;
  labelScale: SharedValue<number>;
}

function RegionLabel({ label, count, font, small, mapShown, labelScale }: RegionLabelProps) {
  const place = useDerivedValue(() => [
    { translateX: label.x },
    { translateY: label.y },
    { scale: labelScale.get() },
  ]);
  const words = label.region.split(' ');
  const lines = words.length > 1 ? [words.slice(0, 2).join(' '), words[2]] : words;
  const under = `${count} dishes`;
  const ink = REGIONS[label.region].ink;
  return (
    <Group transform={place} opacity={mapShown}>
      {lines.map((line, i) => (
        <Text key={line} x={-font.measureText(line).width / 2} y={i * 15} text={line} font={font} color={ink} />
      ))}
      <Text x={-small.measureText(under).width / 2} y={lines.length * 15} text={under} font={small} color={ink} />
    </Group>
  );
}
