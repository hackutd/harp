import type { RecipeInterface } from "supertokens-web-js/recipe/thirdparty";

// SuperTokens' own key, so a state saved before this override still reads.
const STATE_KEY = "supertokens-oauth-state-2";

/**
 * Keeps the Google sign-in state in localStorage instead of sessionStorage.
 * sessionStorage belongs to one tab, so when Google's redirect lands in
 * another window (e.g. Chrome opening it in the installed portal app), the
 * callback found no state and failed with "No valid auth state present in
 * session storage". The state is still checked against Google's response;
 * it just survives the hop. Falls back to SuperTokens' sessionStorage when
 * localStorage is unavailable.
 */
export function withSharedOAuthState(
  original: RecipeInterface,
): RecipeInterface {
  return {
    ...original,
    setStateAndOtherInfoToStorage: async (input) => {
      try {
        localStorage.setItem(STATE_KEY, JSON.stringify(input.state));
      } catch {
        await original.setStateAndOtherInfoToStorage(input);
      }
    },
    getStateAndOtherInfoFromStorage: (input) => {
      try {
        const saved = localStorage.getItem(STATE_KEY);
        if (saved !== null) return JSON.parse(saved);
      } catch {
        // Unreadable: try SuperTokens' own storage below.
      }
      return original.getStateAndOtherInfoFromStorage(input);
    },
  };
}
