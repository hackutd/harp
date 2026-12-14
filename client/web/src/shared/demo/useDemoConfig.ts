import { useEffect, useState } from "react";

import { type DemoConfig, fetchDemoConfig } from "./api";

/** The demo settings, or null until known. */
export function useDemoConfig(): DemoConfig | null {
  const [config, setConfig] = useState<DemoConfig | null>(null);

  useEffect(() => {
    let active = true;
    void fetchDemoConfig().then((value) => {
      if (active) setConfig(value);
    });
    return () => {
      active = false;
    };
  }, []);

  return config;
}
