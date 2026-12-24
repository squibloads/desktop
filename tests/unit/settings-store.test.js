import { describe, it, expect, vi } from "vitest";

const { SettingsStore } = require("../../src/main/settings-store.js");

// Create a mock store object that mimics electron-store's get/set API
function mockStore() {
  const data = {};
  return {
    get(key) {
      return data[key];
    },
    set(key, val) {
      data[key] = val;
    },
  };
}

describe("SettingsStore", () => {
  function create(initial = {}) {
    const store = mockStore();
    // Set defaults
    const defaults = {
      mode: "both",
      serverUrl: "http://localhost:8080",
      consoleUrl: "http://localhost:8090",
      activeTab: "server",
      hasLaunched: false,
      quitBehavior: "stop",
      closeBehavior: "tray",
      ...initial,
    };
    for (const [k, v] of Object.entries(defaults)) {
      store.set(k, v);
    }
    return new SettingsStore(store);
  }

  it("has correct defaults", () => {
    const s = create();
    expect(s.mode).toBe("both");
    expect(s.serverUrl).toBe("http://localhost:8080");
    expect(s.consoleUrl).toBe("http://localhost:8090");
    expect(s.activeTab).toBe("server");
    expect(s.hasLaunched).toBe(false);
  });

  it("persists values via set/get", () => {
    const s = create();
    s.serverUrl = "http://example.com:9000";
    expect(s.serverUrl).toBe("http://example.com:9000");

    s.mode = "console";
    expect(s.mode).toBe("console");
  });

  describe("derived getters", () => {
    it("hasServer is true for server and both modes", () => {
      const s = create();
      s.mode = "server";
      expect(s.hasServer).toBe(true);
      expect(s.hasConsole).toBe(false);

      s.mode = "both";
      expect(s.hasServer).toBe(true);
      expect(s.hasConsole).toBe(true);
    });

    it("hasConsole is true for console and both modes", () => {
      const s = create();
      s.mode = "console";
      expect(s.hasConsole).toBe(true);
      expect(s.hasServer).toBe(false);
    });

    it("isSingleView is true for server and console, false for both", () => {
      const s = create();
      s.mode = "server";
      expect(s.isSingleView).toBe(true);

      s.mode = "console";
      expect(s.isSingleView).toBe(true);

      s.mode = "both";
      expect(s.isSingleView).toBe(false);
    });
  });

  describe("getAll", () => {
    it("returns current settings", () => {
      const s = create();
      s.mode = "server";
      s.serverUrl = "http://test:1234";
      s.consoleUrl = "http://test:5678";
      s.activeTab = "console";

      expect(s.getAll()).toEqual({
        mode: "server",
        serverUrl: "http://test:1234",
        consoleUrl: "http://test:5678",
        activeTab: "console",
        quitBehavior: "stop",
        closeBehavior: "tray",
      });
    });
  });
});

describe("SettingsStore local mode", () => {
  function createLocal(initial = {}) {
    const data = { mode: "local", quitBehavior: "stop", closeBehavior: "tray", serverUrl: "http://x:1", consoleUrl: "http://y:2", ...initial };
    return new SettingsStore({
      get: (k) => data[k],
      set: (k, v) => {
        data[k] = v;
      },
    });
  }

  it("is console-only against the local pod, ignoring saved URLs", () => {
    // Failure: a developer shell that exports the override makes this default-address check fail for the wrong reason.
    vi.stubEnv("TURNSTONE_LOCAL_CONSOLE_URL", "");
    const s = createLocal();
    expect(s.hasConsole).toBe(true);
    expect(s.hasServer).toBe(false);
    expect(s.isSingleView).toBe(true);
    expect(s.isLocal).toBe(true);
    expect(s.consoleUrl).toBe("http://127.0.0.1:8090");
  });

  it("keeps the saved consoleUrl for other modes", () => {
    const s = createLocal({ mode: "both" });
    expect(s.isLocal).toBe(false);
    expect(s.consoleUrl).toBe("http://y:2");
  });

  it("defaults quitBehavior to stop and rejects unknown values", () => {
    const s = createLocal();
    expect(s.quitBehavior).toBe("stop");
    s.quitBehavior = "keep";
    expect(s.quitBehavior).toBe("keep");
    expect(() => {
      s.quitBehavior = "bogus";
    }).toThrow();
  });

  it("getAll exposes quitBehavior", () => {
    expect(createLocal().getAll().quitBehavior).toBe("stop");
  });

  it("getAll returns the saved remote consoleUrl, not the local override", () => {
    const s = createLocal({ consoleUrl: "http://console.example.com:8090" });
    expect(s.getAll().consoleUrl).toBe("http://console.example.com:8090");
    expect(s.consoleUrl).toBe("http://127.0.0.1:8090");
  });
});

