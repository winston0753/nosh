/// <reference types="node" />

/**
 * Movement code must run on the phone's UI thread.  Babel turns a function into a
 * UI-thread one (a "worklet") only where it recognises the call around it, and says
 * nothing when it does not.  This compiles the real files as an iPhone build does
 * and checks the result, because the other tests replace the native libraries.
 */

import { transformSync, traverse, types as t, type NodePath } from '@babel/core';
import { existsSync, readdirSync, readFileSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

const ROOT = resolve(__dirname, '../../..');
const PRESET = require.resolve('babel-preset-expo');

const GESTURE = /^on(Begin|Start|Update|Change|End|Finalize|Touches(Down|Move|Up|Cancelled))$/;
const HOOK = /^(use(AnimatedStyle|DerivedValue|AnimatedProps|AnimatedReaction|FrameCallback)|with(Timing|Spring|Delay|Repeat|Sequence|Decay)|runOnUI|scheduleOnUI|modify)$/;
/** Library functions that may be called on the UI thread. */
const LIBRARY = new Set(['cancelAnimation', 'scheduleOnRN', 'withDelay', 'withTiming']);

function build(code: string, filename: string) {
  const out = transformSync(code, {
    filename, ast: true, babelrc: false, configFile: false, envName: 'production', presets: [PRESET],
    caller: { name: 'metro', bundler: 'metro', platform: 'ios', engine: 'hermes', isDev: false } as never,
  });
  if (!out?.ast) throw new Error(`could not compile ${filename}`);
  return out.ast;
}

function calledName(call: t.CallExpression): string {
  const callee = t.isSequenceExpression(call.callee) ? call.callee.expressions[call.callee.expressions.length - 1] : call.callee;
  const name = t.isMemberExpression(callee) ? callee.property : callee;
  return t.isIdentifier(name) ? name.name : '';
}

/** The callbacks in `code` that run on the UI thread, and those that should but would not. */
function callbacks(code: string, filename: string) {
  const found: string[] = [];
  const missed: string[] = [];
  traverse(build(code, filename), {
    CallExpression(path: NodePath<t.CallExpression>) {
      const name = calledName(path.node);
      if (!GESTURE.test(name) && !HOOK.test(name)) return;
      for (let arg of path.get('arguments') as NodePath[]) {
        // `useFrameCallback(onFrame)`: look at the function that `onFrame` was made from.
        const init = arg.isIdentifier() ? arg.scope.getBinding(arg.node.name)?.path.get('init') : undefined;
        if (init && !Array.isArray(init) && init.node) arg = init as NodePath;
        if (arg.isCallExpression() && calledName(arg.node) === 'useCallback') arg = arg.get('arguments')[0] as NodePath;
        // A worklet comes out as a call to a factory that gives the function its `__workletHash`.
        if (arg.isFunction()) missed.push(name);
        else if (arg.isCallExpression() && arg.toString().includes('__workletHash')) found.push(name);
      }
    },
  });
  return { found, missed };
}

/** The names that the worklets of a file call and that come from outside them. */
function calledFromWorklets(code: string, filename: string): Set<string> {
  const names = new Set<string>();
  traverse(build(code, filename), {
    ObjectProperty({ node }: NodePath<t.ObjectProperty>) {
      if (!t.isIdentifier(node.key, { name: 'code' }) || !t.isStringLiteral(node.value)) return;
      const worklet = transformSync(node.value.value, { ast: true, babelrc: false, configFile: false });
      if (!worklet?.ast) return;
      traverse(worklet.ast, {
        CallExpression({ node: call, scope }: NodePath<t.CallExpression>) {
          if (!t.isIdentifier(call.callee)) return;
          const from = scope.getBinding(call.callee.name)?.path.node;
          if (t.isVariableDeclarator(from) && t.isMemberExpression(from.init)) names.add(call.callee.name);
        },
      });
    },
  });
  return names;
}

/** Where `name` in `code` is defined: the source of this file, or of the project file it is imported from. */
function definingSource(name: string, code: string, filename: string): string {
  const [, path] = new RegExp(`import[^;]*\\b${name}\\b[^;]*from '(\\.[^']*)'`).exec(code) ?? [];
  if (!path) return code;
  const base = resolve(dirname(filename), path);
  return readFileSync([`${base}.ts`, `${base}.tsx`].find(existsSync) as string, 'utf8');
}

const files = ['src/personal', 'app/personal']
  .flatMap((dir) => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' }).map((f) => join(ROOT, dir, f)))
  .filter((f) => /\.tsx?$/.test(f) && !/__(tests|fixtures)__/.test(f))
  .map((file) => ({ file, name: relative(ROOT, file), code: readFileSync(file, 'utf8') }))
  .filter(({ code }) => /from 'react-native-(reanimated|gesture-handler|worklets)'|'worklet'/.test(code));

it('finds the files that move things', () => {
  expect(files.map((f) => f.name)).toEqual(
    expect.arrayContaining(['src/personal/home/useMotion.ts', 'src/personal/home/SlideToGo.tsx', 'src/personal/mapTest/MapTestScreen.tsx']),
  );
});

it.each(files)('$name runs its callbacks on the UI thread', ({ file, code }) => {
  expect(callbacks(code, file).missed).toEqual([]);
});

it.each(files)('$name calls only UI-thread functions from them', ({ file, code }) => {
  const wrong = [...calledFromWorklets(code, file)].filter(
    (name) => !LIBRARY.has(name) && !new RegExp(`function ${name}\\([^{]*\\{\\s*'worklet';`).test(definingSource(name, code, file)),
  );
  expect(wrong).toEqual([]);
});

it('sees the swipe callbacks', () => {
  const file = files.find((f) => f.name.endsWith('home/useMotion.ts'))!;
  expect(callbacks(file.code, file.file).found).toEqual(expect.arrayContaining(['onStart', 'onUpdate', 'onEnd']));
});

it('sees the slide bar callbacks', () => {
  const file = files.find((f) => f.name.endsWith('home/SlideToGo.tsx'))!;
  expect(callbacks(file.code, file.file).found).toEqual(expect.arrayContaining(['onUpdate', 'onEnd']));
});

it('catches a gesture that Babel does not recognise', () => {
  const code = `import { Gesture } from 'react-native-gesture-handler';
    const pan = Gesture.Pan();
    export const swipe = (up) => (up ? pan.minDistance(8) : pan).onStart(() => {}).onEnd(() => { 'worklet'; });`;
  expect(callbacks(code, join(ROOT, 'example.ts'))).toEqual({ found: ['onEnd'], missed: ['onStart'] });
});

it('catches a plain function called from the UI thread', () => {
  const code = `import { useAnimatedStyle } from 'react-native-reanimated';
    function half(x) { return x / 2; }
    export const useHalf = (x) => useAnimatedStyle(() => ({ opacity: half(x.get()) }));`;
  expect([...calledFromWorklets(code, join(ROOT, 'example.ts'))]).toEqual(['half']);
});
