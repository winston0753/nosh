/**
 * The map, drawn in one Skia canvas behind all three tabs.  Loaded on its own
 * (see `HomeScreen`), so Today never waits for it: until it is ready, or if it
 * could not load, the screen behind shows the pick's plain region color.
 */

import {
  Canvas,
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
import { HankenGrotesk_600SemiBold } from '@expo-google-fonts/hanken-grotesk/600SemiBold';
import React, { memo, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { dishImage } from '../dishImages';
import { MARK, PIN } from '../taste/mark';
import { INK, ORANGE, REGION_FILL, REGION_KEY, SHEET, SOFT } from '../taste/theme';
import type { MapPoint } from './atlas';
import { mapCamera, share, tabAmount, type Camera, type Screen } from './camera';
import { LABEL_PAD, LABEL_TOP, labelHeight, labelRooms, LINE, TOWN_RADIUS, wrapName, type LabelRoom } from './labels';
import { REGION_NAMES, type RegionName } from './regions';
import type { Road, Town } from './roads';
import { REGION_LABELS, REGION_SHAPES, RINGS } from './shapes';

const R = TOWN_RADIUS;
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
  /** Which of the deck Today shows, and which it glides to. */
  from: SharedValue<number>;
  to: SharedValue<number>;
}

/** One of today's picks, on the map or not: it always has a place. */
export interface DeckStop extends MapPoint {
  dishId: number;
  region: RegionName;
  /** The "eats like" road that leads to it, or null. */
  road: string | null;
}

export interface MapCanvasProps {
  screen: Screen;
  motion: MapMotion;
  towns: readonly Town[];
  roads: readonly Road[];
  /** Null where the deck has no pick to fly to. */
  deck: readonly (DeckStop | null)[];
  /** Regions with a tried dish; the others are pale. */
  tasted: ReadonlySet<RegionName>;
  /** Dishes left to try in each region, or null to leave the counts out. */
  toTry: Readonly<Record<RegionName, number>> | null;
  /** No names at all: the welcome picture. */
  bare?: boolean;
  selected: number | null;
  /** While the pick is face down, the map must not give it away. */
  hidePicks: boolean;
}

export default memo(function MapCanvas(props: MapCanvasProps) {
  // Not `opaque`: an opaque canvas is black until its first frame.
  return (
    <Canvas style={styles.canvas} pointerEvents="none">
      <Scene {...props} />
    </Canvas>
  );
});

const styles = StyleSheet.create({ canvas: { flex: 1 } });

function Scene({ screen, motion, towns, roads, deck, tasted, toTry, bare, selected, hidePicks }: MapCanvasProps) {
  const { camera, tab, hop, from, to } = motion;
  const font = useFont(HankenGrotesk_600SemiBold, 13);
  const regionFont = useFont(require('../../../assets/fonts/BricolageGrotesque-ExtraBold.ttf'), 15);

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
  // A small iPhone shows the map smaller; its words shrink a little with it.
  const words = Math.min(1, 0.55 + (0.45 * (screen.mapBottom - screen.top)) / 574, screen.w / 375);
  /** Words keep their size on screen while the map zooms. */
  const labelScale = useDerivedValue(() => words / camera.get().s);
  const rooms = labelRooms(towns, mapCamera(screen).s / words, screen.w / 2 / words);
  const stops = deck.map((d) => d !== null);
  /** Today hides the other towns, and shows them again mid-hop. */
  const mapShown = useDerivedValue(() => {
    const h = hop.get();
    let hero = 0;
    for (let i = 0; i < stops.length; i += 1) if (stops[i]) hero += share(i, from.get(), to.get(), h);
    return 1 - tabAmount(tab.get(), 1) * hero * (1 - Math.sin(Math.PI * h));
  });
  /** Names are for the Map tab; elsewhere they would sit under the sheet or be cut by the edge. */
  const labelsShown = useDerivedValue(() => mapShown.get() * Math.min(1, Math.max(0, 1.6 - tab.get())));

  return (
    <Group transform={transform}>
      <Fill color={REGION_FILL['Char and grill'].pale} />
      <Ink on={tasted.has('Char and grill')}>
        <Fill color={REGION_FILL['Char and grill'].fill} />
      </Ink>
      {REGION_SHAPES.map((r) => (
        <Group key={r.region}>
          <Path path={r.path} color={REGION_FILL[r.region].pale} />
          <Ink on={tasted.has(r.region)}>
            <Path path={r.path} color={REGION_FILL[r.region].fill} />
          </Ink>
          <Path path={r.path} color={SHEET} style="stroke" strokeWidth={13} />
        </Group>
      ))}
      {roads.map((road) => (
        <RoadLine key={`${road.a}-${road.b}-${road.solid}`} road={road} shown={mapShown} />
      ))}
      {deck.map((stop, i) => stop && <Flood key={i} stop={stop} index={i} screen={screen} motion={motion} />)}
      {towns.map((town) => (
        <TownMark
          key={town.dishId}
          town={town}
          pick={hidePicks ? -1 : town.pick}
          hero={deck.findIndex((d) => d?.dishId === town.dishId)}
          selected={selected === town.dishId}
          motion={motion}
          mapShown={mapShown}
        />
      ))}
      {font && regionFont && !bare && (
        <Group opacity={labelsShown}>
          {REGION_NAMES.map((region) => (
            <RegionLabel key={region} region={region} count={toTry && toTry[region]} font={regionFont} small={font} scale={labelScale} />
          ))}
          {towns.map((town, i) => (
            <TownLabel
              key={town.dishId}
              town={town}
              room={rooms[i]}
              pick={!hidePicks && town.pick >= 0}
              selected={selected === town.dishId}
              scale={labelScale}
              font={font}
            />
          ))}
        </Group>
      )}
      {towns.map((town) => town.loved && <LovedPin key={town.dishId} town={town} scale={labelScale} shown={mapShown} />)}
    </Group>
  );
}

/** How much deck position `index` is Today's big painting right now, 0 to 1. */
function useHero({ tab, hop, from, to }: MapMotion, index: number) {
  return useDerivedValue(() =>
    index < 0 ? 0 : tabAmount(tab.get(), 1) * share(index, from.get(), to.get(), hop.get()),
  );
}

/** A new road or town fades in; it is never hidden waiting for anything but its own first frames. */
function useArrival() {
  const fade = useSharedValue(0);
  useEffect(() => {
    fade.set(withTiming(1, { duration: 400 }));
  }, [fade]);
  return fade;
}

/** Color over pencil: it comes in when a region or a dish becomes the user's own, and is simply there if it already was. */
function useInk(on: boolean) {
  const ink = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    ink.set(withTiming(on ? 1 : 0, { duration: 700 }));
  }, [on, ink]);
  return ink;
}

