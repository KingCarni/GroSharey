const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const ts = require('typescript');
const vm = require('node:vm');
const { StackRouter } = require('@react-navigation/routers');
const { RealtimeClient } = require('@supabase/realtime-js');

const jsx = (type, props) => ({ type, props });
function load(path, mocks) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  vm.runInNewContext(outputText, { exports, console, require: (name) => mocks[name] });
  return exports;
}
function find(node, predicate) {
  if (Array.isArray(node)) return node.map((child) => find(child, predicate)).find(Boolean);
  if (!node?.props) return undefined;
  return predicate(node) ? node : find(node.props.children, predicate);
}

const routes = ['index', 'list/[id]', 'household/[id]/receipts', 'household/[id]/analytics', 'household/[id]', 'household/[id]/chat'];
const stack = StackRouter({ initialRouteName: 'index' });
const options = { routeNames: routes, routeParamList: {}, routeGetIdList: {} };
function reduce(state, type, name, params) {
  return stack.getStateForAction(state, { type, payload: { name, params } }, options);
}
const mocks = {
  'react/jsx-runtime': { jsx, jsxs: jsx },
  '@expo/vector-icons': { Feather: 'Feather' },
  'react-native': new Proxy({ StyleSheet: { create: (styles) => styles } }, { get: (obj, key) => obj[key] ?? key }),
  '../../theme': { colors: {}, radii: {}, spacing: {}, type: {} },
};

test('baseline duplicate Home route reproduces the installed Realtime client exception', () => {
  const home = stack.getInitialState(options);
  const away = reduce(home, 'NAVIGATE', routes[2]);
  const duplicate = reduce(away, 'NAVIGATE', 'index');
  assert.deepEqual(duplicate.routes.map(({ name }) => name), ['index', routes[2], 'index']);
  const client = realtime();
  const topic = 'households:demo';
  const first = client.channel(topic);
  first.state = 'joined';
  assert.equal(client.channel(topic), first);
  assert.throws(() => client.channel(topic).on('postgres_changes', {}, () => {}), /after .subscribe/);
});

test('105 dock return cycles preserve one original Home route with rapid repeat taps', () => {
  let state = stack.getInitialState(options);
  const originalKey = state.routes[0].key;
  const router = {
    dismissTo: ({ pathname, params }) => { assert.equal(pathname, '/'); state = reduce(state, 'POP_TO', 'index', params); },
    navigate: ({ pathname, params }) => { state = reduce(state, 'NAVIGATE', pathname, params); },
  };
  const { ShopDock } = load('src/components/ui/ShopVisuals.tsx', {
    ...mocks, 'expo-router': { useRouter: () => router },
    react: { useEffect() {}, useState: (initial) => [initial] },
  });
  const tap = (label, active) => {
    const dock = ShopDock({ id: 'h1', active });
    find(dock, (node) => node.type === 'Pressable' && node.props.children[1].props.children === label).props.onPress();
  };
  const scenarios = [
    { lists: true },
    { name: routes[1], active: 'Lists' },
    { name: routes[1], active: null, shopping: true },
    { name: routes[2], active: 'Receipts' },
    { name: routes[3], active: 'Analytics' },
    { name: routes[4], active: 'Household' },
    { name: routes[5] },
  ];
  for (let i = 0; i < 105; i += 1) {
    const scenario = scenarios[i % scenarios.length];
    if (scenario.lists) {
      tap('Lists', 'Home');
      assert.equal(state.routes[0].params.section, 'lists');
    } else {
      state = reduce(state, 'NAVIGATE', scenario.name, { id: 'h1' });
    }
    // Shopping Mode hides the dock and returns through Android/stack Back.
    if (scenario.shopping) state = stack.getStateForAction(state, { type: 'GO_BACK' }, options);
    else tap('Home', scenario.lists ? 'Lists' : scenario.active);
    tap('Home');
    assert.equal(state.routes.length, 1);
    assert.equal(state.routes[0].key, originalKey);
    assert.notEqual(state.routes[0].params?.section, 'lists');
  }
});

function realtime() {
  return new RealtimeClient('ws://127.0.0.1:1/socket', { params: { apikey: 'fixture' }, transport: class {} });
}
const tick = () => new Promise(setImmediate);

