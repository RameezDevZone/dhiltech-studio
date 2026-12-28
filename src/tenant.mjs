// Which app the current work is for. One Studio serves every Dhil Tech app, and each app
// has its own database, library folder, settings, social accounts and brand. The app is
// carried by AsyncLocalStorage, so `settings`, `brand`, `paths` and `col()` always mean
// "this app's", through every await, without passing an id to 60 modules.
//
// Rule: work with no app chosen throws. A default would send one app's post to another
// app's accounts, so only the CLI and the tests set one (setDefaultApp).
import { AsyncLocalStorage } from "node:async_hooks";

const als = new AsyncLocalStorage();
let fallback = null;

export const APP_ID = /^[a-z][a-z0-9-]{1,30}$/;

/** Runs fn with every settings/brand/database read meaning this app's. */
export function runInApp(id, fn) {
  if (!APP_ID.test(String(id || ""))) throw new Error(`Not an app id: ${id}`);
  return als.run({ id }, fn);
}

/** CLI and tests work on one app at a time; the server never sets this. */
export function setDefaultApp(id) {
  if (id !== null && !APP_ID.test(String(id))) throw new Error(`Not an app id: ${id}`);
  fallback = id;
}

export const maybeAppId = () => als.getStore()?.id ?? fallback;

export function currentAppId() {
  const id = maybeAppId();
  if (!id) throw new Error("No app chosen: this work must run inside runInApp(id, …).");
  return id;
}

/** A module variable with one value per app: `const running = perApp(() => false); running.value = true`. */
export function perApp(init) {
  const values = new Map();
  return {
    get value() {
      const id = currentAppId();
      if (!values.has(id)) values.set(id, init());
      return values.get(id);
    },
    set value(v) {
      values.set(currentAppId(), v);
    },
  };
}

/** An object whose every read and write goes to the current app's own object. */
export function appProxy(target) {
  return new Proxy(
    {},
    {
      get: (_, k) => target()[k],
      set: (_, k, v) => {
        target()[k] = v;
        return true;
      },
      has: (_, k) => k in target(),
      deleteProperty: (_, k) => delete target()[k],
      ownKeys: () => Reflect.ownKeys(target()),
      getOwnPropertyDescriptor: (_, k) => {
        const d = Object.getOwnPropertyDescriptor(target(), k);
        return d && { ...d, configurable: true };
      },
    },
  );
}