function Ink({ on, children }: { on: boolean; children: ReactNode }) {
  return <Group opacity={useInk(on)}>{children}</Group>;
}

function RoadLine({ road, shown }: { road: Road; shown: SharedValue<number> }) {
  const arrival = useArrival();
  const opacity = useDerivedValue(() => arrival.get() * shown.get());
  return (
    <Group opacity={opacity} style="stroke" strokeCap="round">
      <Path path={road.path} color={SHEET} strokeWidth={road.wide ? 66 : 22} />
      {road.solid ? (
        <Path path={road.path} color={ORANGE} strokeWidth={road.wide ? 30 : 9} />
      ) : (
        <Path path={road.path} color={SOFT} strokeWidth={6}>
          <DashPathEffect intervals={[2, 15]} />
        </Path>
      )}
    </Group>
  );
}

/** The region's color spreading from the pick until it fills the screen, with the road in. */
function Flood({ stop, index, screen, motion }: { stop: DeckStop; index: number; screen: Screen; motion: MapMotion }) {
  const hero = useHero(motion, index);
  const { camera } = motion;
  const color = REGION_KEY[stop.region];
  const radius = useDerivedValue(() => {
    const h = hero.get();
    // Reaches every corner of the screen at the current zoom when fully open.
    return h * h * (3 - 2 * h) * (Math.hypot(screen.w, screen.h) / camera.get().s);
  });
  const rings = useDerivedValue(() => [{ scale: Math.max(0.001, hero.get()) }]);
  return (
    <Group>
      <Group transform={[{ translateX: stop.x }, { translateY: stop.y }]}>
        <Circle r={radius} color={color.flood} />
        <Group transform={rings}>
          <Path path={RINGS} style="stroke" strokeWidth={2.5} color={color.ring} opacity={color.ring === '#ffffff' ? 0.3 : 0.12} />
        </Group>
      </Group>
      {stop.road && (
        <Group opacity={hero} style="stroke" strokeCap="round">
          <Path path={stop.road} color={SHEET} strokeWidth={24} />
          <Path path={stop.road} color={ORANGE} strokeWidth={11}>
            <DashPathEffect intervals={[2, 18]} />
          </Path>
        </Group>
      )}
    </Group>
  );
}

