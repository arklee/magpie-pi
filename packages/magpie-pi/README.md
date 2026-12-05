# magpie-pi

English | [简体中文](README.zh-CN.md)

Bring magpie's community plugin integrations to Pi through a lightweight extension and a local host. Uses Pi's native SDK over stdio, without an HTTP gateway or Pi core changes.

Derived from [yetone/magpie](https://github.com/yetone/magpie), with its OpenCode host extracted without modifications. Thanks to the original author and maintainers.

## Installation

Requires **Pi 1.6.0**.

```sh
pi install npm:magpie-pi
pi
```

The package includes a prebuilt supervisor. The first plugin installation or startup downloads Bun once (~25–40 MB) and stores it under `bun/` in the state directory.

## Usage

1. Enter `/magpie-plugins` in Pi.
2. Choose **Search and install**, search for `cursor` or `workbuddy`, select a package and version, then confirm.
3. Exit and restart Pi. If multiple instances share the state directory, exit all of them before restarting.
4. Enter `/login` and select the service.
5. Enter `/model` to select a model and start chatting.
6. Enter `/magpie-account` to view plan/quota usage, reset times, credits, or run daily check-in when supported by the plugin.

Use ↑/↓ to navigate, Enter to confirm, and Esc to cancel. The menu also supports viewing installed plugins, installing by package name, and uninstalling. Pi's built-in providers remain available.

Third-party plugins run with your user privileges; install only plugins you trust. Real Cursor/WorkBuddy accounts remain unverified.

## State and credentials

Configuration is created automatically in `~/.local/share/magpie-pi`; manual JSON editing is not needed for menu-managed plugins.

- `MAGPIE_PI_STATE`: override the state directory with an absolute path.
- `MAGPIE_PI_BUN`: override the Bun executable, for example to reuse an installed Bun instead of downloading one: `MAGPIE_PI_BUN=$(which bun)` (Bun 1.x, 1.3.14 or newer).
- `MAGPIE_PI_BUN_MIRROR`: where to download Bun from: `github` (default), `npmmirror`, `npmmirror-cdn`, or an HTTPS base URL that serves `bun-v<version>/<file>.zip`. Downloads from every source are checked against pinned SHA-256 sums.
- `/logout`: disables the base provider without deleting plugin credentials; use `/login` to enable it again. Extra account providers follow host credentials; embedders use `signOut(id)` to delete one.

## Embedding

Hosts that run Pi through its SDK with one shared model runtime for many sessions (for example a GUI backend) should not load the extension per session. Use the embedding API instead: it starts the plugin host once and returns Pi provider definitions to register in the host's own runtime.

```js
import {prepareBun, startMagpie, PluginManager} from "magpie-pi/embed";

const magpie = await startMagpie(); // providers, account APIs, errors, close
for (const provider of magpie.providers) modelRuntime.registerProvider(provider.id, provider);
// After installing or removing plugins with PluginManager, close() and start again to apply them.
await magpie.close();
```

Prepare Bun before starting the host to select a download mirror and report byte progress.

```js
const bun = await prepareBun({mirror, onProgress});
const host = await startMagpie({bun, mirror});
```

Configuration and plugin problems are returned in `errors` instead of being thrown. `startMagpie()` sets `MAGPIE_PI_EMBEDDED=1`, so the Pi extension stays inactive in that process even if a user also installed it as a Pi package. Login uses Pi's `AuthInteraction` protocol, so the host's own login UI drives plugin sign-in.

Each host account has its own Pi provider: `x` maps to `magpie-x`, and `x#slot` to `magpie-x@slot`. The base provider requires Pi's saved login marker and the exact host account `x`; extra providers use host credentials directly. Legacy `config.accounts` selection is ignored. Provider metadata `magpie` contains `{base, account, label, multiAccount}`; `multiAccount` follows the host's `single` flag (defaults to true when absent).

```js
if (magpie.multiAccount && magpie.providers[0]?.magpie.multiAccount) {
  const extra = magpie.accountProvider(`${magpie.providers[0].id}@work`);
  modelRuntime.registerProvider(extra.id, extra);
  // Run Pi login for extra.id using your AuthInteraction UI.
}
const current = await magpie.listProviders(); // re-sync registrations after login/logout
// Register current providers and remove registrations absent from current.
await magpie.signOut("magpie-x@work"); // deletes only host account x#work
```

`accountProvider(id)` accepts existing or new slots matching `[a-z0-9]{1,16}` and rejects unknown bases and single-account plugins. `accounts()` includes base and extra provider ids with usage/check-in capabilities; `usage(id)` and `checkin(id)` target that exact account. `providers` is the startup snapshot; `listProviders()` returns fresh definitions. With no host, `multiAccount` remains true, lists are empty, and account mutations throw.

## License

The project's own license is currently `UNLICENSED`. The extracted host retains its upstream MIT license in [vendor/LICENSE](vendor/LICENSE).
