import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import type { DirectoryMember } from "../types";
import { SwipeDeck } from "./SwipeDeck";

vi.mock("../api", () => ({}));

const bo: DirectoryMember = {
  user_id: "bo",
  first_name: "Bo",
  role: "hacker",
  company: null,
  display_name: null,
  pronouns: null,
  title: null,
  icebreaker_question: null,
  icebreaker_answer: null,
  skills: [],
  interests: [],
  pace: null,
  teammates_wanted: null,
  contacts: [],
  discord: null,
  hidden: false,
  connection: null,
  photo_url: null,
  hidden_by_self: false,
};

const al: DirectoryMember = { ...bo, user_id: "al", first_name: "Al" };

function swipe(dx: number, dy: number) {
  render(
    <MemoryRouter>
      <SwipeDeck
        items={[{ member: bo }, { member: al }]}
        userId="me"
        organizer={false}
        connectBlock={null}
      />
    </MemoryRouter>,
  );
  const card = screen.getByText("Bo").closest(".polaroid")!.parentElement!;
  fireEvent.pointerDown(card, { clientX: 0, clientY: 0 });
  fireEvent.pointerMove(card, { clientX: dx, clientY: dy });
  fireEvent.pointerUp(card);
}

describe("SwipeDeck", () => {
  it("shows the next person on a swipe left", () => {
    swipe(-120, 10);
    expect(
      screen.getByRole("button", { name: "See Al's card" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "See Bo's card" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
  });

  it("keeps only the top card reachable", () => {
    swipe(0, 0);
    expect(
      screen.queryByRole("button", { name: "See Al's card" }),
    ).not.toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("button", { name: "See Bo's card" }), {
      key: "ArrowLeft",
    });
    expect(
      screen.getByRole("button", { name: "See Al's card" }),
    ).toBeInTheDocument();
  });

  it("opens the connect sheet on a swipe right, note box closed", () => {
    swipe(120, 10);
    expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Note")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add a note" }));
    expect(screen.getByLabelText("Note")).toBeInTheDocument();
  });

  it("opens the card on a tap", () => {
    swipe(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "See Bo's card" }));
    expect(screen.getByRole("button", { name: "Connect" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Note")).not.toBeInTheDocument();
  });

  it("ignores a short drag", () => {
    swipe(40, 0);
    expect(
      screen.getByRole("button", { name: "See Bo's card" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Connect" }),
    ).not.toBeInTheDocument();
  });
});
