import type { RecipeInterface } from "supertokens-web-js/recipe/thirdparty";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { withSharedOAuthState } from "./oauth-state";

const state = {
  stateForAuthProvider: "abc",
  thirdPartyId: "google",
  expiresAt: 1,
  redirectURIOnProviderDashboard: "http://localhost:3000/auth/callback/google",
};

function original() {
  return {
    setStateAndOtherInfoToStorage: vi.fn(async () => {}),
    getStateAndOtherInfoFromStorage: vi.fn(() => undefined),
  } as unknown as RecipeInterface;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe("withSharedOAuthState", () => {
  it("reads the state back in another tab, where sessionStorage is empty", async () => {
    const startTab = withSharedOAuthState(original());
    await startTab.setStateAndOtherInfoToStorage({ state, userContext: {} });

    // A second window shares localStorage but not sessionStorage.
    const callbackTab = withSharedOAuthState(original());
    expect(
      callbackTab.getStateAndOtherInfoFromStorage({ userContext: {} }),
    ).toEqual(state);
  });

  it("falls back to SuperTokens' sessionStorage when localStorage fails", async () => {
    const base = original();
    const recipe = withSharedOAuthState(base);
    vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("blocked");
    });

    await recipe.setStateAndOtherInfoToStorage({ state, userContext: {} });
    recipe.getStateAndOtherInfoFromStorage({ userContext: {} });

    expect(base.setStateAndOtherInfoToStorage).toHaveBeenCalled();
    expect(base.getStateAndOtherInfoFromStorage).toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