test('105 Home focus cycles ignore old replies and events while channels retire', async () => {
  const client = realtime();
  const channels = [];
  const retiring = [];
  const requests = [];
  const supabase = {
    from(table) {
      const query = {
        then(resolve) { requests.push({ table, resolve }); },
        select() { return query; }, is() { return query; }, eq() { return query; }, order() { return query; },
      };
      return query;
    },
    channel(topic) {
      const channel = client.channel(topic);
      channel.subscribe = () => { channel.state = 'joined'; return channel; };
      channels.push(channel);
      return channel;
    },
    removeChannel(channel) {
      return new Promise((resolve) => retiring.push({ channel, resolve }));
    },
  };
  const hooks = [];
  let cursor = 0;
  let attributes = {};
  let focused = false;
  let unmounted = false;
  let postUnmountWrites = 0;
  const effects = [];
  const useEffect = (setup, deps) => {
    const previous = hooks[cursor];
    const index = cursor++;
    if (previous && deps.length === previous.deps.length && deps.every((dep, i) => dep === previous.deps[i])) return;
    effects.push(() => {
      previous?.cleanup?.();
      hooks[index] = { deps, cleanup: setup() };
    });
  };
  const react = {
    useEffect,
    useState(initial) {
      const slot = hooks[cursor] ??= { value: initial };
      cursor++;
      return [slot.value, (value) => {
        if (unmounted) postUnmountWrites++;
        slot.value = typeof value === 'function' ? value(slot.value) : value;
      }];
    },
    useRef(value) { return hooks[cursor++] ??= { current: value }; },
    useMemo(callback, deps) {
      const index = cursor++;
      const previous = hooks[index];
      if (previous && deps.every((dep, i) => dep === previous.deps[i])) return previous.value;
      const value = callback();
      hooks[index] = { deps, value };
      return value;
    },
  };
  react.useCallback = (callback, deps) => react.useMemo(() => callback, deps);
  const { default: Home } = load('app/index.tsx', {
    ...mocks, react, '../src/theme': mocks['../../theme'],
    '../src/components/ui': new Proxy({}, { get: (_, name) => name }),
    '../src/components/ui/ShopVisuals': { listVisual: () => ({}), ProgressTrack: 'Progress', ShopDock: 'ShopDock' },
    '../src/lib/auth': { useAuth: () => ({ user: { id: 'user' } }) },
    '../src/lib/supabase': { supabase },
    'expo-router': {
      Link: 'Link', useRouter: () => ({}), useLocalSearchParams: () => attributes,
      useFocusEffect: (setup) => useEffect(() => focused ? setup() : undefined, [focused, setup]),
    },
  });
  function render() {
    cursor = 0;
    const tree = Home();
    while (effects.length) effects.shift()();
    return tree;
  }
  async function resolve(table, data, error = null) {
    const at = requests.findIndex((request) => request.table === table);
    assert.ok(at >= 0, table);
    requests.splice(at, 1)[0].resolve({ data, error });
    await tick();
  }
  function retire() {
    for (const { channel, resolve } of retiring.splice(0)) {
      // Match the installed client's topic-based removal after server acknowledgement.
      client.channels = client.channels.filter((entry) => entry.topic !== channel.topic);
      resolve('ok');
    }
  }
  function emit(channel) {
    for (const binding of channel.bindings.postgres_changes) binding.callback({});
  }

  render();
  await tick();
  await resolve('households', [{ id: 'h1', name: 'Home household' }]);
  render();
  await tick();
  await resolve('household_memberships', [{ id: 'm1', profiles: null }]);
  for (let i = 0; i < 105; i++) {
    focused = true;
    render();
    await tick();
    const before = channels.at(-1);
    focused = false;
    render();
    focused = true;
    attributes = { section: 'home', household: 'h1' };
    render();
    await tick();
    const after = channels.at(-1);
    assert.notEqual(before.topic, after.topic);
    emit(before);
    await tick();
    assert.equal(requests.filter(({ table }) => table === 'grocery_lists').length, 2);
    await resolve('grocery_lists', [{ id: 'stale', name: 'Stale list' }]);
    assert.equal(find(render(), (node) => node.props.testID === 'list-card-stale'), undefined);
    await resolve('grocery_lists', [{ id: 'fresh', name: 'Groceries', items: [{ count: 3 }], completed: [{ count: i % 3 }] }]);
    const tree = render();
    const progress = find(tree, (node) => node.type === 'Progress');
    assert.equal(progress.props.completed, i % 3);
    retire();
    assert.ok(client.getChannels().includes(after));
    focused = false;
    render();
    retire();
    assert.equal(client.getChannels().length, 1);
  }
  emit(channels[0]);
  await tick();
  await resolve('households', []);
  let tree = render();
  assert.ok(find(tree, (node) => node.props.title === 'Create or join a household'));
  emit(channels[0]);
  await tick();
  await resolve('households', null, { message: 'Unavailable' });
  tree = render();
  assert.ok(find(tree, (node) => node.props.title === 'Could not load households'));
  emit(channels[0]);
  await tick();
  unmounted = true;
  for (const slot of hooks) slot?.cleanup?.();
  await resolve('households', [{ id: 'late', name: 'Late result' }]);
  retire();
  assert.equal(postUnmountWrites, 0);
  assert.equal(client.getChannels().length, 0);
  assert.equal(new Set(channels.map(({ topic }) => topic)).size, channels.length);
});
