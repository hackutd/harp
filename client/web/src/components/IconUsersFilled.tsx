import { createReactComponent } from "@tabler/icons-react";

// shortcut: Tabler 3.49 ships no filled IconUsers, so this is drawn to match
// IconUserFilled; swap for the official one if a later release adds it.
export const IconUsersFilled = createReactComponent(
  "filled",
  "users-filled",
  "UsersFilled",
  [
    ["path", { d: "M9 3a4 4 0 1 1 0 8a4 4 0 0 1 0 -8z", key: "svg-0" }],
    [
      "path",
      {
        d: "M11 14a5 5 0 0 1 5 5v1a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-1a5 5 0 0 1 5 -5z",
        key: "svg-1",
      },
    ],
    [
      "path",
      { d: "M16.03 3.13a4 4 0 0 1 0 7.75a6 6 0 0 0 0 -7.75z", key: "svg-2" },
    ],
    [
      "path",
      {
        d: "M18 14.13a5 5 0 0 1 4 4.87v1a2 2 0 0 1 -2 2h-1.17a3 3 0 0 0 .17 -1v-1a6.97 6.97 0 0 0 -1 -5.87z",
        key: "svg-3",
      },
    ],
  ],
);