describe("SettingsStore quitBehavior validation", () => {
  const make = (v) =>
    new SettingsStore({ get: () => v, set: () => {} });

  it("returns stored stop and keep", () => {
    expect(make("stop").quitBehavior).toBe("stop");
    expect(make("keep").quitBehavior).toBe("keep");
  });

  it("throws on an unreadable value instead of inventing one", () => {
    expect(() => make("bogus").quitBehavior).toThrow(/invalid quitBehavior/);
    expect(() => make(undefined).quitBehavior).toThrow(/invalid quitBehavior/);
  });
});

describe("SettingsStore local console override", () => {
  function local(mode = "local") {
    const data = { mode, quitBehavior: "stop", serverUrl: "http://x:1", consoleUrl: "http://y:2" };
    return new SettingsStore({
      get: (k) => data[k],
      set: (k, v) => {
        data[k] = v;
      },
    });
  }

  // Failure: with the override unset, local mode stops opening the README's console address 127.0.0.1:8090.
  it("keeps 127.0.0.1:8090 in local mode when the override is unset", () => {
    vi.stubEnv("TURNSTONE_LOCAL_CONSOLE_URL", "");
    expect(local().consoleUrl).toBe("http://127.0.0.1:8090");
  });

  // Failure: the getter ignores the override, so the smoke tier opens the default console instead of its fake.
  it("uses the override in local mode, reduced to its origin", () => {
    vi.stubEnv("TURNSTONE_LOCAL_CONSOLE_URL", "http://localhost:9191/x");
    expect(local().consoleUrl).toBe("http://localhost:9191");
  });

  // Failure: the override leaks into other modes, so a user's saved remote Console URL is replaced by the local address.
  it("ignores the override outside local mode", () => {
    vi.stubEnv("TURNSTONE_LOCAL_CONSOLE_URL", "http://localhost:9191");
    expect(local("both").consoleUrl).toBe("http://y:2");
  });

  // Failure: a malformed override is silently replaced by the default, so a bad smoke-test value is never reported.
  it("throws naming the variable on read in local mode when the override is malformed", () => {
    vi.stubEnv("TURNSTONE_LOCAL_CONSOLE_URL", "http://example.com:9191");
    expect(() => local().consoleUrl).toThrow(/TURNSTONE_LOCAL_CONSOLE_URL/);
  });
});

describe("SettingsStore closeBehavior", () => {
  const make = (v) => new SettingsStore({ get: () => v, set: () => {} });

  // Failure: a stored choice is read back as something else, so closing the window does the opposite of what was chosen.
  it("returns stored tray and quit", () => {
    expect(make("tray").closeBehavior).toBe("tray");
    expect(make("quit").closeBehavior).toBe("quit");
  });

  // Failure: a corrupt value is read as a valid choice, so the window quits or hides on a guess.
  it("throws on an unreadable value instead of inventing one", () => {
    expect(() => make("bogus").closeBehavior).toThrow(/invalid closeBehavior/);
    expect(() => make(undefined).closeBehavior).toThrow(/invalid closeBehavior/);
  });

  // Failure: a bad value is written, and every later close reads a corrupt setting.
  it("refuses to store anything but tray or quit", () => {
    const data = {};
    const s = new SettingsStore({ get: (k) => data[k], set: (k, v) => { data[k] = v; } });
    s.closeBehavior = "quit";
    expect(data.closeBehavior).toBe("quit");
    expect(() => {
      s.closeBehavior = "minimize";
    }).toThrow(/invalid closeBehavior/);
    expect(data.closeBehavior).toBe("quit");
  });
});

describe("SettingsStore save", () => {
  // Failure: the fields are written one after another, so a write that throws leaves a new address under the old mode.
  it("hands every field to the store in one write", () => {
    const set = vi.fn();
    const values = { mode: "server", serverUrl: "https://server.example.com", quitBehavior: "keep", closeBehavior: "quit" };
    new SettingsStore({ get: () => undefined, set }).save(values);
    expect(set.mock.calls).toEqual([[values]]);
  });

  // Failure: a failed write is swallowed, so the window is rebuilt from settings that were never saved.
  it("lets a failed write through to the caller", () => {
    const s = new SettingsStore({
      get: () => undefined,
      set: () => {
        throw new Error("disk full");
      },
    });
    expect(() => s.save({ mode: "console" })).toThrow("disk full");
  });
});

describe("SettingsStore trayHintShown", () => {
  // Failure: the one-time notice is shown on every close, or never, because the flag does not round-trip.
  it("reads and writes the flag", () => {
    const data = { trayHintShown: false };
    const s = new SettingsStore({ get: (k) => data[k], set: (k, v) => { data[k] = v; } });
    expect(s.trayHintShown).toBe(false);
    s.trayHintShown = true;
    expect(data.trayHintShown).toBe(true);
    expect(s.trayHintShown).toBe(true);
  });

  // Failure: the flag leaks into the Settings dialog, where it has no field and a save could overwrite it.
  it("is not part of getAll", () => {
    const data = { mode: "both", quitBehavior: "stop", closeBehavior: "tray", trayHintShown: true };
    const s = new SettingsStore({ get: (k) => data[k], set: () => {} });
    expect("trayHintShown" in s.getAll()).toBe(false);
  });
});