interface TownMarkProps {
  town: Town;
  pick: number;
  hero: number;
  selected: boolean;
  motion: MapMotion;
  mapShown: SharedValue<number>;
}

function TownMark({ town, pick, hero, selected, motion, mapShown }: TownMarkProps) {
  const arrival = useArrival();
  const amount = useHero(motion, hero);
  // Expo's `require` gives a number, which is what Skia loads.
  const picture = useImage(dishImage(town.dishId) as DataSourceParam);
  // A dish eaten while the map is open turns from pencil to color where it stands.
  const [wasPencil] = useState(!town.tried);
  const ink = useInk(town.tried);
  const size = town.tried ? (town.loved ? 1.06 : 1) : 0.92;

  const place = useDerivedValue(() => [
    { translateX: town.x },
    { translateY: town.y },
    { scale: size * (0.6 + 0.4 * arrival.get()) },
  ]);
  // On Today the big painting (a normal image) stands here instead.
  const opacity = useDerivedValue(() => arrival.get() * mapShown.get() * (1 - amount.get()));

  return (
    <Group transform={place} opacity={opacity}>
      {town.tried && <Circle cx={9} cy={13} r={R} color={REGION_FILL[town.region].pool} />}
      <Circle r={R} color={town.tried ? '#ffffff' : SHEET} />
      <Group clip={FACE_CLIP}>
        {(wasPencil || !town.tried) && <Face picture={picture} tried={false} />}
        <Group opacity={ink}>
          <Face picture={picture} tried />
        </Group>
      </Group>
      {!town.tried && (
        <Circle r={R - 3} style="stroke" strokeWidth={pick >= 0 ? 9 : 5} color={pick >= 0 ? ORANGE : SOFT}>
          <DashPathEffect intervals={[14, 10]} />
        </Circle>
      )}
      {town.tried && pick >= 0 && <Circle r={R} style="stroke" strokeWidth={10} color={ORANGE} />}
      {selected && <Circle r={R + 7} style="stroke" strokeWidth={12} color={ORANGE} />}
    </Group>
  );
}

/** The painting in color or pencil; a drawn bowl for a dish with no painting, washed with color once eaten. */
function Face({ picture, tried }: { picture: SkImage | null; tried: boolean }) {
  if (!picture) {
    return (
      <>
        {tried && <Path path="M-48 -4C-46 30 -26 50 0 50C26 50 46 30 48 -4A48 18 0 0 0 -48 -4Z" color={ORANGE} opacity={0.45} />}
        <Group style="stroke" strokeWidth={4} strokeCap="round" strokeJoin="round" color={INK} opacity={tried ? 0.9 : 0.6}>
          <Path path="M-48 -4C-46 30 -26 50 0 50C26 50 46 30 48 -4" />
          <Path path="M-48 -4A48 18 0 0 1 48 -4A48 18 0 0 1 -48 -4Z" />
          <Path path="M-14 -34c-6 -6 6 -11 0 -19M12 -34c-6 -6 6 -11 0 -19" />
        </Group>
      </>
    );
  }
  if (tried) return <Image image={picture} rect={FACE} fit="cover" />;
  return (
    <Image image={picture} rect={FACE} fit="cover" opacity={0.65}>
      <ColorMatrix matrix={PENCIL} />
    </Image>
  );
}

function LovedPin({ town, scale, shown }: { town: Town; scale: SharedValue<number>; shown: SharedValue<number> }) {
  const drop = useArrival();
  const place = useDerivedValue(() => [
    { translateX: town.x + 62 },
    { translateY: town.y - 50 - 90 * (1 - drop.get()) },
    { scale: 0.7 * scale.get() },
    { translateX: -20 },
    { translateY: -46.5 },
  ]);
  const opacity = useDerivedValue(() => shown.get() * Math.min(1, drop.get() * 2));
  return (
    <Group transform={place} opacity={opacity}>
      <Path path={PIN} color={ORANGE} />
      <Path path={PIN} color="#ffffff" style="stroke" strokeWidth={3} strokeJoin="round" />
      <Group transform={[{ translateX: 20 }, { translateY: 19.5 }, { scale: 0.285 }]}>
        <Path path={MARK} color="#ffffff" />
      </Group>
    </Group>
  );
}

interface TownLabelProps {
  town: Town;
  room: LabelRoom;
  pick: boolean;
  selected: boolean;
  scale: SharedValue<number>;
  font: SkFont;
}

function TownLabel({ town, room, pick, selected, scale, font }: TownLabelProps) {
  const measure = (text: string) => font.measureText(text).width;
  const dot = pick && !selected ? 11 : 0;
  const lines = wrapName(town.name, room.lines, room.width - dot, measure);
  const wide = Math.max(...lines.map(measure));
  const width = wide + dot;
  const place = useDerivedValue(() => [
    { translateX: town.x },
    { translateY: town.y + R },
    { scale: scale.get() },
  ]);
  const box = { x: -width / 2 - LABEL_PAD, y: LABEL_TOP, width: width + 2 * LABEL_PAD, height: labelHeight(lines.length), r: 7 };
  return (
    <Group transform={place}>
      <RoundedRect {...box} color={selected ? INK : SHEET} opacity={town.tried || pick || selected ? 0.96 : 0.82} />
      {dot > 0 && <RoundedRect {...box} color={ORANGE} style="stroke" strokeWidth={2} />}
      {dot > 0 && <Circle cx={-width / 2 + 3.5} cy={LABEL_TOP + box.height / 2} r={3.5} color={ORANGE} />}
      {lines.map((line, i) => (
        <Text
          key={i}
          x={-width / 2 + dot + (wide - measure(line)) / 2}
          y={18.5 + i * LINE}
          text={line}
          font={font}
          color={selected ? SHEET : town.tried || pick ? INK : '#5f4f41'}
        />
      ))}
    </Group>
  );
}

interface RegionLabelProps {
  region: RegionName;
  count: number | null;
  font: SkFont;
  small: SkFont;
  scale: SharedValue<number>;
}

function RegionLabel({ region, count, font, small, scale }: RegionLabelProps) {
  const label = REGION_LABELS.find((l) => l.region === region) as MapPoint;
  const place = useDerivedValue(() => [{ translateX: label.x }, { translateY: label.y }, { scale: scale.get() }]);
  const words = region.split(' ');
  const lines = words.length > 1 ? [words.slice(0, 2).join(' '), words[2]] : words;
  const under = `${count} to try`;
  const { ink } = REGION_FILL[region];
  return (
    <Group transform={place}>
      {lines.map((line, i) => (
        <Text key={line} x={-font.measureText(line).width / 2} y={i * 15} text={line} font={font} color={ink} />
      ))}
      {count !== null && <Text x={-small.measureText(under).width / 2} y={lines.length * 15} text={under} font={small} color={ink} />}
    </Group>
  );
}
